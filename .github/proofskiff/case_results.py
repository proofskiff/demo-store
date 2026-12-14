"""Per-case results from a Playwright JSON report (job 2685).

A test carries its approved case ID as an annotation: test.info().annotations.push({type: 'ps-case', description: 'T1'}).
`case_results(results, plan_case_ids)` returns one entry per approved plan case, in plan order:
  {"case_id": "T1", "outcome": "pass" | "fail" | "skipped" | "unverified", "tests": <number of tests annotated with it>}
Rules (fail closed):
  - an annotation naming an ID that is not in the plan's case_ids is refused (ResultError), so no verdict for an unknown ID exists;
  - a malformed annotation (empty or non-string ID) is refused;
  - an approved ID no test is annotated with is "unverified", never "pass": absent IDs cannot produce a case verdict;
  - a case passes only if every annotated test passed; any failure/timeout/interruption fails it; all-skipped is "skipped"; flaky counts as fail.
A report with no ps-case annotations at all is a legacy aggregate report: `case_results` returns None and callers keep the aggregate-only shape.
"""
import json
from pathlib import Path

TYPE = "ps-case"
STATUS = {"expected": "pass", "unexpected": "fail", "flaky": "fail", "skipped": "skipped"}


class CaseError(Exception):
    pass


def load(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise CaseError("results file is unreadable or invalid JSON") from exc


def _tests(node):
    for spec in node.get("specs", []) or []:
        for t in spec.get("tests", []) or []:
            yield t
    for child in node.get("suites", []) or []:
        yield from _tests(child)


def case_results(results, plan_case_ids):
    if not isinstance(results, dict):
        raise CaseError("results report is not an object")
    plan = [c for c in plan_case_ids] if isinstance(plan_case_ids, list) else []
    if not plan or not all(isinstance(c, str) and c for c in plan):
        raise CaseError("plan case_ids must be a non-empty list of strings")
    seen = {}
    annotated = False
    for t in _tests(results):
        status = STATUS.get(t.get("status"), "fail")  # an unrecognised status never counts as a pass
        for a in t.get("annotations", []) or []:
            if not isinstance(a, dict) or a.get("type") != TYPE:
                continue
            annotated = True
            cid = a.get("description")
            if not isinstance(cid, str) or not cid.strip():
                raise CaseError("ps-case annotation has no case ID")
            if cid not in plan:
                raise CaseError("test names a case ID that is not in the approved plan")
            seen.setdefault(cid, []).append(status)
    if not annotated:
        return None
    out = []
    for cid in plan:
        st = seen.get(cid)
        if not st:
            outcome = "unverified"
        elif "fail" in st:
            outcome = "fail"
        elif "pass" in st:
            outcome = "pass"
        else:
            outcome = "skipped"
        out.append({"case_id": cid, "outcome": outcome, "tests": len(st or [])})
    return out


def read_manifest_cases(manifest):
    """Reader side: ('cases', list) for a manifest that carries case_results, ('aggregate', None) for a legacy one.
    A present but malformed case_results is refused rather than silently treated as legacy."""
    if not isinstance(manifest, dict) or "case_results" not in manifest:
        return "aggregate", None
    cr = manifest["case_results"]
    ok = isinstance(cr, list) and all(isinstance(e, dict) and isinstance(e.get("case_id"), str)
                                      and e.get("outcome") in ("pass", "fail", "skipped", "unverified") for e in cr)
    if not ok:
        raise CaseError("manifest case_results is malformed")
    return "cases", cr
