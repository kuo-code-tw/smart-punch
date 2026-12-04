(function () {
    'use strict';

    const prefix = 'port79_session_pending_v1:';
    let endpoint = '';
    let flushing = false;
    let timer;
    const memory = new Map();

    function pending() {
        const entries = new Map(memory);
        try {
            for (const key of Object.keys(localStorage)) {
                if (!key.startsWith(prefix)) continue;
                try {
                    const event = JSON.parse(localStorage.getItem(key));
                    if (event?.id) entries.set(event.id, event);
                } catch (error) { console.warn('待同步登入紀錄格式錯誤', error); }
            }
        } catch (error) {
            console.warn('讀取待同步登入紀錄失敗', error);
        }
        return [...entries.values()];
    }

    async function send(body) {
        const controller = new AbortController();
        const deadline = setTimeout(() => controller.abort(), 15000);
        try {
            const response = await fetch(endpoint, {
                method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'},
                body: JSON.stringify(body), keepalive: true, signal: controller.signal
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return await response.json();
        } finally {
            clearTimeout(deadline);
        }
    }

    function removeStoredEvent(key) {
        try { localStorage.removeItem(key); }
        catch (error) { console.warn('無法清除已確認的登入紀錄', error); }
    }

    async function upload(event) {
        const key = prefix + event.id;
        const post = async () => {
            if (!memory.has(event.id) && !localStorage.getItem(key)) return;
            const result = await send({action: 'logSession', session: event});
            if (result?.ok === true && !result.localOnly && !result.queued && !result.ignored && String(result.id) === event.id) {
                memory.delete(event.id);
                removeStoredEvent(key);
            }
        };
        if (navigator.locks?.request) {
            await navigator.locks.request(key, {ifAvailable: true}, lock => lock ? post() : undefined);
        } else {
            await post();
        }
    }

    async function flush() {
        if (flushing || !endpoint || navigator.onLine === false) return;
        flushing = true;
        clearTimeout(timer);
        try {
            for (const event of pending()) {
                try { await upload(event); }
                catch (error) { console.warn('登入紀錄待補傳', error); break; }
            }
        } finally {
            flushing = false;
            if (pending().length) timer = setTimeout(flush, 30000);
        }
    }

    window.Port79SessionAudit = {
        start(url) {
            if (url) endpoint = url;
            void flush();
        },
        record(event, url) {
            try { localStorage.setItem(prefix + event.id, JSON.stringify(event)); }
            catch (error) {
                memory.set(event.id, event);
                console.warn('登入紀錄暫存失敗', error);
            }
            this.start(url);
        }
    };
    window.addEventListener('online', flush);
    window.addEventListener('pageshow', flush);
})();
