const KEPYUR_ADAPTERS = [
  { vendorId: 0x2357, productId: 0x0115 }, // TP-Link Archer T4U v3
  { vendorId: 0x2357, productId: 0x012d }, // TP-Link Archer T3U
  { vendorId: 0x2357, productId: 0x0138 }, // TP-Link Archer T3U Plus
  { vendorId: 0x0bda, productId: 0xb812 }, // Generic RTL8812BU
];

function isKepyurAdapter(device) {
  if (!device) return false;
  return KEPYUR_ADAPTERS.some(
    (a) => a.vendorId === device.vendorId && a.productId === device.productId
  );
}

function parseKepyurChannels(text) {
  try {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c) => c && typeof c.name === 'string' && Number.isFinite(Number(c.mhz))
    );
  } catch {
    return [];
  }
}

function formatKepyurStatus(st) {
  if (!st || typeof st !== 'object') return 'Wi-Fi SDR';
  const parts = [];
  if (Number.isFinite(st.hz) && st.hz > 0) {
    parts.push(`${Math.round(st.hz / 1e6)} MHz`);
  }
  if (st.mode) parts.push(String(st.mode));
  if (Number.isFinite(st.snr)) parts.push(`SNR ${st.snr.toFixed(1)} dB`);
  if (Number.isFinite(st.fps) && st.fps > 0) parts.push(`${Math.round(st.fps)} fps`);
  return parts.length ? `Wi-Fi SDR · ${parts.join(' · ')}` : 'Wi-Fi SDR';
}

function createKepyurRadio(worker, { timeoutMs = 15000, readyMs = 30000 } = {}) {
  const waiting = new Map();
  const handlers = {};
  const fire = (type, value) => (handlers[type] ?? []).forEach((fn) => fn(value));
  let readyResolve;
  const readyPromise = new Promise((resolve) => {
    readyResolve = resolve;
  });
  let fatal = null;

  const failPending = (reason) => {
    for (const q of waiting.values()) {
      while (q.length) {
        const w = q.shift();
        clearTimeout(w.timer);
        w.reject(new Error(reason));
      }
    }
  };

  worker.onmessage = ({ data: m }) => {
    if (!m) return;
    if (m.t === 'painted') {
      fire('painted', m);
    } else if (m.t === 'ev') {
      const ev = typeof m.json === 'string' ? JSON.parse(m.json) : m.json;
      if (ev.ev === 'reply') {
        fire('log', `< ${ev.cmd}: ${ev.text}`);
        const q = waiting.get(ev.cmd);
        const w = q?.shift();
        if (w) {
          clearTimeout(w.timer);
          w.resolve({ ok: ev.ok, text: ev.text });
        }
      } else {
        fire(ev.ev, ev);
      }
    } else if (m.t === 'log') {
      fire('log', m.text);
    } else if (m.t === 'ready') {
      readyResolve(true);
    } else if (m.t === 'fatal') {
      fatal = m.msg;
      fire('fatal', m.msg);
      failPending(fatal);
      readyResolve(false);
    }
  };

  worker.onerror = (e) => {
    fatal = e?.message || 'the receiver stopped';
    fire('fatal', fatal);
    failPending(fatal);
    readyResolve(false);
  };

  return {
    cmd(text) {
      const op = text.split(' ')[0];
      fire('log', `> ${text}`);
      return new Promise((resolve, reject) => {
        const w = { resolve, reject, timer: 0 };
        w.timer = setTimeout(() => {
          const q = waiting.get(op);
          const idx = q ? q.indexOf(w) : -1;
          if (idx >= 0) q.splice(idx, 1);
          reject(new Error(`timeout: ${op}`));
        }, timeoutMs);
        if (!waiting.has(op)) waiting.set(op, []);
        waiting.get(op).push(w);
        worker.postMessage({ t: 'cmd', text });
      });
    },
    async ready() {
      let timer;
      const ok = await Promise.race([
        readyPromise,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), readyMs);
        }),
      ]);
      clearTimeout(timer);
      if (ok === true) return;
      throw new Error(fatal ?? 'the receiver did not start');
    },
    on(type, fn) {
      (handlers[type] ??= []).push(fn);
    },
    post(msg, transfer) {
      worker.postMessage(msg, transfer);
    },
    terminate() {
      failPending('terminated');
      worker.terminate?.();
    },
  };
}

if (typeof module !== 'undefined') {
  module.exports = {
    KEPYUR_ADAPTERS,
    isKepyurAdapter,
    parseKepyurChannels,
    formatKepyurStatus,
    createKepyurRadio,
  };
}
