# Limitations

SkyDrop is a research prototype. All flights, telemetry and medical outcomes are simulated. It has no aircraft control, clinical validation, physical flight validation, aviation certification or regulatory approval. Do not use it for real dispatch, specimen handling or care decisions.

| Area | Boundary |
| --- | --- |
| Flight model | One simulated drone follows schematic waypoint routes at an assumed speed. Energy estimates depend on distance and payload; they are not calibrated to a physical aircraft. The aircraft and digital twin are conceptual. |
| Specimens and labs | Profiles, limits, lab capabilities and modeled transit deadlines are illustrative. A recorded receipt does not establish preservation or acceptance. A software stop does not represent a landing. |
| Experiments | The [benchmark](BENCHMARK.md) covers a fixed synthetic scenario grid. The [payload evaluation](AI-EVALUATION.md) has three synthetic holdouts and does not validate prediction on real missions. |
| Records | Custody records are browser-local and not tamper-proof. Use one writable tab. Older records may lack earlier assessment details; the simulator does not reconstruct them. |
| Verification | The [freeze](../FREEZE.md#acceptance-check) covers automated Node tests and Chromium at desktop and mobile viewport widths. Physical devices and non-Chromium browsers were not rechecked. |

## Research directions

Future studies could calibrate the simulator against controlled flight and energy measurements, evaluate physical telemetry and predictive assurance, and study reassignment across multiple simulated drones. Stronger evidence would also require larger evaluation datasets, authenticated custody storage and independent clinical and aviation review before any operational use.
