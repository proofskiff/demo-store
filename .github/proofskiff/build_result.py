"""Build the JSON body the buyer's CI posts to ProofSkiff's /result endpoint.

The body carries the plan_digest of the exported plan the run actually used, read from the
plan file the same job fetched. ProofSkiff refuses a result without it (PLAN_DIGEST_MISSING)
or with a stale one (PLAN_NOT_CURRENT), so this helper fails closed instead of posting.
"""
import json
import os
import sys
from pathlib import Path


class ResultError(Exception):
    pass


def unique_object(pairs):
    out = {}
    for k, v in pairs:
        if k in out:
            raise ResultError("plan JSON contains a duplicate field")
        out[k] = v
    return out


def load_plan(path):
    try:
        plan = json.loads(Path(path).read_text(encoding="utf-8"), object_pairs_hook=unique_object)
    except (OSError, ValueError) as exc:
        raise ResultError("plan is unreadable or contains invalid JSON") from exc
    if not isinstance(plan, dict) or plan.get("schema") != "proofskiff.ci-plan/1":
        raise ResultError("plan is not a proofskiff.ci-plan/1 export")
    digest = plan.get("plan_digest")
    if not isinstance(digest, str) or not digest:
        raise ResultError("plan has no plan_digest; export a fresh plan from the ticket")
    case_ids = plan.get("case_ids")
    if not isinstance(case_ids, list) or not case_ids:
        raise ResultError("plan has no case_ids")
    return plan


def build(plan_path, env):
    plan = load_plan(plan_path)

    def num(name):
        try:
            return int(env[name])
        except (KeyError, ValueError) as exc:
            raise ResultError(f"{name} must be an integer") from exc

    run = num("GITHUB_RUN_ID")
    outcome = env.get("SUITE_OUTCOME", "")
    # A pull-request run that checked out the PR head is a head checkout even though a base exists; only the
    # merge commit (checkout differs from the PR head) is reported as a merge on that base.
    merge = bool(env.get("BASE_SHA")) and env.get("CHECKOUT_SHA", "") != env.get("HEAD_SHA", "")
    base = env.get("BASE_SHA") if merge else None
    return {
        "run_id": run, "attempt": num("GITHUB_RUN_ATTEMPT"), "job_id": run, "check_id": run, "workflow_id": run,
        "head_sha": env.get("HEAD_SHA", ""), "checkout_sha": env.get("CHECKOUT_SHA", ""),
        "built_sha": env.get("BUILT_SHA", ""), "checkout_kind": "merge" if merge else "head", "base_sha": base,
        "verdict": "pass" if outcome == "success" else "fail",
        "failure_kind": "test" if outcome == "failure" else None,
        "case_ids": plan["case_ids"], "plan_digest": plan["plan_digest"],
    }


def main():
    try:
        body = build(os.environ["PS_PLAN_PATH"], os.environ)
    except (ResultError, KeyError) as exc:
        print(f"buyer CI result: {exc}", file=sys.stderr)
        return 1
    Path(os.environ["PS_RESULT_PATH"]).write_text(json.dumps(body), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
