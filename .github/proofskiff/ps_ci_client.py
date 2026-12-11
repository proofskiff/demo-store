"""Talk to the ProofSkiff ticket endpoints from the buyer's CI, and fail loudly when ProofSkiff did not record the run.

Commands (all configuration comes from the environment, nothing from argv):
  plan    GET  $PS_CI_URL/plan   -> $PS_PLAN_PATH          (needs PS_CI_URL, PS_CI_TOKEN, PS_PLAN_PATH)
  verify  run verify_checkout.py next to this file against the fetched plan and the checked-out tree
  result  POST $PS_RESULT_PATH to $PS_CI_URL/result        (a 200 with action "record" is the only success)

Every failure exits non-zero and writes one short, sanitized reason to the job summary ($GITHUB_STEP_SUMMARY)
and a ::error:: annotation. The token and raw response bodies are never printed; only a ProofSkiff "reason"
string (length limited, control characters removed) is shown. A green step therefore means ProofSkiff recorded it.
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

LOOPBACK = ("127.0.0.1", "localhost", "::1")
TIMEOUT = 30
ATTEMPTS = 3


class Failure(Exception):
    """kind: rejected (ProofSkiff said no), transport (could not reach it), config, verify."""

    def __init__(self, kind, message):
        super().__init__(message)
        self.kind = kind


def safe_text(value, limit=240, secrets=()):
    text = value if isinstance(value, str) else ""
    for secret in secrets:
        if secret and len(secret) >= 4:
            text = text.replace(secret, "[redacted]")
    text = re.sub(r"[^\x20-\x7e]", " ", text)           # no control or non-ASCII characters (no newlines, no ESC)
    text = re.sub(r"[`<>|*\[\]]", "", text)              # nothing that renders as markup or HTML in the summary
    text = re.sub(r"\s+", " ", text).strip()
    text = text.replace("::", ": ")                       # never starts a workflow command
    return text[:limit]


def emit(title, detail, failed, secrets=()):
    line = f"{title} {safe_text(detail, secrets=secrets)}".strip()
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    block = f"### ProofSkiff {'did not record this run' if failed else 'recorded this run'}\n\n{line}\n"
    if summary:
        with open(summary, "a", encoding="utf-8") as fh:
            fh.write("\n" + block + "\n")
    if failed:
        print("::error title=ProofSkiff did not record this run::" + line.replace("%", "%25"))
    else:
        print(line)


def base_url():
    url = os.environ.get("PS_CI_URL", "").strip().rstrip("/")
    parts = urllib.parse.urlsplit(url)
    if not parts.netloc or parts.username or parts.password or parts.query or parts.fragment:
        raise Failure("config", "PS_CI_URL is not a plain ProofSkiff ticket URL.")
    if parts.scheme != "https" and not (parts.scheme == "http" and parts.hostname in LOOPBACK):
        raise Failure("config", "PS_CI_URL must use https.")
    return url


def token():
    value = os.environ.get("PS_CI_TOKEN", "").strip()
    if not value:
        raise Failure("config", "PS_CI_TOKEN is empty. Pull requests from forks do not receive repository secrets; "
                                "otherwise add the ticket token as the PS_CI_TOKEN secret.")
    return value


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None  # never forward the bearer token to another location


def call(method, url, tok, body=None):
    """One request, retried on transport errors, 5xx and 409 (ticket busy). Returns (status, parsed_json_or_None)."""
    opener = urllib.request.build_opener(NoRedirect)
    delay = float(os.environ.get("PS_CI_RETRY_DELAY", "2"))
    last = "no response"
    for attempt in range(1, ATTEMPTS + 1):
        req = urllib.request.Request(url, data=body, method=method)
        req.add_header("Authorization", "Bearer " + tok)
        req.add_header("Accept", "application/json")
        if body is not None:
            req.add_header("Content-Type", "application/json")
        status, data = None, b""
        try:
            with opener.open(req, timeout=TIMEOUT) as resp:
                status, data = resp.status, resp.read(1_000_000)
        except urllib.error.HTTPError as exc:
            status = exc.code
            try:
                data = exc.read(1_000_000)
            except OSError:
                data = b""
        except (urllib.error.URLError, OSError, ValueError) as exc:
            last = "network error (" + type(exc).__name__ + ")"
        if status is not None:
            try:
                parsed = json.loads(data.decode("utf-8", "replace"))
            except ValueError:
                parsed = None
            if status < 500 and not (status == 409 and attempt < ATTEMPTS):
                return status, parsed
            last = f"HTTP {status}"
        if attempt < ATTEMPTS:
            time.sleep(delay * attempt)
    raise Failure("transport", f"Could not reach ProofSkiff after {ATTEMPTS} attempts ({last}). Nothing was recorded.")


def reason_of(parsed, status):
    if isinstance(parsed, dict) and isinstance(parsed.get("reason"), str) and parsed["reason"].strip():
        return parsed["reason"]
    if status in (401, 403):
        return "The ticket token was not accepted. Create a new token on the ticket page and update PS_CI_TOKEN."
    if status == 404:
        return "That ticket was not found. Check PS_CI_URL."
    return f"ProofSkiff answered HTTP {status}."


def cmd_plan():
    url, tok = base_url(), token()
    path = Path(os.environ["PS_PLAN_PATH"])
    status, parsed = call("GET", url + "/plan", tok)
    if status != 200 or not isinstance(parsed, dict):
        raise Failure("rejected", "Could not fetch the plan: " + reason_of(parsed, status))
    path.write_text(json.dumps(parsed), encoding="utf-8")
    print("Fetched the ProofSkiff plan.")


def cmd_verify():
    here = Path(__file__).resolve().parent
    proc = subprocess.run([sys.executable, "-I", str(here / "verify_checkout.py")], capture_output=True, text=True,
                          encoding="utf-8", errors="replace", env=os.environ.copy())
    if proc.returncode != 0:
        msg = proc.stderr.strip().splitlines()[-1] if proc.stderr.strip() else "checkout verification failed"
        raise Failure("verify", "The checkout does not match the ProofSkiff plan, so no result will be sent. " + msg)
    print(proc.stdout.strip())


def cmd_result():
    url, tok = base_url(), token()
    body = Path(os.environ["PS_RESULT_PATH"]).read_bytes()
    sent = json.loads(body)
    status, parsed = call("POST", url + "/result", tok, body)
    if status == 200 and isinstance(parsed, dict) and parsed.get("action") == "record":
        digest = str(sent.get("plan_digest", ""))[:12]
        emit("Result recorded on the ticket:",
             f"run {sent.get('run_id')} attempt {sent.get('attempt')}, {len(sent.get('case_ids', []))} cases, "
             f"checkout {str(sent.get('checkout_sha', ''))[:12]}, plan {digest}.", False)
        return
    raise Failure("rejected", "ProofSkiff refused the result: " + reason_of(parsed, status) + " Nothing was recorded for this run.")


def main(argv):
    cmds = {"plan": cmd_plan, "verify": cmd_verify, "result": cmd_result}
    if len(argv) != 2 or argv[1] not in cmds:
        print("usage: ps_ci_client.py plan|verify|result", file=sys.stderr)
        return 64
    try:
        cmds[argv[1]]()
    except Failure as exc:
        emit("", str(exc), True, secrets=(os.environ.get("PS_CI_TOKEN", ""),))
        return {"rejected": 1, "transport": 3, "config": 4, "verify": 2}[exc.kind]
    except (KeyError, OSError, ValueError) as exc:
        emit("", "Internal check failed (" + type(exc).__name__ + "). Nothing was recorded.", True)
        return 5
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
