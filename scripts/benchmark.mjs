import assert from 'node:assert/strict';
import { runBenchmark, runSensitivity } from '../src/benchmark.js';

const result = runBenchmark();
const sensitivity = runSensitivity();
const json = { ...result, sensitivity };
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(json, null, 2));
} else {
  assert.deepEqual(runBenchmark(), result);
  assert.deepEqual(runSensitivity(), sensitivity);
  const { static: a, adaptive: b } = result.metrics;
  const fixed = (n, digits = 2) => n == null ? 'N/A' : n.toFixed(digits);
  const rate = n => n == null ? 'N/A' : `${fixed(n * 100)}%`;
  const summary = ({ count, mean, median }) => `${fixed(mean)} / ${fixed(median)} (n=${count})`;
  console.log('Controlled synthetic simulation benchmark — not real-world flight or clinical validation.');
  console.log('Both deterministic runs matched. Policies have identical initial conditions and incident schedules; approval is scripted.');
  const keys = [
    ['Total scenarios', 'totalScenarios'], ['Initially feasible', 'initiallyFeasible'], ['Preflight blocked', 'preflightBlocked'],
    ['Laboratory deliveries', 'deliveries'], ['Original lab deliveries', 'originalDeliveries'], ['Alternate lab deliveries', 'alternateDeliveries'],
    ['Returns to origin', 'returns'], ['Stopped simulations', 'stops'], ['Recovery successes', 'recoverySuccesses'], ['Recovery eligible', 'recoveryEligible'],
    ['Delivery rate', 'deliveryRate', rate], ['Recovery delivery rate', 'recoveryRate', rate],
    ['Completed reserve violations', 'completedReserveViolations'], ['Authorized reserve violations', 'authorizedReserveViolations'],
    ['Incident readings below reserve', 'incidentBelowReserve'], ['Medical review flags', 'medicalReviews'], ['Operator review flags (includes preflight)', 'operatorReviews'],
    ['Delivered flight min, mean / median', 'modeledMinutes', summary], ['Reached landing battery %, mean / median', 'landingBattery', summary],
  ];
  console.table(keys.map(([Metric, key, format = v => v]) => ({ Metric, Static: format(a[key]), Adaptive: format(b[key]) })));
  const { bothDelivered, staticOnly, adaptiveOnly, neitherDelivered, matchedModeledMinutes } = result.paired;
  console.log({ bothDelivered, staticOnly, adaptiveOnly, neitherDelivered, preflightBlocked: a.preflightBlocked });
  console.log(`Matched modeled min (mean / median): static ${summary(matchedModeledMinutes.static)}, adaptive ${summary(matchedModeledMinutes.adaptive)}.`);
  const diff = a.deliveryRate != null && b.deliveryRate != null ? (b.deliveryRate - a.deliveryRate) * 100 : null;
  console.log(`Delivery rate difference: ${fixed(diff)} percentage points; relative change: ${a.deliveryRate && diff != null ? fixed(diff / a.deliveryRate) + '%' : 'N/A'}.`);
  console.table(sensitivity.map(p => {
    const option = p.adaptive.choices[0]?.candidates.find(c => c.destinationId === 'summit');
    return { Scenario: p.scenario.id, Static: p.static.outcome, Adaptive: p.adaptive.outcome,
      Endpoint: p.adaptive.destinationId ?? 'None', 'Summit modeled landing %': fixed(option?.landingPct),
      'Summit allowed': option?.feasible ?? 'N/A' };
  }));
}
