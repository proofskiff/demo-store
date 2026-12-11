# AI-authored spec for the no-CI checkout example

The exact spec a model wrote (claude-sonnet-5-5, one call, zero repairs, $0.0161) from only `server.js`, `playwright.config.js` and the criterion in `NO-CI-EXAMPLE.md`. It is published unedited. The original `tests/double-submit.spec.js` and the seeded-bug branch are unchanged.

- Spec: `ai-authored/checkout-double-submit.generated.spec.js`
- SHA-256 (as published, LF line endings): `e7a3496237b994f3280e77fe1edc8be1711548ad0db2550e6b9dd98bfd35feb5`. The original file in the ProofSkiff job folder has CRLF endings (SHA-256 `bb22bbe4277af60b8048e5ae59d425735f6818f3d6743f30c8d66dd87cec9b07`); the content is otherwise identical.
- Config: `playwright.ai.config.js` (same as `playwright.config.js` except `testDir`)

## Run it against a pinned app revision
Needs git, tar and Docker. From a fresh clone of this branch:

```
./run-ai-spec.sh 66b0fbd3d13bdbd8265cbe3a412b2424f2e0557b   # baseline
./run-ai-spec.sh b6cfd89b8eae0cc6845f2fe0b2ad94f2cb93d9a8   # seeded bug (no-ci-example-bug)
```

The script exports that app revision, adds only the spec and config, drops the original `tests/` so only the AI spec runs, and runs it in the same Playwright container as the original. Exit 0 = pass (Ship), non-zero = fail (Hold). Evidence lands in `.ai-run-<sha7>/out`.

| App SHA | Result | Exit |
|---|---|---|
| `66b0fbd3d13bdbd8265cbe3a412b2424f2e0557b` | 1 passed | 0 |
| `b6cfd89b8eae0cc6845f2fe0b2ad94f2cb93d9a8` | 1 failed at `expect(ids[0]).toBe(ids[1])`: expected "2", received "1" (two posts of one token made two orders) | 1 |

Limit: the failure stops before the spec's order-count and payment-count assertions, so those did not run on the seeded build. One run per revision on one machine.

## Run without Docker (Windows, macOS, Linux)
Needs git, tar, Node 24 and npm; nothing else. On Windows use Git Bash (tar ships with Windows 11). From a fresh clone of this branch:

```
./run-ai-spec-local.sh 66b0fbd3d13bdbd8265cbe3a412b2424f2e0557b   # baseline
./run-ai-spec-local.sh b6cfd89b8eae0cc6845f2fe0b2ad94f2cb93d9a8   # seeded bug
```

It is `run-ai-spec.sh` with the `docker compose` line replaced by `npm install`, `npx playwright install chromium` (about a 124 MB download) and `npx playwright test -c playwright.ai.config.js`. The config starts `node server.js` on port 3000 itself, so keep that port free. No model calls are made. See the exit codes below. **Linux prerequisite:** run `npx playwright install --with-deps chromium` once before the script (needs root or `sudo`; it installs Chromium's system libraries). Without them Chromium cannot start. The script checks this after the Chromium install and before the tests: if Chromium can't launch it prints a message and exits 4 (no verdict, neither Ship nor Hold) instead of failing the test. Setup took about 30 s, and each run 3-5 s. The Docker image build took about 5 minutes.

If the first run fails before any test code with `browserType.launch: spawn UNKNOWN`, rerun once. We saw this one time on Windows 11 and the same revision passed on both reruns. Tested on Windows 11 with Node 24.20.0, npm 11.19.0 and Playwright 1.65.2 only.

### Exit codes (Windows Git Bash, tested)
| Exit | Meaning | Tested case |
|---|---|---|
| 0 | Test passed (Ship evidence) | baseline `66b0fbd...`, port 3000 free |
| 1 | Test failed (Hold evidence): the seeded assertion failure | seeded `b6cfd89...`, port 3000 free |
| 2 | Setup stopped: the revision could not be fetched. No test ran and there is no release verdict | `deadbeef` |
| 3 | Setup stopped: port 3000 is already in use. No test ran and there is no release verdict | any revision with port 3000 busy |
| 4 | Setup stopped: `npm install` or the Chromium install failed, or Chromium can't start (missing system libraries). No test ran and there is no release verdict | stubbed install failure (not a real network failure) |
| 5 | Runner stopped before any test failed (for example the server did not start, no JSON report). No release verdict | stubbed runner exit 1 with no report (the real server-won't-start case is untested) |

Exit 2 and 3 are setup exits, and 4 (npm or Chromium install failed, or Chromium can't start, for example missing Linux system libraries) and 5 (the runner failed before any test failed, for example the server did not start) also give no verdict. Hold (1) is returned only when the JSON report shows a test that ran and failed. Fix the cause and rerun. Only 0 and 1 say anything about the build. Checked on Windows 11 Git Bash with the script at commit `3ae7ae3`; Linux and macOS are not covered here.

## Run in Bitbucket Pipelines
`bitbucket-pipelines.yml` runs the same script on `node:22`. The `default` pipeline tests the baseline; the custom pipeline `release-check` (Run pipeline > Custom: release-check) asks for an `APP_REV` variable, the full 40-character SHA to test. The step installs Chromium with `npx playwright install --with-deps chromium`, runs `./run-ai-spec-local.sh "$APP_REV"` and saves `test-results/**`, `playwright-report/**`, `.ai-run-*/test-results/**` and `.ai-run-*/out/**` as artifacts (the script writes evidence under `.ai-run-<sha7>/`; this config makes no `playwright-report/`). The step ends with the script's exit code and logs the meaning: 0 Ship evidence, 1 Hold evidence, 2, 3, 4 or 5 setup or runner stopped, no verdict.

**Status:** the file is validated against Atlassian's published Bitbucket Pipelines JSON schema, and its script lines ran in Git Bash on Windows against the baseline `66b0fbd...` (exit 0). It has **not yet been run on Bitbucket's own runners**, so expect to adjust for runner memory or timing. Bitbucket may not keep artifacts from a failed step; for Hold, read the log.

## Run in GitLab CI
`.gitlab-ci.yml` runs the same script on `node:22` in one job, `release-check`. `APP_REV` defaults to the baseline `66b0fbd3d13bdbd8265cbe3a412b2424f2e0557b`; set it to another full 40-character SHA when you run a pipeline (Build > Pipelines > New pipeline > Variables). The job installs Chromium with `npx playwright install --with-deps chromium`, then runs `./run-ai-spec-local.sh "$APP_REV"` and passes its exit code through: 0 Ship, 1 Hold, 2 to 5 setup or runner stopped with no verdict. The job declares its artifacts (`.ai-run-*/test-results/**`, `.ai-run-*/out/**`) with `when: always`, and GitLab keeps artifacts from failed jobs when `when: always` is set, so Hold evidence is downloadable.

**Status:** the file is validated against GitLab's published CI JSON schema, and its script lines ran in Git Bash on Windows against the baseline `66b0fbd...` (exit 0). It has **not yet been run on GitLab's own runners**, so expect to adjust for runner memory or timing.
