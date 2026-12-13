"""Pack the run's evidence into a deterministic sealed handoff archive plus its .sha256 sidecar (job 1877).

Writes $PS_SEALED_SRC/handoff-<sha7>-r<run>a<attempt>.tar.gz and <same>.sha256 (`<64-hex>  <name>\n`, the sha256sum format that
stage_sealed.py and ProofSkiff's ps_ev_zip_sealed / ps_ev_seal_check read). Inputs (environment):
  PS_PLAN_PATH       the exported plan (proofskiff.ci-plan/1); its plan_digest and checkout.sha (the PR head the plan names) go in the manifest
  PS_EVIDENCE_DIR    evidence directory to pack (default: evidence)
  PS_SEALED_SRC      output directory (default: ps-handoff)
  PS_RESULTS_PATH    optional Playwright JSON; tests tagged with ps-case annotations add case_results to the manifest (job 2685)
  GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT   integers
Deterministic: entries sorted, mtime 0, uid/gid 0, empty names, mode 0644/0755 fixed, gzip header mtime 0. Same inputs -> same bytes.
Regular files only; symlinks and anything resolving outside the evidence directory fail. Run with: python3 -I make_seal.py
"""
import gzip
import hashlib
import io
import json
import os
import re
import sys
import tarfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python -I drops the script directory from sys.path
import case_results as cr

MAX_BYTES = 20 * 1024 * 1024  # PS_EVIDENCE_MAX_BYTES in the reader
MANIFEST = "ps-seal-manifest.json"
SHA = re.compile(r"^[0-9a-f]{40}$")


class SealError(Exception):
    pass


def load_plan(path):
    try:
        plan = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise SealError("plan is unreadable or invalid JSON") from exc
    ck = plan.get("checkout") if isinstance(plan, dict) else None
    sha = ck.get("sha") if isinstance(ck, dict) else None
    digest = plan.get("plan_digest") if isinstance(plan, dict) else None
    if plan.get("schema") != "proofskiff.ci-plan/1" or not isinstance(sha, str) or not SHA.match(sha.lower()) or not isinstance(digest, str) or not digest:
        raise SealError("plan needs schema proofskiff.ci-plan/1, a 40-hex checkout.sha and a plan_digest")
    return sha.lower(), digest, plan.get("case_ids")


def collect(evdir):
    root = Path(evdir)
    if not root.is_dir():
        raise SealError("evidence directory is missing")
    files = []
    for p in sorted(root.rglob("*"), key=lambda q: q.relative_to(root).as_posix()):
        if p.is_symlink():
            raise SealError(f"symlink in evidence: {p.relative_to(root).as_posix()[:80]}")
        if p.is_file():
            files.append((p.relative_to(root).as_posix(), p))
    if not files:
        raise SealError("evidence directory is empty")
    return files


def build(evdir, sha, digest, run, attempt, cases=None):
    files = collect(evdir)
    entries = [(n, p.read_bytes()) for n, p in files]
    manifest = {
        "attempt": attempt,
        "files": [{"path": n, "sha256": hashlib.sha256(b).hexdigest(), "size": len(b)} for n, b in entries],
        "kind": "proofskiff.sealed-evidence/1",
        "plan_digest": digest,
        "run_id": run,
        "tested_sha": sha,
    }
    if cases is not None:  # absent for legacy/aggregate-only seals, so their bytes are unchanged
        manifest["case_results"] = cases
    mbytes = (json.dumps(manifest, sort_keys=True, indent=2) + "\n").encode()
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w", format=tarfile.PAX_FORMAT) as tar:
        for name, data in [(MANIFEST, mbytes)] + [("evidence/" + n, b) for n, b in entries]:
            ti = tarfile.TarInfo(name)
            ti.size, ti.mtime, ti.uid, ti.gid, ti.uname, ti.gname, ti.mode = len(data), 0, 0, 0, "", "", 0o644
            tar.addfile(ti, io.BytesIO(data))
    out = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=out, mtime=0, compresslevel=9) as gz:
        gz.write(raw.getvalue())
    return out.getvalue()


def main(env=os.environ):
    try:
        sha, digest, plan_cases = load_plan(env.get("PS_PLAN_PATH", ""))
        try:
            run, attempt = int(env["GITHUB_RUN_ID"]), int(env["GITHUB_RUN_ATTEMPT"])
        except (KeyError, ValueError) as exc:
            raise SealError("GITHUB_RUN_ID and GITHUB_RUN_ATTEMPT must be integers") from exc
        cases = None
        if env.get("PS_RESULTS_PATH"):
            try:
                cases = cr.case_results(cr.load(env["PS_RESULTS_PATH"]), plan_cases)
            except cr.CaseError as exc:
                raise SealError(str(exc)) from exc
        data = build(env.get("PS_EVIDENCE_DIR", "evidence"), sha, digest, run, attempt, cases)
        if len(data) > MAX_BYTES:
            raise SealError("sealed archive exceeds the 20 MiB reader limit")
    except SealError as exc:
        print(f"::error::ProofSkiff seal: {exc}")
        return 1
    name = f"handoff-{sha[:7]}-r{run}a{attempt}.tar.gz"
    out = Path(env.get("PS_SEALED_SRC", "ps-handoff"))
    out.mkdir(parents=True, exist_ok=True)
    (out / name).write_bytes(data)
    (out / (name + ".sha256")).write_bytes(f"{hashlib.sha256(data).hexdigest()}  {name}\n".encode())
    print(f"::notice::sealed {name} ({len(data)} bytes) for {sha[:7]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
