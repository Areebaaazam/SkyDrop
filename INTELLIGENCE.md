# SkyDrop Intelligence

The planning panel gives a recommendation, not a mission clearance. The operator edits and confirms the draft before registration. Evaluation and dispatch remain separate actions, performed by the existing simulator and rules. All records and limits are illustrative; laboratory receipt is not clinical sample acceptance.

## Model and data

- The dataset is a local projection of validated browser mission records, deduplicated by mission ID and creation time. It retains the original and reached destinations, confirmed payload, configured limits, observed telemetry, route distances and modeled duration where available, incident and recovery events, receipt and outcome. Operator corrections are joined from a separate browser-local key. Missing measurements remain missing.
- Only operator-created simulations with a recorded receipt at the intended lab, a feasible plan, and no recorded review, incident or recovery can train the payload model. Other terminal records remain available for analysis. Prepared Judge demos and isolated Stress Lab and benchmark runs do not train it. Nine optional seeds are generated with isolated simulator fixtures and labeled and counted separately. Seed mode substitutes for operator history rather than mixing the two.
- JavaScript K-nearest-neighbor regression filters to the same specimen and a shared endpoint, then ranks by clinic/destination difference, normalized planned distance and, when known, container type. It uses the similarity-weighted median of 2–5 neighbors, reports their IDs and observed range, and declines to estimate beneath that threshold. No confidence percentage is inferred.
- Configured temperature and vibration limits are never regressed from telemetry. They come from an exact specimen-and-intended-lab profile that the operator explicitly saves, or labeled illustrative configured defaults. Applying a suggestion changes the draft only. Any subsequent edit invalidates confirmation; the deterministic aircraft checks still apply to confirmed values.

## Evaluation and rehearsal

`node scripts/intelligence-evaluation.mjs` generates five isolated QA-simulated receipts. The chronological test scores three later missions from records already completed before each target. The observed MAE was **0.1367 kg for KNN** and **0.1233 kg for the median baseline**. The median was better on this tiny QA fixture; it is not an accuracy claim for operator history. The live dashboard displays not measured unless it has at least two scoreable operator holdouts. No external model, API or dependency is needed.

For the judge, open Flight Planning using a fresh browser profile. Show **No estimate**, then enable **Use synthetic demo examples**. Select the specimen and intended lab, expand **Matching examples**, apply the suggestions, edit the payload and explicitly confirm it. Register, evaluate and manually dispatch. Complete the simulated receipt. Synthetic mode never adds its own records; this actually completed operator-created mission becomes an eligible local example. Turn synthetic mode off; the first eligible record is still insufficient. Complete a second similar direct mission to show an operator-history estimate without seeds. Save the configured profile only with the separate opt-in checkbox.

## Stress Lab compatibility

`#stress-lab` opens the independent experiment interface. It uses instance-only storage, manual or clearly labeled scripted approval, fictional laboratory capability and modeled-deadline checks, and a per-candidate inspector. The fixed original remainder (8.123 km, 153.23 Wh) and replanned path to the original lab (7.820 km, 150.20 Wh) use identical energy accounting. The 3.04 Wh difference is geometric, not an extra charge. `node scripts/stress-benchmark.mjs` generates the separate, targeted `stress-lab-v1` fixtures. It does not replace the accepted 336-pair benchmark.
