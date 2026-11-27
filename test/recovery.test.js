import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, DEFAULT_REQUEST, DRONE, MAP_KM_PER_UNIT } from '../src/api.js';
import {
  assessConstraints, energyAgent, logisticsAgent, medicalIntegrityAgent, navigationAgent, resolveRecommendations,
  specialists, validateSnapshot, validDecision, validRecommendation,
} from '../src/recovery.js';

const timestamp = '2026-11-27T09:00:00.000Z';
const api = createApi({ getItem: () => assert.fail('unexpected read'), setItem: () => assert.fail('unexpected write') });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

function preflight(request = DEFAULT_REQUEST, overrides = {}) {
  const { route, energy } = api.plan(request);
  return {
    missionId: 'SD-1001', snapshotRevision: 1, timestamp, trigger: 'evaluation', status: 'pending',
    position: [...route.points[0]], progress: 0, request: { ...request }, route, latestTelemetry: null,
    constraints: { ...DRONE }, energy, droneAvailable: true, needsMedicalReview: false, needsOperatorReview: false,
    ...overrides,
  };
}

function incident(telemetry = {}, overrides = {}) {
  return preflight(DEFAULT_REQUEST, {
    trigger: 'incident', status: 'in_transit', progress: 0.5, droneAvailable: false,
    position: [408, 140], latestTelemetry: { at: timestamp, temperatureC: 5, vibrationG: 0.5, batteryPct: 65, ...telemetry },
    ...overrides,
  });
}

function freeze(value) {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze);
  return value;
}

const pathDistanceKm = points => points.slice(1).reduce((length, [x, y], i) =>
  length + Math.hypot(x - points[i][0], y - points[i][1]), 0) * MAP_KM_PER_UNIT;

test('validates the exact snapshot and emits four pure, revision-scoped specialist results', () => {
  const snapshot = freeze(preflight());
  assert.equal(validateSnapshot(snapshot), snapshot);
  const results = specialists.map(agent => agent(snapshot));
  assert.deepEqual(results.map(r => r.agentId), ['navigation', 'energy', 'medical', 'logistics']);
  for (const result of results) {
    assert.ok(validRecommendation(result));
    assert.equal(result.missionId, snapshot.missionId);
    assert.equal(result.snapshotRevision, snapshot.snapshotRevision);
    assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  }
  assert.deepEqual(specialists.map(agent => agent(snapshot)), results);
  assert.ok(validateSnapshot(incident({ temperatureC: null, vibrationG: -1, batteryPct: 101 })));
  for (const invalid of [
    null, { ...snapshot, plan: {} }, { ...snapshot, missionId: ' ' }, { ...snapshot, snapshotRevision: 0 },
    { ...snapshot, snapshotRevision: 1.5 }, { ...snapshot, timestamp: 'now' }, { ...snapshot, trigger: 'handover' },
    { ...snapshot, trigger: ['evaluation'] }, { ...snapshot, status: 'aborted' }, { ...snapshot, trigger: 'dispatch' },
    { ...snapshot, position: [801, 0] }, { ...snapshot, progress: 1.01 }, { ...snapshot, needsMedicalReview: 0 },
    { ...snapshot, request: { ...snapshot.request, originId: 'summit' } },
    { ...snapshot, constraints: { ...DRONE, reservePct: 0 } }, { ...snapshot, constraints: { ...DRONE, extra: true } },
    { ...snapshot, route: { ...snapshot.route, points: [[0, 441], [10, 10]] } },
    { ...snapshot, route: { ...snapshot.route, points: [[0, 0], , [10, 10]] } },
    { ...snapshot, energy: { ...snapshot.energy, flightWh: Infinity } },
    { ...snapshot, latestTelemetry: incident().latestTelemetry },
    incident({ batteryPct: NaN }), incident({ vibrationG: '0.5' }), incident({ temperatureC: undefined }),
    incident({ at: '2026-11-27T09:00:01.000Z' }), incident({}, { droneAvailable: true }),
  ]) assert.throws(() => validateSnapshot(invalid), /snapshot|clinic/i);
});

test('navigation recomputes selected legs, endpoints, boundary contact and detour distance', () => {
  const snapshot = preflight();
  const [origin, , , destination] = snapshot.route.points;
  for (const points of [[], [origin, destination], [origin, [417, 148], destination], [origin, [417, 289], destination],
    [origin, [350, 157], [480, 157], destination], [[0, 0], [340, 140], [494, 140], destination], [...snapshot.route.points].reverse()]) {
    const submitted = { ...snapshot, route: { ...snapshot.route, points } };
    assert.equal(validateSnapshot(submitted), submitted);
    assert.equal(navigationAgent(submitted).reasonCode, 'ROUTE_UNSUPPORTED', JSON.stringify(points));
    assert.equal(navigationAgent(submitted).action, 'BLOCK_DISPATCH');
  }
  for (const points of [snapshot.route.points, [origin, [340, 296], [494, 296], destination]]) {
    const result = navigationAgent({ ...snapshot, route: { ...snapshot.route, points, distanceKm: 0, directBlocked: false } });
    assert.equal(result.reasonCode, 'DETOUR_REQUIRED');
    near(result.evidence.distanceKm, pathDistanceKm(points));
  }
  assert.equal(navigationAgent(preflight({ ...DEFAULT_REQUEST, destinationId: 'summit' })).reasonCode, 'ROUTE_CLEAR');
  const alternatives = navigationAgent(snapshot).evidence.candidates;
  assert.equal(alternatives.length, 2);
  assert.deepEqual(alternatives[0].points, snapshot.route.points);
  assert.ok(alternatives[0].distanceKm < alternatives[1].distanceKm);
  assert.equal(navigationAgent({ ...snapshot, route: { ...snapshot.route, points: [origin, [300, 0], destination] } }).reasonCode, 'ROUTE_UNSUPPORTED');
});

test('energy uses recomputed flight Wh, measured battery and modeled remaining energy', () => {
  const snapshot = preflight({ ...DEFAULT_REQUEST, weightKg: DRONE.maxPayloadKg });
  const result = energyAgent({ ...snapshot, route: { ...snapshot.route, distanceKm: 0 },
    energy: { flightWh: 0, reserveWh: 0, availableWh: 240, landingPct: 100 } });
  assert.equal(result.reasonCode, 'INSUFFICIENT_ENERGY');
  assert.equal(result.action, 'BLOCK_DISPATCH');
  near(result.evidence.flightWh, 14 + pathDistanceKm(snapshot.route.points) * (8 + 2.5 * snapshot.request.weightKg));
  assert.ok(result.evidence.marginWh < 0);
  const flying = energyAgent(incident());
  assert.equal(flying.reasonCode, 'ENERGY_WITHIN_RESERVE');
  near(flying.evidence.remainingFlightWh, flying.evidence.flightWh / 2);
  near(flying.evidence.marginWh, DRONE.capacityWh * 0.65 - flying.evidence.remainingFlightWh - flying.evidence.reserveWh);
  assert.equal(energyAgent(incident({ batteryPct: 50 })).reasonCode, 'INSUFFICIENT_ENERGY');
  assert.equal(energyAgent(incident({ batteryPct: 50 })).action, 'OPERATOR_REVIEW');
  assert.equal(energyAgent(incident({ batteryPct: DRONE.reservePct }, { progress: 1 })).reasonCode, 'ENERGY_WITHIN_RESERVE');
  assert.equal(energyAgent(incident({ batteryPct: 0 })).action, 'ABORT_SIMULATION');
  for (const batteryPct of [null, -1, 101]) {
    assert.equal(energyAgent(incident({ batteryPct })).reasonCode, 'BATTERY_TELEMETRY_INVALID');
  }
});

test('medical assesses sample limits, missing data and sticky review without treating battery as sample damage', () => {
  assert.equal(medicalIntegrityAgent(preflight()).reasonCode, 'TELEMETRY_NOT_EXPECTED');
  assert.equal(medicalIntegrityAgent(incident({ batteryPct: 0 })).reasonCode, 'SENSORS_NORMAL');
  assert.equal(medicalIntegrityAgent(incident({ batteryPct: null })).reasonCode, 'SENSORS_NORMAL');
  assert.equal(medicalIntegrityAgent(incident({}, { needsMedicalReview: true })).reasonCode, 'MEDICAL_REVIEW_PENDING');
  const high = medicalIntegrityAgent(incident({ temperatureC: 9, vibrationG: 2 }));
  assert.equal(high.action, 'LAB_REVIEW');
  assert.deepEqual(high.evidence.issueCodes, ['TEMPERATURE_HIGH', 'VIBRATION_HIGH']);
  assert.equal(high.evidence.temperatureMarginC, -1);
  assert.equal(high.evidence.vibrationMarginG, -0.5);
  assert.equal(medicalIntegrityAgent(incident({ temperatureC: 1 })).reasonCode, 'TEMPERATURE_LOW');
  assert.equal(medicalIntegrityAgent(incident({ vibrationG: 1.6 })).reasonCode, 'VIBRATION_HIGH');
  assert.equal(medicalIntegrityAgent(incident({ vibrationG: -1 })).reasonCode, 'SAMPLE_TELEMETRY_INVALID');
  assert.equal(medicalIntegrityAgent(incident({ temperatureC: null })).reasonCode, 'SAMPLE_TELEMETRY_INVALID');
});

test('logistics distinguishes blocked payload, busy drone, free drone and assigned flight', () => {
  const available = logisticsAgent(preflight({ ...DEFAULT_REQUEST, weightKg: DRONE.maxPayloadKg }));
  assert.equal(available.reasonCode, 'DRONE_AVAILABLE');
  assert.equal(available.evidence.payloadMarginKg, 0);
  const heavy = logisticsAgent(preflight({ ...DEFAULT_REQUEST, destinationId: 'summit', weightKg: 2.6 }));
  assert.equal(heavy.reasonCode, 'PAYLOAD_EXCEEDED');
  assert.equal(heavy.action, 'MANUAL_REQUEUE');
  near(heavy.evidence.payloadMarginKg, -0.1);
  const busy = logisticsAgent(preflight(DEFAULT_REQUEST, { droneAvailable: false }));
  assert.equal(busy.reasonCode, 'DRONE_UNAVAILABLE');
  assert.equal(busy.action, 'HOLD');
  assert.equal(busy.evidence.priority, 'urgent');
  assert.match(busy.message, /review the priority/);
  assert.match(logisticsAgent(preflight({ ...DEFAULT_REQUEST, priority: 'routine' }, { droneAvailable: false })).message, /routine request/);
  assert.equal(logisticsAgent(incident()).reasonCode, 'DRONE_ASSIGNED');
});

const recommend = snapshot => specialists.map(agent => agent(snapshot));

function resolve(snapshot, recommendations = recommend(snapshot)) {
  const decision = resolveRecommendations(snapshot, recommendations);
  assert.ok(validDecision(decision));
  assert.equal(decision.missionId, snapshot.missionId);
  assert.equal(decision.snapshotRevision, snapshot.snapshotRevision);
  return decision;
}

test('resolver independently blocks route, payload and energy failures despite fabricated readiness', () => {
  const good = freeze(preflight());
  const optimistic = freeze(recommend(good));
  const ready = resolve(good, [...optimistic].reverse());
  assert.equal(ready.action, 'READY_FOR_DISPATCH');
  assert.match(ready.explanation, /separate operator/i);
  assert.equal(resolve(preflight(DEFAULT_REQUEST, { trigger: 'dispatch', status: 'approved' })).action, 'READY_FOR_DISPATCH');
  assert.equal(resolve(preflight(DEFAULT_REQUEST, { droneAvailable: false })).action, 'HOLD');
  const [start, , , end] = good.route.points;
  for (const [snapshot, reason] of [
    [preflight(DEFAULT_REQUEST, { route: { ...good.route, points: [start, end] } }), 'ROUTE_UNSUPPORTED'],
    [preflight({ ...DEFAULT_REQUEST, destinationId: 'summit', weightKg: 2.51 }), 'PAYLOAD_EXCEEDED'],
    [preflight({ ...DEFAULT_REQUEST, weightKg: DRONE.maxPayloadKg }), 'INSUFFICIENT_ENERGY'],
  ]) {
    snapshot.energy = { flightWh: 0, reserveWh: 0, availableWh: 240, landingPct: 100 };
    snapshot.route.distanceKm = 0;
    const assessment = assessConstraints(snapshot);
    const independentlyFailed = {
      ROUTE_UNSUPPORTED: assessment.route.distanceKm === null,
      PAYLOAD_EXCEEDED: !assessment.payload,
      INSUFFICIENT_ENERGY: assessment.energy.marginWh < 0,
    };
    assert.ok(independentlyFailed[reason]);
    const decision = resolve(snapshot, optimistic);
    assert.equal(decision.action, 'BLOCK_DISPATCH');
    assert.ok(decision.reasons.includes(reason));
    assert.ok(decision.reasons.includes('CONFLICTING_RECOMMENDATIONS'));
  }
  const busy = resolve(preflight(DEFAULT_REQUEST, { droneAvailable: false }), optimistic);
  assert.ok(busy.reasons.includes('DRONE_UNAVAILABLE'));
  assert.equal(busy.action, 'HOLD');
});

test('resolver fails closed on malformed, missing, duplicated, unknown and stale recommendations', () => {
  const snapshot = preflight();
  const recs = recommend(snapshot);
  const [nav, ...others] = recs;
  const cyclic = {};
  cyclic.self = cyclic;
  const getter = { get wh() { throw new Error('Not JSON data.'); } };
  const invalid = [null, {}, [], others, [nav, ...others, nav], [undefined, ...others], [nav, ...others.slice(1), nav],
    ...[
      { agentId: 'unknown' }, { action: 'DISPATCH' }, { severity: 'high' }, { missionId: 'SD-1002' },
      { snapshotRevision: 2 }, { reasonCode: 'not_in_contract' }, { reasonCode: 'DRONE_AVAILABLE' },
      { evidence: null }, { evidence: { value: NaN } }, { evidence: cyclic }, { evidence: getter },
      { message: '  ' }, { extra: true },
    ].map(patch => [{ ...nav, ...patch }, ...others])];
  const { evidence, ...missingField } = nav;
  invalid.push([missingField, ...others]);
  invalid.push([, ...others]);
  for (const recommendations of invalid) {
    const decision = resolve(snapshot, recommendations);
    assert.equal(decision.action, 'HOLD');
    assert.ok(decision.reasons.includes('INVALID_RECOMMENDATIONS'));
    assert.ok(decision.operatorReviewRequired);
  }
  assert.ok(resolveRecommendations(snapshot).reasons.includes('INVALID_RECOMMENDATIONS'));
  assert.throws(() => resolveRecommendations({ ...snapshot, snapshotRevision: 0 }, recs), /snapshot/i);
  const decision = resolve(snapshot, recs);
  assert.ok(!validDecision(null));
  assert.ok(!validDecision({ ...decision, action: 'MANUAL_REQUEUE' }));
  assert.ok(!validDecision({ ...decision, reasons: [] }));
  assert.ok(!validDecision({ ...decision, reasons: ['made-up'] }));
  assert.ok(!validDecision({ ...decision, reasons: new Array(2) }));
  assert.ok(!validDecision({ ...decision, operatorReviewRequired: 0 }));
});

test('conflicting restrictive advice holds feasible preflight and cannot abort a healthy incident', () => {
  const snapshot = preflight();
  const [nav, ...others] = recommend(snapshot);
  const restrictive = { ...nav, action: 'HOLD', severity: 'warning' };
  assert.ok(validRecommendation(restrictive));
  const hold = resolve(snapshot, [restrictive, ...others]);
  assert.equal(hold.action, 'HOLD');
  assert.ok(hold.reasons.includes('CONFLICTING_RECOMMENDATIONS'));
  const restated = resolve(snapshot, [{ ...nav, evidence: { fabricatedDistanceKm: 0 }, message: 'Untrusted advice.' }, ...others]);
  assert.equal(restated.action, 'READY_FOR_DISPATCH');
  assert.doesNotMatch(restated.explanation, /untrusted advice/i);

  const healthy = incident();
  const forgedAbort = recommend(healthy).map(rec => rec.agentId === 'energy' ?
    { ...rec, action: 'ABORT_SIMULATION', reasonCode: 'BATTERY_LOW', severity: 'critical' } : rec);
  const review = resolve(healthy, forgedAbort);
  assert.equal(review.action, 'OPERATOR_REVIEW');
  assert.ok(review.reasons.includes('CONFLICTING_RECOMMENDATIONS'));
  assert.ok(!review.reasons.includes('BATTERY_LOW'));
  assert.equal(resolve(healthy).action, 'CONTINUE_MONITORING');
});

test('incident decisions separate actual low battery, projected shortfall and medical integrity', () => {
  const healthy = incident();
  const normalRecommendations = recommend(healthy);
  for (const [telemetry, action, medical, operator, reason] of [
    [{ temperatureC: 1 }, 'LAB_REVIEW', true, false, 'TEMPERATURE_LOW'],
    [{ temperatureC: 9 }, 'LAB_REVIEW', true, false, 'TEMPERATURE_HIGH'],
    [{ vibrationG: 2 }, 'LAB_REVIEW', true, false, 'VIBRATION_HIGH'],
    [{ temperatureC: null }, 'OPERATOR_REVIEW', true, true, 'SAMPLE_TELEMETRY_INVALID'],
    [{ batteryPct: null }, 'OPERATOR_REVIEW', false, true, 'BATTERY_TELEMETRY_INVALID'],
    [{ batteryPct: 50 }, 'OPERATOR_REVIEW', false, true, 'INSUFFICIENT_ENERGY'],
    [{ batteryPct: 29 }, 'ABORT_SIMULATION', false, true, 'BATTERY_LOW'],
    [{ batteryPct: 29, temperatureC: 9 }, 'ABORT_SIMULATION', true, true, 'BATTERY_LOW'],
  ]) {
    const snapshot = incident(telemetry);
    const decision = resolve(snapshot);
    assert.equal(decision.action, action);
    assert.equal(decision.medicalReviewRequired, medical);
    assert.equal(decision.operatorReviewRequired, operator);
    assert.ok(decision.reasons.includes(reason));
    const noRecommendations = resolve(snapshot, []);
    assert.equal(noRecommendations.action, action === 'ABORT_SIMULATION' ? action : 'OPERATOR_REVIEW');
    assert.equal(noRecommendations.medicalReviewRequired, medical);
    assert.ok(noRecommendations.operatorReviewRequired);
    assert.ok(noRecommendations.reasons.includes(reason));
    assert.ok(noRecommendations.reasons.includes('INVALID_RECOMMENDATIONS'));
  }

  const lowBattery = incident({ batteryPct: 0, temperatureC: null, vibrationG: 2 });
  const decision = resolve(lowBattery, normalRecommendations);
  assert.equal(decision.action, 'ABORT_SIMULATION');
  assert.equal(decision.severity, 'critical');
  assert.ok(decision.medicalReviewRequired);
  for (const code of ['BATTERY_LOW', 'SAMPLE_TELEMETRY_INVALID', 'VIBRATION_HIGH', 'CONFLICTING_RECOMMENDATIONS']) {
    assert.ok(decision.reasons.includes(code));
  }
  const noTelemetry = resolve(incident({}, { latestTelemetry: null }));
  assert.equal(noTelemetry.action, 'OPERATOR_REVIEW');
  assert.ok(noTelemetry.medicalReviewRequired && noTelemetry.operatorReviewRequired);
  assert.ok(noTelemetry.reasons.includes('BATTERY_TELEMETRY_INVALID'));
  assert.ok(noTelemetry.reasons.includes('SAMPLE_TELEMETRY_INVALID'));
  const sticky = resolve(incident({}, { needsMedicalReview: true, needsOperatorReview: true }));
  assert.ok(sticky.medicalReviewRequired);
  assert.ok(sticky.operatorReviewRequired);
  assert.ok(sticky.reasons.includes('MEDICAL_REVIEW_PENDING'));
});
