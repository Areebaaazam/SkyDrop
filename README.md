<p align="center"><img src="docs/assets/precision-emblem.png" alt="SkyDrop Precision Emblem" width="92"></p>
<h1 align="center">SkyDrop</h1>
<p align="center"><em>Beyond delivery. Engineering resilience into medical drone logistics.</em></p>
<p align="center">Historical payload recommendations, deterministic specialist reasoning, and interactive failure simulation.</p>
<p align="center"><a href="https://techrookies.nextlevel.ae/skydrop-freeze/">Live demo</a> · <a href="https://techrookies.nextlevel.ae/skydrop-freeze/#comparison">Interactive comparison</a> · <a href="https://techrookies.nextlevel.ae/skydrop-freeze/#stress-lab">Stress Lab</a> · <a href="docs/ARCHITECTURE.md">Architecture</a> · <a href="#experimental-results">Results</a> · <a href="#installation">Install</a></p>

[![SkyDrop entrance with the interactive conceptual quadrotor](docs/assets/homepage.webp)](https://techrookies.nextlevel.ae/skydrop-freeze/)

## The problem

A fixed route can become unsuitable after a battery drop or laboratory closure. A temperature or vibration excursion can also require review even if the drone arrives. SkyDrop models the route decision and the custody record separately: a simulated receipt confirms handover, not clinical acceptance or sample integrity.

## The solution

Historical mission memory supports an optional K-nearest neighbors (KNN) payload estimate. Once the operator confirms a request, separate **Navigation, Energy, Medical Integrity, and Logistics** rule checks feed a deterministic decision. The operator must explicitly dispatch the simulation and approve recovery. Browser-local custody records preserve the simulated destination, telemetry, incidents, and review flags.

## Product showcase

[Watch the adaptive recovery recording](docs/assets/adaptive-recovery.mp4) · [View all captures](docs/assets/README.md)

| Plan and monitor | Inspect the decision |
|---|---|
| [![Flight Planning with neighbors and recommended payload](docs/assets/planning.webp)](docs/assets/planning.webp) | [![Static stops while the adaptive lane records receipt](docs/assets/comparison.webp)](docs/assets/comparison.webp) |

<details>
<summary>More application screenshots</summary>

- [Mission Control](docs/assets/overview.webp) · [Live monitoring](docs/assets/monitor.webp) · [Isometric digital twin](docs/assets/digital-twin.webp) · [Adaptive recovery](docs/assets/recovery.webp)
- [Stress Lab](docs/assets/stress-lab.webp) · [Mission replay](docs/assets/replay.webp) · [Benchmark](docs/assets/benchmark.webp) · [Mobile](docs/assets/mobile.webp)

</details>

## Key features

- **Plan and recover:** check routes, exclusion zones, payload and battery reserve; assess alternate labs, return to origin, or a software stop. The configurable Stress Lab tests illustrative lab availability, compatibility and transit deadlines at recovery review.
- **Explain and approve:** show payload neighbors, rejected routes and specialist evidence; require operator confirmation and approval. Comparison and scripted experiments are separately labeled.
- **Observe and reproduce:** monitor simulated temperature and vibration; inspect browser-local custody and read-only replay; switch between 2D and a fictional isometric twin. Run the paired benchmark with the same fixed inputs.

## System architecture

```mermaid
flowchart LR
    H[Historical mission memory] --> K[Optional KNN payload estimate]
    K --> R[Operator-confirmed request]
    subgraph S[Rule-based specialists]
        N[Navigation]
        E[Energy]
        M[Medical Integrity]
        L[Logistics]
    end
    R --> N & E & M & L
    N & E & M & L --> D[Deterministic decision]
    D --> O[Explicit operator action]
    O -->|Approved dispatch or recovery| F[Simulated mission execution]
    F --> T[Mission history and telemetry]
    T -->|Eligible simulated receipts only| H
    C[SkyDrop · TechRookies · Simulated research prototype]:::credit
    classDef credit fill:#08111f,color:#f4f7fb,stroke:#3b82f6
```

## Adaptive recovery workflow

```mermaid
flowchart TD
    A[Dispatch simulation] --> I[Incident detected]
    I --> S[Assess current state]
    S -->|Reviewable disruption| C[Pause and generate recovery candidates]
    S -->|Critical battery below reserve| STOP[Stop simulation · no physical landing modeled]
    C --> V[Check hard constraints]
    V -->|Eligible flight options| R[Rank valid delivery or return options]
    V -->|No eligible flight| T[Present the software stop option]
    R --> H[Explicit operator approval]
    T --> H
    H -->|Approved delivery| D[Continue to validated laboratory]
    H -->|Approved return| B[Return to origin]
    H -->|Approved stop| STOP
    X[SkyDrop · TechRookies · Simulated research prototype]:::credit
    classDef credit fill:#08111f,color:#f4f7fb,stroke:#3b82f6
```

[Source architecture and decision boundaries](docs/ARCHITECTURE.md)

## Experimental results

| Metric | Static | SkyDrop Adaptive |
|---|---:|---:|
| Paired synthetic scenarios | 336 | 336 |
| Initially feasible missions | 252 | 252 |
| Successful simulated deliveries | 99 | 129 |
| Delivery rate among initially feasible missions | 39.29% | 51.19% |

Adaptive recovery produced **30 additional simulated deliveries**, a gain of **11.90 percentage points** or **30.30% relative** to static. Both policies rejected **84 scenarios** at preflight. The deterministic fixture gives both policies the same initial conditions and incidents. Scripted approval applies recommendations in the experiment; operator approval is required in the live console. The static policy is a controlled comparison, not a proxy for all commercial drones. The Stress Lab results are separate and do not change this denominator.

[Protocol and limitations](docs/BENCHMARK.md) · [Original JSON](https://techrookies.nextlevel.ae/skydrop-freeze/benchmark-results.json)

## Machine learning evaluation

KNN ranks eligible completed missions of the same specimen type with a shared endpoint. It uses endpoint differences, normalized planned distance, and container match when known, then takes a weighted median over two to five neighbors. With fewer than two matches, the operator supplies the payload. The confirmation step is always required. Temperature and vibration limits come from configured or explicitly approved illustrative profiles; telemetry does not set them.

| Method | Mean absolute error |
|---|---:|
| Median baseline | 0.1233 kg |
| KNN | 0.1367 kg |

**The median did better** on the same three synthetic chronological holdouts. This small evaluation does not establish generalizable superiority for either method. Prepared demos, stress tests and benchmark data do not train the operator model. [Dataset and evaluation procedure](docs/AI-EVALUATION.md).

## Technology stack

JavaScript and JSX, React, Vite, CSS, Lucide icons, Three.js/WebGL for the optional aircraft exhibit, SVG for the 2D and isometric maps, browser `localStorage`, a Web Worker for benchmark execution, and a local JavaScript KNN implementation. Node's built-in test runner and Chromium browser checks cover release verification. No backend or external inference service is required.

## Installation

Use **Node.js 22 LTS**, npm, and Git. Clone the repository and start the development server:

```sh
git clone https://github.com/Areebaaazam/SkyDrop.git
cd SkyDrop
npm ci
npm run dev
```

For the exact source of the deployed demo, download the [frozen source ZIP](https://techrookies.nextlevel.ae/skydrop-freeze/SkyDrop-27b50b4-source.zip).

Open [http://localhost:4000/](http://localhost:4000/). The commands are the same on macOS and Linux. On Windows PowerShell, use `npm.cmd` if script execution blocks `npm.ps1`. The build and test commands were run on Linux; Windows and macOS were not re-tested for this publication pass.

```sh
npm test
npm run build
node scripts/benchmark.mjs --json
node scripts/intelligence-evaluation.mjs
```

The build outputs `dist/`. For a static subpath use `npm run build -- --base=/your-subpath/` with the intended directory name.

## Project structure

```text
SkyDrop/
├── src/
│   ├── api.js, flight.js, constraints.js       # Simulation and validated requests
│   ├── recovery.js, recovery-planner.js        # Specialists and candidate decisions
│   ├── mission-record.js, mission-replay.js     # Persistence validation and read-only replay
│   ├── mission-intelligence.js, intelligence-memory.js
│   ├── benchmark.js, benchmark-worker.js, stress-experiment.js
│   ├── FlightMap.jsx, IsometricAtlas.jsx        # Schematic flight visualization
│   └── three/                                 # Optional WebGL aircraft exhibit
├── public/                                    # Approved brand assets and licensed fonts
├── scripts/                                   # Reproducible experiments and browser checks
├── test/                                      # Node regression tests
└── docs/                                      # Technical notes and real application captures
```

## Judge demonstration

1. **0:00–0:40:** Open Flight Planning. Enable the labeled synthetic examples, inspect matching missions, apply the payload suggestion and show the confirmation gate.
2. **0:40–1:25:** Open Judge Demo, prepare adaptive diversion and dispatch manually. Review the pause and approve the Summit route.
3. **1:25–2:05:** In Comparison, jump to **Receipt**. Show the static stop and adaptive receipt without implying clinical acceptance.
4. **2:05–3:00:** Let the judge change battery drain or lab availability in Stress Lab. Run the new scenario and explain the benchmark denominators and synthetic limits.

[Full walkthrough](docs/DEMO.md)

## Testing and quality assurance

The frozen production build (`27b50b4`) passed **90 Node tests**, **228 critical Chromium assertions**, and **100 production-build browser checks**. The Vite build passed with a size warning for the optional Three.js chunk. These are separate suites, not 418 unit tests. The repository workflow runs tests, builds the app, and checks the benchmark checksum on each push and pull request.

[Frozen test output](https://techrookies.nextlevel.ae/skydrop-freeze/node-tests.txt) · [Build output](https://techrookies.nextlevel.ae/skydrop-freeze/build.log)

## Security and privacy

The simulator validates inputs and browser records. Releases run a dependency audit. The public preview uses HTTPS and an HTML Content Security Policy; custom HTTP security headers were not deployed. There is no production authentication, patient-data protection guarantee, or private AI credential. Keep **one writable tab**: previews on the same origin share browser storage, which is neither encrypted nor tamper-proof. Never enter real patient details. [Security policy](SECURITY.md).

## Limitations and future work

All flights and outcomes are simulated. The aircraft and isometric twin are conceptual; lab and specimen profiles are illustrative. SkyDrop has no real aircraft control, clinical validation, aviation approval or regulatory approval. The route/energy model is simplified and the ML evaluation is synthetic and small. Browser checks use Chromium; physical devices and other browser engines were not re-tested.

Research directions include isolated telemetry integration, predictive mission assurance, simulator failure discovery, calibrated flight models, multi-drone reassignment, authenticated custody, larger datasets, and clinical and aviation domain validation. None is a shipped capability. [Full limitations](docs/LIMITATIONS.md).

## Attribution and license

No project-wide license is currently present. Publication does not grant open-source rights to the code or assets. Bundled font terms remain in [public/fonts](public/fonts/). The watermark identifies the prototype; it does not establish legal ownership or prevent copying.

© 2026 SkyDrop contributors.

**Made by solo team TechRookies.**
