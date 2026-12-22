"""The edge gate (M8B, ADR-041): only the website's proxy may use the job API."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.main import create_app

SECRET = "s" * 40
OTHER = "t" * 40


def _settings(tmp_path: Path, **overrides: Any) -> Settings:
    jobs_root = tmp_path / "jobs"
    jobs_root.mkdir(exist_ok=True)
    (jobs_root / ".sentinel").write_text("ok")
    values: dict[str, Any] = {
        "environment": "test",
        "jobs_root": jobs_root,
        "jobs_root_sentinel": ".sentinel",
        "max_input_bytes": 1024,
        "max_output_bytes": 1024 * 1024,
        "job_lifetime_seconds": 3600,
        "runner_timeout_seconds": 5,
        "janitor_interval_seconds": 3600,
        "max_inflight_jobs": 8,
        "job_create_burst": 3,
        "job_create_refill_seconds": 30,
        "max_active_jobs_per_client": 50,
    }
    values.update(overrides)
    return Settings(**values)


@contextmanager
def _client(tmp_path: Path, **overrides: Any) -> Iterator[TestClient]:
    with TestClient(create_app(settings=_settings(tmp_path, **overrides))) as client:
        yield client


def _post(client: TestClient, **headers: str) -> Any:
    sent = {name.replace("_", "-"): value for name, value in headers.items()}
    return client.post("/v1/jobs", json={"tool": "word-to-pdf"}, headers=sent)


# ── Without a secret configured ─────────────────────────────────────────


def test_without_a_secret_nothing_is_required(tmp_path: Path) -> None:
    with _client(tmp_path) as client:
        assert _post(client).status_code == 201


def test_without_a_secret_the_edge_address_header_is_ignored(tmp_path: Path) -> None:
    """Otherwise any caller could pick a fresh bucket for every request."""
    with _client(tmp_path) as client:
        codes = [
            _post(client, x_edge_client_address=f"203.0.113.{n}").status_code
            for n in range(1, 5)
        ]
        assert codes == [201, 201, 201, 429]


# ── With a secret configured ────────────────────────────────────────────


def test_a_missing_secret_is_refused_before_any_route_runs(tmp_path: Path) -> None:
    with _client(tmp_path, edge_secret=SECRET) as client:
        refused = _post(client)
        assert refused.status_code == 403
        assert refused.json() == {
            "detail": {
                "code": "forbidden",
                "message": "This request did not come through the website.",
            }
        }


def test_a_wrong_secret_is_refused(tmp_path: Path) -> None:
    with _client(tmp_path, edge_secret=SECRET) as client:
        assert _post(client, x_edge_secret=OTHER).status_code == 403
        assert _post(client, x_edge_secret=SECRET[:-1]).status_code == 403
        assert _post(client, x_edge_secret="").status_code == 403


def test_the_right_secret_is_accepted(tmp_path: Path) -> None:
    with _client(tmp_path, edge_secret=SECRET) as client:
        assert _post(client, x_edge_secret=SECRET).status_code == 201


def test_every_job_route_is_gated(tmp_path: Path) -> None:
    with _client(tmp_path, edge_secret=SECRET) as client:
        gated = [
            client.put("/v1/jobs/abc/input", content=b"x"),
            client.post("/v1/jobs/abc/convert"),
            client.get("/v1/jobs/abc"),
            client.get("/v1/jobs/abc/output"),
            client.delete("/v1/jobs/abc"),
        ]
        assert [r.status_code for r in gated] == [403] * 5


def test_an_unknown_path_is_gated_too_so_a_new_route_cannot_forget(
    tmp_path: Path,
) -> None:
    with _client(tmp_path, edge_secret=SECRET) as client:
        assert client.get("/v2/anything").status_code == 403
        with_secret = client.get("/v2/anything", headers={"X-Edge-Secret": SECRET})
        assert with_secret.status_code == 404


def test_health_checks_stay_open_for_the_platform_and_monitors(
    tmp_path: Path,
) -> None:
    with _client(tmp_path, edge_secret=SECRET) as client:
        assert client.get("/health/live").status_code == 200
        assert client.get("/health/ready").status_code == 200


def test_the_refusal_carries_the_api_security_headers_and_no_secret(
    tmp_path: Path,
) -> None:
    with _client(tmp_path, edge_secret=SECRET) as client:
        refused = _post(client, x_edge_secret=OTHER)
        assert refused.headers["x-content-type-options"] == "nosniff"
        assert refused.headers["cache-control"] == "no-store"
        assert SECRET not in refused.text and OTHER not in refused.text
        assert SECRET not in str(refused.headers)


# ── Who is the caller ───────────────────────────────────────────────────


def test_the_edge_address_chooses_the_bucket(tmp_path: Path) -> None:
    with _client(tmp_path, edge_secret=SECRET) as client:
        a = {"x_edge_secret": SECRET, "x_edge_client_address": "203.0.113.1"}
        b = {"x_edge_secret": SECRET, "x_edge_client_address": "203.0.113.2"}
        assert [_post(client, **a).status_code for _ in range(4)] == [
            201,
            201,
            201,
            429,
        ]
        # A different visitor behind the same proxy still has a full budget.
        assert _post(client, **b).status_code == 201


def test_one_address_in_two_spellings_is_one_bucket(tmp_path: Path) -> None:
    with _client(tmp_path, edge_secret=SECRET) as client:
        base = {"x_edge_secret": SECRET}
        spellings = ["2001:db8:1:2::1", "2001:db8:1:2:ffff::9", "2001:db8:1:2::1"]
        for spelling in spellings:
            assert (
                _post(client, **base, x_edge_client_address=spelling).status_code == 201
            )
        assert (
            _post(client, **base, x_edge_client_address="2001:db8:1:2::7").status_code
            == 429
        )


def test_a_missing_or_garbage_edge_address_falls_back_to_the_peer(
    tmp_path: Path,
) -> None:
    with _client(tmp_path, edge_secret=SECRET) as client:
        headers = {"x_edge_secret": SECRET}
        assert _post(client, **headers).status_code == 201
        assert _post(client, **headers, x_edge_client_address="nope").status_code == 201
        assert (
            _post(client, **headers, x_edge_client_address="<script>").status_code
            == 201
        )
        # All three used the peer's one bucket: the fourth is refused.
        assert _post(client, **headers).status_code == 429


def test_x_forwarded_for_cannot_override_the_edge_address(tmp_path: Path) -> None:
    with _client(tmp_path, edge_secret=SECRET, trusted_proxy_hops=1) as client:
        codes = [
            _post(
                client,
                x_edge_secret=SECRET,
                x_edge_client_address="203.0.113.1",
                x_forwarded_for=f"198.51.100.{n}",
            ).status_code
            for n in range(1, 5)
        ]
        assert codes == [201, 201, 201, 429]


# ── Settings ────────────────────────────────────────────────────────────


def test_a_short_secret_is_not_accepted(tmp_path: Path) -> None:
    with pytest.raises(ValidationError, match="edge_secret"):
        _settings(tmp_path, edge_secret="short")


def test_the_secret_does_not_appear_in_the_settings_repr(tmp_path: Path) -> None:
    settings = _settings(tmp_path, edge_secret=SECRET)
    assert SECRET not in repr(settings)
    assert SECRET not in str(settings)


def test_the_secret_is_read_from_the_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.config import load_settings

    monkeypatch.setenv("PROCESSOR_EDGE_SECRET", SECRET)
    assert load_settings().edge_secret == SECRET
    monkeypatch.setenv("PROCESSOR_EDGE_SECRET", "")
    assert load_settings().edge_secret is None
