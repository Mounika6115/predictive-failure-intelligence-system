"""Ingest markdown incident reports/runbooks -> chunk -> embed -> store -> retrieve with citations."""
from __future__ import annotations

import hashlib
import logging
import re
from pathlib import Path

from app.config import Settings
from app.rag.embedder import get_embedder
from app.rag.store import ChromaStore, SimpleVectorStore

log = logging.getLogger(__name__)

# Maps a metric to words used in real incident reports, so the query resembles how people write postmortems.
METRIC_KEYWORDS = {
    "mem": "memory leak growing heap out of memory oom cache",
    "cpu": "cpu saturation high load traffic spike autoscaling",
    "disk": "disk full storage growing logs rotation",
    "db_pct": "database connections pool exhausted timeouts idle in transaction",
    "latency_ms": "latency slow response time timeouts degradation retry storm",
}


def parse_document(path: Path, root: Path) -> list[dict]:
    raw = path.read_text(encoding="utf-8")
    meta: dict[str, str] = {}
    body = raw
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", raw, re.S)
    if m:
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip()
        body = m.group(2)
    doc_id = meta.get("id", path.stem)
    chunks = []
    for i, sec in enumerate(re.split(r"\n(?=## )", body.strip())):
        title_m = re.match(r"## (.+)\n", sec)
        section = title_m.group(1) if title_m else "Overview"
        text = re.sub(r"^## .+\n", "", sec).strip()
        if not text:
            continue
        chunks.append({"chunk_id": f"{doc_id}#{i}", "doc_id": doc_id, "title": meta.get("title", path.stem),
                       "doc_type": meta.get("type", "document"), "tags": [t.strip() for t in meta.get("tags", "").split(",") if t.strip()],
                       "synthetic": meta.get("synthetic", "false") == "true", "section": section,
                       "source": str(path.relative_to(root)), "text": f"{meta.get('title', '')}. {section}. {text}"[:1200]})
    return chunks


def load_corpus(directory: Path) -> list[dict]:
    chunks: list[dict] = []
    for p in sorted(directory.glob("**/*.md")):
        try:
            chunks += parse_document(p, directory)
        except (OSError, UnicodeDecodeError) as exc:
            log.warning("Skipping unreadable document %s: %s", p, exc)
    return chunks


def parse_document_detail(path: Path, root: Path) -> dict:
    """Full document, split into sections, for the incident detail view."""
    raw = path.read_text(encoding="utf-8")
    meta: dict[str, str] = {}
    body = raw
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", raw, re.S)
    if m:
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip()
        body = m.group(2)
    sections = []
    for sec in re.split(r"\n(?=## )", body.strip()):
        title_m = re.match(r"## (.+)\n", sec)
        section = title_m.group(1) if title_m else "Overview"
        text = re.sub(r"^## .+\n", "", sec).strip()
        if text:
            sections.append({"section": section, "text": text})
    return {
        "doc_id": meta.get("id", path.stem),
        "title": meta.get("title", path.stem),
        "type": meta.get("type", "document"),
        "tags": [t.strip() for t in meta.get("tags", "").split(",") if t.strip()],
        "synthetic": meta.get("synthetic", "false") == "true",
        "source": str(path.relative_to(root)),
        "sections": sections,
    }


class IncidentRetriever:
    def __init__(self, settings: Settings):
        self.s = settings
        self.embedder = get_embedder(settings.embedder)
        self.store = None
        self.n_docs = 0
        self.documents: dict[str, dict] = {}

    def build(self) -> None:
        chunks = load_corpus(self.s.incidents_dir)
        for path in sorted(self.s.incidents_dir.glob("**/*.md")):
            try:
                doc = parse_document_detail(path, self.s.incidents_dir)
                self.documents[doc["doc_id"]] = doc
            except (OSError, UnicodeDecodeError) as exc:
                log.warning("Skipping unreadable document %s: %s", path, exc)
        self.n_docs = len({c["doc_id"] for c in chunks})
        fp = hashlib.sha256((self.embedder.name + "".join(c["chunk_id"] + c["text"] for c in chunks)).encode()).hexdigest()[:16]
        use_chroma = self.s.vector_store == "chroma"
        try:
            self.store = ChromaStore(self.s.vector_dir / "chroma") if use_chroma else SimpleVectorStore(self.s.vector_dir / "simple")
        except Exception as exc:  # noqa: BLE001
            log.warning("Chroma unavailable (%s); using simple store", exc)
            self.store = SimpleVectorStore(self.s.vector_dir / "simple")
        if not self.store.load(fp):
            log.info("Indexing %d chunks from %d documents with %s", len(chunks), self.n_docs, self.embedder.name)
            self.store.rebuild(self.embedder.embed([c["text"] for c in chunks]) if chunks else __import__("numpy").zeros((0, 1)), chunks, fp)
        else:
            log.info("Loaded existing vector index (%d chunks)", self.store.count())

    def search(self, query: str, k: int = 3, min_score: float = 0.05) -> list[dict]:
        """Returns the best chunk per document, so results are distinct incidents with source references."""
        if not self.store or not self.store.count() or not query.strip():
            return []
        vec = self.embedder.embed([query])[0]
        best: dict[str, dict] = {}
        for rec, score in self.store.query(vec, k * 4):
            if score >= min_score and (rec["doc_id"] not in best or score > best[rec["doc_id"]]["score"]):
                best[rec["doc_id"]] = {"doc_id": rec["doc_id"], "title": rec["title"], "type": rec["doc_type"],
                                       "section": rec["section"], "score": round(score, 3), "snippet": rec["text"][:320],
                                       "source": rec["source"], "synthetic": rec["synthetic"], "tags": rec["tags"]}
        return sorted(best.values(), key=lambda d: d["score"], reverse=True)[:k]

    def list_documents(self) -> list[dict]:
        return [{k: v for k, v in doc.items() if k != "sections"} for doc in self.documents.values()]

    def get_document(self, doc_id: str) -> dict | None:
        return self.documents.get(doc_id)

    @staticmethod
    def query_from_prediction(pred: dict) -> str:
        parts = []
        for f in pred.get("top_factors", [])[:3]:
            parts.append(METRIC_KEYWORDS.get(f["metric"], ""))
            if f["trend_per_min"] > 0.05:
                parts.append("steadily rising growth")
        return " ".join(parts)
