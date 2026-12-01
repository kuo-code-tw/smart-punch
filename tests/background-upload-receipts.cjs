'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');

const context = vm.createContext({Utilities:{
  DigestAlgorithm:{SHA_256:'sha256'},
  Charset:{UTF_8:'utf8'},
  computeDigest:(algorithm,data) => crypto.createHash(algorithm).update(data).digest(),
  base64EncodeWebSafe:bytes => bytes.toString('base64url')
}});
vm.runInContext(fs.readFileSync('backend/background-upload-receipts.gs','utf8'),context);
const entries = new Map();
const journal = {get:key => entries.get(key), put:(key,value) => entries.set(key,value)};
const request = {id:'request_123456789',expectedVersion:'original'};
let writes = 0;
const run = (apply,reconcile,body=request) => context.p79RunBackgroundUpload_(journal,'owner',body,apply,reconcile);
assert.throws(() => run(() => {
  writes++;
  throw Error('response lost after write');
}), /response lost/);
assert.equal(run(() => assert.fail('uncertain write must not repeat'), () => null).state,'uncertain');
assert.equal(run(() => assert.fail('readback already confirmed'), () => ({
  state:'committed', receiptId:'verified'
})).receiptId,'verified');
assert.equal(run(() => assert.fail('receipt already exists')).receiptId,'verified');
assert.throws(() => run(null,null,{...request,expectedVersion:'changed'}), /不同內容/);
assert.equal(writes,1);
const conflict = {...request,id:'request_conflict_123'};
assert.equal(run(() => ({state:'conflict'}),null,conflict).state,'conflict');
assert.equal(run(() => assert.fail('conflict must not replay'),null,conflict).state,'conflict');
console.log('PASS uncertain write, verified recovery, replay, payload binding and version conflict receipt');
