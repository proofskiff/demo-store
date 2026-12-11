# Journey 1: Sign-up

**Summary:** A new visitor creates an account from the storefront's "Join us" form and lands on their account page, greeted by name and signed in with the email they entered.

## Goal
A first-time visitor can register and is signed in straight away.

## Test data
- Unique email per run: `signup-<random>@proofskiff.test`
- First name `Ada`, last name `Signup`
- Throwaway password for this disposable demo database (never written to evidence)
- Email verification is off, which is the Medusa default for this starter

## Steps
1. Open `/us/account`.
2. Click **Join us**.
3. Fill in First name, Last name, Email and Password.
4. Click **Join**.

## Agreed expected outcome
The account page shows **"Hello Ada"** and **"Signed in as: <the email entered>"**.
Shared check: `expectSignedIn(page, { firstName, email })`.

## What the twin proves
Before sign-up, the twin registers a fault on the fault proxy, scoped to *its own* new email. The fault makes `GET /store/customers/me` return `first_name: "Mallory"`. The twin asserts that the proxy served the altered response and that the **same** `expectSignedIn` check throws an assertion error whose **received value** (`matcherResult.actual`, not the message) is exactly **"Hello Mallory"**. This proves the greeting is read from the customer record the backend returns. A page that merely says "Hello" would fail the check.

## Out of scope
- Email verification flows, password rules, duplicate-email errors, social login.
- Proves the storefront shows the account it received from the backend. It doesn't prove anything about how Medusa stores or hashes credentials.
- No Playwright trace is kept for this journey, because a trace would record the typed password. Evidence is the final screenshot and the twin proof.
