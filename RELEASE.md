# SkyDrop final release

This prototype uses fictional sites, routes, sample conditions and flight telemetry. Its specialists apply rules; they are not trained AI models. Neither a simulated stop nor a laboratory receipt proves a physical landing, regulatory compliance, or clinical sample acceptance.

## Three-minute judge demo

1. **0:00–0:55 · Adaptive diversion.** From **Overview → Judge demo**, prepare **Adaptive diversion**, evaluate it, and dispatch. At five simulated seconds the existing simulator injects a 14.1-point battery drop. On the map, show the Summit recommendation and current battery. Open **Review Recovery Decision** and compare the original destination (29.25% projected landing battery) with Summit (30.80%, 0.80 points above the configured reserve). Approve explicitly; the simulated route resumes from the same position.
2. **0:55–1:20 · Arrival and custody.** The Summit leg takes roughly 37 simulator seconds after approval. Open the lab handover, enter `Lab Demo`, and confirm receipt. Show the original destination, the approval event, and the actual reached laboratory in the sample record or Mission History.
3. **1:20–2:15 · Medical integrity.** Prepare **Medical integrity**, evaluate, and dispatch. The high-temperature excursion happens at eight simulated seconds. Show the marked reading and the lab-review flag. When the flight arrives, record receipt and show that the flag remains. If you need to fill the flight time, open Benchmark in the same tab and return to Live Monitoring; the simulator continues.
4. **2:15–2:40 · Critical battery.** Prepare **Critical battery**, evaluate, and dispatch. At eight simulated seconds the battery drops below reserve and the simulation stops. Show operator review without lab review or any landing or receipt claim.
5. **2:40–3:00 · Benchmark.** Open **Benchmark → Run benchmark**. Show the 336 paired synthetic cases, 99 versus 129 recorded deliveries, and zero authorized reserve violations. Explain that cases use a fixed experimental distribution and scripted approval, not measured incident rates or human response times.

Prepared demos append new fictional requests. They do not clear, rewrite, or replace prior missions. Evaluate and dispatch remain explicit controls. The automatic incident is saved at its scheduled simulator time even if the page was refreshed or polling was late.

## Windows startup

1. Install Node.js 22 LTS (22.12+), then extract the complete source ZIP.
2. Open PowerShell in the extracted directory containing `package.json` and run:

   ```powershell
   npm.cmd ci
   npm.cmd run dev -- --open
   ```

3. Keep the PowerShell window running. Vite opens the app in your browser. No backend, API keys, or database setup is required.

For verification use `npm.cmd test` and `npm.cmd run build`. To regenerate the benchmark JSON without changing mission history, run `cmd /c "node scripts\benchmark.mjs --json > benchmark-results.json"`. The hosted app also offers JSON export from the Benchmark view.
