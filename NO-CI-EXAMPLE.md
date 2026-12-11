# No-CI checkout example

A repeatable check for a repo that has **no browser tests in CI**. One test, one acceptance criterion, a Ship/Hold verdict tied to an exact commit.

## The app
A synthetic checkout (Node `node:http` + `node:sqlite`, about 60 lines in `server.js`). It takes no real payments and holds no real data. Each checkout form submit carries an order token.

## Acceptance criterion
> Submitting the same checkout twice concurrently leaves exactly one saved order and one test payment record.

The test is `tests/double-submit.spec.js` (Playwright 1.65.2): two concurrent POSTs with the same token.

## Run it
Needs Docker. From a fresh clone of the branch you want to check:

```
OUT_DIR=$PWD/out docker compose -p pskf-nocicheck run --rm --build test
```

Evidence (console log, JSON report, screenshot, CPU stat) lands in `out/`. Exit code 0 means pass.

## Verdicts
| Branch | Full SHA | Result | Verdict |
|---|---|---|---|
| `no-ci-example-bug` (seeded bug: idempotency lookup and UNIQUE token removed) | `b6cfd89b8eae0cc6845f2fe0b2ad94f2cb93d9a8` | 1 failed: saved orders expected length 1, received 2 (same token, ids 1 and 2) | **Hold** |
| `66b0fbd3d13bdbd8265cbe3a412b2424f2e0557b` (the code on this branch, before this doc commit) | `66b0fbd3d13bdbd8265cbe3a412b2424f2e0557b` | 1 passed | **Ship** |

**The verdicts apply to those two original SHAs only, not to the commit that added this file.** The doc commit adds only this Markdown file, but its SHA was not itself tested as a build. The Hold branch contains a seeded fault, on purpose: do not ship it.

## What it cost to produce
- **AI-authored spec:** a model (claude-sonnet-5-5), given only `server.js`, `playwright.config.js` and the criterion above, wrote an equivalent spec for **$0.0161** (1,265 in / 1,355 out tokens, 9.3 s) with **zero repair calls**. It passed on the Ship SHA and failed on the Hold SHA at `expect(ids[0]).toBe(ids[1])` (expected "2", received "1"): two posts of one token produced two different orders. It stopped there, so its explicit one-order and one-payment count assertions never ran on the Hold SHA. An earlier aborted pass wasted a further $0.0932 because of a harness fault; including it, authoring cost $0.1093.
- **Hand-written spec (the one in this repo) for comparison:** no API calls ($0.00); authored in an interactive session whose tokens were not metered. Its first version was vacuous (a double `requestSubmit` cancelled the first navigation, so the server never saw two requests) and was replaced by two concurrent fetch POSTs.
- **Measured compute (local Docker):** hand-written pair: 2.10 + 2.29 = 4.39 CPU-seconds, 75,124 evidence bytes, about 6 s wall. AI-authored pair: 3.28 + 2.89 = 6.16 CPU-seconds, 69,941 evidence bytes, 9.0 s test wall.

## Limits
- Covers only the double-submit scenario. Not covered: real payment provider, multiple tabs, retries after timeout, and the payment-count assertion on the Hold SHA.
- One sample on a 60-line synthetic app. It prices this app, not typical buyer code.
- Unpriced: compute dollars (no runner rate set), reporting and review time, evidence storage and egress, authoring tokens for the hand-written spec.
- The Docker image was cached in the measured runs; first uncached build time was not measured.
- Run on one machine. This document's reproduction results are recorded in the ProofSkiff job report, not here.
