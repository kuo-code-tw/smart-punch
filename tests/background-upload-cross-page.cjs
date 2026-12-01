'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sources = ['port79-background-upload.js','port79-background-upload-page.js']
  .map(file => fs.readFileSync(path.join(__dirname, '..', 'assets', file), 'utf8'));
const attempts = [];
const replies = new Map();
const stored = new Map();
const storage = {
  get length() { return stored.size; },
  key: index => Array.from(stored.keys())[index],
  getItem: key => stored.get(key) ?? null,
  setItem(key, value) {
    stored.set(key, value);
    Object.defineProperty(this, key, {value, enumerable:true, configurable:true});
  }
};
let timestamp = 1000;
const locks = {request: async (key, options, callback) => (callback || options)({name:key})};
const endpoint = 'https://script.google.com/macros/s/fixture/exec';
const intent = {
  id:'synthetic_req_12345', system:'leave', target:'fixture-absence', expectedVersion:'absent',
  payload:{action:'addLeaveRecord', leave:{id:'fixture-absence'}}
};

function openPage(credential, supported = true) {
  let tick, output;
  const events = [];
  const window = {
    addEventListener() {},
    dispatchEvent(event) { events.push(event); },
    setInterval(fn) { tick = fn; }
  };
  const context = vm.createContext({
    window, globalThis:window, Date:{now:() => timestamp}, URL, AbortSignal,
    CustomEvent:class { constructor(type, {detail}) { Object.assign(this,{type,detail}); } },
    localStorage:storage, navigator:{locks,onLine:true},
    document:{
      getElementById:() => output,
      createElement:() => ({style:{},setAttribute() {}}),
      body:{append(element) { output = element; }}
    },
    fetch:async (url, request) => {
      if (request.method !== 'POST') return {ok:true, json:async () => ({
        ok:true, empId:credential, backgroundUploadVersion:supported ? 1 : undefined
      })};
      const body = JSON.parse(request.body);
      attempts.push(body);
      const {id} = body.backgroundUpload;
      if (!replies.has(id)) {
        replies.set(id,{requestId:id,receiptId:'receipt-1',state:'committed',action:'addLeaveRecord',ok:true});
        throw Error('connection dropped after commit');
      }
      return {ok:true,json:async () => replies.get(id)};
    }
  });
  for (const source of sources) vm.runInContext(source, context);
  const uploads = window.P79StartBackgroundUploadPage({url:() => endpoint, token:() => credential});
  return {uploads, tick, events, status:() => output?.textContent};
}

async function main() {
  const previousRelease = openPage('legacy-token', false);
  assert.equal(await previousRelease.uploads.enqueue(intent, 'legacy-token'), false);
  assert.equal(attempts.length, 0);
  assert.equal(stored.size, 0);

  const leavePage = openPage('synthetic-owner');
  assert.equal(await leavePage.uploads.enqueue(intent, 'synthetic-owner'), true);
  await leavePage.tick();
  assert.equal(attempts.length, 1);
  assert.match(leavePage.status(), /待重試/);
  assert.equal(leavePage.events.length, 0);

  timestamp += 5000;
  const otherAccount = openPage('another-employee');
  await otherAccount.tick();
  assert.equal(otherAccount.status(), undefined);
  assert.equal(attempts.length, 1);

  const schedulePage = openPage('synthetic-owner');
  await schedulePage.tick();
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[0], attempts[1]);
  assert.equal(attempts[1].action, 'backgroundUpload');
  assert.match(schedulePage.status(), /已完成/);
  assert.equal(schedulePage.events[0].detail.receiptId, 'receipt-1');
  assert.equal(stored.size, 2);
  const job = JSON.parse(Array.from(stored.values())[0]);
  assert.equal('token' in JSON.parse(job.payload).payload, false);
  assert.equal(job.receiptId, 'receipt-1');
  console.log('PASS simulated cross-page retry, dropped reply, account isolation and completion');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
