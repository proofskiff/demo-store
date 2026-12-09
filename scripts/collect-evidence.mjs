#!/usr/bin/env node
// Copies the evidence for one normal run (+ optional 10x run) into evidence/
// and writes evidence/PR_BODY.md. Called by scripts/evidence.sh.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const EV = path.join(ROOT, "evidence");
const rel = (p) => path.relative(EV, p).split(path.sep).join("/");
const readJson = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null);

const JOURNEYS = [
  { n: "01", key: "01-signup", spec: "e2e/journeys/01-signup.spec.ts", card: "journeys/01-sign-up.md", title: "Sign-up" },
  { n: "02", key: "02-find-and-add", spec: "e2e/journeys/02-find-and-add.spec.ts", card: "journeys/02-find-and-add-to-cart.md", title: "Find the product and add it to the cart" },
  { n: "03", key: "03-checkout", spec: "e2e/journeys/03-checkout.spec.ts", card: "journeys/03-checkout.md", title: "Checkout with the manual test payment" },
  { n: "04", key: "04-discount", spec: "e2e/journeys/04-discount.spec.ts", card: "journeys/04-discount-code.md", title: "Discount code SAVE10 → $90.00" },
  { n: "05", key: "05-order-history", spec: "e2e/journeys/05-order-history.spec.ts", card: "journeys/05-order-history.md", title: "Order history shows the placed order" },
];

/** Flatten Playwright JSON results into rows. */
function flatten(results) {
  const rows = [];
  const walk = (suite, file) => {
    const f = suite.file || file;
    for (const spec of suite.specs || [])
      for (const t of spec.tests)
        for (const r of t.results)
          rows.push({ file: f, title: spec.title, project: t.projectName, status: r.status, duration: r.duration, attachments: r.attachments || [], errors: r.errors || [], repeat: t.repeatEachIndex ?? 0 });
    for (const s of suite.suites || []) walk(s, f);
  };
  for (const s of results?.suites || []) walk(s);
  return rows;
}

function section(md, heading) {
  const re = new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, "m");
  return (md.match(re)?.[1] || "").trim();
}

const normal = readJson(path.join(ROOT, "test-results", "results.json"));
const tenx = readJson(path.join(ROOT, "test-results", "results-10x.json"));
const boot = readJson(path.join(ROOT, ".run", "boot.json"));
const rows = flatten(normal);

for (const d of ["traces", "screenshots", "twins"]) fs.mkdirSync(path.join(EV, d), { recursive: true });

// ---- 10x summary -----------------------------------------------------------
let tenxTable = "_10x screen not run in this evidence build (SKIP_10X=1)._";
let tenxTotals = null;
if (tenx) {
  const agg = new Map();
  for (const r of flatten(tenx)) {
    const k = `${r.project} | ${r.file.replace(/^.*?e2e\//, "")} | ${r.title}`;
    const a = agg.get(k) || { pass: 0, total: 0 };
    a.total++;
    if (r.status === "passed") a.pass++;
    agg.set(k, a);
  }
  const lines = ["| Project | Spec | Test | Passed / runs |", "|---|---|---|---|"];
  let p = 0, t = 0, jp = 0, jt = 0;
  for (const [k, a] of agg) {
    const [proj, file, title] = k.split(" | ");
    lines.push(`| ${proj} | ${file} | ${title} | ${a.pass}/${a.total} |`);
    p += a.pass; t += a.total;
    if (proj === "journeys") { jp += a.pass; jt += a.total; }
  }
  tenxTotals = { passed: p, total: t, journeyPassed: jp, journeyTotal: jt, stats: tenx.stats };
  tenxTable = lines.join("\n");
  fs.mkdirSync(path.join(EV, "10x"), { recursive: true });
  fs.writeFileSync(
    path.join(EV, "10x", "summary.md"),
    `# 10x flakiness screen\n\nCommand: \`npx playwright test --repeat-each=10 --retries=0\` (${tenx.config?.workers ?? "?"} workers)\n\n` +
      `Journey tests (normal + twins): **${jp}/${jt} passed**. All projects: ${p}/${t} passed. Flaky: ${tenx.stats.flaky}, unexpected: ${tenx.stats.unexpected}. Wall time ${(tenx.stats.duration / 1000).toFixed(0)}s.\n` +
      `The setup (login) project is a dependency and runs once per invocation, not 10 times.\n\n${tenxTable}\n`
  );
  fs.copyFileSync(path.join(ROOT, "test-results", "results-10x.json"), path.join(EV, "10x", "results.json"));
}

const normalRows = rows;
const normalTotals = normalRows.length ? { passed: normalRows.filter((r) => r.status === "passed").length, total: normalRows.length } : null;

// ---- per-journey evidence ---------------------------------------------------
const perJourney = [];
for (const j of JOURNEYS) {
  const mine = rows.filter((r) => r.file.endsWith(path.basename(j.spec)) && r.project === "journeys");
  const pass = mine.find((r) => !r.title.startsWith("twin"));
  const twin = mine.find((r) => r.title.startsWith("twin"));
  const out = { j, pass, twin, trace: null, screenshot: null, proof: null };
  if (pass) {
    const traceAtt = pass.attachments.find((a) => a.name === "trace" && a.path);
    const dir = pass.attachments.find((a) => a.path)?.path ? path.dirname(pass.attachments.find((a) => a.path).path) : null;
    if (traceAtt && fs.existsSync(traceAtt.path)) {
      out.trace = path.join(EV, "traces", `${j.key}.trace.zip`);
      fs.copyFileSync(traceAtt.path, out.trace);
    }
    const shotDir = dir || findOutputDir(j.key, false);
    const shot = shotDir && path.join(shotDir, "final-state.png");
    if (shot && fs.existsSync(shot)) {
      out.screenshot = path.join(EV, "screenshots", `${j.key}.png`);
      fs.copyFileSync(shot, out.screenshot);
    }
  }
  const proofFile = path.join(ROOT, "test-results", "twin-proofs", `${j.key}.json`);
  if (fs.existsSync(proofFile)) {
    out.proof = readJson(proofFile);
    fs.copyFileSync(proofFile, path.join(EV, "twins", `${j.key}.json`));
  }
  perJourney.push(out);
}

function findOutputDir(key, twin) {
  const base = path.join(ROOT, "test-results", "artifacts");
  if (!fs.existsSync(base)) return null;
  const d = fs.readdirSync(base).find((x) => x.includes(`journeys-${key}`) && !x.includes("repeat") && x.includes("twin") === twin);
  return d ? path.join(base, d) : null;
}

// ---- PR body -----------------------------------------------------------------
const status = (r) => (r ? (r.status === "passed" ? `✅ passed (${(r.duration / 1000).toFixed(1)}s)` : `❌ ${r.status}`) : "⚠️ not run");
const upstreamSha = (() => {
  try {
    const head = fs.readFileSync(path.join(ROOT, ".git", "modules", "store", "upstream", "HEAD"), "utf8").trim();
    return head;
  } catch {
    return "e28c34a1707b413d3af5cf808a683a22c750f729";
  }
})();

let md = `# ProofSkiff sample delivery: 5 customer journeys for the Medusa DTC Starter

> **Demo, not client work.** It runs the unmodified [Medusa DTC Starter](https://github.com/medusajs/dtc-starter) (MIT) at commit \`${upstreamSha}\`. Not affiliated with Medusa.

| Source | Result |
|---|---|
| Local run (this evidence) | ${normalTotals ? `${normalTotals.passed}/${normalTotals.total} tests passed` : "not run"}; 10x screen ${tenxTotals ? `${tenxTotals.journeyPassed}/${tenxTotals.journeyTotal} journey runs passed, ${tenxTotals.stats.flaky} flaky` : "not run"}${process.env.EXTRA_LOCAL_RUNS ? `; ${process.env.EXTRA_LOCAL_RUNS}` : ""} |

GitHub CI and the independent review run after this commit, so their results aren't in this file. The pull request description links the CI run and the review for each revision.

This pull request adds five Playwright end-to-end tests, one per agreed customer journey. Each journey also has a **twin** test, which proves the check can catch a wrong result: a local fault proxy serves a wrong value for *that test's own* cart, customer or order. The twin then requires the same check to fail with an assertion error whose **received value** (the assertion's structured \`matcherResult.actual\`, not its message) is the wrong value that was served. If the check would pass anyway, fails for any other reason (timeout, navigation error, missing element, fault not served), or does not report a received value, the twin fails.

**How it runs:** Postgres 16 → Medusa v2 backend → fault proxy → Next.js storefront, all as local processes (\`scripts/stack.sh up\`). Seed data comes from documented Admin/Store APIs only: one USD region with no tax, Free Shipping, the system-default manual payment provider, a product at exactly **$100.00** and promotion **SAVE10** for $10 off.
${boot ? `\n**Stack boot:** ${boot.total_up_seconds}s for \`stack.sh up\` on an already-built tree. Resident memory: Postgres ${boot.rss_mb.postgres} MB, Medusa ${boot.rss_mb.medusa_backend} MB, fault proxy ${boot.rss_mb.fault_proxy} MB, storefront ${boot.rss_mb.storefront} MB (total ≈ ${boot.rss_mb.total} MB, RSS sum; Postgres shared memory is counted per process).\n` : ""}
**Flakiness screen (\`--repeat-each=10 --retries=0\`):** ${tenxTotals ? `**${tenxTotals.journeyPassed}/${tenxTotals.journeyTotal}** journey runs passed (normal + twins), ${tenxTotals.stats.flaky} flaky. Details: [10x/summary.md](10x/summary.md)` : "not run in this build"}.

Full HTML report: [report/index.html](report/index.html) (open locally; traces open with \`npx playwright show-trace <file>\`).

---
`;

for (const { j, pass, twin, trace, screenshot, proof } of perJourney) {
  const card = fs.readFileSync(path.join(ROOT, j.card), "utf8");
  const summary = (card.match(/\*\*Summary:\*\*\s*(.+)/) || [])[1] || "";
  const outOfScope = section(card, "Out of scope");
  const expected = section(card, "Agreed expected outcome");
  md += `\n## Journey ${j.n}: ${j.title}\n\n${summary}\n\nCard: [\`${j.card}\`](../${j.card})\n\n**Expected outcome:** ${expected.replace(/\n+/g, " ")}\n\n`;
  md += `**Pass evidence:** ${status(pass)}`;
  if (screenshot) md += ` · final screenshot: [${rel(screenshot)}](${rel(screenshot)})`;
  md += trace ? ` · trace: [${rel(trace)}](${rel(trace)})` : ` · no trace kept${j.n === "01" ? " (would record the typed password)" : ""}`;
  md += `\n\n**Twin evidence:** ${status(twin)}`;
  if (proof) {
    const f = proof.fault;
    const scope = f.cartId ? `cart \`${f.cartId}\`` : f.customerId ? `customer \`${f.customerId}\`` : f.customerEmail ? `customer email \`${f.customerEmail}\`` : `order \`${f.orderId}\``;
    const shown = proof.checkedRenderFrom ?? proof.served.firstServed;
    const change = f.removeWhere ? `removed ${JSON.stringify(f.removeWhere)} from \`${f.path}\`` : `\`${f.path}\`: ${JSON.stringify(shown?.before)} → ${JSON.stringify(f.value)}`;
    const first = proof.served.firstServed;
    const rejection = proof.rejection.split("\n").filter((l) => l.trim() && !/^\s+(-|\d+ ×)/.test(l) && !/^Call log/.test(l)).slice(0, 6).join("\n");
    md += ` · proof: [twins/${j.key}.json](twins/${j.key}.json)\n\n`;
    md += `- Fault, scoped to ${scope}: ${change}\n`;
    md += `- Served: **${proof.served.served ? "yes" : "NO"}**, ${proof.served.servedCount}×. First on proxy request #${first?.request} \`${first?.method} ${first?.url}\` at ${first?.at}\n`;
    if (proof.checkedRenderFrom) md += `- Checked page rendered from proxy request #${proof.checkedRenderFrom.request} \`${proof.checkedRenderFrom.method} ${proof.checkedRenderFrom.url}\` (${JSON.stringify(proof.checkedRenderFrom.before)} → ${JSON.stringify(proof.checkedRenderFrom.after)}). ${proof.checkedRenderNote ?? ""}\n`;
    if (proof.controlOrder) md += `- Control order ${proof.controlOrder} placed just before target order ${proof.targetOrder}; the fault removes only the target.\n`;
    md += `- Received value (\`matcherResult.actual\`): \`${JSON.stringify(proof.received)}\`${proof.receivedNote ? ` (${proof.receivedNote})` : ""}\n`;
    md += `- Same check \`${proof.check}\` rejected with:\n\n\`\`\`text\n${rejection}\n\`\`\`\n`;
  } else {
    md += "\n\n_No twin proof recorded._\n";
  }
  md += `\n**Doesn't cover:**\n\n${outOfScope}\n\n**Run locally:** \`scripts/stack.sh up && npx playwright test ${j.spec}\`\n\n---\n`;
}

md += `
## Acceptance checklist

- [ ] The five journeys and their expected outcomes in \`journeys/0N-*.md\` match what was agreed.
- [ ] Every normal test passes against the unmodified starter: \`scripts/stack.sh up && npx playwright test\`.
- [ ] Every twin shows its fault was **served** and that the **same** check rejected with the wrong value as its received value (\`evidence/twins/*.json\`).
- [ ] The 10x screen (\`--repeat-each=10 --retries=0\`) shows no failures or flakes.
- [ ] The evidence contains no cookies, tokens or passwords, and the "Doesn't cover" notes are acceptable.
`;

fs.writeFileSync(path.join(EV, "PR_BODY.md"), md);
if (boot) fs.writeFileSync(path.join(EV, "boot.json"), JSON.stringify(boot, null, 2) + "\n");
console.log(`[evidence] wrote ${rel(path.join(EV, "PR_BODY.md"))}; journeys: ${perJourney.map((p) => `${p.j.n}:${p.pass?.status ?? "-"}/${p.twin?.status ?? "-"}`).join(" ")}`);
