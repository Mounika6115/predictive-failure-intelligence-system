from app.rag.embedder import HashingEmbedder
from app.rag.retriever import IncidentRetriever, parse_document


def test_hashing_embedder_is_deterministic_and_normalised():
    e = HashingEmbedder()
    a, b = e.embed(["memory leak"]), e.embed(["memory leak"])
    assert (a == b).all() and abs((a[0] ** 2).sum() - 1) < 1e-5


def test_retrieval_finds_relevant_incident(settings):
    r = IncidentRetriever(settings)
    r.build()
    assert r.n_docs >= 8
    top = r.search("memory usage rising steadily heap growth out of memory", 3)
    assert top[0]["doc_id"] in ("INC-001", "RB-001")
    assert top[0]["source"].endswith(".md") and top[0]["synthetic"] is True
    db = r.search("database connections pool exhausted timeouts", 2)
    assert db[0]["doc_id"] in ("INC-002", "RB-002")


def test_index_is_reused_on_second_build(settings):
    r1 = IncidentRetriever(settings); r1.build()
    r2 = IncidentRetriever(settings); r2.build()
    assert r2.store.count() == r1.store.count() > 0


def test_empty_query_returns_nothing(settings):
    r = IncidentRetriever(settings); r.build()
    assert r.search("   ") == []


def test_parse_document_extracts_metadata(settings):
    p = next(settings.incidents_dir.glob("INC-001*.md"))
    chunks = parse_document(p, settings.incidents_dir)
    assert chunks[0]["doc_id"] == "INC-001" and {c["section"] for c in chunks} >= {"Symptoms", "Root cause"}
