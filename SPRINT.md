# SkyDrop · 11-hour sprint

| Elapsed | Owner | Executable task | Done when |
|---|---|---|---|
| 0:00–1:00 | Lead | Freeze the demo, write `API.md`, establish a runnable static app | React shell runs; owners agree on mission states and data shapes |
| 1:00–4:00 | UI + Logic, in parallel | UI: build console, form, and map. Logic: build simulator, exclusion-zone checks, battery/payload gating, and transition tests | One fictional route is drawn, overweight dispatch is blocked, and the tested adapter returns the agreed shapes |
| 4:00–7:00 | Lead + UI | Wire up registration → evaluation → dispatch → live map → excursion → handover | One mission reaches `delivered` and keeps its review flag |
| 7:00–9:00 | QA | Run blocked payload, busy drone, excursion, early handover, aborted mission, and refresh tests; test phone layout and static build | No broken transitions or missing records; preview and build work |
| 9:00–11:00 | Team | Rehearse twice and publish if requested; reserve remaining time for fixes | Deliver a repeatable two-minute demo using only fictional data |

If there are only two builders, the lead owns logic and QA. Do not add service integrations before the end-to-end flow works.

## Two-minute demo

1. Start with the default fictional request. Register and evaluate. Point out the exclusion zone, detour, and 30% illustrative reserve.
2. Dispatch. The 45-second simulation is time-compressed; the displayed estimate is modeled flight time, not the demo timer.
3. Inject a temperature excursion. Show the flagged reading and explain that the alert appears in the local console, not on a real lab device.
4. After arrival, enter a fictional operator label such as `Lab Demo` and confirm receipt. Open Mission History and show the event, telemetry, and handover record.
5. Close with: “A delivery can arrive on time and still need sample review. SkyDrop records both.”
