import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_REQUEST, DRONE, LAUNCH_ENERGY_WH, MAP_KM_PER_UNIT, makePlan, routeLength } from '../src/constraints.js';
import { validRecommendation } from '../src/recovery.js';
import { eligibleAlternateIds, evaluateRecoveryCandidates, generateRecoveryCandidates } from '../src/recovery-planner.js';

const timestamp = '2026-11-27T09:00:05.000Z';
const action = {
  original: 'CONTINUE_ORIGINAL', alternate: 'DIVERT_TO_ALTERNATE_LAB', return: 'RETURN_TO_ORIGIN', abort: 'ABORT_SIMULATION',
};
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

function snapshot(overrides = {}) {
  return {
    missionId: 'SD-1001', snapshotRevision: 3, timestamp, status: 'in_transit',
    position: [225.98319838281748, 242.32277068208688], request: { ...DEFAULT_REQUEST },
    latestTelemetry: { at: timestamp, temperatureC: 5, vibrationG: 0.5, batteryPct: 81.12 },
    unavailableDestinationIds: [], needsMedicalReview: false, needsOperatorReview: false, ...overrides,
  };
}

function freeze(value) {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze);
  return value;
}

const option = (candidates, key) => candidates.find(candidate => candidate.action === action[key]);
const propose = s => evaluateRecoveryCandidates(s, generateRecoveryCandidates(s));

test('generates pure, stable current-position candidates with four assessments each', () => {
  const s = freeze(snapshot({ needsMedicalReview: true, needsOperatorReview: true }));
  const candidates = freeze(generateRecoveryCandidates(s));
  assert.deepEqual(candidates.map(c => c.action), Object.values(action));
  assert.equal(new Set(candidates.map(c => c.id)).size, 4);
  assert.deepEqual(eligibleAlternateIds('meridian'), ['summit']);
  assert.deepEqual(eligibleAlternateIds('summit'), ['meridian']);
  assert.deepEqual(eligibleAlternateIds('cedar'), []);
  assert.deepEqual(eligibleAlternateIds(null), []);
  for (const [key, destinationId, end] of [
    ['original', 'meridian', [638, 135]], ['alternate', 'summit', [632, 320]], ['return', 'cedar', [184, 280]],
  ]) {
    const c = option(candidates, key);
    assert.equal(c.destinationId, destinationId);
    assert.deepEqual(c.points[0], s.position);
    assert.deepEqual(c.points.at(-1), end);
    near(c.distanceKm, routeLength(c.points) * MAP_KM_PER_UNIT);
    near(c.durationMin, c.distanceKm * 60 / 48);
    assert.ok(c.feasible);
  }
  for (const c of candidates) {
    assert.equal(c.missionId, s.missionId);
    assert.equal(c.snapshotRevision, s.snapshotRevision);
    assert.ok(c.needsMedicalReview);
    assert.deepEqual(c.recommendations.map(r => r.agentId), ['navigation', 'energy', 'medical', 'logistics']);
    assert.ok(c.recommendations.every(r => validRecommendation(r) && r.missionId === s.missionId && r.snapshotRevision === s.snapshotRevision));
  }
  const p = evaluateRecoveryCandidates(s, candidates);
  assert.deepEqual(p.candidates, candidates);
  assert.deepEqual(JSON.parse(JSON.stringify(p)), p);
  assert.deepEqual(propose(s), p);
  assert.equal(p.recommendedCandidateId, option(candidates, 'alternate').id);
  assert.equal(evaluateRecoveryCandidates(s, [...candidates].reverse()).recommendedCandidateId, p.recommendedCandidateId);
  assert.deepEqual(generateRecoveryCandidates({ ...s, snapshotRevision: 4 }).map(c => c.id), candidates.map(c => c.id));
  const reversed = generateRecoveryCandidates(snapshot({ request: { ...DEFAULT_REQUEST, originId: 'haven', destinationId: 'summit' } }));
  assert.equal(option(reversed, 'alternate').destinationId, 'meridian');
  assert.equal(option(reversed, 'return').destinationId, 'haven');
});

test('5-second moderate drain crosses only the original delivery reserve', () => {
  const { energy } = makePlan(DEFAULT_REQUEST);
  const batteryAtFiveSeconds = (energy.availableWh - LAUNCH_ENERGY_WH - (energy.flightWh - LAUNCH_ENERGY_WH) * 5 / 45) / DRONE.capacityWh * 100;
  const latestTelemetry = { ...snapshot().latestTelemetry, batteryPct: batteryAtFiveSeconds - 14.1 };
  const s = snapshot({ latestTelemetry });
  const p = propose(s);
  const original = option(p.candidates, 'original');
  const alternate = option(p.candidates, 'alternate');
  near(original.distanceKm, 7.81951876014944);
  near(alternate.distanceKm, 7.449490288635119);
  for (const c of [original, alternate]) {
    const flightWh = c.distanceKm * (8 + 2.5 * s.request.weightKg);
    near(c.availableWh, 240 * latestTelemetry.batteryPct / 100);
    near(c.requiredWh, flightWh + 72);
    near(c.landingPct, (c.availableWh - flightWh) / 240 * 100);
    assert.ok(c.landingPct <= latestTelemetry.batteryPct);
    assert.ok(!c.needsMedicalReview);
  }
  assert.ok(original.landingPct < 30 && alternate.landingPct >= 30);
  assert.deepEqual(original.rejectionReasons, ['INSUFFICIENT_ENERGY']);
  assert.equal(p.recommendedCandidateId, alternate.id);
  assert.match(p.explanation, /Summit Lab.*approve/);
});

test('filters unavailable labs before falling back to the original clinic, then stop', () => {
  const unavailableDestinationIds = ['meridian', 'summit'];
  const s = snapshot({ unavailableDestinationIds });
  const p = propose(s);
  for (const key of ['original', 'alternate']) {
    const c = option(p.candidates, key);
    assert.ok(c.routeFeasible && c.energyFeasible && c.destinationEligible && !c.destinationAvailable && !c.feasible);
    assert.deepEqual(c.rejectionReasons, ['DESTINATION_UNAVAILABLE']);
    assert.equal(c.recommendations[3].reasonCode, 'DESTINATION_UNAVAILABLE');
  }
  assert.equal(p.recommendedCandidateId, option(p.candidates, 'return').id);
  assert.match(p.explanation, /return to Cedar Clinic/);
  const failedReturn = propose({ ...s, latestTelemetry: { ...s.latestTelemetry, batteryPct: DRONE.reservePct } });
  const stop = option(failedReturn.candidates, 'abort');
  assert.equal(failedReturn.recommendedCandidateId, stop.id);
  assert.deepEqual([stop.destinationId, stop.points, stop.distanceKm, stop.durationMin, stop.requiredWh, stop.landingPct],
    [null, [], null, null, null, null]);
  assert.ok(stop.feasible && !stop.energyFeasible);
  const atOrigin = propose({ ...s, position: [184, 280], latestTelemetry: { ...s.latestTelemetry, batteryPct: DRONE.reservePct } });
  const arrival = option(atOrigin.candidates, 'return');
  assert.equal(arrival.distanceKm, 0);
  assert.equal(arrival.landingPct, DRONE.reservePct);
  assert.equal(atOrigin.recommendedCandidateId, arrival.id);
});

test('does not offer flight from inside or touching the exclusion zone', () => {
  for (const position of [[417, 218], [417, 157], [478, 218]]) {
    const p = propose(snapshot({ position }));
    for (const key of ['original', 'alternate', 'return']) {
      const c = option(p.candidates, key);
      assert.ok(!c.feasible && !c.routeFeasible);
      assert.deepEqual([c.points, c.distanceKm, c.durationMin, c.requiredWh, c.landingPct], [[], null, null, null, null]);
      assert.deepEqual(c.rejectionReasons, ['POSITION_IN_EXCLUSION_ZONE']);
    }
    assert.equal(p.recommendedCandidateId, option(p.candidates, 'abort').id);
  }
});

test('rejects modified identities, stale revisions, unsupported paths and duplicate candidates', () => {
  const s = snapshot();
  const candidates = generateRecoveryCandidates(s);
  const original = option(candidates, 'original');
  const stop = option(candidates, 'abort');
  const end = original.points.at(-1);
  const sparse = original.points.slice();
  delete sparse[0];
  for (const patch of [
    { points: null }, { points: [] }, { points: sparse }, { points: [[0, 0], ...original.points.slice(1)] },
    { points: [...original.points.slice(0, -1), [end[0], end[1] + 1]] }, { points: [s.position, end] },
    { points: [s.position, [340, 140], [494, 140], end] }, { points: [s.position, [417, NaN], end] },
    { id: 'unknown' }, { action: action.alternate }, { action: 'NOT_AN_ACTION' }, { destinationId: 'summit' },
    { missionId: 'SD-1002' }, { snapshotRevision: s.snapshotRevision - 1 },
  ]) {
    const p = evaluateRecoveryCandidates(s, [{ ...original, ...patch }, stop]);
    assert.ok(!p.candidates[0].feasible, JSON.stringify(patch));
    assert.ok(p.candidates[0].rejectionReasons.includes('INVALID_CANDIDATE'));
    assert.equal(p.recommendedCandidateId, stop.id);
  }
  const substitutedClinic = evaluateRecoveryCandidates(s, [{ ...option(candidates, 'return'), destinationId: 'haven' }]);
  assert.ok(substitutedClinic.candidates[0].rejectionReasons.includes('DESTINATION_INELIGIBLE'));
  assert.equal(substitutedClinic.recommendedCandidateId, null);
  const duplicated = evaluateRecoveryCandidates(s, [original, original, stop]);
  assert.ok(duplicated.candidates.slice(0, 2).every(c => c.rejectionReasons.includes('INVALID_CANDIDATE')));
  assert.equal(duplicated.recommendedCandidateId, stop.id);
});

test('does not trust supplied numeric estimates, assessments, or feasibility flags', () => {
  const s = snapshot({ latestTelemetry: { ...snapshot().latestTelemetry, batteryPct: 81.12 - 19.3 } });
  const original = option(generateRecoveryCandidates(s), 'original');
  const p = evaluateRecoveryCandidates(s, [{ ...original,
    distanceKm: 0, durationMin: 0, requiredWh: 0, availableWh: 240, landingPct: 100,
    routeFeasible: true, energyFeasible: true, feasible: true, rejectionReasons: [], recommendations: [],
  }]);
  assert.deepEqual(p.candidates, [original]);
  assert.equal(p.recommendedCandidateId, null);
});

test('invalid battery and excessive payload block flight while medical review stays separate', () => {
  const s = snapshot({ request: { ...DEFAULT_REQUEST, weightKg: 2.51 }, latestTelemetry: { batteryPct: NaN, temperatureC: 10, vibrationG: 0.5 } });
  const p = propose(s);
  for (const key of ['original', 'alternate', 'return']) {
    const c = option(p.candidates, key);
    assert.equal(c.availableWh, null);
    assert.equal(c.landingPct, null);
    assert.ok(c.needsMedicalReview);
    assert.deepEqual(c.rejectionReasons, ['BATTERY_TELEMETRY_INVALID', 'PAYLOAD_EXCEEDED']);
    assert.ok(c.recommendations.every(validRecommendation));
  }
  assert.equal(p.recommendedCandidateId, option(p.candidates, 'abort').id);
  const medicalOnly = propose(snapshot({ latestTelemetry: { ...snapshot().latestTelemetry, temperatureC: 10 } }));
  assert.ok(option(medicalOnly.candidates, 'alternate').needsMedicalReview);
  assert.equal(medicalOnly.recommendedCandidateId, option(medicalOnly.candidates, 'alternate').id);
});

test('critical battery in a stopped simulation cannot authorize a second abort', () => {
  const s = snapshot({ status: 'aborted', latestTelemetry: { ...snapshot().latestTelemetry, batteryPct: 20 } });
  const p = propose(s);
  assert.ok(p.candidates.every(c => !c.feasible && c.rejectionReasons.includes('MISSION_NOT_ACTIVE')));
  const stop = option(p.candidates, 'abort');
  assert.equal(stop.recommendations[1].reasonCode, 'BATTERY_LOW');
  assert.equal(stop.recommendations[1].action, 'OPERATOR_REVIEW');
  assert.equal(p.recommendedCandidateId, null);
  assert.match(p.explanation, /below.*reserve/i);
  assert.match(p.explanation, /already stopped/i);
});
