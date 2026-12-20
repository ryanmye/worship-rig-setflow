# SetFlow for Worship Rig

A [Worship Rig](https://github.com/ryanmye/worship-rig) plugin that follows [SetFlow](https://github.com/andteklin/setflow)
on your network, so the keys rig keeps up with the music director without anyone touching it.

When SetFlow moves on, Rig follows:

- **Song:** SetFlow loads a song and Rig selects the matching one, by a link you set or by title.
- **Key:** SetFlow's performance key becomes Rig's transpose.
- **Sections:** a verse, chorus or bridge switches to the snapshot you mapped to it (verse = 1, chorus = 2, bridge = 3
  by default).
- **Vamp:** Rig holds the snapshot or swells the pad, whichever you choose.
- **End:** a song-end fade over the time you set. It never cuts the sound.
- **Next song:** the set list's next song is cued in Rig.

It acts only when SetFlow changes something, so you can still pick a song, transpose or change snapshot by hand
between changes. If SetFlow drops off the network, Rig keeps playing what it was playing.

Optionally, a pedal or MIDI Learn can drive SetFlow. **Clicker** sends Next and Previous once the MD approves Rig in
SetFlow's Control View. **Full conductor** sends every command (Next, Previous, Repeat, Vamp, End, Jump to a
section) and takes over as SetFlow's conductor; SetFlow has no login, so this is off by default and shows on Rig's
status line while it is on.

## Install

You need **Worship Rig 2.1 or later**, and SetFlow running on **another computer** on the **same network** as the Rig
Mac. Rig never connects to its own Mac, so SetFlow can't run on the Rig Mac itself.

1. In Rig, open **Settings › Plugins › Available** and install **SetFlow**.
2. Read the permission sheet and enable it.
3. In the plugin's settings, enter the address of the computer running SetFlow (for example `192.168.1.20`). Rig
   connects to it on SetFlow's port, 5280, on your local network only.

It asks to see the current song, snapshot, set list and your library's song list; to pick and cue songs, change
snapshot, transpose, swell and fade out; to connect to the SetFlow address you enter; to add eight SetFlow controls
to MIDI Learn and pedals; and to show short messages.

SetFlow is a separate project by its own author. This plugin only talks to SetFlow's network API (its WebSocket and
HTTP endpoints); none of SetFlow's code is here.

## This repository

```text
plugin/            the plugin, exactly as released: manifest.json, main.js, lib/, LICENSE, and rig-plugin.js
                   (the Worship Rig plugin SDK, MIT, copied byte for byte)
test/              node --test: the follower and conductor end to end against a fake Rig host, a fake Rig and a
                   fake SetFlow (written from its protocol), plus unit tests and the package checks
test/vendor/       the SDK's schema checker and the 1.0 schemas (MIT), for the tests
scripts/release.sh the release command
```

```sh
npm test            # Node 22 or later; no install step, there are no dependencies
SETFLOW_URL=http://127.0.0.1:5280 node --test test/real-setflow.test.mjs   # against a real SetFlow you run
```

`test/real-setflow.test.mjs` runs the same plugin over real sockets against a running SetFlow host (it is skipped
without `SETFLOW_URL`). It adds two test songs and a setlist to that host's library and replaces its live
performance, so use a scratch SetFlow (`SETFLOW_DATA=<empty folder>`).

Comments that cite decisions (D39), lanes (PL7, PL8), reviews or `native/docs/...` refer to the Worship Rig
repository. Tests that need Rig's own code, such as the permission sheet's wording, the actions Rig grants to
integrations and the MIDI Learn wiring, stay there.

## Releasing

Releases are signed with Worship Rig's key, on the owner's machine, with the
[plugin SDK](https://github.com/ryanmye/worship-rig-plugin-sdk)'s `tools/release-plugin.sh`. With the SDK and a
worship-rig checkout beside this repository:

```sh
# bump "version" in plugin/manifest.json and PLUGIN_VERSION in plugin/main.js, commit and push, then
scripts/release.sh --dry-run <private.pem>                 # sign, pack, verify and a catalogue update, all local
scripts/release.sh <private.pem> [worship-rig checkout]   # the same, then asks y/N before publishing
```

A real run creates the GitHub release `v<version>` here with `com.ryanmye.setflow-<version>.zip` attached, checks the
uploaded file, and writes the signed catalogue to `docs/site/plugins/index.json` in the worship-rig checkout. It
leaves that commit and push to you. `RIG_PLUGIN_SDK=/path/to/sdk` points it at the SDK elsewhere.

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE): free to use, change and share for any noncommercial purpose, including use by
churches and other charitable organisations. `plugin/rig-plugin.js` and `test/vendor/` are the SDK's, under MIT.
