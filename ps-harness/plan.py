"""Verify the frozen plan digest and write the run-time plan with the measured checkout SHA. Usage: plan.py <frozen> <out> <sha>"""
import hashlib, json, sys
frozen, out, sha = sys.argv[1:4]
p = json.load(open(frozen))
body = {k: v for k, v in p.items() if k not in ("plan_digest", "checkout")}
d = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
if sys.argv[1:] and "--print" in sys.argv:
    print(d); sys.exit(0)
if p["plan_digest"] != d:
    sys.exit("frozen plan digest mismatch: file says %s, content hashes to %s" % (p["plan_digest"], d))
p["checkout"] = {"sha": sha, "repo": "proofskiff/demo-store"}
json.dump(p, open(out, "w"), indent=2)
print("plan digest", d, "checkout", sha)
