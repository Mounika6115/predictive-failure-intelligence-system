import numpy as np

from app.ml.domain import HORIZON, METRICS
from app.ml.features import FEATURE_NAMES, compute_features
from app.ml.synthetic import FAILURE_SCENARIOS, generate_dataset, make_run


def test_labels_only_in_horizon_before_failure():
    for sc in FAILURE_SCENARIOS:
        r = make_run(sc, np.random.default_rng(1))
        assert r.failure_index == len(r.data)                 # series ends at the failure
        assert r.label[:len(r.label) - HORIZON].sum() == 0    # nothing positive earlier than HORIZON
        assert r.label[-HORIZON:].all() if len(r.label) >= HORIZON else r.label.all()


def test_healthy_runs_never_fail_or_get_labels():
    for sc in ("normal", "near_miss"):
        for seed in range(15):
            r = make_run(sc, np.random.default_rng(seed))
            assert r.failure_index is None and r.label.sum() == 0
            # brief spikes are allowed (hard negatives) but a SUSTAINED breach would be a failure
            assert r.data["cpu"].rolling(3).min().max() < 98 and r.data["mem"].rolling(3).min().max() < 97


def test_dataset_is_reproducible():
    a, b = generate_dataset(2, seed=5), generate_dataset(2, seed=5)
    assert all((x.data.values == y.data.values).all() for x, y in zip(a, b))


def test_features_shape_and_slope_sign():
    r = make_run("memory_leak", np.random.default_rng(3))
    F = compute_features(r.data)
    assert list(F.columns) == FEATURE_NAMES and len(F) == len(r.data)
    assert F["mem_slope"].iloc[-5:].mean() > 0.1               # memory is rising per minute
    assert F.isna().sum().sum() == 0


def test_no_train_serve_skew_last_row_equals_tail_window():
    r = make_run("normal", np.random.default_rng(4))
    full = compute_features(r.data).iloc[-1]
    tail = compute_features(r.data.tail(30).reset_index(drop=True)).iloc[-1]
    assert np.allclose(full.values, tail.values, atol=1e-6)
