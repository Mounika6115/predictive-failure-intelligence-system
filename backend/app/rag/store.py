"""Vector stores: a dependency-free persistent numpy store (default) and an optional ChromaDB store."""
from __future__ import annotations

import json
import logging
from pathlib import Path

import numpy as np

log = logging.getLogger(__name__)


class SimpleVectorStore:
    """Cosine-similarity store persisted as .npy + .json. Plenty for thousands of chunks."""

    def __init__(self, directory: Path | None = None):
        self.dir = directory
        self.vectors = np.zeros((0, 1), dtype=np.float32)
        self.records: list[dict] = []
        self.fingerprint = ""

    def load(self, fingerprint: str) -> bool:
        if not self.dir:
            return False
        try:
            meta = json.loads((self.dir / "records.json").read_text())
            if meta["fingerprint"] != fingerprint:
                return False
            self.vectors, self.records, self.fingerprint = np.load(self.dir / "vectors.npy"), meta["records"], fingerprint
            return True
        except (OSError, ValueError, KeyError):
            return False

    def rebuild(self, vectors: np.ndarray, records: list[dict], fingerprint: str) -> None:
        self.vectors, self.records, self.fingerprint = vectors.astype(np.float32), records, fingerprint
        if self.dir:
            try:
                self.dir.mkdir(parents=True, exist_ok=True)
                np.save(self.dir / "vectors.npy", self.vectors)
                (self.dir / "records.json").write_text(json.dumps({"fingerprint": fingerprint, "records": records}))
            except OSError as exc:
                log.warning("Could not persist vector store: %s", exc)

    def query(self, vec: np.ndarray, k: int) -> list[tuple[dict, float]]:
        if not len(self.records):
            return []
        sims = self.vectors @ vec.astype(np.float32)
        order = np.argsort(-sims)[:k]
        return [(self.records[i], float(sims[i])) for i in order]

    def count(self) -> int:
        return len(self.records)


class ChromaStore:
    """Optional: pip install chromadb, then VECTOR_STORE=chroma."""

    def __init__(self, directory: Path):
        import chromadb
        self.client = chromadb.PersistentClient(path=str(directory))
        self.col = None

    def load(self, fingerprint: str) -> bool:
        try:
            self.col = self.client.get_collection("incidents")
            return self.col.metadata.get("fingerprint") == fingerprint and self.col.count() > 0
        except Exception:  # noqa: BLE001
            return False

    def rebuild(self, vectors: np.ndarray, records: list[dict], fingerprint: str) -> None:
        try:
            self.client.delete_collection("incidents")
        except Exception:  # noqa: BLE001
            pass
        self.col = self.client.create_collection("incidents", metadata={"hnsw:space": "cosine", "fingerprint": fingerprint})
        self.col.add(ids=[r["chunk_id"] for r in records], embeddings=vectors.tolist(),
                     documents=[r["text"] for r in records],
                     metadatas=[{k: (json.dumps(v) if isinstance(v, (list, dict)) else v) for k, v in r.items() if k != "text"} for r in records])

    def query(self, vec: np.ndarray, k: int) -> list[tuple[dict, float]]:
        res = self.col.query(query_embeddings=[vec.tolist()], n_results=k)
        out = []
        for doc, meta, dist in zip(res["documents"][0], res["metadatas"][0], res["distances"][0]):
            rec = {**meta, "text": doc, "tags": json.loads(meta["tags"]) if isinstance(meta.get("tags"), str) else meta.get("tags")}
            out.append((rec, 1.0 - float(dist)))
        return out

    def count(self) -> int:
        return self.col.count() if self.col else 0
