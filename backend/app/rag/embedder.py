"""Embedders. `hashing` works offline with zero downloads; `minilm` gives real semantic vectors."""
from __future__ import annotations

import logging
import re
import zlib

import numpy as np

log = logging.getLogger(__name__)
_STOP = set("a an the and or of to in on for with is are was were be by at as it its this that from after than then not no".split())


class HashingEmbedder:
    """Signed feature-hashing bag of unigrams + bigrams, L2-normalised. Lexical, deterministic, instant."""
    name = "hashing-1024"

    def __init__(self, dim: int = 1024):
        self.dim = dim

    def _tokens(self, text: str) -> list[str]:
        words = [w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in _STOP]
        return words + [f"{a}_{b}" for a, b in zip(words, words[1:])]

    def embed(self, texts: list[str]) -> np.ndarray:
        out = np.zeros((len(texts), self.dim), dtype=np.float32)
        for i, t in enumerate(texts):
            for tok in self._tokens(t):
                h = zlib.crc32(tok.encode())
                out[i, h % self.dim] += 1.0 if (h >> 16) & 1 else -1.0
        out = np.sign(out) * np.sqrt(np.abs(out))
        norms = np.linalg.norm(out, axis=1, keepdims=True)
        return out / np.maximum(norms, 1e-9)


class SentenceTransformerEmbedder:
    name = "all-MiniLM-L6-v2"

    def __init__(self):
        from sentence_transformers import SentenceTransformer  # optional dependency
        self.model = SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2")
        self.dim = self.model.get_sentence_embedding_dimension()

    def embed(self, texts: list[str]) -> np.ndarray:
        return np.asarray(self.model.encode(texts, normalize_embeddings=True), dtype=np.float32)


def get_embedder(kind: str = "auto"):
    if kind in ("auto", "minilm"):
        try:
            emb = SentenceTransformerEmbedder()
            log.info("Using sentence-transformers embeddings (%s)", emb.name)
            return emb
        except Exception as exc:  # noqa: BLE001 - missing package or offline model download
            if kind == "minilm":
                log.warning("MiniLM unavailable (%s); falling back to hashing embedder", exc)
            else:
                log.info("sentence-transformers not available; using offline hashing embedder")
    return HashingEmbedder()
