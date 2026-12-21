// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ryan Ye
//
// Copied from the plugin SDK's test/lib/fake-host.mjs (worship-rig-plugin-sdk, MIT). Its import paths changed:
// schema-lite and the messages schema are test/vendor/'s copies of the SDK's files, and the SDK is the plugin's own
// copy. And one option was added (SetFlow 1.1): `checkCall(m)` checks calls beyond the schema (panel.set,
// panel.update and settings.set against PANEL.md's rules and Rig's string caps: test/lib/fake-panel.mjs).
//
// A fake Rig host for tests: a channel the SDK can use, which checks every message the plugin sends against
// spec/messages.schema.json (the plugin → host entry point) and the 64 KiB limit, optionally enforces Rig's
// 100 a second, burst 200 bucket, and answers calls from a table of method handlers.

import { readFileSync } from 'node:fs';
import { compile, formatErrors } from '../vendor/schema-lite.mjs';
import { TokenBucket, LIMITS } from '../../plugin/rig-plugin.js';

const schemaUrl = new URL('../vendor/messages.schema.json', import.meta.url);
const schema = JSON.parse(readFileSync(schemaUrl, 'utf8'));
const validateMessage = compile(schema, { entry: '#/$defs/fromPlugin' });

export class FakeHost {
  /** @param {{methods?: object, autoWelcome?: object|false, bucket?: boolean}} [o] */
  constructor({ methods = {}, autoWelcome = false, bucket = false, checkCall = null } = {}) {
    this.checkCall = checkCall; // (m) => more errors for a call it checks (beside the schema's), or null
    this.sent = [];        // messages from the plugin, parsed
    this.invalid = [];     // schema failures
    this.methods = methods;
    this.autoWelcome = autoWelcome;
    this._deliver = null;
    this._waiters = [];
    this._nextId = 1;
    this._pending = new Map();
    this._taken = new Set(); // messages already handed out by next()
    // Rig's per-plugin bucket (spec §12); every message over it is recorded as a violation
    this.bucket = bucket ? new TokenBucket(LIMITS.messageBurst, LIMITS.messagesPerSecond) : null;
    this.overRate = [];
    this.channel = {
      send: (text) => this._fromPlugin(text),
      onMessage: (fn) => { this._deliver = fn; },
    };
  }

  _fromPlugin(text) {
    if (typeof text !== 'string') throw new Error('the SDK must send JSON text');
    const m = JSON.parse(text);
    const r = validateMessage(m);
    const own = (this.checkCall && m.t === 'call' && this.checkCall(m)) || [];
    const bytes = Buffer.byteLength(text, 'utf8');
    const chunk = m.t === 'call' && m.method === 'out.write';
    if (!r.valid || own.length) this.invalid.push({ m, errors: [...(r.valid ? [] : formatErrors(r.errors)), ...own] });
    if (bytes > 65536 && !chunk) this.invalid.push({ m: m.t, errors: [`${bytes} bytes`] });
    if (this.bucket && !this.bucket.take()) this.overRate.push(m);
    this.sent.push(m);
    for (const w of [...this._waiters]) {
      if (w.match(m)) {
        this._waiters.splice(this._waiters.indexOf(w), 1);
        this._taken.add(m);
        w.resolve(m);
        break;
      }
    }
    if (m.t === 'hello' && this.autoWelcome) {
      this.send({ t: 'welcome', api: '1.0', rig: '2.0.0', grants: {}, settings: {}, limits: { chunk: 1048576 },
        ...this.autoWelcome });
    }
    if (m.t === 'call' && Object.hasOwn(this.methods, m.method)) this._answer(m);
    if (m.t === 'result' && this._pending.has(m.id)) {
      this._pending.get(m.id)(m);
      this._pending.delete(m.id);
    }
  }

  async _answer(m) {
    try {
      const value = await this.methods[m.method](m.args || {}, m);
      if (value === undefined) return; // the test answers by hand
      this.send({ t: 'result', id: m.id, ok: true, value });
    } catch (e) {
      this.send({ t: 'result', id: m.id, ok: false, error: { code: e.code || 'failed', message: e.message } });
    }
  }

  /** Deliver a message to the plugin, in its own task (as callAsyncJavaScript would). */
  send(msg) {
    const text = typeof msg === 'string' ? msg : JSON.stringify({ v: 1, ...msg });
    setImmediate(() => this._deliver(text));
  }

  /** The first message from the plugin not yet handed out that matches (a `t` string or a predicate), or wait. */
  next(match, timeoutMs = 3000) {
    const fn = typeof match === 'function' ? match : (m) => m.t === match;
    const already = this.sent.find((m) => !this._taken.has(m) && fn(m));
    if (already) {
      this._taken.add(already);
      return Promise.resolve(already);
    }
    return new Promise((resolve, reject) => {
      const w = { match: fn, resolve: (m) => { clearTimeout(timer); resolve(m); } };
      const timer = setTimeout(() => {
        this._waiters.splice(this._waiters.indexOf(w), 1);
        reject(new Error(`no ${match} from the plugin`));
      }, timeoutMs);
      this._waiters.push(w);
    });
  }

  /** Call a host → plugin method; resolves with the result message. */
  call(method, args) {
    const id = this._nextId++;
    return new Promise((resolve) => {
      this._pending.set(id, resolve);
      this.send({ t: 'call', id, method, args });
    });
  }
}

/** Turn a callback-free wait into a tick. */
export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
