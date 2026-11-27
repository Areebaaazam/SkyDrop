import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, DEFAULT_REQUEST, MAP_KM_PER_UNIT } from '../src/api.js';

const STORAGE_KEY = 'skydrop.missions.v1';
const EPOCH = Date.UTC(2026, 10, 27, 9);
const stamp = (ms) => new Date(EPOCH + ms).toISOString();
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const battery = mission => mission.readings.at(-1).batteryPct;
const candidate = (proposal, destinationId) => proposal.candidates.find(c => c.destinationId === destinationId);

function fixture() {
  const data = new Map();
  let elapsed = 0, writes = 0;
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem(key, value) { writes++; data.set(key, value); },
  };
  const reopen = () => createApi(storage, () => EPOCH + elapsed);
  return { api: reopen(), reopen, at: ms => { elapsed = ms; }, data, writes: () => writes };
}

const approve = api => api.evaluate(api.register(DEFAULT_REQUEST).id).id;

test('destination closure targets the active laboratory after diversion', () => {
  const { api, at } = fixture();
  const { id } = api.dispatch(approve(api));
  at(5000);
  const { recovery } = api.inject(id, 'moderate_drain');
  api.applyRecovery(id, recovery.proposal.recommendedCandidateId, recovery.revision);
  at(6000);
  const { recovery: closed, events } = api.inject(id, 'destination_unavailable');
  assert.deepEqual(closed.unavailableDestinationIds, ['summit']);
  assert.match(events.at(-1).detail, /Summit Lab/);
  assert.equal(candidate(closed.proposal, 'summit').destinationAvailable, false);
});

test('sensor incidents after diversion assess the active leg and persist the latest decision', () => {
  const { api, at, reopen } = fixture();
  const { id, intelligence: dispatch } = api.dispatch(approve(api));
  at(5000);
  const paused = api.inject(id, 'moderate_drain').recovery;
  const { recovery: { leg } } = api.applyRecovery(id, paused.proposal.recommendedCandidateId, paused.revision);
  assert.equal(leg.destinationId, 'summit');
  at(6000);
  const hot = api.inject(id, 'temperature');
  const { decision, recommendations, assessedAt } = hot.intelligence;
  assert.equal(assessedAt, stamp(6000));
  assert.equal(decision.snapshotRevision, dispatch.decision.snapshotRevision + 1);
  assert.ok(decision.reasons.includes('TEMPERATURE_HIGH'));
  assert.equal(decision.medicalReviewRequired, true);
  assert.equal(recommendations.find(r => r.agentId === 'medical').action, 'LAB_REVIEW');
  const navigation = recommendations.find(r => r.agentId === 'navigation').evidence;
  assert.equal(navigation.activeDestinationId, 'summit');
  near(navigation.distanceKm, leg.route.distanceKm);
  near(recommendations.find(r => r.agentId === 'energy').evidence.remainingFlightWh,
    leg.route.distanceKm * (8 + 2.5 * DEFAULT_REQUEST.weightKg) * (1 - hot.progress));
  // Same clock tick still creates a distinct revision; timestamps alone do not order incident records.
  const vibration = api.inject(id, 'vibration');
  assert.equal(vibration.intelligence.assessedAt, assessedAt);
  assert.equal(vibration.intelligence.decision.snapshotRevision, decision.snapshotRevision + 1);
  assert.ok(vibration.intelligence.decision.reasons.includes('VIBRATION_HIGH'));
  assertHistory(hot, vibration);
  at(7000);
  const stopped = api.inject(id, 'battery');
  assert.equal(stopped.status, 'aborted');
  assert.equal(stopped.intelligence.assessedAt, stamp(7000));
  assert.equal(stopped.intelligence.decision.action, 'ABORT_SIMULATION');
  assert.equal(stopped.intelligence.decision.medicalReviewRequired, true);
  assert.deepEqual(reopen().list(), [stopped]);
});

function assertHistory(before, after) {
  for (const key of ['readings', 'events', 'alerts']) {
    assert.deepEqual(after[key].slice(0, before[key].length), before[key], key);
  }
}

test('5-second moderate drain deducts exactly 14.1 points and leaves only Summit feasible for delivery', () => {
  const { api, at, reopen, writes } = fixture();
  const dispatched = api.dispatch(approve(api));
  const { id, plan } = dispatched;
  near(battery(dispatched), 86 - 14 / 240 * 100);
  at(5000);
  const [flying] = api.list();
  const paused = api.inject(id, 'moderate_drain');
  const batteryAtFive = battery(dispatched) - (plan.energy.flightWh - 14) * (5 / 45) / 240 * 100;
  near(batteryAtFive - battery(paused), 14.1);
  assert.equal(paused.status, 'in_transit');
  assert.equal(paused.recovery.pausedAt, stamp(5000));
  assert.equal(paused.readings.at(-1).at, stamp(5000));
  assert.equal(paused.progress, 5 / 45);
  assert.notDeepEqual(flying.position, dispatched.position);
  assert.deepEqual(paused.position, flying.position);
  assert.equal(paused.recovery.leg, null);
  assert.equal(paused.needsMedicalReview, false);
  assert.equal(paused.needsOperatorReview, true);
  assert.deepEqual(paused.alerts, []);

  const proposal = api.proposeRecovery(id);
  const original = candidate(proposal, 'meridian'), alternate = candidate(proposal, 'summit');
  assert.equal(proposal.missionId, id);
  assert.equal(proposal.recommendedCandidateId, alternate.id);
  assert.equal(original.feasible, false);
  assert.deepEqual(original.rejectionReasons, ['INSUFFICIENT_ENERGY']);
  assert.ok(original.landingPct < 30);
  assert.equal(alternate.feasible, true);
  assert.ok(alternate.landingPct >= 30);
  for (const c of [original, alternate]) {
    assert.deepEqual(c.points[0], paused.position);
    near(c.availableWh, battery(paused) * 240 / 100);
    near(c.requiredWh, 72 + c.distanceKm * (8 + 2.5 * DEFAULT_REQUEST.weightKg));
    assert.equal(c.needsMedicalReview, false);
  }

  const before = writes();
  at(50000);
  const reloaded = reopen();
  assert.deepEqual(reloaded.list(), [paused]);
  assert.deepEqual(reloaded.proposeRecovery(id), proposal);
  assert.equal(writes(), before);
});

test('operator-approved diversion resumes without teleport or recharge and records receipt at Summit after reload', () => {
  const { api, at, reopen } = fixture();
  const { id } = api.register(DEFAULT_REQUEST);
  assert.throws(() => api.proposeRecovery(id), /no recovery/i);
  assert.equal(api.evaluate(id).status, 'approved');
  const dispatched = api.dispatch(id);
  at(2500);
  const hot = api.inject(id, 'temperature');
  assert.equal(hot.needsMedicalReview, true);
  assert.equal(hot.needsOperatorReview, false);
  at(5000);
  const paused = api.inject(id, 'moderate_drain');
  assertHistory(hot, paused);
  const proposal = api.proposeRecovery(id);
  const alternate = candidate(proposal, 'summit');
  assert.equal(alternate.needsMedicalReview, true);
  assert.throws(() => api.handover(id, 'Demo lab'), /after.*arrives/i);

  const resumedAt = 60000;
  at(resumedAt);
  const resumed = reopen().applyRecovery(id, alternate.id, proposal.snapshotRevision);
  const { leg } = resumed.recovery;
  assert.equal(resumed.status, 'in_transit');
  assert.equal(resumed.recovery.pausedAt, null);
  assert.equal(resumed.progress, 0);
  assert.deepEqual(resumed.position, paused.position);
  assert.deepEqual(leg.completedPoints, [dispatched.position, paused.position]);
  assert.deepEqual(leg.route.points, alternate.points);
  assert.equal(leg.destinationId, 'summit');
  assert.equal(leg.startedAt, stamp(resumedAt));
  assert.equal(leg.durationMs, Math.round(45000 * alternate.distanceKm / dispatched.plan.route.distanceKm));
  assert.deepEqual(resumed.plan, dispatched.plan);
  assert.deepEqual(resumed.request, DEFAULT_REQUEST);
  assert.equal(resumed.dispatchedAt, dispatched.dispatchedAt);
  near(leg.startBatteryPct, battery(paused));
  near(battery(resumed), battery(paused));
  assertHistory(paused, resumed);
  assert.equal(resumed.events.at(-1).title, 'Recovery approved');
  assert.throws(() => api.applyRecovery(id, alternate.id, proposal.snapshotRevision), /no paused/i);

  at(resumedAt + 3000);
  const [moving] = reopen().list();
  near(moving.progress, 3000 / leg.durationMs);
  const delta = alternate.points[1].map((end, axis) => end - paused.position[axis]);
  const fraction = moving.progress * alternate.distanceKm / (Math.hypot(...delta) * MAP_KM_PER_UNIT);
  assert.ok(fraction > 0 && fraction < 1);
  delta.forEach((step, axis) => near(moving.position[axis], paused.position[axis] + step * fraction));
  assert.ok(battery(moving) < battery(resumed));
  at(resumedAt + leg.durationMs - 1);
  assert.equal(reopen().list()[0].status, 'in_transit');
  at(resumedAt + leg.durationMs + 5000);
  const refreshed = reopen();
  const [arrived] = refreshed.list();
  assert.equal(arrived.status, 'arrived');
  assert.equal(arrived.arrivedAt, stamp(resumedAt + leg.durationMs));
  assert.equal(arrived.readings.at(-1).at, arrived.arrivedAt);
  assert.deepEqual(arrived.position, [632, 320]);
  near(battery(arrived), alternate.landingPct);
  assertHistory(resumed, arrived);
  const delivered = refreshed.handover(id, '  Demo lab  ');
  assert.equal(delivered.status, 'delivered');
  assert.equal(delivered.request.destinationId, 'meridian');
  assert.deepEqual(delivered.handover, { recipient: 'Demo lab', at: stamp(resumedAt + leg.durationMs + 5000), destinationId: 'summit' });
  assert.match(delivered.events.at(-1).detail, /Summit Lab.*does not confirm sample acceptance/i);
  assert.equal(delivered.needsMedicalReview, true);
  assert.equal(delivered.needsOperatorReview, true);
  assert.deepEqual(delivered.alerts, hot.alerts);
  assertHistory(arrived, delivered);
  assert.throws(() => refreshed.handover(id, 'Other label'), /once/i);
  assert.deepEqual(reopen().list(), [delivered]);
});

test('lab closures are cumulative; return reserves the drone until it reaches the original clinic', () => {
  const { api, at, reopen } = fixture();
  const id = approve(api), next = approve(api);
  const dispatched = api.dispatch(id);
  at(5000);
  api.inject(id, 'destination_unavailable');
  const first = api.proposeRecovery(id);
  assert.deepEqual(candidate(first, 'meridian').rejectionReasons, ['DESTINATION_UNAVAILABLE']);
  assert.equal(first.recommendedCandidateId, candidate(first, 'summit').id);
  at(50000);
  assert.throws(() => api.dispatch(next), /already in use/i);
  const paused = api.inject(id, 'alternate_unavailable');
  assert.equal(paused.recovery.pausedAt, stamp(5000));
  assert.deepEqual(new Set(paused.recovery.unavailableDestinationIds), new Set(['meridian', 'summit']));
  const proposal = reopen().proposeRecovery(id);
  for (const lab of ['meridian', 'summit']) {
    assert.deepEqual(candidate(proposal, lab).rejectionReasons, ['DESTINATION_UNAVAILABLE']);
  }
  const back = candidate(proposal, 'cedar');
  assert.equal(back.action, 'RETURN_TO_ORIGIN');
  assert.equal(proposal.recommendedCandidateId, back.id);
  const returning = api.applyRecovery(id, back.id, proposal.snapshotRevision);
  assert.deepEqual(returning.position, paused.position);
  at(50000 + returning.recovery.leg.durationMs - 1);
  assert.throws(() => api.dispatch(next), /already in use/i);
  at(50000 + returning.recovery.leg.durationMs);
  assert.equal(api.dispatch(next).status, 'in_transit');
  const [, returned] = reopen().list();
  assert.equal(returned.status, 'returned');
  assert.equal(returned.arrivedAt, stamp(50000 + returning.recovery.leg.durationMs));
  assert.deepEqual(returned.position, dispatched.position);
  assert.equal(returned.handover, null);
  assert.throws(() => api.handover(id, 'Demo lab'), /after.*arrives/i);
});

test('when neither delivery nor return is feasible, stopping requires approval and does not simulate arrival', () => {
  const { api, at, reopen } = fixture();
  const id = approve(api);
  api.dispatch(id);
  at(15000);
  for (const kind of ['destination_unavailable', 'alternate_unavailable', 'moderate_drain']) api.inject(id, kind);
  const paused = api.inject(id, 'moderate_drain');
  const proposal = api.proposeRecovery(id);
  assert.equal(paused.status, 'in_transit');
  assert.ok(battery(paused) > 30, 'current battery exceeds reserve even though return would breach it');
  assert.deepEqual(candidate(proposal, 'cedar').rejectionReasons, ['INSUFFICIENT_ENERGY']);
  const stop = candidate(proposal, null);
  assert.deepEqual(proposal.candidates.filter(c => c.feasible), [stop]);
  assert.equal(stop.action, 'ABORT_SIMULATION');
  assert.equal(proposal.recommendedCandidateId, stop.id);
  assert.deepEqual(stop.points, []);
  assert.equal(stop.landingPct, null);

  at(60000);
  const stopped = reopen().applyRecovery(id, stop.id, proposal.snapshotRevision);
  assert.equal(stopped.status, 'aborted');
  assert.equal(stopped.arrivedAt, null);
  assert.deepEqual(stopped.position, paused.position);
  assert.equal(stopped.progress, paused.progress);
  assert.deepEqual(stopped.readings, paused.readings);
  assert.equal(stopped.needsOperatorReview, true);
  assert.equal(stopped.needsMedicalReview, false);
  assert.throws(() => api.handover(id, 'Demo lab'), /after.*arrives/i);
  at(120000);
  assert.deepEqual(reopen().list(), [stopped]);
});

test('application rejects stale, unsafe, unknown and tampered choices without writes', () => {
  const { api, at, data, reopen, writes } = fixture();
  const id = approve(api);
  api.dispatch(id);
  at(5000);
  api.inject(id, 'moderate_drain');
  const stale = api.proposeRecovery(id);
  const paused = api.inject(id, 'alternate_unavailable');
  const proposal = api.proposeRecovery(id);
  const before = writes();
  assert.ok(proposal.snapshotRevision > stale.snapshotRevision);
  assert.throws(() => api.applyRecovery(id, stale.recommendedCandidateId, stale.snapshotRevision), /stale/i);
  assert.throws(() => api.applyRecovery(id, candidate(proposal, 'meridian').id, proposal.snapshotRevision), /not feasible/i);
  assert.throws(() => api.applyRecovery(id, 'unknown', proposal.snapshotRevision), /not feasible/i);
  assert.deepEqual(api.list(), [paused]);
  assert.equal(writes(), before);

  const saved = JSON.parse(data.get(STORAGE_KEY));
  const stored = saved[0].recovery.proposal;
  const original = candidate(stored, 'meridian');
  original.feasible = true;
  original.energyFeasible = true;
  original.rejectionReasons = [];
  stored.recommendedCandidateId = original.id;
  const tampered = JSON.stringify(saved);
  data.set(STORAGE_KEY, tampered);
  const reloaded = reopen();
  assert.throws(() => reloaded.proposeRecovery(id), /modified/i);
  assert.throws(() => reloaded.applyRecovery(id, original.id, stored.snapshotRevision), /modified/i);
  assert.equal(writes(), before);
  assert.equal(data.get(STORAGE_KEY), tampered);
});

test('critical battery immediately stops the simulation at 20% with operator review only', () => {
  const { api, at, reopen } = fixture();
  const id = approve(api), next = approve(api);
  api.dispatch(id);
  at(5000);
  const flying = api.list().find(m => m.id === id);
  const stopped = api.inject(id, 'battery');
  assert.equal(stopped.status, 'aborted');
  assert.deepEqual(stopped.position, flying.position);
  assert.equal(stopped.progress, flying.progress);
  assert.equal(stopped.arrivedAt, null);
  assert.equal(battery(stopped), 20);
  assert.deepEqual(stopped.alerts.map(({ code }) => code), ['BATTERY_LOW']);
  assert.equal(stopped.needsOperatorReview, true);
  assert.equal(stopped.needsMedicalReview, false);
  const proposal = reopen().proposeRecovery(id);
  assert.equal(proposal.recommendedCandidateId, null);
  assert.ok(proposal.candidates.length > 0);
  for (const c of proposal.candidates) {
    assert.equal(c.feasible, false);
    assert.equal(c.needsMedicalReview, false);
    assert.throws(() => api.applyRecovery(id, c.id, proposal.snapshotRevision), /no paused/i);
  }
  assert.equal(api.dispatch(next).status, 'in_transit');
  at(60000);
  assert.deepEqual(reopen().list()[1], stopped);
});
