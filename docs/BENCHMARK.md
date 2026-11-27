# Synthetic benchmark

The [frozen benchmark](../FREEZE.md#acceptance-check) compares two policies on the same 336 synthetic scenarios. Each pair shares request inputs, route geometry, initial planner, energy model, 30% battery reserve and injected incident schedule. Two clinics, two labs and three payloads produce 12 configurations. Each runs without an incident and with nine incident bundles at three simulator times. Each policy runs in isolated memory with an injected clock.

- **Static** checks the unflown part of the original route and stops if it no longer passes. It is a controlled baseline, not a model of all commercial systems.
- **Adaptive** considers alternative routes and a return to the origin. The benchmark script approves its recommendation immediately after scheduled incident inputs, so the experiment does not measure human decision time.

## Results

| Metric | Static | Adaptive |
| --- | ---: | ---: |
| Paired scenarios | 336 | 336 |
| Initially feasible | 252 | 252 |
| Blocked during preflight | 84 | 84 |
| Successful simulated deliveries | 99 | 129 |
| Delivery rate among initially feasible | 39.29% | 51.19% |
| Returns to origin | 0 | 52 |
| Stopped simulations | 153 | 71 |

Adaptive recorded **30 additional deliveries**, an absolute gain of **11.90 percentage points** and a **30.30%** relative gain over static. Delivery requires recorded receipt at an eligible reached lab. Returns, software stops and preflight blocks do not count. Receipt does not confirm clinical acceptance.

## Reproduce

```sh
node scripts/benchmark.mjs
node scripts/benchmark.mjs --json > benchmark-results.json
```

The CLI asserts that a repeat run matches. The raw JSON from Node has the [verified SHA-256](../MASTER-RELEASE.md#evidence-and-remaining-limits) `0620186596405f1a1673d0167b7dc49225a8495d89f090d95c93f83be9a65c59`. The [browser benchmark](https://techrookies.nextlevel.ae/skydrop-freeze/#benchmark) runs the same benchmark and exports JSON. The [full protocol](../BENCHMARK.md) includes the matrix, definitions and sensitivity cases. Stress Lab has separate fixtures; its results do not enter this denominator.

The matrix tests coverage under fixed, simplified geometry, battery accounting and illustrative sample profiles. It does not model incident prevalence, execution latency, physical flight, safety compliance or clinical outcomes.
