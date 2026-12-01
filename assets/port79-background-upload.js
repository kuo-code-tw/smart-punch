/* The transport must return a durable server receipt before a job is removed. */
(function (root) {
  'use strict';

  function createQueue({storage, locks, identity, submit, publish, now = Date.now}) {
    const prefix = 'port79_background_upload_v1:';
    const keyFor = (owner, id) => prefix + encodeURIComponent(owner) + ':' + id;
    const write = job => storage.setItem(keyFor(job.owner, job.id), JSON.stringify(job));
    const read = key => JSON.parse(storage.getItem(key) || 'null');

    function list(owner) {
      const start = keyFor(owner, '');
      const items = [];
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (key?.startsWith(start)) {
          const job = read(key);
          if (job) items.push(job);
        }
      }
      return items.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    }

    async function enqueue(intent) {
      const owner = identity();
      if (!owner || !locks?.request) throw Error('背景上傳尚未取得登入或儲存權限');
      if (!/^[A-Za-z0-9_-]{16,100}$/.test(intent?.id || '') ||
          !intent.system || !intent.target || !intent.expectedVersion) {
        throw Error('缺少背景上傳所需的請求識別或資料版本');
      }
      const payload = JSON.stringify(intent);
      return locks.request(keyFor(owner, intent.id), () => {
        if (identity() !== owner) throw Error('登入已變更');
        const prior = read(keyFor(owner, intent.id));
        if (prior) {
          if (prior.payload !== payload) throw Error('請求識別已用於不同內容');
          return prior;
        }
        const job = {owner, id:intent.id, target:intent.system + ':' + intent.target,
          payload, createdAt:now(), state:'queued', attempts:0, nextAttemptAt:0};
        write(job);
        return job;
      });
    }

    async function drain() {
      const owner = identity();
      if (!owner || !locks?.request) return;
      return locks.request(keyFor(owner, 'worker'), {ifAvailable:true}, async lock => {
        if (!lock || identity() !== owner) return;
        const blocked = new Set();
        for (const job of list(owner)) {
          if (identity() !== owner) break;
          if (job.state === 'done' || blocked.has(job.target)) continue;
          blocked.add(job.target);
          if (job.state === 'conflict' || job.state === 'failed' || job.nextAttemptAt > now()) continue;
          write({...job, state:'processing'});
          let reply;
          try {
            // A resumed processing job uses the same ID and payload. The server
            // must check its durable receipt before attempting any new write.
            reply = await submit(JSON.parse(job.payload), owner);
          } catch {
            write({...job, state:'queued', attempts:job.attempts + 1,
              nextAttemptAt:now() + Math.min(60000, 1000 * 2 ** Math.min(job.attempts, 6))});
            continue;
          }
          if (reply?.state === 'committed' && reply.requestId === job.id && reply.receiptId) {
            write({...job, state:'done', receiptId:reply.receiptId, receipt:reply});
            blocked.delete(job.target);
            if (identity() === owner) publish?.(reply);
          } else if (reply?.requestId === job.id && ['conflict','failed'].includes(reply.state)) {
            write({...job, state:reply.state, receipt:reply});
          } else {
            write({...job, state:'queued', attempts:job.attempts + 1,
              nextAttemptAt:now() + Math.min(60000, 1000 * 2 ** Math.min(job.attempts, 6))});
          }
        }
      });
    }

    function currentJobs() {
      const owner = identity();
      return owner ? list(owner) : [];
    }

    function progress() {
      const jobs = currentJobs();
      const counts = {queued:0, processing:0, succeeded:0, failed:0, retrying:0};
      const timestamp = now();
      for (const job of jobs) {
        if (job.state === 'done') counts.succeeded++;
        else if (job.state === 'conflict' || job.state === 'failed') counts.failed++;
        else if (job.state === 'processing') counts.processing++;
        else if (job.attempts > 0 && job.nextAttemptAt > timestamp) counts.retrying++;
        else counts.queued++;
      }
      return counts;
    }

    return {enqueue, drain, list:currentJobs, progress};
  }

  if (typeof module === 'object' && module.exports) module.exports = createQueue;
  else root.P79CreateBackgroundUploadQueue = createQueue;
})(globalThis);
