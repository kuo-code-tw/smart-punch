(function (root) {
  'use strict';

  function start({url, token}) {
    if (!root.P79CreateBackgroundUploadQueue || !navigator.locks?.request) return null;
    let session;
    let checking;
    let running;
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('port79-background-upload') : null;
    const prefix = 'port79_background_upload_v1:';
    const active = () => session && token() === session.token && url() === session.url ? session : null;

    async function resolveSession() {
      const endpoint = url();
      const credential = token();
      if (!credential || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint)) return null;
      if (active()) return session;
      if (checking) return checking;
      checking = (async () => {
        const address = new URL(endpoint);
        address.searchParams.set('action', 'getSessionMeta');
        address.searchParams.set('token', credential);
        const response = await fetch(address, {cache:'no-store', signal:AbortSignal.timeout(12000)});
        const meta = await response.json();
        if (!response.ok || meta.ok !== true || !meta.empId ||
            credential !== token() || endpoint !== url()) return null;
        const empId = String(meta.empId).trim().toUpperCase();
        session = {token:credential, url:endpoint, owner:JSON.stringify([endpoint, empId]),
          supported:meta.backgroundUploadVersion === 1};
        return session;
      })().finally(() => { checking = null; });
      return checking;
    }

    const queue = root.P79CreateBackgroundUploadQueue({
      storage:localStorage,
      locks:navigator.locks,
      identity:() => {
        const current = active();
        return current?.supported ? current.owner : '';
      },
      submit:async (intent, owner) => {
        const current = active();
        if (!current?.supported || current.owner !== owner) throw Error('登入已變更');
        const {action, token, gcToken, userToken, ...payload} = intent.payload;
        const response = await fetch(current.url, {
          method:'POST',
          headers:{'Content-Type':'text/plain;charset=UTF-8'},
          body:JSON.stringify({...payload, token:current.token, gcToken:current.token,
            action:'backgroundUpload', operation:action,
            backgroundUpload:{id:intent.id, expectedVersion:intent.expectedVersion}}),
          cache:'no-store',
          signal:AbortSignal.timeout(45000)
        });
        if (!response.ok) throw Error('雲端暫時無法確認');
        return response.json();
      },
      publish:receipt => {
        const current = active();
        if (!current) return;
        notify(receipt);
        channel?.postMessage({owner:current.owner, receipt:{
          action:receipt.action, month:receipt.month, id:receipt.id, date:receipt.date
        }});
        const notice = {month:receipt.month || receipt.date?.slice(0, 7), at:Date.now()};
        const keys = {
          addLeaveRecord:'p79_leave_data_changed_v1',
          saveLeaveCoverAssignment:'p79_leave_data_changed_v1',
          saveOvertimeReportDirect:'p79_schedule_overtime_changed_v1',
          deleteOvertimeAssignment:'p79_schedule_overtime_changed_v1',
          syncSchedules:'port79_schedule_month_saved_v1',
          updateRecord:'port79_attendance_sync_notice_v1',
          addRecord:'port79_attendance_sync_notice_v1',
          deleteRecord:'port79_attendance_sync_notice_v1'
        };
        if (keys[receipt.action]) {
          try { localStorage.setItem(keys[receipt.action], JSON.stringify(notice)); }
          catch { /* Existing revision polling will refresh the cloud data. */ }
        }
      }
    });

    function notify(receipt) {
      root.dispatchEvent(new CustomEvent('port79-background-upload-committed', {detail:receipt}));
    }

    channel?.addEventListener('message', ({data}) => {
      if (data?.owner && data.owner === active()?.owner && data.receipt?.action) notify(data.receipt);
    });

    function render() {
      const counts = queue.progress();
      const parts = [
        ['待上傳', counts.queued], ['上傳中', counts.processing],
        ['待重試', counts.retrying], ['需核對', counts.failed], ['已完成', counts.succeeded]
      ].filter(([, count]) => count > 0);
      let status = document.getElementById('p79-background-upload-status');
      if (!status && parts.length && document.body) {
        status = document.createElement('output');
        status.id = 'p79-background-upload-status';
        status.setAttribute('role', 'status');
        status.style.cssText = 'position:fixed;bottom:12px;right:12px;z-index:70;max-width:calc(100% - 24px);padding:6px 10px;border-radius:8px;background:#172554;color:white;font:13px system-ui';
        document.body.append(status);
      }
      if (status) {
        status.hidden = !parts.length;
        const label = parts.map(([name, count]) => name + ' ' + count).join(' · ');
        if (status.textContent !== label) status.textContent = label;
      }
    }

    async function tick() {
      render();
      if (running) return running;
      if (navigator.onLine === false) return;
      if (!active() && !Object.keys(localStorage).some(key => key.startsWith(prefix))) return;
      running = (async () => {
        if (!(await resolveSession())?.supported) return;
        const operation = queue.drain();
        render();
        await operation;
      })().catch(() => {}).finally(() => {
        running = null;
        render();
      });
      return running;
    }

    root.addEventListener('online', tick);
    root.addEventListener('pageshow', tick);
    root.addEventListener('storage', event => {
      if (event.key?.startsWith(prefix)) void tick();
    });
    root.setInterval(tick, 5000);
    void tick();
    const page = {
      async enqueue(intent, credential) {
        let current;
        try { current = await resolveSession(); }
        catch { current = null; }
        if (token() !== credential) throw Error('登入已變更');
        if (!current?.supported) return false;
        const {token:storedToken, gcToken, userToken, ...payload} = intent.payload;
        await queue.enqueue({...intent, payload});
        void tick();
        return true;
      },
      async attendanceCreate(payload, system, credential) {
        if (!payload.record?.id || payload.record.source !== 'manual-admin') return null;
        const id = crypto.randomUUID();
        const queued = await page.enqueue({id, system:'attendance', target:String(payload.record.id),
          expectedVersion:'absent', payload:{...payload, system}}, credential);
        return queued ? page.waitFor(id, credential) : null;
      },
      async attendanceDelete(record, system, credential) {
        let current;
        try { current = await resolveSession(); }
        catch { current = null; }
        if (token() !== credential) throw Error('登入已變更');
        if (!current?.supported) return null;
        const date = String(record.timeStr || '').match(/^(\d{4})[-/](\d{1,2})[-/]/);
        if (!date || !record.id) throw Error('缺少原考勤月份或識別');
        const month = date[1] + '-' + date[2].padStart(2, '0');
        const address = new URL(current.url);
        for (const [key, value] of Object.entries({
          action:'getBackgroundAttendanceEditVersion', operation:'deleteRecord',
          token:credential, system, month, id:record.id
        })) address.searchParams.set(key, value);
        const response = await fetch(address, {cache:'no-store', signal:AbortSignal.timeout(12000)});
        const before = await response.json();
        if (!response.ok || !before.ok || !before.version || before.originalTimeStr !== record.timeStr ||
            before.originalEditedAt !== String(record.manuallyEditedAt || '')) {
          throw Error(before.error || '原考勤已變更，請重新載入');
        }
        const id = crypto.randomUUID();
        const queued = await page.enqueue({id, system:'attendance', target:String(record.id),
          expectedVersion:before.version, payload:{action:'deleteRecord', id:record.id, system, month}}, credential);
        if (!queued) throw Error('背景上傳版本已變更，請重新讀取');
        return page.waitFor(id, credential);
      },
      async attendanceEdit(payload, system, credential) {
        let current;
        try { current = await resolveSession(); }
        catch { current = null; }
        if (token() !== credential) throw Error('登入已變更');
        if (!current?.supported) return null;
        const month = String(payload.originalTimeStr || '').match(/^(\d{4})[-/](\d{1,2})[-/]/);
        const updated = String(payload.record?.timeStr || '').match(/^(\d{4})[-/](\d{1,2})[-/]/);
        const toMonth = match => match && match[1] + '-' + match[2].padStart(2, '0');
        if (!month || toMonth(month) !== toMonth(updated) || !payload.record?.id) return null;

        const address = new URL(current.url);
        for (const [key, value] of Object.entries({
          action:'getBackgroundAttendanceEditVersion', token:credential, system,
          month:toMonth(month), id:payload.record.id
        })) address.searchParams.set(key, value);
        const response = await fetch(address, {cache:'no-store', signal:AbortSignal.timeout(12000)});
        const before = await response.json();
        if (!response.ok || !before.ok || !before.version) throw Error(before.error || '無法核對原考勤');
        const id = crypto.randomUUID();
        const queued = await page.enqueue({id, system:'attendance', target:String(payload.record.id),
          expectedVersion:before.version, payload:{...payload, system, month:toMonth(month)}}, credential);
        if (!queued) throw Error('背景上傳版本已變更，請重新讀取');
        return page.waitFor(id, credential);
      },
      async overtimeDelete(payload, credential) {
        if (!payload.expectedReportId || !payload.expectedRevision) return null;
        const id = crypto.randomUUID();
        const queued = await page.enqueue({id, system:'overtime',
          target:payload.empId + ':' + payload.date, expectedVersion:payload.expectedRevision,
          payload:{...payload, action:'deleteOvertimeAssignment'}}, credential);
        return queued ? page.waitFor(id, credential) : null;
      },
      async overtimeReport({token, gcToken, userToken, ...payload}, credential) {
        const id = crypto.randomUUID();
        const queued = await page.enqueue({id, system:'overtime',
          target:payload.empId + ':' + payload.date, expectedVersion:payload.expectedRevision,
          payload}, credential);
        return queued ? page.waitFor(id, credential) : null;
      },
      hasPendingSchedule(clientId) {
        return queue.list().some(job => ['queued','processing'].includes(job.state) &&
          job.target.startsWith('schedule:') && JSON.parse(job.payload).payload.scheduleClientId === clientId);
      },
      async waitFor(id, credential, timeout = 90000) {
        const deadline = Date.now() + timeout;
        while (Date.now() < deadline) {
          if (token() !== credential) throw Error('登入已變更，待上傳資料已保留');
          const job = queue.list().find(entry => entry.id === id);
          if (job?.receipt) return job.receipt;
          await new Promise(resolve => setTimeout(resolve, 500));
        }
        throw Error('資料已排入背景上傳，尚未收到正式回執');
      }
    };
    return page;
  }

  root.P79StartBackgroundUploadPage = start;
})(window);
