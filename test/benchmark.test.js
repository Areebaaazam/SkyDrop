import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_REQUEST, DEMO_SECONDS, DRONE } from '../src/api.js';
import { benchmarkScenarios, runBenchmark } from '../src/benchmark.js';

const POLICIES = ['static', 'adaptive'];
const DEMO_MS = DEMO_SECONDS * 1000;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const sum = values => values.reduce((total, value) => total + value, 0);
const delivered = row => row.outcome === 'delivered';
const reached = row => delivered(row) || row.outcome === 'returned';
const belowReserveIncident = ({ kind, batteryPct }) =>
  ['battery', 'moderate_drain'].includes(kind) && batteryPct < DRONE.reservePct;

let benchmark;
before(() => { benchmark = runBenchmark(); });

function fixture(suffix, weightKg = DEFAULT_REQUEST.weightKg) {
  const id = `cedar-meridian-${weightKg}kg-${suffix}`;
  const pair = benchmark.results.find(({ scenario }) => scenario.id === id);
  assert.ok(pair, `Missing benchmark fixture: ${id}`);
  return pair;
}

test('runs the documented matrix as unique pairs with equal initial conditions and inputs', () => {
  const scenarios = benchmarkScenarios();
  assert.equal(benchmark.totalScenarios, 336);
  assert.equal(new Set(scenarios.map(({ id }) => id)).size, benchmark.totalScenarios);
  assert.equal(new Set(scenarios.map(({ request, atMs, incidents }) => JSON.stringify([request, atMs, incidents]))).size,
    benchmark.totalScenarios);
  assert.deepEqual(benchmark.results.map(({ scenario }) => scenario), scenarios);

  for (const { scenario, static: baseline, adaptive, recoveryEligible } of benchmark.results) {
    const { id, request, atMs, incidents } = scenario;
    assert.deepEqual(baseline.initial, adaptive.initial, id);
    assert.deepEqual(baseline.initial.request, request, id);
    assert.deepEqual(baseline.initial.drone, DRONE, id);
    const scheduled = incidents.map(incident => ({ atMs, ...incident }));
    const terminal = baseline.observedIncidents.findIndex(belowReserveIncident);
    // A blocked preflight gets no incidents; an immediate stop cuts off the bundle.
    const expected = !baseline.initial.plan.feasible ? [] : scheduled.slice(0, terminal === -1 ? scheduled.length : terminal + 1);
    for (const row of [baseline, adaptive]) {
      assert.equal(row.outcome === 'preflight_blocked', !row.initial.plan.feasible, id);
      assert.deepEqual(row.observedIncidents.map(({ batteryPct, ...incident }) => incident), expected, id);
      assert.equal(row.incidentBelowReserve, row.observedIncidents.some(belowReserveIncident), id);
      assert.equal(row.authorizedReserveViolations, 0, id);
      assert.equal(row.reachedBelowReserve, false, id);
      if (reached(row)) assert.ok(row.batteryPct >= DRONE.reservePct, id);
    }
    assert.equal(recoveryEligible, baseline.initial.plan.feasible && baseline.choices.some(choice => !choice.originalFeasible), id);
  }
});

test('repeats the full benchmark without accessing operator localStorage', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const access = t.mock.fn(() => assert.fail('Benchmark accessed operator localStorage'));
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: access, set: access });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  assert.deepEqual(runBenchmark(), benchmark);
  assert.equal(access.mock.callCount(), 0);
});

test('normal and high-temperature flights deliver to the original lab; only the excursion needs medical review', () => {
  for (const [suffix, medical] of [['normal', false], ['5s-temperature-high', true]]) {
    const pair = fixture(suffix);
    assert.equal(pair.recoveryEligible, false);
    for (const policy of POLICIES) {
      const row = pair[policy];
      assert.equal(row.outcome, 'delivered');
      assert.equal(row.destinationId, 'meridian');
      assert.equal(row.medicalReview, medical);
      assert.equal(row.operatorReview, false);
      assert.deepEqual(row.choices, []);
      assert.equal(row.simulatedMs, DEMO_MS);
      near(row.modeledMinutes, row.initial.plan.route.durationMin);
      near(row.batteryPct, row.initial.plan.energy.landingPct);
    }
  }
});

test('verified 5-second drain rejects the original below reserve and only adaptive delivers, to Summit', () => {
  const pair = fixture('5s-drain-14.1');
  assert.deepEqual(pair.scenario.request, DEFAULT_REQUEST);
  assert.deepEqual(pair.scenario.incidents, [{ kind: 'moderate_drain', drainPct: 14.1 }]);
  assert.equal(pair.scenario.atMs, 5000);
  assert.equal(pair.recoveryEligible, true);
  for (const policy of POLICIES) {
    const [choice] = pair[policy].choices;
    const original = choice.candidates.find(candidate => candidate.action === 'CONTINUE_ORIGINAL');
    assert.equal(original.destinationId, 'meridian');
    assert.equal(original.feasible, false);
    assert.ok(original.landingPct < DRONE.reservePct);
    assert.deepEqual(choice.originalReasons, ['INSUFFICIENT_ENERGY']);
  }
  assert.deepEqual(pair.static.choices[0].candidates.map(({ action }) => action), ['CONTINUE_ORIGINAL', 'ABORT_SIMULATION']);
  assert.equal(pair.static.outcome, 'stopped');
  assert.equal(pair.static.destinationId, null);
  const { adaptive } = pair;
  const [choice] = adaptive.choices;
  assert.equal(choice.action, 'DIVERT_TO_ALTERNATE_LAB');
  const alternate = choice.candidates.find(candidate => candidate.action === choice.action);
  assert.equal(alternate.feasible, true);
  assert.ok(alternate.landingPct >= DRONE.reservePct);
  assert.equal(adaptive.outcome, 'delivered');
  assert.equal(adaptive.destinationId, 'summit');
  near(adaptive.batteryPct, alternate.landingPct);
  near(adaptive.modeledMinutes, adaptive.initial.plan.route.durationMin * 5000 / DEMO_MS + alternate.durationMin);
});

test('critical battery and no viable flight stop both policies without a landing', () => {
  for (const [suffix, incidentLow] of [['5s-critical-battery', true], ['36s-both-closed', false]]) {
    const pair = fixture(suffix);
    for (const policy of POLICIES) {
      const row = pair[policy];
      assert.equal(row.outcome, 'stopped');
      assert.equal(row.destinationId, null);
      assert.equal(row.modeledMinutes, null);
      assert.equal(row.simulatedMs, pair.scenario.atMs);
      assert.equal(row.operatorReview, true);
      assert.equal(row.medicalReview, false);
      assert.equal(row.incidentBelowReserve, incidentLow);
      assert.equal(row.batteryPct < DRONE.reservePct, incidentLow);
      assert.deepEqual(row.reasons, [incidentLow ? 'INCIDENT_BELOW_RESERVE' : 'DESTINATION_UNAVAILABLE']);
      const [choice] = row.choices;
      assert.equal(choice.action, 'ABORT_SIMULATION');
      assert.deepEqual(choice.candidates.filter(candidate => candidate.feasible).map(({ action }) => action),
        incidentLow ? [] : ['ABORT_SIMULATION']);
    }
  }
});

test('an immediate below-reserve stop skips the remaining simultaneous incident', () => {
  const id = 'cedar-summit-2.5kg-36s-drain-and-closure';
  const pair = benchmark.results.find(({ scenario }) => scenario.id === id);
  assert.ok(pair, `Missing benchmark fixture: ${id}`);
  assert.deepEqual(pair.scenario.incidents.map(({ kind }) => kind), ['moderate_drain', 'destination_unavailable']);
  for (const policy of POLICIES) {
    const row = pair[policy];
    assert.equal(row.outcome, 'stopped');
    assert.equal(row.incidentBelowReserve, true);
    assert.deepEqual(row.observedIncidents.map(({ kind }) => kind), ['moderate_drain']);
  }
});

test('early closure of both labs returns only under adaptive; a failed preflight never flies', () => {
  const closed = fixture('5s-both-closed');
  assert.equal(closed.static.outcome, 'stopped');
  assert.equal(closed.adaptive.outcome, 'returned');
  assert.equal(closed.adaptive.destinationId, 'cedar');
  assert.equal(closed.adaptive.choices[0].action, 'RETURN_TO_ORIGIN');
  assert.equal(closed.recoveryEligible, true);

  const blocked = fixture('5s-temperature-high', 2.5);
  assert.equal(blocked.recoveryEligible, false);
  for (const policy of POLICIES) {
    const row = blocked[policy];
    assert.equal(row.outcome, 'preflight_blocked');
    assert.equal(row.initial.plan.checks.battery, false);
    assert.deepEqual(row.reasons, ['PREFLIGHT_BATTERY']);
    assert.deepEqual([row.destinationId, row.batteryPct, row.modeledMinutes, row.simulatedMs], [null, null, null, null]);
    assert.deepEqual(row.observedIncidents, []);
    assert.deepEqual(row.choices, []);
    assert.equal(row.medicalReview, false);
  }
});

function assertStats(actual, values) {
  const ordered = [...values].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  assert.equal(actual.count, ordered.length);
  if (!ordered.length) {
    assert.deepEqual(actual, { count: 0, mean: null, median: null });
    return;
  }
  near(actual.mean, sum(values) / ordered.length);
  near(actual.median, ordered.length % 2 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2);
}

function assertMetrics({ totalScenarios, results, metrics, paired }) {
  assert.equal(totalScenarios, results.length);
  const feasible = results.filter(pair => pair.static.initial.plan.feasible);
  const eligible = feasible.filter(pair => pair.recoveryEligible);
  for (const policy of POLICIES) {
    const rows = results.map(pair => pair[policy]);
    const deliveries = rows.filter(delivered);
    const landings = rows.filter(reached);
    const recoverySuccesses = eligible.filter(pair => delivered(pair[policy])).length;
    const { modeledMinutes, landingBattery, ...countsAndRates } = metrics[policy];
    assert.deepEqual(countsAndRates, {
      totalScenarios: rows.length,
      initiallyFeasible: feasible.length,
      preflightBlocked: rows.filter(row => row.outcome === 'preflight_blocked').length,
      deliveries: deliveries.length,
      originalDeliveries: deliveries.filter(row => row.destinationId === row.initial.request.destinationId).length,
      alternateDeliveries: deliveries.filter(row => row.destinationId !== row.initial.request.destinationId).length,
      returns: rows.filter(row => row.outcome === 'returned').length,
      stops: rows.filter(row => row.outcome === 'stopped').length,
      recoverySuccesses,
      recoveryEligible: eligible.length,
      deliveryRate: feasible.length ? deliveries.length / feasible.length : null,
      recoveryRate: eligible.length ? recoverySuccesses / eligible.length : null,
      completedReserveViolations: landings.filter(row => row.batteryPct < DRONE.reservePct).length,
      authorizedReserveViolations: sum(rows.map(row => row.authorizedReserveViolations)),
      incidentBelowReserve: rows.filter(row => row.observedIncidents.some(belowReserveIncident)).length,
      medicalReviews: rows.filter(row => row.medicalReview).length,
      operatorReviews: rows.filter(row => row.operatorReview).length,
    }, policy);
    assertStats(modeledMinutes, deliveries.map(row => row.modeledMinutes));
    assertStats(landingBattery, landings.map(row => row.batteryPct));
  }

  const both = feasible.filter(pair => delivered(pair.static) && delivered(pair.adaptive));
  assert.equal(paired.bothDelivered, both.length);
  assert.equal(paired.staticOnly, feasible.filter(pair => delivered(pair.static) && !delivered(pair.adaptive)).length);
  assert.equal(paired.adaptiveOnly, feasible.filter(pair => !delivered(pair.static) && delivered(pair.adaptive)).length);
  assert.equal(paired.neitherDelivered, feasible.filter(pair => !delivered(pair.static) && !delivered(pair.adaptive)).length);
  for (const policy of POLICIES) {
    assertStats(paired.matchedModeledMinutes[policy], both.map(pair => pair[policy].modeledMinutes));
  }
}

test('cross-checks all benchmark counts, rates, and statistics against raw outcomes', () => {
  assertMetrics(benchmark);
});

test('reports null for empty denominators and statistics, not zero', () => {
  const blocked = fixture('5s-temperature-high', 2.5).scenario;
  const normal = fixture('normal').scenario;
  const critical = fixture('5s-critical-battery').scenario;
  for (const scenarios of [[], [blocked], [normal], [critical]]) assertMetrics(runBenchmark(scenarios));
});
