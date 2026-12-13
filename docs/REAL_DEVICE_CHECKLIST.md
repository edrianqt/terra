# Real-device checklist (Phase 8)

Automated tests run in headless Chromium with **software** WebGL (SwiftShader). Frame rate, GPU memory and in-app browser behaviour need real hardware. Record each result in `docs/TEST_REPORT.md` with the device, OS, browser and date. Leave a check unrun rather than guessing.

## Frame rate (target: 30 FPS phone, 50 FPS desktop)

1. Open https://terra.edrian.dev/monitor?layers=earthquakes,wildfires,weather&w=24h
2. Wait until the status says LIVE and wind particles move.
3. Measure FPS for 10 s while slowly dragging the globe.
   - Desktop Chrome: DevTools → More tools → Rendering → **Frame Rendering Stats**.
   - Android Chrome: enable USB debugging and use the same panel from `chrome://inspect`, or use the developer option "Profile HWUI rendering".
   - iPhone Safari: Mac Safari → Develop → [device] → Timelines → Rendering Frames.
4. Repeat on `/` (landing hologram) and `/observe` (before/after imagery).

| Device | OS / browser | `/monitor` FPS | `/` FPS | `/observe` FPS | Date |
|---|---|---|---|---|---|
| | | | | | |

## Facebook / Messenger in-app browsers (guide §12 "Visual")

Send yourself https://terra.edrian.dev in Messenger, then open it from Messenger and from a Facebook post (Android and iPhone):

- [ ] Landing loads; the globe renders (not the "WebGL is not available" message).
- [ ] Tapping the globe opens `/monitor` at that spot.
- [ ] On `/monitor`: Layers opens the drawer, the panel handle expands and collapses the list, and an event can be selected.
- [ ] Nothing scrolls sideways; the bottom bar and the timeline are not hidden behind the in-app browser's toolbar.
- [ ] `/philippines` → Download CSV either downloads or shows the in-app browser's "open in browser" prompt. Note which. In-app browsers often block downloads.
- [ ] Rotate to landscape and back: the layout recovers.

## Assistive technology (spot checks)

- [ ] VoiceOver (iOS) or TalkBack (Android) on `/monitor`: event list items read as "magnitude 4.6, …", and the drawer announces as a dialog.
- [ ] Windows High Contrast / forced colours: charts on `/analytics` stay visible (bars fall back to the text colour).
