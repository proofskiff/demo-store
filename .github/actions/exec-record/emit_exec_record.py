"""Write exec-record.json (kind ci_checkout) from GitHub's own runner context.

Usage: python3 emit_exec_record.py emit --out exec-record.json [--repo-dir .]
       python3 emit_exec_record.py stamp --report path/to/report.json

Reads only GITHUB_* variables set by the runner and `git rev-parse HEAD` of the checkout.
Nothing is taken from workflow inputs. Standard library only; no network calls.
"""
import argparse, json, os, re, subprocess, sys
from pathlib import Path

SHA_RE = re.compile(r"[0-9a-f]{40}")
REQUIRED = ("GITHUB_SHA", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "GITHUB_REPOSITORY", "GITHUB_WORKFLOW_REF")
MERGE_EVENTS = ("pull_request", "pull_request_target", "merge_group")


class Fail(Exception):
    pass


def git(repo, *args):
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise Fail(f"git {' '.join(args)} failed: {r.stderr.strip()[:200]}")
    return r.stdout.strip()


def build_record(env, repo):
    miss = [k for k in REQUIRED if not env.get(k)]
    if miss:
        raise Fail("missing GitHub context: " + ", ".join(miss))
    if env.get("GITHUB_ACTIONS") != "true":
        raise Fail("GITHUB_ACTIONS is not 'true'; refusing to write a record outside GitHub Actions")
    gsha = env["GITHUB_SHA"].lower()
    head = git(repo, "rev-parse", "HEAD").lower()
    for n, v in (("GITHUB_SHA", gsha), ("checked-out HEAD", head)):
        if not SHA_RE.fullmatch(v):
            raise Fail(f"{n} is not a full 40-hex SHA: {v!r}")
    for k in ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"):
        if not env[k].isdigit():
            raise Fail(f"{k} is not numeric: {env[k]!r}")
    event = env.get("GITHUB_EVENT_NAME", "")
    rec = {
        "kind": "ci_checkout", "source": "github-actions", "synthetic": False,
        "run_id": env["GITHUB_RUN_ID"], "run_attempt": env["GITHUB_RUN_ATTEMPT"],
        "repository": env["GITHUB_REPOSITORY"], "workflow_ref": env["GITHUB_WORKFLOW_REF"],
        "event_name": event, "github_sha": gsha, "checkout_sha": head,
        "ref": env.get("GITHUB_REF", ""), "server_url": env.get("GITHUB_SERVER_URL", ""),
    }
    if event in MERGE_EVENTS:
        # Merge build: GITHUB_SHA is the synthetic merge commit. HEAD may be that commit or,
        # if the workflow checked out the PR head, one of its parents. Anything else is a failure.
        if head != gsha:
            parents = git(repo, "rev-list", "--parents", "-n", "1", gsha).split()[1:]
            if head not in parents:
                raise Fail(f"checked-out HEAD {head} is neither GITHUB_SHA {gsha} nor a parent of it")
            rec["merge_parents"] = parents
        rec["merge_build"] = True
    else:
        if head != gsha:
            raise Fail(f"checked-out HEAD {head} differs from GITHUB_SHA {gsha} on a non-merge build")
        rec["merge_build"] = False
    return rec


def stamp_report(path, env):
    for k in ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"):
        if not env.get(k, "").isdigit():
            raise Fail(f"{k} missing or not numeric")
    p = Path(path)
    try:
        d = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise Fail(f"report.json unreadable: {e}")
    if not isinstance(d, dict):
        raise Fail("report.json is not an object")
    cfg = d.setdefault("config", {})
    meta = cfg.get("metadata")
    if not isinstance(meta, dict):
        meta = cfg["metadata"] = {}
    for k, ek in (("run_id", "GITHUB_RUN_ID"), ("run_attempt", "GITHUB_RUN_ATTEMPT")):
        if k in meta and str(meta[k]) != env[ek]:
            raise Fail(f"report.json already carries a different {k}: {meta[k]!r}")
        meta[k] = env[ek]
    p.write_text(json.dumps(d, indent=2) + "\n", encoding="utf-8", newline="\n")


def main(argv):
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("emit"); e.add_argument("--out", required=True); e.add_argument("--repo-dir", default=".")
    s = sub.add_parser("stamp"); s.add_argument("--report", required=True)
    a = ap.parse_args(argv[1:])
    try:
        if a.cmd == "emit":
            rec = build_record(os.environ, a.repo_dir)
            Path(a.out).write_text(json.dumps(rec, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
            print(f"wrote {a.out}: checkout_sha={rec['checkout_sha']} run={rec['run_id']}/{rec['run_attempt']}")
        else:
            stamp_report(a.report, os.environ)
            print(f"stamped run_id/run_attempt into {a.report}")
    except Fail as ex:
        print("emit-exec-record: FAIL: " + str(ex), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
