# SkyDrop controlled synthetic benchmark

**Controlled synthetic simulation benchmark — not real-world flight or clinical validation.**

## Protocol

- Each scenario runs twice using `createApi`, separate in-memory storage, and identical injected clocks, request parameters, geometry, initial planner, energy and reserve configuration, and external incident schedule. There is no access to operator mission storage. No randomness or cases discarded after observing an outcome.
- **Static:** a defined experimental baseline, not a model of commercial drone systems. It checks the unflown suffix of the initial route and its original laboratory. It follows that suffix if feasible, otherwise stops. It does not generate other routes.
- **Adaptive:** uses the configured recovery planner. A script immediately approves the recommendation after all simultaneous incidents are injected. This is an explicit simulator API call for reproducibility, not an autonomous control or human decision-time experiment.
- Modeled flight minutes use actual distance flown at the simulator's assumed speed. Accelerated simulator elapsed milliseconds are separate. Algorithm wall-clock timing is not included: this experiment is for deterministic outcomes, not a controlled performance measurement.

## Prespecified matrix

All four clinic–lab combinations (Cedar or Haven × Meridian or Summit), crossed with 0.4, 0.8 and 2.5 kg. Each of the 12 configurations runs once without incidents and once at each of 5, 20 and 36 simulated seconds for each of these nine bundles:

1. 10-, 14.1-, and 21-point battery drains (three bundles).
2. Original lab closure, alternate lab closure, and both lab closures (three bundles).
3. Combined 14.1-point drain and original-lab closure.
4. High temperature excursion.
5. Critical battery depletion.

That is **336 paired scenarios / 672 policy runs**. All sample limits and the 30% reserve stay at existing defaults. The verified Cedar → Meridian fixture is in the matrix (0.8 kg, 5 s, 14.1 points). Simultaneous incidents are applied in declared order before deciding. A terminal simulation cannot process later scheduled incidents. This is a coverage grid, not an estimated incident distribution.

## Scoring

- Laboratory delivery requires recorded receipt at an eligible reached laboratory. A return, a stop, or preflight block is never a delivery. Receipt does not establish sample acceptance.
- Delivery rate = deliveries / initially feasible missions. In-flight failures exclude preflight blocks. Recovery success = delivery after the original remaining route was infeasible at an incident / initially feasible runs that encountered that condition. A safe return is reported separately, not counted as recovery success.
- Mean/median modeled minutes are reported for delivered missions and separately for matched scenarios delivered by both policies. Mean/median landing battery uses only reached destinations (deliveries and returns), never stops. The outcomes can change the composition of these groups.
- Incident-driven below-reserve battery is separate from authorizing a below-reserve route or arriving below reserve. A stop represents no physical landing. Review flags are not validated clinical outcomes. Empty denominators produce `null` (N/A).
- The same external inputs are injected in both policies. After paths diverge, modeled battery and ordinary temperature/vibration can differ due to the simulator's route-progress model. Phase-specific nominal values are simulated, not observed sensor measurements.

## Reproduce

`node scripts/benchmark.mjs` prints the run and asserts that a second run returns identical results. Use `node scripts/benchmark.mjs --json > benchmark-results.json` for all scenarios and sensitivity cases. To inspect the matrix in the app, run `npm run dev`, open `http://localhost:4000/#benchmark`, and click **Run benchmark**. The view uses the same runner and supports JSON export.

## Measured comparison

Both CLI runs matched. All 84 preflight blocks came from the three infeasible 2.5 kg configurations: Cedar → Meridian, Haven → Meridian and Haven → Summit. Review counts include these preflight records.

| Metric | Static | Adaptive |
|---|---:|---:|
| Paired scenarios | 336 | 336 |
| Initially feasible | 252 | 252 |
| Preflight blocked | 84 | 84 |
| Lab deliveries | 99 | 129 |
| Original lab / alternate lab | 99 / 0 | 94 / 35 |
| Returns to origin | 0 | 52 |
| Stopped simulations | 153 | 71 |
| Delivery rate | 99/252 (39.29%) | 129/252 (51.19%) |
| Recovery deliveries | 0/153 (0.00%) | 30/153 (19.61%) |
| Authorized / completed reserve violations | 0 / 0 | 0 / 0 |
| Incident-driven drops below reserve | 33 | 33 |
| Modeled flight minutes, delivered mean / median | 11.04 / 11.14 (n=99) | 11.39 / 11.14 (n=129) |
| Modeled minutes, matched delivery pairs mean / median | 11.04 / 11.14 (n=99) | 11.00 / 11.14 (n=99) |
| Battery %, all reached destinations mean / median | 40.04 / 40.08 (n=99) | 42.70 / 42.09 (n=181) |
| Medical / operator review flags | 27 / 300 | 27 / 300 |
| Algorithm execution time | Not measured | Not measured |

The delivery rate differed by **11.90 percentage points**, or **30.30% relative to static**. Of the 252 initially feasible pairs, both delivered in 99, only adaptive delivered in 30, only static delivered in 0, and neither delivered in 123. Adaptive's unmatched delivery group took longer on average. Landing-battery groups are also not matched because adaptive reached 52 additional clinics by returning; the group means are not proof of improved energy efficiency.

### Scenario bundles

Counts below use only initially feasible runs. The no-incident group has 9 feasible pairs; each other bundle has 27. Stops and returns never count as deliveries.

| Bundle | Static delivered | Adaptive delivered | Adaptive returned | Adaptive stopped |
|---|---:|---:|---:|---:|
| None | 9 | 9 | 0 | 0 |
| Drain 10 points | 24 | 24 | 1 | 2 |
| Drain 14.1 points | 12 | 14 | 7 | 6 |
| Drain 21 points | 0 | 0 | 10 | 17 |
| Original lab closed | 0 | 24 | 2 | 1 |
| Alternate lab closed | 27 | 27 | 0 | 0 |
| Both labs closed | 0 | 0 | 19 | 8 |
| Drain and original lab closed | 0 | 4 | 13 | 10 |
| High temperature | 27 | 27 | 0 | 0 |
| Critical battery | 0 | 0 | 0 | 27 |

The 0.8 kg Cedar–Meridian reference at 5 s stops under static and reaches Summit under adaptive. All critical-battery cases stop under both policies. Every feasible temperature case recorded receipt **and retained lab review**; neither policy established sample acceptance. Keeping both labs closed prevented all lab deliveries; adaptive returned on 19 and stopped on 8 of those cases.

### One-factor sensitivity

| Change from reference | Summit estimated landing battery | Adaptive outcome |
|---|---:|---|
| None: 14.1-point drain, 0.8 kg, 5 s | 30.80% | Deliver to Summit |
| Drain increased to 15.0 points | 29.90% | Return to Cedar |
| Payload increased to 1.1 kg | 28.15% | Return to Cedar |
| Incident delayed to 20 s | 19.38% | Return to Cedar |
| Summit closed | 30.80% | Return to Cedar; destination fails |

Static stops in all five cases. Higher reserve thresholds were not run: the simulator config is fixed at 30% for this experiment. Scripted immediate approval, a single incident time per scenario, fixed geometry, sample profiles, and energy assumptions limit what this experiment supports. It shows the consequences of allowing eligible alternatives **in this model**, not superiority over commercial systems or evidence of flight safety, compliance, or clinical preservation.
