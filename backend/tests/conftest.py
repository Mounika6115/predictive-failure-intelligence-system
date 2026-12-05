import dataclasses
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import Settings  # noqa: E402
from app.ml import train as trainer  # noqa: E402


@pytest.fixture(scope="session")
def settings(tmp_path_factory):
    d = tmp_path_factory.mktemp("afs")
    base = Settings.from_env()
    return dataclasses.replace(
        base, db_path=d / "m.db", model_path=d / "model.joblib", report_path=d / "report.json",
        vector_dir=d / "vec", log_dir=d / "logs", monitor_enabled=False, llm_provider="none",
        embedder="hashing", train_runs=12, auth_enabled=False)


@pytest.fixture(scope="session")
def trained(settings):
    res = trainer.train_and_evaluate(settings, runs_per_scenario=12)
    trainer.save(res, settings)
    return res
