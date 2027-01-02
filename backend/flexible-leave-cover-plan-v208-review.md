# V208 draft: indirect shift-support preplanning

The operator can change early/mid/night staffing and choose a configured
before/after overtime period. The old split is a suggestion, not a reason to
reject a future plan. Example: originally 24–04, plan early worker 16–20 and
night worker 20–24. No employee/production record is included in these tests.

Candidate: approved two-worker, ordinary four-hour extension, same work/credit
date (overnight sign-out may occur the following day). Other categories,
special dates and established adjacent-date credit rules remain unchanged.
The backend stores a server-created marker on the original planned report,
does not change the roster, and permits formal conversion only with exact
original ID and complete official matching attendance. A different effective
extension can be inferred only through the V207 official rule/pair engine.
Do not use a plan as proof of hours; original authorization, revision,
revocation, duplicate, partner overlap and formal writer checks remain.

This is an addition to draft PR #776, not a production release.
Release blockers from V207 still apply. Specifically verify:
- Complete live V206 source transformer, including formal direct writer readback
  of the flexible marker, official assignment uniqueness/cancellation under locks,
  and exact branch behavior in all frontend callers.
- Future and same-day plan edits, formal already-reported correction, legacy
  adjacent-date support/credit reconciliation, actual roster correction policy,
  special and single-worker modes and all existing overtime limits.
- Full regression, actual backend queue activation and automatic-only handover.
No formal data should be written until these pass. The new tests are isolated
and do not implement a new permission or an externally accessible endpoint.
