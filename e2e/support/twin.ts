import fs from "node:fs";
import path from "node:path";
import type { TestInfo } from "@playwright/test";
import { ROOT } from "./env";
import type { FaultSpec, ServedReport } from "./faults";

const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "");

/**
 * How a twin judges the value the check RECEIVED:
 *   - a RegExp, tested against the received value as a string (arrays are
 *     JSON-stringified), or
 *   - a predicate over the structured received value, returning `true` when
 *     it is the wrong value the fault served, or a string saying why not.
 */
export type WrongValue = RegExp | ((received: unknown) => true | string);

export type Rejection = {
  /** The assertion's structured received value (`matcherResult.actual`). */
  received: unknown;
  /** The full assertion message, kept for the evidence only. Never judged. */
  rejection: string;
};

const asString = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

/**
 * Runs a shared check function that is EXPECTED to fail because a fault was
 * served, and verifies it failed for the right reason:
 *   - it must throw a Playwright assertion error (has `matcherResult`), not a
 *     navigation error / action timeout / crash;
 *   - the target element must have been found (no "element(s) not found");
 *   - the assertion must report its received value (`matcherResult.actual`);
 *     matchers that don't (e.g. generic `expect.poll(...).toContain`) fail
 *     the twin. The message is NEVER scanned for the wrong value: it also
 *     holds the expected value and any custom message;
 *   - that received value must be the wrong value (`wrongValue`).
 * Anything else makes the twin FAIL.
 */
export async function expectCheckRejects(check: () => Promise<unknown>, wrongValue: WrongValue): Promise<Rejection> {
  let error: unknown;
  try {
    await check();
  } catch (e) {
    error = e;
  }
  if (error === undefined) {
    throw new Error("TWIN FAILED: the check PASSED even though the fault was served - it cannot catch this wrong result.");
  }
  const err = error as Error & { matcherResult?: { actual?: unknown } };
  const message = stripAnsi(String(err?.message ?? err));
  if (!err || typeof err !== "object" || !("matcherResult" in err) || err.matcherResult === undefined) {
    throw new Error(`TWIN FAILED: the check failed, but not with an assertion error:\n${message}`);
  }
  if (/element\(s\) not found/i.test(message)) {
    throw new Error(`TWIN FAILED: the check failed because an element was missing, not because of the wrong value:\n${message}`);
  }
  const mr = err.matcherResult;
  if (!mr || typeof mr !== "object" || !("actual" in mr) || mr.actual === undefined) {
    throw new Error(`TWIN FAILED: the assertion did not report a received value (matcherResult.actual), so the wrong value cannot be judged:\n${message}`);
  }
  const received = mr.actual;
  if (wrongValue instanceof RegExp) {
    if (!wrongValue.test(asString(received))) {
      throw new Error(`TWIN FAILED: the received value ${JSON.stringify(received)} is not the wrong value ${wrongValue}:\n${message}`);
    }
  } else {
    const verdict = wrongValue(received);
    if (verdict !== true) {
      throw new Error(`TWIN FAILED: the received value ${JSON.stringify(received)} is not the wrong value: ${verdict}:\n${message}`);
    }
  }
  return { received, rejection: message };
}

/** Persists a twin's proof (fault, served report, received value, exact rejection) for the evidence bundle. */
export async function recordTwinProof(
  testInfo: TestInfo,
  proof: { journey: string; check: string; fault: FaultSpec; served: ServedReport; received: unknown; rejection: string } & Record<string, unknown>
) {
  const body = JSON.stringify({ test: testInfo.titlePath.slice(1).join(" > "), repeatEachIndex: testInfo.repeatEachIndex, ...proof }, null, 2);
  await testInfo.attach("twin-proof.json", { body, contentType: "application/json" });
  if (testInfo.repeatEachIndex === 0) {
    const dir = path.join(ROOT, "test-results", "twin-proofs");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${proof.journey}.json`), body + "\n");
  }
}
