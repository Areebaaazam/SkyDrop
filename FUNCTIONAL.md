# SkyDrop functional checkpoint

The accepted side-by-side release is tagged `signature-comparison-accepted` (`5fb02bf`). The [Precision fallback](https://techrookies.nextlevel.ae/skydrop-precision/) remains separate. This branch does not replace either release or start the final UI pass.

- **Atlas:** the 2D map and fictional orthographic 3D map share simulator positions and path geometry. Orbit, zoom, follow and reset affect projection only. The atlas does not use real geographic data or perform 3D obstacle avoidance.
- **Replay:** choose a saved record or the recorded judge fixture. The scrubber and playback move by stored event, not invented intermediate positions. The route section shows recorded plans, the latest approved route and the saved outcome. Telemetry is the latest recorded sample at or before the event; events sharing a timestamp share that sample. Replay does not run the live mission clock or write to storage.
- **Navigation:** Comparison, Replay and Judge Demo are direct links. The logo and Back to SkyDrop still open the entrance. Paused recovery and the rest of the saved mission survive navigation.

## Verification

- `npm test`: 62 passing tests.
- The Playwright harness can run `scripts/functional-browser-qa.js` via `browser_browser_run_code_unsafe` using its `filename` parameter, with the dev server on port 4000. It passed 204 assertions across 1440 px and 390 px Chromium viewports. These include comparison pause, restart and byte-exact isolation; exact 2D/3D position and route parity; orbit, zoom, follow and reset; recorded telemetry and the replay scrubber; read-only replay; navigation and persistence; recovery approval; and a forced WebGL2 fallback. The mobile result is browser emulation, not a physical-device test.
- `npm run build -- --base=/skydrop-functional/`: passed. The existing non-blocking warning for the size of the optional 3D chunk remains.
- `node scripts/benchmark.mjs --json`: identical to the accepted release (`SHA-256 0620186596405f1a1673d0167b7dc49225a8495d89f090d95c93f83be9a65c59`).
- No dependency or core simulator changes. No blocking bugs found in the verified flows. Final visual and animation review is out of scope.
