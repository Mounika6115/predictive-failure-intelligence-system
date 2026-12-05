import numpy as np

from app.ml.predictor import Predictor
from app.ml.synthetic import make_run
from app.simulation.simulator import Scenario, simulate


def test_report_contents(trained):
    rep = trained["report"]
    assert "SYNTHETIC" in rep["data_provenance"]
    assert rep["model"]["pr_auc"] > rep["baselines"]["static_threshold_rule(max util)"]["pr_auc"] - 0.05
    assert 0 < rep["thresholds"]["medium"] < rep["thresholds"]["high"] < 1
    assert rep["dataset"]["split"].startswith("by whole run")


def test_predictor_low_on_healthy_high_before_failure(trained, settings):
    P = Predictor.load(settings.model_path)
    healthy = make_run("normal", np.random.default_rng(11)).data
    leak = make_run("memory_leak", np.random.default_rng(12)).data
    p_ok = P.predict_window(healthy.iloc[:300])
    p_bad = P.predict_window(leak.iloc[:-5])
    assert p_ok["risk_level"] == "low"
    assert p_bad["probability"] > p_ok["probability"] and p_bad["risk_level"] in ("medium", "high")
    assert p_bad["top_factors"] and p_bad["top_factors"][0]["metric"] == "mem"
    assert 0 <= p_bad["interval_low"] <= p_bad["probability"] <= p_bad["interval_high"] <= 1


def test_predictor_refuses_without_history(trained, settings):
    P = Predictor.load(settings.model_path)
    assert P.predict_window(make_run("normal", np.random.default_rng(1)).data.iloc[:3]) is None


def test_simulation_more_load_means_more_risk(trained, settings):
    P = Predictor.load(settings.model_path)
    cur = {"cpu": 30, "mem": 45, "disk": 50, "db_connections": 20}
    calm = simulate(P, cur, Scenario(30, 45, 20, 1.0), 100)
    hot = simulate(P, cur, Scenario(92, 94, 95, 1.5), 100)
    assert calm["simulated"] and hot["scenario"]["probability"] > calm["scenario"]["probability"]
    assert hot["scenario"]["conditions"]["cpu"] > calm["scenario"]["conditions"]["cpu"]
    probs = [s["probability"] for s in hot["sweep"]]
    assert probs[-1] >= probs[0]                              # risk does not fall as traffic grows
    assert len(hot["sweep"]) == 11 and hot["delta_probability"] > 0
