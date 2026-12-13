Demo, not client work. Runs the unmodified Medusa DTC Starter (MIT). Not affiliated with Medusa.
> ProofSkiff's AI agents write and run release checks on your own PR and give a Ship or Hold call on the exact commit tested. Examples: [Ship on PR #9](https://github.com/proofskiff/demo-store/pull/9#issuecomment-7604927705) · [Hold on PR #10](https://github.com/proofskiff/demo-store/releases/tag/v0.1.1-pr10-hold) · [Book a free 20-minute walkthrough](https://proofskiff.com/book/?utm_source=github&utm_medium=readme&utm_campaign=demo-store-top)
> Synthetic samples, same method: [PR #11: Stripe test-mode payments](https://github.com/proofskiff/demo-store/pull/11) covers success, decline, cancel and full refund; the seeded defect, a refund that leaves the order "paid", fails the refund check.  
> Synthetic sample: [PR #12: subscription plan gates](https://github.com/proofskiff/demo-store/pull/12) covers upgrade, downgrade and cancel with mock Stripe; the seeded defects are a downgrade that keeps Pro unlocked and an upgrade that creates a duplicate subscription.
> **Start here:** [PR #9 Ship comment](https://github.com/proofskiff/demo-store/pull/9#issuecomment-7604927705) · [Runnable tax and refund tests](https://github.com/proofskiff/demo-store/tree/runnable-guides) (see `e2e/GUIDES.md`) · [Field Notes](https://proofskiff.com/field-notes/?utm_source=github&utm_medium=readme&utm_campaign=field-notes) · [No-CI example](https://github.com/proofskiff/demo-store/tree/no-ci-example) ([guide with exit codes](https://github.com/proofskiff/demo-store/blob/2b20b917e9542fef62d4b206f64b00a9a80d97cb/AI-AUTHORED-SPEC.md) · [run script](https://github.com/proofskiff/demo-store/blob/2b20b917e9542fef62d4b206f64b00a9a80d97cb/run-ai-spec-local.sh))
> **[Hosted checkout evidence](https://proofskiff.com/sample-delivery/)** · **[Sample pull request #1](https://github.com/proofskiff/demo-store/pull/1)**
> **[Live ProofSkiff report on PR #9](https://github.com/proofskiff/demo-store/pull/9#issuecomment-7604927705)** (Ship on the full tested SHA, posted by the ProofSkiff bot) · **[Book a free 20-minute walkthrough](https://proofskiff.com/book/?utm_source=github&utm_medium=readme&utm_campaign=demo-store)**
> Prefer GitHub? [Request a release check](../../issues/new?template=release-check-request.yml). Issues are public, so teams with private release details should [book the free walkthrough](https://proofskiff.com/book/?utm_source=github&utm_medium=readme&utm_campaign=demo-store) instead.
>
> Does your team still check an order, inventory, or dispatch workflow by hand before a release? [Email us the check and the result you expect](mailto:hello@proofskiff.com?subject=One%20release%20check). A made-up example is enough.

# ProofSkiff demo store

This repository stands in for a client's codebase: the unmodified, open-source
[Medusa DTC Starter](https://github.com/medusajs/dtc-starter), pinned as a git
submodule at `store/upstream`.

ProofSkiff's sample delivery arrives the way a client's would: as a pull request
that adds five customer-journey tests, a twin test for each one, and evidence a
reviewer can check without a call. Open the pull requests tab to see it.

More about how ProofSkiff works: https://proofskiff.com

Test fixture: PR import check.
