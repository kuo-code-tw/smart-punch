# HR permanent employee-master deletion

Scope: physically remove the selected employee's rows from the authoritative cloud employee master via the existing deleteEmployee_ helper; preserve historical attendance, leave, schedule, efficiency and backups. Keep the existing deleted-ID tombstone to prevent stale clients from recreating the employee during sync. The deployment patch also rejects tombstoned employee IDs in HR edits and imports, and ignores legacy upserts even if they send a restore flag. Permanently deleted employee IDs cannot be reused through these endpoints.

The front end shows a delete button next to Edit only after a cloud read, for HR manage + people.edit, excluding the signed-in account and protected superadmin accounts. Only a superadmin may delete a non-protected admin. The API enforces the same checks and HR data scope; confirmation must match the exact employee ID. Successful UI requires an affirmative deletion receipt and a fresh cloud read without that ID. No legacy unauthenticated delete route is introduced or used.

## Deployment order
1. Back up the current deployed GAS source and employee master. Do not restore an older whole Code.gs over the current version.
2. Run `node scripts/apply-gas-hr-cloud-delete.cjs current-Code.gs patched-Code.gs` on the current source; if the disabled function differs, stop and reconcile manually.
3. In a separate test GAS and test spreadsheet, exercise the secure endpoint with a disposable employee. Verify physical row removal, tombstone, cache/auth revision and login rejection; verify scoped and unauthorized attempts and cancellation never mutate data. Verify stale sync, a stale HR editor save, an HR import and legacy upserts with restore flags do not restore the employee, and other employees and historical records are unchanged.
4. Deploy the validated GAS first, then publish the matching HR web page. Verify against test data before using the button on real people. Do not test by deleting real employees.
5. If backend deployment is unavailable, leave this branch unmerged. The old disabled API will reject deletion rather than make the UI pretend it succeeded.

No live Apps Script or employee records were changed during branch preparation. Existing cloud helper behavior was inspected from a previously uploaded GAS source; current production version still requires verification.
