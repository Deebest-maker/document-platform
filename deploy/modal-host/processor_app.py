"""Modal deployment of the Word to PDF processor (ADR-042).

This file is deployment tooling, not part of the processor. It builds the
processor's own Dockerfile (the same image CI builds and tests) and runs it
as one Modal Server. The processor code is unchanged.

Deploy from the repository root, on a computer where `modal setup` has been
run (runbook: docs/runbooks/processor-host-modal.md):

    modal deploy --strategy recreate deploy/modal-host/processor_app.py

`recreate`, because `max_containers=1` leaves no room for a second container to
take over during a rolling update.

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
* `app.server`, not `modal.web_server`: Modal keeps the inputs and outputs of
  Functions, web functions included, for up to 7 days; it does not store what
  passes through a Server. The site promises that a file is deleted once it is
  converted, so only a Server will do (ADR-042 decision 3). A Server answers
  `503` until a container is up; the site's Worker waits for it
  (apps/web/edge/processor-proxy.ts).
* `unauthenticated=True`: the edge secret is the gate (ADR-041 decision 3).
* `exit_grace_period=150`: a conversion in progress may finish (120 s plus a
  20 s queue) before a container is stopped.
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


@app.server(
    image=image,
    secrets=[
        modal.Secret.from_name(SECRET_NAME, required_keys=["PROCESSOR_EDGE_SECRET"])
    ],
    cpu=0.5,
    memory=2048,
    max_containers=1,
    scaledown_window=120,
    startup_timeout=90,
    exit_grace_period=150,
    port=PORT,
    unauthenticated=True,
)
class Processor:
    @modal.enter()
    def start(self) -> None:
        """Start the processor with the Dockerfile's command and its user.

        Modal ignores the image's USER instruction and starts this method as
        root, so the drop to the image's own user happens here. If it cannot be
        done, Popen raises and nothing is served.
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
        self.process = subprocess.Popen(  # noqa: S603 - fixed argument list, no user input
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
        status = Path(f"/proc/{self.process.pid}/status").read_text()
        ids = [
            " ".join(line.split())
            for line in status.splitlines()
            if line.startswith(("Uid:", "Gid:", "Groups:", "CapEff:"))
        ]
        print("processor started;", "; ".join(ids), flush=True)

    @modal.exit()
    def stop(self) -> None:
        self.process.terminate()
        self.process.wait(timeout=20)
