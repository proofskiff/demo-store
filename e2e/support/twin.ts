import fs from "node:fs";
import path from "node:path";
import type { TestInfo } from "@playwright/test";
import { ROOT } from "./env";
import type { FaultSpec, ServedReport } from "./faults";

const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "");

/**
 * Runs a shared check function that is EXPECTED to fail because a fault was
 * served, and verifies it failed for the right reason:
 *   - it must throw a Playwright assertion error (has `matcherResult`), not a
 *     navigation error / test timeout / crash;
 *   - the target element must have been found (no "element(s) not found");
 *   - the message must name the wrong value (e.g. /\$99\.00/).
 * Anything else makes the twin FAIL. Returns the exact rejection message.
 */
export async function expectCheckRejects(check: () => Promise<unknown>, wrongValue: RegExp): Promise<string> {
  let error: unknown;
  try {
    await check();
  } catch (e) {
    error = e;
  }
  if (error === undefined) {
    throw new Error("TWIN FAILED: the check PASSED even though the fault was served - it cannot catch this wrong result.");
  }
  const err = error as Error & { matcherResult?: unknown };
  const message = stripAnsi(String(err?.message ?? err));
  if (!err || typeof err !== "object" || !("matcherResult" in err) || err.matcherResult === undefined) {
    throw new Error(`TWIN FAILED: the check failed, but not with an assertion error:\n${message}`);
  }
  if (/element\(s\) not found/i.test(message)) {
    throw new Error(`TWIN FAILED: the check failed because an element was missing, not because of the wrong value:\n${message}`);
  }
  if (!wrongValue.test(message)) {
    throw new Error(`TWIN FAILED: the assertion message does not name the wrong value ${wrongValue}:\n${message}`);
  }
  return message;
}

/** Persists a twin's proof (fault, served report, exact rejection) for the evidence bundle. */
export async function recordTwinProof(
  testInfo: TestInfo,
  proof: { journey: string; check: string; fault: FaultSpec; served: ServedReport; rejection: string }
) {
  const body = JSON.stringify({ test: testInfo.titlePath.slice(1).join(" > "), repeatEachIndex: testInfo.repeatEachIndex, ...proof }, null, 2);
  await testInfo.attach("twin-proof.json", { body, contentType: "application/json" });
  if (testInfo.repeatEachIndex === 0) {
    const dir = path.join(ROOT, "test-results", "twin-proofs");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${proof.journey}.json`), body + "\n");
  }
}
