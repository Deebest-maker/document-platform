"""Modal deployment of the Word to PDF processor (ADR-042).

This file is deployment tooling, not part of the processor. It builds the
processor's own Dockerfile (the same image CI builds and tests) and runs it
as one Modal web server. The processor code is unchanged.

Deploy from the repository root, on a computer where `modal setup` has been
run (runbook: docs/runbooks/processor-host-modal.md):

    modal deploy deploy/modal-host/processor_app.py

Settings that matter, and why:

* `max_containers=1`: jobs live in the processor's memory, so exactly one
  process must own them (governance 9.3, ADR-033). It is also the ceiling on
  spend.
* `min_containers` left at 0 and `scaledown_window=120`: nothing runs, and
  nothing is billed, when nobody is converting a file. The container stays up
  for two minutes after the last request so a person finishing a conversion
  does not lose their job to a scale-down.
* `cpu=0.5, memory=2048`: Modal counts CPU in physical cores (one core is two
  vCPU), so 0.5 is the 1 vCPU chosen in ADR-041 decision 6. Memory is 2 GiB, as
  there. Modal bills the larger of what is requested and what is used; measure
  the real peak and adjust.
* `timeout=3600`: Modal's default is 300 s. It is not documented whether that
  ends a web server container that is still serving, and a restart loses every
  job in memory, so it is set well above the 10-minute job lifetime. A request
  itself is capped by Modal at 150 s; a conversion plus queue wait is at most
  140 s (ADR-042).
* `modal.web_server`, not `app.server`: a Server answers `503` when no
  container is running instead of waiting for one to start, which would fail
  the first conversion after every quiet period.
* No `region`: choosing one costs extra on Modal. The processing location is
  named in the privacy policy (M8D).
* `PROCESSOR_EDGE_SECRET` comes from a Modal Secret, never from this file.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

import modal

APP_NAME = "pdfclasp-processor"
SECRET_NAME = "pdfclasp-processor"
PORT = 8000
PROCESSOR_UID = 10001  # the Dockerfile's `processor` user and group

if modal.is_local():
    # Only the computer running `modal deploy` needs the repository layout.
    _PROCESSOR_DIR = Path(__file__).resolve().parents[2] / "services" / "processor"
    image = modal.Image.from_dockerfile(
        _PROCESSOR_DIR / "Dockerfile", context_dir=_PROCESSOR_DIR
    )
else:
    # Inside the container the image is already built; this value is not used.
    image = modal.Image.debian_slim()

app = modal.App(APP_NAME)


@app.function(
    image=image,
    secrets=[
        modal.Secret.from_name(SECRET_NAME, required_keys=["PROCESSOR_EDGE_SECRET"])
    ],
    cpu=0.5,
    memory=2048,
    max_containers=1,
    scaledown_window=120,
    timeout=3600,
)
@modal.concurrent(max_inputs=20)
@modal.web_server(PORT, startup_timeout=90)
def web() -> None:
    """Start the processor with the Dockerfile's command and its user.

    Modal ignores the image's USER instruction and starts this function as root,
    so the drop to the image's own user happens here. If it cannot be done,
    Popen raises and nothing is served.
    """
    # Only what the processor needs. Modal's own variables stay with root.
    env = {
        "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        "HOME": "/nonexistent",
        "LANG": "C.UTF-8",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONUNBUFFERED": "1",
        "PROCESSOR_ENV": "production",
        "PROCESSOR_MAX_INFLIGHT_JOBS": "8",
        "PROCESSOR_EDGE_SECRET": os.environ["PROCESSOR_EDGE_SECRET"],
    }
    process = subprocess.Popen(  # noqa: S603 - fixed argument list, no user input
        [
            "/app/.venv/bin/uvicorn",
            "app.main:app",
            "--host",
            "0.0.0.0",  # noqa: S104 - Modal's proxy is the only way in
            "--port",
            str(PORT),
            "--no-access-log",
            "--no-server-header",
        ],
        cwd="/app",
        env=env,
        user=PROCESSOR_UID,
        group=PROCESSOR_UID,
        extra_groups=[],
    )
    # Real, effective, saved and filesystem ids, for the deployment check.
    status = Path(f"/proc/{process.pid}/status").read_text()
    ids = [
        " ".join(line.split())
        for line in status.splitlines()
        if line.startswith(("Uid:", "Gid:", "Groups:", "CapEff:"))
    ]
    print("processor started;", "; ".join(ids), flush=True)
