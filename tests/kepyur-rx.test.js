const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isKepyurAdapter,
  parseKepyurChannels,
  formatKepyurStatus,
  createKepyurRadio,
} = require('../kepyur-rx.js');

test('isKepyurAdapter matches supported RTL8812BU USB IDs', () => {
  assert.equal(isKepyurAdapter({ vendorId: 0x2357, productId: 0x0115 }), true);
  assert.equal(isKepyurAdapter({ vendorId: 0x2357, productId: 0x012d }), true);
  assert.equal(isKepyurAdapter({ vendorId: 0x2357, productId: 0x0138 }), true);
  assert.equal(isKepyurAdapter({ vendorId: 0x0bda, productId: 0xb812 }), true);
  assert.equal(isKepyurAdapter({ vendorId: 0x1234, productId: 0x5678 }), false);
  assert.equal(isKepyurAdapter(null), false);
});

test('parseKepyurChannels parses valid channel arrays and rejects invalid input', () => {
  const chans = parseKepyurChannels('[{"name":"R1","mhz":5658},{"name":"bad"}]');
  assert.deepEqual(chans, [{ name: 'R1', mhz: 5658 }]);
  assert.deepEqual(parseKepyurChannels('not json'), []);
});

test('formatKepyurStatus summarizes frequency, mode, and fps', () => {
  assert.equal(
    formatKepyurStatus({ hz: 5658000000, mode: 'watch', fps: 59.9 }),
    'Wi-Fi SDR · 5658 MHz · watch · 60 fps'
  );
  assert.equal(formatKepyurStatus(null), 'Wi-Fi SDR');
});

test('createKepyurRadio resolves ready and pairs cmd replies', async () => {
  const posted = [];
  const worker = {
    postMessage(msg) {
      posted.push(msg);
      if (msg.t === 'cmd' && msg.text === 'open') {
        worker.onmessage({
          data: { t: 'ev', json: JSON.stringify({ ev: 'reply', cmd: 'open', ok: true, text: 'ok' }) },
        });
      }
    },
  };
  const radio = createKepyurRadio(worker, { timeoutMs: 500, readyMs: 500 });
  worker.onmessage({ data: { t: 'ready' } });
  await radio.ready();
  const res = await radio.cmd('open');
  assert.deepEqual(res, { ok: true, text: 'ok' });
  assert.deepEqual(posted, [{ t: 'cmd', text: 'open' }]);
});
