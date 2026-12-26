# Special-day overtime isolation — production GAS V192

2026-12-26 (Asia/Taipei). Follow-up to PR #660.

- Existing production Apps Script web-app deployment, version 191 → 192, deployment ID/URL and access permissions unchanged. V191 retained as immutable rollback version.
- Common direct/group overtime save: special rules require authoritative dates and actual Taiwan-local intervals. Monthly-rest requests cannot use election/typhoon rules; an ordinary monthly request overlapping configured typhoon dates is rejected. Exact retry, same-record preplan correction with verified punches, election credit, permissions, locks, duplicate checks and formal approval protections retained.
- Read-only getScheduleSpecialDays with purpose=overtimeReport uses the existing workhours/overtime.report permission, not schedule-view permission; no updater identity returned for this purpose.
- Executed in production Apps Script editor: p79VerifySpecialRuleIsolationV192 returned {"ok":true,"ordinaryPreplans":25,"cases":"ordinary, actual election, typhoon, next-day, correction, no production writes","productionWrites":0}. This is a synthetic verification, not real employee submission. No live payroll/approval/attendance records were modified.
- Frontend refreshes authoritative calendar before affected submissions, distinguishes explicit authoritative empty dates from local fallback, and uses the same date source in schedule, attendance and work-hours views. No new operation buttons. The unnecessary bulk-preplan confirmation was removed in #660.
- GitHub Pages must finish its normal test and deploy workflow before frontend production is considered verified. Deployment success is separate from GAS version verification.
