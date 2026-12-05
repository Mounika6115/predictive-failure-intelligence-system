import dataclasses

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture()
def client(trained, settings):
    with TestClient(create_app(settings)) as c:
        yield c


def test_health_and_status(client):
    assert client.get("/health").json() == {"status": "ok"}
    st = client.get("/api/status").json()
    assert st["mode"] == "live" and st["documents"] >= 8 and st["llm"]["available"] is False


def test_prediction_warming_up_without_monitor(client):
    assert client.get("/api/prediction/current").json()["status"] == "warming_up"


def test_model_report_and_search(client):
    assert "SYNTHETIC" in client.get("/api/model/report").json()["data_provenance"]
    res = client.get("/api/incidents/search", params={"q": "disk full logs"}).json()["results"]
    assert res and res[0]["doc_id"] in ("INC-004", "RB-004")


def test_incident_library_and_detail(client):
    docs = client.get("/api/incidents").json()["documents"]
    assert len(docs) >= 8
    assert all("sections" not in doc for doc in docs)
    doc_id = docs[0]["doc_id"]
    detail = client.get(f"/api/incidents/{doc_id}").json()
    assert detail["doc_id"] == doc_id and detail["sections"]
    assert client.get("/api/incidents/DOES-NOT-EXIST").status_code == 404


def test_prediction_history_and_system_info(client):
    assert client.get("/api/predictions", params={"seconds": 3600}).json()["rows"] == []
    info = client.get("/api/system/info").json()
    assert info["application"]["name"] and info["application"]["version"] == "1.0"
    assert info["ml"]["thresholds"]["high"] > info["ml"]["thresholds"]["medium"]
    assert info["rag"]["documents"] >= 8
    assert info["monitoring"]["enabled"] is False
    assert info["llm"]["available"] is False
    assert "api_key" not in str(info).lower()


def test_simulate_endpoint_and_validation(client):
    ok = client.post("/api/simulate", json={"cpu_pct": 95, "mem_pct": 90, "db_connections": 90, "traffic_multiplier": 2})
    assert ok.status_code == 200 and ok.json()["simulated"] is True
    assert client.post("/api/simulate", json={"cpu_pct": 500}).status_code == 422


def test_demo_replay_produces_rising_risk_and_explanation(client):
    import asyncio
    m = client.app.state.monitor
    info = client.post("/api/demo/start", json={"scenario": "memory_leak", "seed": 3}).json()
    probs = []
    loop = asyncio.new_event_loop()
    for _ in range(info["steps_total"] - 1):
        out = loop.run_until_complete(m.tick())
        if out["prediction"].get("probability") is not None:
            probs.append(out["prediction"]["probability"])
    loop.close()
    assert out["mode"] == "replay" and "SYNTHETIC" in out["label"]
    assert probs[-1] > 0.3 and probs[-1] > probs[0]
    exp = client.get("/api/explanation").json()
    assert exp["generated_by"] == "template" and exp["text"] and exp["fact_sheet"]["failure_probability_pct"] > 0
    assert client.get("/api/incidents/similar").json()["results"]
    assert client.get("/api/alerts").json()["alerts"]
    assert client.post("/api/demo/stop").json()["mode"] == "live"
    assert client.post("/api/demo/start", json={"scenario": "nope"}).status_code == 422
