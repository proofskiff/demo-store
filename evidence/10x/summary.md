# 10x flakiness screen

Command: `npx playwright test --repeat-each=10 --retries=0` (4 workers)

Journey tests (normal + twins): **100/100 passed**. All projects: 161/161 passed. Flaky: 0, unexpected: 0. Wall time 179s.
The setup (login) project is a dependency and runs once per invocation, not 10 times.

| Project | Spec | Test | Passed / runs |
|---|---|---|---|
| meta | meta/twin-helper.spec.ts | accepts: assertion error naming the wrong value | 10/10 |
| meta | meta/twin-helper.spec.ts | rejects: the check passes | 10/10 |
| meta | meta/twin-helper.spec.ts | rejects: wrong value not named | 10/10 |
| meta | meta/twin-helper.spec.ts | rejects: element missing | 10/10 |
| meta | meta/twin-helper.spec.ts | rejects: navigation / non-assertion error | 10/10 |
| meta | meta/twin-helper.spec.ts | rejects: action timeout | 10/10 |
| setup | auth.setup.ts | log in one seeded customer per worker | 1/1 |
| journeys | journeys/01-signup.spec.ts | a new visitor signs up and lands on their account page | 10/10 |
| journeys | journeys/01-signup.spec.ts | twin: a served wrong first name makes expectSignedIn reject | 10/10 |
| journeys | journeys/02-find-and-add.spec.ts | search finds the notebook; adding it puts one $100.00 line in the cart | 10/10 |
| journeys | journeys/02-find-and-add.spec.ts | twin: a served wrong line total ($99.00) makes expectProductInCart reject | 10/10 |
| journeys | journeys/03-checkout.spec.ts | a signed-in customer checks out and sees the order confirmation for $100.00 | 10/10 |
| journeys | journeys/03-checkout.spec.ts | twin: a served wrong order total ($99.00) makes expectOrderConfirmed reject | 10/10 |
| journeys | journeys/04-discount.spec.ts | SAVE10 takes $10 off the $100.00 product: total shows $90.00 | 10/10 |
| journeys | journeys/04-discount.spec.ts | twin: a served wrong total ($99.00) makes expectOrderTotal reject | 10/10 |
| journeys | journeys/05-order-history.spec.ts | the order just placed appears in Account > Orders | 10/10 |
| journeys | journeys/05-order-history.spec.ts | twin: an order list that drops the new order makes expectOrderInHistory reject | 10/10 |
