# V207 draft — server-side incremental leave-cover filing

Base: main 9b9d0b63bf4e457982e60977d03193b3ebe26160, GAS V206.
**Draft only. Do not merge/deploy/enable as-is.** The worker flag is off by default.
No real employee data or production test rows are included.

## Implemented in the candidate
- Shared current attendance pairing and overtime-rule engine. No browser session or new UI.
- Per-confirmed-punch durable event identity; corrected IN/OUT dates; bounded queue, retry delay.
- Existing minute punch-recovery trigger and V205 cross-month committed-destination hook in source transformer.
- Unique approved one/two-worker assignment, official roster and punches, original plan ID, receipt/tombstone and duplicate protection, partner overlap, conservative 12/day and 46/month candidate ceilings.
- Both ordinary year-boundary night shift and second-worker morning credit to the prior month, tested offline.
- Private service worker proposes use of existing direct-report grouped writer, formal readback and revision guard.

## Release blockers (not yet certified)
- Run the transformer and integration tests against the complete exported live V206 source; verify actual lock ownership and pending attendance read do not reacquire the locks, verify official readback under retry, and preserve V204–V206 behavior.
- Confirm enterprise policy/configuration for overtime ceilings (candidate currently conservatively uses 46 and 12; do not assume exceptions or change existing policy). Verify quota counting across categories and all groups.
- Existing formal reports after date-changing edits must be re-audited using original IDs and actual accounting-date rules, not automatically overwritten. Early-shift cross-date accounting whose work date differs from leave credit needs explicit reconciliation with existing receipt resolver. Candidate leaves ambiguous cases untouched.
- Durable queue recovery for enqueue failure, terminal vs temporary rejection classification, delayed pair/assignment recovery, bounded initial catch-up of missed eligible production cases, and frontend automatic-writer capability handover need complete integration tests.
- Verify genuinely complete baseline regression (including existing failures) and CI; production verification remains read-only until deployment approval criteria are met.
- Do not switch off existing browser behavior until backend coverage is validated. Do not turn on the flag before all release blockers are resolved.

## Local tests
Run `node tests/leave-auto-increment-v207.cjs` with current main checkout. Fixtures are synthetic and never write to Sheets.
