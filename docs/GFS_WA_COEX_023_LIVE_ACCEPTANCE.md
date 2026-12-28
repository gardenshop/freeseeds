# GFS-WA-COEX-023: live acceptance (2026-12-28, interim)

Verdict: **NO-GO**. Staging only; production unchanged (API `bdfd391b`, Admin `c90a8ad6`). Staging `f8f6611c`, no code change.

## Method

The registered tester's own WhatsApp Web session (identity checked by number suffix) drove the chat with the coexistence number, with synthetic delivery details. Live replies were read and checked against the flow by eye; they were not byte-compared, since staging does not store outbound bodies. The byte-level evidence remains the COEX-022 run of the same build.

## Journeys

| Journey | Result |
|---|---|
| A English, seeds only, COD | Pass: Sindh Rs.300, COD Rs.425 |
| B English, fertilizer, COD | Not run |
| C Urdu, seeds only, COD | Not run |
| D Urdu, fertilizer, COD | Pass: Punjab 250, total 500, COD 625 |
| E, F Advance EN/UR | Not run: reply cap |
| G Payment methods | Not run: reply cap |
| H Invalid and repeated input | Partial: invalid input at the province list is re-asked |
| I Returning customer | Partial: status shown; a new order is blocked (F2) |

## Admin (local staging Admin)

Pass on order D: order matches WhatsApp; tracking number and label generated; notice suppressed (free delivery unproven); packing, booking, dispatched, delivered, collection pending, money order recorded (`PAID`). Booking used a synthetic reference sent to the Admin route (F1). Order A has its own number, so none was reused. Not run: receipt upload, review, rejection, approval.

## Findings (not repaired: staging matches live code and content)

- F1: the Admin "Assign Tracking" button sends no booking reference, so an auto-assigned article number cannot be booked from the screen and a COD order cannot be dispatched there.
- F2: after a COD order the chat stays `COD_PENDING`, also after the money is recorded; START only offers Check Order, so the customer cannot reorder without an Admin chat reset.
- F3: customers see the coexistence number as "Zong Device", not the business name.
- F4: the Urdu summary shows delivery and total as currency-then-number, against GFS-URDU-CURRENCY-001; English shows `PKR` there, not `Rs.`.

F1 and F2 were observed in staging only; production was not tested.

## C01-C20

Unchanged from COEX-022: 2 pass (C18, C20), 2 partial (C01, C03), 16 pending. Business App checks need the handset.

## Cost and budget

Meta meter for December: paid volume 0, cost 0. Tester replies reserved: 38 of 50 (five were spent by the test driver typing past an unanswered list). The cap was not raised.

## Incidents

One viewport screenshot included the chat list, against the screenshot rule; the saved file was deleted and nothing from it was stored or used.

## Test data

Two synthetic staging orders remain (one `PAID`, one `COD_PENDING`). The first chat was reset once through Admin test controls; history kept.
