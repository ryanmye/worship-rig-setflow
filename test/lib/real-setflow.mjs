// The plugin against a real SetFlow host (not fake-setflow): Rig's net broker stood in by Node's own WebSocket and
// fetch, so every message and request goes over a real socket to a SetFlow server the tester runs. No SetFlow code
// is here (it has no licence, DECISIONS D39): it is driven through its documented HTTP API only, like its Control
// View would.
//
// SETFLOW_URL=http://127.0.0.1:5280 node --test test/real-setflow.test.mjs
// Without SETFLOW_URL the tests are skipped. The server's library gains the two songs below (imported once, found by
// title after that) and a setlist per run; a run replaces whatever performance is live on it.
import { FakeHost } from './fake-host.mjs';
import { fakePanel } from './fake-panel.mjs';
import { fakeRig } from './fake-rig.mjs';
import { MANIFEST, defaults, until } from './world.mjs';
import { createPlugin } from '../../plugin/rig-plugin.js';
import { run } from '../../plugin/lib/plugin.js';

export const SETFLOW_URL = process.env.SETFLOW_URL || '';
export const MD_ID = 'rig-test-md-control';

/** Two charts written for this test (placeholder lyrics), with verse / chorus / bridge sections. */
const CHART = (title, key) => [`{title: ${title}}`, `{key: ${key}}`, '{tempo: 72}', '',
  '{comment: Verse 1}', `[${key}]la la la`, '', '{comment: Chorus}', `[${key}]lo lo lo`, '',
  '{comment: Bridge}', `[${key}]li li li`, ''].join('\n');
export const SONGS = [{ title: 'Way Maker', key: 'F' }, { title: 'Goodness of God', key: 'Bb' }];
/** SetFlow plays V1 C V1 C B C. */
export const MAP = 'V1 → C → V1 → C → B → C';
export const TYPES = ['verse', 'chorus', 'verse', 'chorus', 'bridge', 'chorus'];

async function api(method, path, body) {
  const r = await fetch(SETFLOW_URL + path, { method, headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined });
  const json = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${json && json.error}`);
  return json;
}

/**
 * The MD's side: songs, a setlist and its service, commands as the conductor (HTTP, as Control View sends them).
 * `sent` has the wall time of each change the MD made, for the latency numbers.
 */
export async function md() {
  const have = await api('GET', '/api/songs');
  const items = [];
  for (const s of SONGS) {
    let song = have.find((x) => x.title === s.title);
    if (!song) song = (await api('POST', '/api/songs', { text: CHART(s.title, s.key) })).song;
    const detail = await api('GET', `/api/songs/${song.id}`);
    let arr = detail.arrangements.find((a) => a.name === 'Rig test');
    if (!arr) arr = await api('POST', `/api/songs/${song.id}/arrangements`, { name: 'Rig test', songMap: MAP });
    items.push({ songId: song.id, arrangementId: arr.id });
  }
  const setlist = await api('POST', '/api/setlists', { name: `Rig test ${Date.now()}`, items });
  // a Control View socket, so the MD may approve clicker inputs before a song is loaded
  const ws = new WebSocket(SETFLOW_URL.replace(/^http/, 'ws') + '/ws');
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  ws.send(JSON.stringify({ type: 'hello', clientId: MD_ID, role: 'control' }));
  let n = 0;
  const m = {
    setlist,
    items,
    sent: [],
    ws,
    status: () => api('GET', '/api/session'),
    start: () => api('POST', '/api/service/start', { setlistId: setlist.id, controllerId: MD_ID }),
    /** Take conducting back (Rig's full-conductor press took it). */
    control: () => api('POST', '/api/session/control', { controllerId: MD_ID }),
    async command(type, more = {}) {
      const st = await api('GET', '/api/session');
      if (st.controllerId !== MD_ID) await m.control();
      const s = (await api('GET', '/api/session')).state;
      const t = Date.now();
      const ack = await api('POST', '/api/session/commands', { commandId: `md-${Date.now()}-${++n}`,
        sessionId: s.sessionId, expectedRevision: s.revision, source: 'web', controllerId: MD_ID,
        command: { type, ...more } });
      if (!ack.accepted) throw new Error(`${type}: ${ack.reason} ${ack.message}`);
      m.sent.push({ type, t });
      return ack;
    },
    async key(performanceKey) {
      const st = await api('GET', '/api/session');
      if (st.controllerId !== MD_ID) await m.control();
      return api('POST', '/api/session/key', { controllerId: MD_ID, performanceKey });
    },
    approve: (clientId) => api('POST', '/api/inputs/approve', { controllerId: MD_ID, clientId }),
    revoke: (clientId) => api('POST', '/api/inputs/revoke', { controllerId: MD_ID, clientId }),
    inputs: () => api('GET', '/api/inputs'),
    close: () => ws.close(),
  };
  return m;
}

/**
 * Rig's net broker for this plugin over real sockets: net.ws.open / send / close and net.http, events as
 * net.ws.message / net.ws.closed. Messages that arrive before the open's answer is delivered wait for it (Rig's broker
 * answers the open before it reads).
 */
function realBroker() {
  let host = null;
  let n = 0;
  const socks = new Map();
  const log = []; // {dir, sock?, text?, url?, method?, status?, at}
  const ev = (name, data) => host.send({ t: 'event', name, data });
  const methods = {
    'net.ws.open': ({ url }) => new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const sock = `w${++n}`;
      const early = [];
      let ready = false;
      ws.onopen = () => {
        socks.set(sock, ws);
        log.push({ dir: 'open', url, at: Date.now() });
        resolve({ sock });
        setTimeout(() => {
          ready = true;
          early.splice(0).forEach((t) => ev('net.ws.message', { sock, text: t }));
        }, 5);
      };
      ws.onmessage = (e) => {
        log.push({ dir: 'in', sock, text: String(e.data), at: Date.now() });
        if (ready) ev('net.ws.message', { sock, text: String(e.data) });
        else early.push(String(e.data));
      };
      ws.onerror = () => {
        if (!socks.has(sock)) reject(Object.assign(new Error('connection failed'), { code: 'failed' }));
      };
      ws.onclose = (e) => {
        if (!socks.delete(sock)) return;
        ev('net.ws.closed', { sock, code: e.code, reason: e.reason || '' });
      };
    }),
    'net.ws.send': ({ sock, text }) => {
      const ws = socks.get(sock);
      if (!ws) throw Object.assign(new Error('not open'), { code: 'scope' });
      log.push({ dir: 'out', sock, text, at: Date.now() });
      ws.send(text);
      return null;
    },
    'net.ws.close': ({ sock }) => {
      const ws = socks.get(sock);
      socks.delete(sock);
      if (ws) ws.close();
      return null;
    },
    'net.http': async ({ url, method = 'GET', headers, body }) => {
      const r = await fetch(url, { method, headers, body });
      const text = await r.text();
      log.push({ dir: 'http', method, url, status: r.status, at: Date.now() });
      return { status: r.status, headers: { 'content-type': r.headers.get('content-type') || '' }, body: text };
    },
  };
  return {
    methods,
    log,
    attach(h) {
      host = h;
    },
    /** Drop every socket as the network would. */
    dropAll() {
      for (const ws of socks.values()) ws.close();
    },
    stop() {
      for (const ws of [...socks.values()]) ws.close();
      socks.clear();
    },
  };
}

/** The plugin, a fake Rig and the real-socket broker; settings over the manifest's defaults. */
export async function realWorld({ rigSongs, current, settings = {}, loadMs = 15 }) {
  const rig = fakeRig({ songs: rigSongs, current, loadMs, granted: MANIFEST.permissions.actions });
  const net = realBroker();
  const panel = fakePanel();
  const host = new FakeHost({ methods: { ...rig.methods, ...net.methods, ...panel.methods }, bucket: true,
    checkCall: panel.checkCall,
    autoWelcome: { rig: '2.1.0', grants: { ...MANIFEST.permissions },
      settings: { host: new URL(SETFLOW_URL).hostname, ...defaults(), ...settings }, limits: {} } });
  rig.attach(host);
  net.attach(host);
  const plugin = createPlugin({ id: MANIFEST.id, version: MANIFEST.version, api: MANIFEST.api, channel: host.channel });
  panel.attach(host, plugin);
  const parts = await run(plugin, { backoff: [50, 100, 200] });
  const lastStatus = () => host.sent.filter((m) => m.t === 'status').pop();
  return { rig, net, host, plugin, ...parts, rigPanel: panel, lastStatus,
    settings(more) {
      host.send({ t: 'event', name: 'settings.changed', data: { ...plugin.settings, ...more } });
    },
    press: (name) => host.call('action.invoke', { name }),
    stop() {
      parts.link.stop();
      net.stop();
    },
    connected: () => until(() => parts.link.state === 'open', 3000, 'connected to SetFlow'),
  };
}

/** p50 / p95 / max of a list of numbers (ms). */
export function stats(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
  return { n: s.length, p50: q(0.5), p95: q(0.95), max: s[s.length - 1] };
}
