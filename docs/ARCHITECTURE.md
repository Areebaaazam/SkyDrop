# Architecture

SkyDrop, developed by TechRookies, is a browser-only research prototype. React renders the console, and Vite builds its static assets. An in-browser JavaScript adapter runs the simulator, and the 2D map and fictional digital twin show the same simulated state. Three.js renders the conceptual aircraft. See the [frozen checkpoint](../FREEZE.md).

## Mission flow

```mermaid
flowchart TD
    memory["Historical mission memory"] --> ml["KNN payload recommendation"]
    ml -->|Optional draft edit| request["Operator-confirmed mission request"]
    request --> snapshot["Validated preflight snapshot"]
    subgraph specialists["Deterministic specialists"]
        nav["Navigation"]
        energy["Energy"]
        medical["Medical Integrity"]
        logistics["Logistics"]
    end
    snapshot --> nav & energy & medical & logistics
    nav & energy & medical & logistics --> resolver["Deterministic decision engine"]
    resolver -->|Ready| operator["Operator dispatch"]
    resolver -->|Hold or block| blocked["No dispatch"]
    operator --> sim["Simulated mission execution"]
    sim --> records["Mission history, telemetry and custody records"]
    records -->|Eligible operator receipts only| memory
```

| Specialist | Evidence it produces |
| --- | --- |
| Navigation | Schematic path, endpoints, exclusion-zone clearance and distance |
| Energy | Available battery energy, required energy and reserve margin |
| Medical Integrity | Simulated temperature and vibration versus configured limits; review flags and, in Stress Lab, lab capability and modeled time |
| Logistics | Payload fit and drone assignment; recovery destination eligibility and availability |

KNN informs the planning draft only. The specialists are rule-based functions. The resolver independently checks mandatory constraints, and the operator dispatches only after preflight passes. See [AI evaluation](AI-EVALUATION.md) for training eligibility and approval details.

## Adaptive recovery

```mermaid
flowchart TD
    dispatch["Dispatch simulation"] --> incident["Detect incident or request recovery review"]
    incident --> assess["Assess current position, state and telemetry"]
    assess -->|Battery below reserve| stop["Stop simulation; no landing"]
    assess -->|Sample alert alone| flag["Retain lab review and continue monitoring"]
    assess -->|Recovery review required| generate["Pause; generate original lab, alternate lab, return and stop candidates"]
    generate --> validate["Check hard constraints and record reasons"]
    validate -->|Eligible lab| lab["Recommend shortest modeled delivery"]
    validate -->|No eligible lab; return feasible| origin["Recommend return to origin"]
    validate -->|No feasible route| noRoute["Recommend stopping"]
    lab & origin & noRoute --> approval["Operator selects a feasible action; proposal is rechecked"]
    approval -->|Approve lab route| continue["Continue simulation on approved leg"]
    approval -->|Approve return| return["Simulate return to origin"]
    approval -->|Approve stop| stop
    continue --> incident
```

The planner rechecks geometry, payload, battery reserve and destination eligibility and availability. Stress Lab can also apply fictional capability and transit-deadline constraints at recovery. In the live console, a pending route leaves the flight paused until approval. An approved diversion changes the active leg used for later assessments. Receipt does not establish specimen acceptance.

## Source map

| Module | Role |
| --- | --- |
| [`api.js`](../src/api.js), [`flight.js`](../src/flight.js), [`constraints.js`](../src/constraints.js), [`sensors.js`](../src/sensors.js) | Simulation state, flight progression, route and energy model, sensor checks |
| [`recovery.js`](../src/recovery.js), [`recovery-planner.js`](../src/recovery-planner.js) | Specialist evidence and deterministic evaluation and recovery |
| [`mission-intelligence.js`](../src/mission-intelligence.js), [`intelligence-memory.js`](../src/intelligence-memory.js) | Local history projection, payload model and recommendation records |
| [`mission-record.js`](../src/mission-record.js), [`mission-replay.js`](../src/mission-replay.js) | Browser storage validation and read-only replay |
| [`FlightMap.jsx`](../src/FlightMap.jsx), [`IsometricAtlas.jsx`](../src/IsometricAtlas.jsx), [`three/`](../src/three/) | Map views, fictional atlas and conceptual aircraft |
| [`benchmark.js`](../src/benchmark.js), [`benchmark-worker.js`](../src/benchmark-worker.js), [`stress-experiment.js`](../src/stress-experiment.js) | Paired-policy benchmark, browser worker and isolated Stress Lab runs |
