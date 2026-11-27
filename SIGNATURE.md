# SkyDrop — Signature Experience

The experiment starts from `a2bf147`. It does not replace the [Precision preview](https://techrookies.nextlevel.ae/skydrop-precision/). All aircraft, telemetry and places are fictional. The four specialists are rules, not trained AI, and lab receipt does not establish sample acceptance.

## Three-minute walkthrough

1. **0:00–0:30 · Product and evidence.** Start at the entrance. Click **Inspect payload** and show the six conceptual callouts. Scroll to **Designed for disruption. Tested against it.** These are paired synthetic results; no operational performance is implied.
2. **0:30–1:15 · Same mission. Different decisions.** Click **Watch the comparison**, then **Run comparison**. Both lanes use the exact same verified five-second drain fixture. Use **Proposal**, **Approval**, or **Receipt** to jump to the key events. The static control stops at T+5.000 s; adaptive records receipt at Summit at T+41.683 s in the simulator. Approval is scripted only in this comparison, and the static control is not a commercial system.
3. **1:15–2:15 · Live recovery.** Open **Overview → Judge demo → Prepare adaptive diversion**, evaluate, and dispatch. In Live Monitoring switch to **Isometric 3D**. Orbit and reset after the drone pauses. The approved route does not appear until you click **Approve recommended**. The fictional city and heights are illustrative, not obstacle-avoidance input.
4. **2:15–3:00 · Replay and benchmark.** Open **Overview → Judge demo → Watch a recorded mission**. The default fixture is a read-only recording of the actual adaptive run, so you can show it before the live flight finishes. Open **Experimental benchmark** from Judge demo and click **Run benchmark** for the larger synthetic comparison. If a prepared flight is still running, finish or stop it before entering a new one.

## Technical boundaries

- The approved Precision mark and drone silhouette were retained. Hero callouts are projected onto the model and describe conceptual hardware only. The static image remains available for reduced-motion or failed 3D initialization.
- The atlas uses a bounded orbitable orthographic SVG projection, not a second WebGL renderer, a second simulator, or photogrammetric data. No uploaded terrain asset was available. The projected marker, overlays and stored paths use identical simulator coordinates. The 2D view remains available.
- Replay shows recorded event entries and the last saved sample at or before each timestamp, with no fabricated positions. A later saved recovery proposal is explicitly labeled as the latest saved recommendation, not reconstructed history. Replay does not call `api.list()` or change the live store.
- `node scripts/signature-evidence.mjs` refreshes the homepage evidence from the actual benchmark and a passing test run. Production uses the tiny verified snapshot rather than eagerly loading the benchmark. No dependencies were added.
- Run `npm test`, `npm run build`, and `node scripts/benchmark.mjs --json`. The accepted benchmark JSON stays identical.
