"""Processor settings.

Env-driven. No new runtime dependency — read directly from `os.environ` and
validate with pydantic. Every default is safe for a clean dev checkout; CI
and production override via environment variables.

Design rules:
    * No secret is logged.
    * No path is interpolated from a user filename.
    * `jobs_root` must satisfy workspace.validate_jobs_root at startup;
      this module only parses, workspace enforces safety.
"""

import os
from functools import lru_cache
from pathlib import Path
from typing import Final, Self

from pydantic import BaseModel, Field, field_validator, model_validator

# Reasonable, measured-independent defaults for M4A. Numeric production
# values are determined by M4B/M4D benchmarks before any public rollout.
_DEFAULT_MAX_INPUT_BYTES: Final[int] = 20 * 1024 * 1024  # 20 MiB
_DEFAULT_MAX_OUTPUT_BYTES: Final[int] = 32 * 1024 * 1024  # 32 MiB
_DEFAULT_JOB_LIFETIME_SECONDS: Final[int] = 10 * 60  # 10 minutes (ADR-032)
_DEFAULT_RUNNER_TIMEOUT_SECONDS: Final[int] = 120  # 2 minutes
_DEFAULT_JANITOR_INTERVAL_SECONDS: Final[int] = 60
_DEFAULT_MAX_INFLIGHT_JOBS: Final[int] = 32
_DEFAULT_CONVERT_QUEUE_WAIT_SECONDS: Final[int] = 20
# Abuse controls (M7B, ADR-033). Numbers are conservative starting points: a
# person converts one document at a time and a conversion takes seconds, so
# these never get in the way of normal use. Revisit with real traffic in M8.
_DEFAULT_CREATED_JOB_IDLE_SECONDS: Final[int] = 120
_DEFAULT_JOB_CREATE_BURST: Final[int] = 6
_DEFAULT_JOB_CREATE_REFILL_SECONDS: Final[int] = 10
_DEFAULT_MAX_ACTIVE_JOBS_PER_CLIENT: Final[int] = 3
_DEFAULT_RATE_LIMIT_MAX_CLIENTS: Final[int] = 10_000
# A shared secret shorter than this is guessable by a determined caller.
_MIN_EDGE_SECRET_LENGTH: Final[int] = 32


class Settings(BaseModel):
    """Validated runtime settings.

    Instances are frozen so a running process cannot be reconfigured by
    accident. Construct via `load_settings()` which reads the environment.
    """

    model_config = {"frozen": True}

    environment: str = Field(default="production")
    """`development`, `production` or `test`. Controls dev-CORS allowlist."""

    jobs_root: Path
    """Path to the dedicated jobs root. The absolute-path and sentinel safety
    checks run at startup in `workspace.validate_jobs_root`; the Settings
    object only carries the configured value."""

    jobs_root_sentinel: str = Field(default=".document-platform-jobs-root")
    """Sentinel filename the jobs root must contain before the janitor acts."""

    max_input_bytes: int = Field(default=_DEFAULT_MAX_INPUT_BYTES, gt=0)
    max_output_bytes: int = Field(default=_DEFAULT_MAX_OUTPUT_BYTES, gt=0)
    job_lifetime_seconds: int = Field(default=_DEFAULT_JOB_LIFETIME_SECONDS, gt=0)
    runner_timeout_seconds: int = Field(default=_DEFAULT_RUNNER_TIMEOUT_SECONDS, gt=0)
    janitor_interval_seconds: int = Field(
        default=_DEFAULT_JANITOR_INTERVAL_SECONDS, gt=0
    )
    max_inflight_jobs: int = Field(default=_DEFAULT_MAX_INFLIGHT_JOBS, gt=0)
    convert_queue_wait_seconds: int = Field(
        default=_DEFAULT_CONVERT_QUEUE_WAIT_SECONDS, gt=0
    )
    """Longest a /convert call waits for the single conversion slot before it
    gets a 503. Conversions run one at a time (governance §9.3)."""

    created_job_idle_seconds: int = Field(
        default=_DEFAULT_CREATED_JOB_IDLE_SECONDS, ge=30
    )
    """A job that has received no upload bytes for this long is expired. It holds
    an in-flight slot while it waits, so an abandoned or hostile `create` should
    not hold it for the full job lifetime. Progress during an upload resets it."""

    job_create_burst: int = Field(default=_DEFAULT_JOB_CREATE_BURST, ge=1)
    job_create_refill_seconds: int = Field(
        default=_DEFAULT_JOB_CREATE_REFILL_SECONDS, ge=1
    )
    """Per client: up to `job_create_burst` jobs may be created at once, then one
    more every `job_create_refill_seconds`."""

    max_active_jobs_per_client: int = Field(
        default=_DEFAULT_MAX_ACTIVE_JOBS_PER_CLIENT, ge=1
    )
    """Per client: jobs that are created, uploading or converting at one time."""

    rate_limit_max_clients: int = Field(default=_DEFAULT_RATE_LIMIT_MAX_CLIENTS, ge=100)
    """Upper bound on remembered clients, so the limiter cannot grow without bound."""

    trusted_proxy_hops: int = Field(default=0, ge=0, le=5)
    """How many reverse proxies sit in front of the processor and append to
    `X-Forwarded-For`. 0 means the header is ignored and the TCP peer is the
    client. Must match the real deployment: too low and a client can spoof its
    address; too high (or 0 behind a proxy) and every client looks like the proxy.
    """

    edge_secret: str | None = Field(default=None, repr=False)
    """Shared secret between the website's edge proxy and this service (M8B,
    ADR-041). When set, every request except `/health/*` must carry it in
    `X-Edge-Secret`, so the service cannot be used around the website, and the
    caller's address is read from `X-Edge-Client-Address`, which only a caller
    holding the secret can set. Unset: no check, and that header is ignored.
    Never logged, never part of the settings' repr."""

    dev_cors_origins: tuple[str, ...] = Field(default=())
    """Only honoured when `environment == "development"`."""

    @field_validator("edge_secret")
    @classmethod
    def _edge_secret_is_long_enough(cls, value: str | None) -> str | None:
        if value is not None and len(value) < _MIN_EDGE_SECRET_LENGTH:
            msg = f"edge_secret must be at least {_MIN_EDGE_SECRET_LENGTH} characters"
            raise ValueError(msg)
        return value

    @model_validator(mode="after")
    def _lifetime_outlasts_a_conversion(self) -> Self:
        """The janitor expires jobs by age in every state, so the lifetime must
        be longer than the longest a job can legitimately be busy."""
        busy = self.runner_timeout_seconds + self.convert_queue_wait_seconds
        if self.job_lifetime_seconds <= busy:
            msg = (
                "job_lifetime_seconds must exceed runner_timeout_seconds + "
                f"convert_queue_wait_seconds ({busy}s)"
            )
            raise ValueError(msg)
        if self.created_job_idle_seconds >= self.job_lifetime_seconds:
            msg = "created_job_idle_seconds must be shorter than job_lifetime_seconds"
            raise ValueError(msg)
        return self

    @field_validator("dev_cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return tuple(part.strip() for part in value.split(",") if part.strip())
        return value


def _get_env_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None or raw == "":
        return default
    return int(raw)


def _get_env_path(name: str, default: Path) -> Path:
    raw = os.environ.get(name)
    return Path(raw) if raw else default


def load_settings() -> Settings:
    """Read the environment once and build a frozen Settings."""
    default_jobs_root = Path("/var/lib/document-platform-processor/jobs")
    return Settings(
        environment=os.environ.get("PROCESSOR_ENV", "production"),
        jobs_root=_get_env_path("PROCESSOR_JOBS_ROOT", default_jobs_root),
        jobs_root_sentinel=os.environ.get(
            "PROCESSOR_JOBS_SENTINEL", ".document-platform-jobs-root"
        ),
        max_input_bytes=_get_env_int(
            "PROCESSOR_MAX_INPUT_BYTES", _DEFAULT_MAX_INPUT_BYTES
        ),
        max_output_bytes=_get_env_int(
            "PROCESSOR_MAX_OUTPUT_BYTES", _DEFAULT_MAX_OUTPUT_BYTES
        ),
        job_lifetime_seconds=_get_env_int(
            "PROCESSOR_JOB_LIFETIME_SECONDS", _DEFAULT_JOB_LIFETIME_SECONDS
        ),
        runner_timeout_seconds=_get_env_int(
            "PROCESSOR_RUNNER_TIMEOUT_SECONDS", _DEFAULT_RUNNER_TIMEOUT_SECONDS
        ),
        janitor_interval_seconds=_get_env_int(
            "PROCESSOR_JANITOR_INTERVAL_SECONDS",
            _DEFAULT_JANITOR_INTERVAL_SECONDS,
        ),
        max_inflight_jobs=_get_env_int(
            "PROCESSOR_MAX_INFLIGHT_JOBS", _DEFAULT_MAX_INFLIGHT_JOBS
        ),
        convert_queue_wait_seconds=_get_env_int(
            "PROCESSOR_CONVERT_QUEUE_WAIT_SECONDS",
            _DEFAULT_CONVERT_QUEUE_WAIT_SECONDS,
        ),
        created_job_idle_seconds=_get_env_int(
            "PROCESSOR_CREATED_JOB_IDLE_SECONDS", _DEFAULT_CREATED_JOB_IDLE_SECONDS
        ),
        job_create_burst=_get_env_int(
            "PROCESSOR_JOB_CREATE_BURST", _DEFAULT_JOB_CREATE_BURST
        ),
        job_create_refill_seconds=_get_env_int(
            "PROCESSOR_JOB_CREATE_REFILL_SECONDS", _DEFAULT_JOB_CREATE_REFILL_SECONDS
        ),
        max_active_jobs_per_client=_get_env_int(
            "PROCESSOR_MAX_ACTIVE_JOBS_PER_CLIENT",
            _DEFAULT_MAX_ACTIVE_JOBS_PER_CLIENT,
        ),
        rate_limit_max_clients=_get_env_int(
            "PROCESSOR_RATE_LIMIT_MAX_CLIENTS", _DEFAULT_RATE_LIMIT_MAX_CLIENTS
        ),
        trusted_proxy_hops=_get_env_int("PROCESSOR_TRUSTED_PROXY_HOPS", 0),
        edge_secret=os.environ.get("PROCESSOR_EDGE_SECRET") or None,
        dev_cors_origins=os.environ.get("PROCESSOR_DEV_CORS_ORIGINS", ""),  # type: ignore[arg-type]
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Cached accessor. Tests clear the cache via `get_settings.cache_clear()`."""
    return load_settings()
