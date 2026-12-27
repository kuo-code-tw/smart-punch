'use strict';
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
const run=spawnSync(process.execPath,['tests/monthly-rest-preplan-fallback-performance.cjs'],{env:{...process.env,P79_COMBINED:'1'},encoding:'utf8'});
process.stdout.write(run.stdout);process.stderr.write(run.stderr);
assert.equal(run.status,0);
