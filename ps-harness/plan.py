"""Verify an app-exported plan and write it as the run plan. Usage: plan.py <plan-in.json> <out> <measured-sha> [<harness-sha>]
The plan is the proofskiff.ci-plan/1 JSON the ProofSkiff app exported and froze for the ticket. plan_digest is sha256 of the canonical JSON
(sorted keys, PHP-style escaped slashes) of the plan without plan_digest, so checkout, ticket_id and any actions pins are inside it.
Refused unless the digest matches, checkout.sha is the measured product checkout, and a harness pin (if the plan has one) is the running harness."""
import hashlib, json, sys
def canon(v):
    return json.dumps(v, sort_keys=True, separators=(",", ":"), ensure_ascii=True).replace("/", "\\/")
src, out, sha = sys.argv[1:4]
harness = sys.argv[4] if len(sys.argv) > 4 else None
p = json.load(open(src))
if p.get("schema") != "proofskiff.ci-plan/1":
    sys.exit("not a proofskiff.ci-plan/1 plan")
body = {k: v for k, v in p.items() if k != "plan_digest"}
d = hashlib.sha256(canon(body).encode()).hexdigest()
if p.get("plan_digest") != d:
    sys.exit("plan digest mismatch: file says %s, content hashes to %s" % (p.get("plan_digest"), d))
if (p.get("checkout") or {}).get("sha") != sha:
    sys.exit("plan checkout.sha %s is not the measured checkout %s" % ((p.get("checkout") or {}).get("sha"), sha))
pin = p.get("actions_harness_sha")
if pin and harness and pin != harness:
    sys.exit("plan pins harness %s but this is %s" % (pin, harness))
json.dump(p, open(out, "w"), indent=2)
print("plan digest", d, "checkout", sha)
