import test from 'node:test';
import assert from 'node:assert/strict';
import { buildComparison } from '../src/signature-comparison.js';
import { evaluateStaticRemainder } from '../src/recovery-planner.js';
import { RESERVE_WH, remainingFlightEnergyWh } from '../src/constraints.js';

const original = lane => lane.proposal.candidates.find(candidate => candidate.action === 'CONTINUE_ORIGINAL');

test('different original-destination paths explain the accepted comparison energy difference', () => {
  const { lanes: { static: fixed, adaptive: replanned } } = buildComparison().frames.find(frame => frame.phase === 'proposal');
  const a = original(fixed), b = original(replanned);
  assert.deepEqual(fixed.mission.position, replanned.mission.position);
  assert.equal(fixed.mission.readings.at(-1).batteryPct, replanned.mission.readings.at(-1).batteryPct);
  assert.equal(a.availableWh, b.availableWh);
  assert.equal(a.distanceKm.toFixed(3), '8.123');
  assert.equal(b.distanceKm.toFixed(3), '7.820');
  assert.equal(a.requiredWh, remainingFlightEnergyWh(a.distanceKm, fixed.mission.request.weightKg) + RESERVE_WH);
  assert.equal(b.requiredWh, remainingFlightEnergyWh(b.distanceKm, replanned.mission.request.weightKg) + RESERVE_WH);
});

test('policy evaluators compute identical energy for an identical path at the incident', () => {
  const { lanes: { adaptive: lane } } = buildComparison().frames.find(frame => frame.phase === 'proposal');
  const mission = lane.mission;
  const candidate = original(lane);
  const staticOnTheSamePath = evaluateStaticRemainder({ missionId: mission.id, snapshotRevision: mission.recovery.revision,
    timestamp: mission.recovery.pausedAt, status: mission.status, request: mission.request, position: mission.position,
    latestTelemetry: mission.readings.at(-1), unavailableDestinationIds: mission.recovery.unavailableDestinationIds,
    needsMedicalReview: mission.needsMedicalReview, needsOperatorReview: mission.needsOperatorReview }, candidate.points).candidates[0];
  for (const key of ['distanceKm', 'durationMin', 'availableWh', 'requiredWh', 'landingPct', 'feasible']) {
    assert.equal(staticOnTheSamePath[key], candidate[key], key);
  }
});
