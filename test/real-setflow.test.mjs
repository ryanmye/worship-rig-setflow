// The plugin against a REAL SetFlow host (lib/real-setflow.mjs): follower, clicker and full conductor over real
// sockets. Skipped unless SETFLOW_URL names a running SetFlow (for example http://127.0.0.1:5280). It changes that
// server's live performance, so don't point it at one in use.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { RIG_SONGS, until, sleep } from './lib/world.mjs';
import { SETFLOW_URL, TYPES, md, realWorld, stats } from './lib/real-setflow.mjs';

const skip = SETFLOW_URL ? false : 'set SETFLOW_URL to a running SetFlow host';
const SNAP = { verse: 0, chorus: 1, bridge: 2 };
const worlds = [];
let MD = null;
after(() => {
  worlds.forEach((w) => w.stop());
  if (MD) MD.close();
});
async function start(o) {
  if (!MD) MD = await md();
  const w = await realWorld({ rigSongs: RIG_SONGS.map((s) => ({ ...s })), current: 'r-other', ...o });
  worlds.push(w);
  await w.connected();
  return w;
}
const clean = (w) => {
  assert.deepEqual(w.host.invalid, [], 'every message the plugin sent is valid');
  assert.deepEqual(w.host.overRate, [], 'never over Rig\'s message bucket');
};
const sectionType = async () => {
  const st = await MD.status();
  const occ = st.state.sequence.find((o) => o.id === st.state.currentOccurrenceId);
  return occ ? TYPES[st.state.sequence.indexOf(occ) % TYPES.length] : null;
};

test('follower: song, key, cue; V C V C B C → snapshots; key change; vamp; end; next song', { skip }, async (t) => {
  const w = await start({ settings: { vamp: 'swell' } });
  await MD.start();
  await until(() => w.rig.st.current === 'r-way' && w.rig.heardKey('r-way') === 'F' && w.rig.st.cued === 'r-good',
    3000, 'Way Maker selected, in F, Goodness of God cued');
  assert.deepEqual(w.rig.names('transposeBy').map((a) => a.args), [[1]], 'E → F is +1');
  await until(() => w.follower.sf.sectionsFor === w.follower.sf.session?.id, 3000, 'sections read');
  const lat = [];
  for (const type of TYPES) {
    const before = w.rig.names('scenes.go').length;
    await MD.command('NEXT');
    const sent = MD.sent.at(-1).t;
    await until(() => w.rig.names('scenes.go').length > before && w.rig.st.scene === SNAP[type], 2000,
      `${type} → snapshot ${SNAP[type] + 1}`);
    lat.push(w.rig.names('scenes.go').at(-1).wall - sent);
  }
  t.diagnostic(`section change → scenes.go (MD POST to Rig act, ms): ${JSON.stringify(stats(lat))} ${lat}`);
  // key change mid-song: F → G is +2
  await MD.key('G');
  await until(() => w.rig.heardKey('r-way') === 'G', 2000, 'transpose to G');
  // the SetFlow tab (1.1) shows the real host's song, key and next song
  w.rigPanel.shown(true);
  await until(() => w.rigPanel.get('key')?.text === 'Key: G in SetFlow · Rig plays G', 2000, 'the panel\'s key line');
  assert.equal(w.rigPanel.get('song').text, 'Way Maker');
  assert.match(w.rigPanel.get('conn').text, /^Connected to /);
  assert.equal(w.rigPanel.get('next-song').text, 'Next: Goodness of God (Bb)');
  assert.deepEqual(w.rig.names('transposeBy').map((a) => a.args), [[1], [2]]);
  // REPEAT (the chorus again), JUMP to the bridge, PREVIOUS
  await MD.command('REPEAT');
  await sleep(100);
  assert.equal(w.rig.st.scene, 1, 'a repeat of the chorus keeps snapshot 2');
  const st = await MD.status();
  const bridgeSec = st.state.sequence.find((o, i) => TYPES[i] === 'bridge').sectionId;
  await MD.command('JUMP', { sectionId: bridgeSec });
  await until(() => w.rig.st.scene === 2, 2000, 'jump to the bridge → snapshot 3');
  await MD.command('PREVIOUS');
  await until(async () => w.rig.st.scene === SNAP[await sectionType()], 2000, 'previous');
  // VAMP with the swell setting
  await MD.command('VAMP');
  await until(() => w.rig.st.swell === true, 2000, 'vamp → swell on');
  await MD.command('NEXT');
  await until(() => w.rig.st.swell === false, 2000, 'vamp over → swell off');
  // END → a song-end fade (never PANIC)
  await MD.command('END');
  await until(() => w.rig.names('fadeOutAll').length === 1, 2000, 'end → fadeOutAll');
  assert.equal(w.rig.names('panic').length, 0);
  // NEXT after the end: SetFlow loads the setlist's next song
  const cues = w.rig.names('cueSong').length;
  await MD.command('NEXT');
  await until(() => w.rig.st.current === 'r-good' && w.rig.heardKey('r-good') === 'Bb', 3000,
    'Goodness of God selected in Bb');
  assert.equal(w.rig.names('cueSong').length, cues, 'the last song: nothing new cued');
  // the new song's first section
  await until(() => w.follower.sf.sectionsFor === w.follower.sf.session?.id, 3000, 'sections of song 2');
  await MD.command('NEXT');
  await until(() => w.rig.st.scene === 0 && w.rig.st.current === 'r-good', 2000, 'song 2 verse → snapshot 1');
  // PREVIOUS on the first section goes back a song in SetFlow now (setlist PREVIOUS, after 741b972)
  await MD.command('PREVIOUS');
  await until(() => w.rig.st.current === 'r-way', 3000, 'back to Way Maker');
  await until(() => /Way Maker/.test(w.lastStatus()?.text || ''), 2000, 'status names the song');
  // it reopens where the band left it (a new session id): its sections are read again and the snapshot follows
  await until(() => w.follower.sf.sectionsFor === w.follower.sf.session?.id, 4000, 'sections of the reopened song');
  const back = await sectionType();
  await until(() => w.rig.st.scene === SNAP[back], 2000, `reopened on a ${back} → snapshot ${SNAP[back] + 1}`);
  await until(() => w.rig.heardKey('r-way') === 'G', 2000, 'still in G (the key the MD set)');
  t.diagnostic(`status: ${JSON.stringify(w.lastStatus())}`);
  t.diagnostic(`http: ${w.net.log.filter((x) => x.dir === 'http').map((x) => `${x.method} ${new URL(x.url).pathname} ${x.status}`).join(', ')}`);
  clean(w);
});

test('clicker: the request reaches SetFlow; once the MD approves, Next / Previous move it', { skip }, async () => {
  const w = await start({ settings: { control: 'clicker' } });
  await MD.start();
  const id = w.conductor.o.clientId;
  await until(async () => (await MD.inputs()).pending.some((d) => d.clientId === id), 3000, 'pending request');
  // before approval: refused by the plugin, and it says why
  const early = await w.press('next');
  assert.equal(early.ok, false);
  await MD.approve(id);
  await until(() => w.conductor.inputs.approved.has(id), 2000, 'approved (inputs message)');
  await until(() => w.follower.sf.sectionsFor === w.follower.sf.session?.id, 3000, 'sections read');
  let r = await w.press('next');
  assert.equal(r.ok, true, JSON.stringify(r));
  await until(() => w.rig.st.scene === 0, 2000, 'verse');
  r = await w.press('next');
  assert.equal(r.ok, true, JSON.stringify(r));
  await until(() => w.rig.st.scene === 1, 2000, 'chorus');
  r = await w.press('previous');
  assert.equal(r.ok, true, JSON.stringify(r));
  await until(() => w.rig.st.scene === 0, 2000, 'back to the verse');
  for (const name of ['repeat', 'vamp', 'end', 'jump.chorus']) {
    r = await w.press(name);
    assert.equal(r.ok, false, `${name} needs full conductor`);
  }
  assert.equal((await MD.status()).controllerId, 'rig-test-md-control', 'the MD still conducts');
  await MD.revoke(id);
  clean(w);
});

test('full conductor: every command, taking control from the MD', { skip }, async (t) => {
  const w = await start({ settings: { control: 'conductor' } });
  await MD.start();
  await until(() => w.follower.sf.sectionsFor === w.follower.sf.session?.id, 3000, 'sections read');
  const id = w.conductor.o.clientId;
  const press = async (name) => {
    const r = await w.press(name);
    assert.equal(r.ok, true, `${name}: ${JSON.stringify(r)}`);
    return r;
  };
  await press('next');
  assert.equal((await MD.status()).controllerId, id, 'Rig conducts now');
  await until(() => w.rig.st.scene === 0, 2000, 'verse');
  await press('next');
  await until(() => w.rig.st.scene === 1, 2000, 'chorus');
  await press('repeat');
  let st = (await MD.status()).state;
  assert.equal(st.sequence.find((o) => o.id === st.currentOccurrenceId).origin, 'live', 'a live repeat');
  await press('jump.bridge');
  await until(() => w.rig.st.scene === 2, 2000, 'jump.bridge');
  await press('jump.verse');
  await until(() => w.rig.st.scene === 0, 2000, 'jump.verse');
  await press('jump.chorus');
  await until(() => w.rig.st.scene === 1, 2000, 'jump.chorus');
  await press('previous');
  await press('vamp');
  st = (await MD.status()).state;
  assert.equal(st.vamping, true, 'vamping');
  await press('end');
  st = (await MD.status()).state;
  assert.equal(st.status, 'ended');
  await until(() => w.rig.names('fadeOutAll').length === 1, 2000, 'end → fade');
  await press('next'); // the setlist's next song
  await until(() => w.rig.st.current === 'r-good', 3000, 'next song');
  // the MD takes control back; Rig's next press takes it again (and says so)
  await MD.control();
  await until(() => /the MD has it/.test(w.lastStatus()?.text || ''), 2000, 'status says the MD has it');
  await press('next');
  assert.equal((await MD.status()).controllerId, id);
  t.diagnostic(`stats: ${JSON.stringify(w.conductor.stats)}; status ${JSON.stringify(w.lastStatus())}`);
  clean(w);
});

test('SetFlow goes away and comes back: Rig keeps playing, the plugin reconnects', { skip }, async () => {
  const w = await start({});
  await MD.start();
  await until(() => w.rig.st.current === 'r-way', 3000, 'song');
  const acts = w.rig.acts.length;
  const opens = w.link.stats.opens;
  w.net.dropAll();
  await until(() => w.link.stats.opens > opens, 3000, 'reconnected');
  await sleep(100);
  assert.equal(w.rig.acts.slice(acts).filter((a) => a.name === 'fadeOutAll' || a.name === 'panic').length, 0);
  clean(w);
});
