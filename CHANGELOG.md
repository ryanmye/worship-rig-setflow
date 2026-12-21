# Changelog

## 1.1.0 (for Worship Rig 2.2)

- **A SetFlow tab in Perform's sidebar** (plugin API 1.1 `panel`). It shows the connection (connected, waiting, or
  not reachable and why) and the SetFlow host; the song, section, SetFlow's performance key next to Rig's key, and
  the next song; the Follow the song and Follow the key switches; and the control buttons (Previous, Next, Repeat,
  Vamp, End, Jump to Verse, Chorus or Bridge). Buttons the `control` setting doesn't allow are greyed, with the
  reason. Before a host is set, the tab says to set it in Settings › Plugins › SetFlow.
- The tab's switches are the plugin's own settings, written with `settings.set`, so the tab and the Settings form
  always agree. On a Rig that refuses `settings.set`, a switch holds until the plugin restarts or the form changes
  that setting.
- The tab sends only what changed: changes are gathered for 100 ms, kept under Rig's limits, and held while the tab
  is hidden.
- Manifest: `api` 1.1, `minRig` 2.2.0, a `panel` block (title "SetFlow") and the `panel` permission.
- The bundled SDK is the complete API 1.1 SDK (`panel` and `setSettings`, which this plugin uses, and `play` and
  `setlist`).

## 1.0.1 (Worship Rig 2.1)

- SetFlow can run on the Rig Mac itself (127.0.0.1). When Rig refuses an address, the status line shows Rig's own
  reason.

## 1.0.0 (Worship Rig 2.1)

- First release: follows SetFlow's song, performance key, sections, vamp, end and next song; optional pedal and MIDI
  Learn control (Clicker or Full conductor).
