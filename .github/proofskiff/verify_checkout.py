import json
import os
from pathlib import Path
import re
import subprocess
import sys


class VerificationError(Exception):
    pass


def sha(value, field):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9a-fA-F]{40}", value):
        raise VerificationError(f"{field} must be a full 40-hex SHA")
    return value.lower()


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise VerificationError("plan JSON contains a duplicate field")
        result[key] = value
    return result


def read_plan(path):
    """Read the expected checkout fields from the exported plan."""
    try:
        if not path.is_file():
            raise VerificationError("plan path must point to a regular file")
        plan = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_object)
    except (OSError, ValueError) as exc:
        raise VerificationError("plan is unreadable or contains invalid JSON") from exc

    if not isinstance(plan, dict) or plan.get("schema") != "proofskiff.ci-plan/1":
        raise VerificationError("plan is not a proofskiff.ci-plan/1 export")
    ck = plan.get("checkout")
    if not isinstance(ck, dict) or any(f not in ck for f in ("sha", "kind", "base_sha")):
        raise VerificationError("plan is missing required checkout fields")

    kind = ck["kind"]
    if kind not in ("head", "merge"):
        raise VerificationError("plan checkout kind must be head or merge")

    base = ck["base_sha"]
    if base is not None:
        base = sha(base, "plan base_sha")
    if kind == "merge" and base is None:
        raise VerificationError("a merge plan requires a base_sha")

    return {
        "checkout_sha": sha(ck["sha"], "plan checkout sha"),
        "checkout_kind": kind,
        "base_sha": base,
    }


def git(repo_dir, *args):
    try:
        result = subprocess.run(
            ["git", "--no-replace-objects", "-C", str(repo_dir), *args],
            capture_output=True,
            check=True,
            encoding="utf-8",
            errors="replace",
        )
    except (OSError, subprocess.CalledProcessError) as exc:
        raise VerificationError(f"could not inspect checkout with git {args[0]}") from exc
    return result.stdout.strip()


def pr_revisions(event_path):
    try:
        event = json.loads(Path(event_path).read_text(encoding="utf-8"))
        pr = event["pull_request"]
        return sha(pr["base"]["sha"], "PR base SHA"), sha(pr["head"]["sha"], "PR head SHA")
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise VerificationError("GitHub PR context is missing or malformed") from exc


def observed_checkout(repo_dir, env):
    if env.get("GITHUB_ACTIONS") != "true":
        raise VerificationError("GitHub Actions runner context is required")

    checkout = sha(git(repo_dir, "rev-parse", "--verify", "HEAD^{commit}"), "checkout HEAD")
    workflow_sha = sha(env.get("GITHUB_SHA"), "GITHUB_SHA")
    event = env.get("GITHUB_EVENT_NAME")

    if event == "workflow_dispatch":
        if checkout != workflow_sha:
            raise VerificationError("dispatch checkout HEAD differs from GITHUB_SHA")
        return {"checkout_sha": checkout, "checkout_kind": "head", "base_sha": None}

    if event != "pull_request":
        raise VerificationError("this GitHub event cannot verify a planned checkout")

    base, head = pr_revisions(env.get("GITHUB_EVENT_PATH", ""))
    # Read the actual commit headers so this also works with a shallow checkout.
    headers = git(repo_dir, "cat-file", "commit", workflow_sha).split("\n\n", 1)[0]
    parents = [line.removeprefix("parent ") for line in headers.splitlines()
               if line.startswith("parent ")]
    if parents != [base, head]:
        raise VerificationError("GitHub merge commit parents do not match the PR base and head")

    if checkout == workflow_sha:
        kind = "merge"
    elif checkout == head:
        kind = "head"
    else:
        raise VerificationError("checkout HEAD is neither the GitHub merge commit nor the PR head")

    return {"checkout_sha": checkout, "checkout_kind": kind, "base_sha": base}


def verify(plan_path, repo_dir, env):
    expected = read_plan(plan_path)
    observed = observed_checkout(repo_dir, env)
    for field in expected:
        # ps_qp_export() records base_sha only for a merge checkout; a head plan does not constrain the base.
        if field == "base_sha" and expected["checkout_kind"] == "head":
            continue
        if expected[field] != observed[field]:
            raise VerificationError(
                f"{field} mismatch: planned {expected[field]}, observed {observed[field]}"
            )


def main():
    try:
        verify(Path(os.environ["PS_PLAN_PATH"]), os.environ["PS_REPO_DIR"], os.environ)
    except VerificationError as exc:
        print(f"buyer CI plan: {exc}", file=sys.stderr)
        return 2

    print("Buyer CI plan matches the checkout SHA, kind and base.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
