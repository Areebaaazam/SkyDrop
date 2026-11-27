import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, DEFAULT_REQUEST, DRONE, MAP_KM_PER_UNIT } from '../src/api.js';
import { distance, routeDurationMin } from '../src/constraints.js';
import { flightMs, flightStart } from '../src/flight.js';
import { evaluatePayloadModel, extractHistoricalMissions, isLimitsProfile, profileKey, recommendMission } from '../src/mission-intelligence.js';

const epoch = Date.UTC(2026, 10, 27);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const configured = { minTempC: 2, maxTempC: 8, maxVibrationG: 1.5 };
const notMeasured = { count: 0, mae: null, baselineMae: null };

function simulator(options, startAt = 0) {
  let now = epoch + startAt;
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const reopen = () => createApi(storage, () => now, options);
  const api = reopen();
  const start = (request = {}, demo) => {
    const { id } = demo ? api.registerDemo(demo) : api.register({ ...DEFAULT_REQUEST, ...request });
    api.evaluate(id);
    return api.dispatch(id);
  };
  const finish = (mission, receipt = true) => {
    now = flightStart(mission) + flightMs(mission);
    const reached = api.list().find(row => row.id === mission.id);
    return receipt ? api.handover(reached.id, 'Test lab') : reached;
  };
  return { api, reopen, data, start, finish, tick: ms => { now += ms; } };
}

function modelRow(n, weightKg, overrides = {}) {
  const createdAt = new Date(epoch + n * 60_000).toISOString();
  const id = `SD-${1001 + n}`;
  return { ...DEFAULT_REQUEST, id, key: `${id}:${createdAt}`, createdAt, weightKg, distanceKm: 9,
    arrivedAt: new Date(epoch + n * 60_000 + 45_000).toISOString(),
    handover: { at: new Date(epoch + n * 60_000 + 50_000).toISOString() }, source: 'user', eligible: true, ...overrides };
}

test('validated mission memory survives refresh and preserves confirmed payload and recorded evidence', () => {
  const sim = simulator();
  const finished = sim.finish(sim.start({ weightKg: .65 }));
  const reopened = sim.reopen().list();
  const [row] = extractHistoricalMissions(reopened);
  assert.deepEqual(row, extractHistoricalMissions([finished])[0]);
  assert.deepEqual(reopened, [finished]);
  assert.equal(row.id, finished.id);
  assert.equal(row.key, `${finished.id}:${finished.createdAt}`);
  assert.equal(row.source, 'user');
  assert.equal(row.eligible, true);
  assert.equal(row.status, 'delivered');
  assert.equal(row.weightKg, .65);
  assert.equal(row.operatorCorrection, null);
  const correction = { suggestedPayloadKg: .8, confirmedPayloadKg: .65 };
  assert.deepEqual(extractHistoricalMissions([{ ...finished, operatorCorrection: correction }])[0].operatorCorrection, correction);
  assert.deepEqual(row.configuredLimits, configured);
  assert.equal(row.actualDestinationId, finished.request.destinationId);
  assert.equal(row.initialBatteryPct, finished.readings[0].batteryPct);
  assert.equal(row.finalBatteryPct, finished.readings.at(-1).batteryPct);
  assert.equal(row.receiptRecorded, true);
  assert.deepEqual(row.handover, finished.handover);
  assert.deepEqual(row.telemetry, finished.readings);
  assert.deepEqual(row.route.completedPoints, finished.plan.route.points);
  near(row.distanceKm, finished.plan.route.distanceKm);
  near(row.modeledDurationMin, finished.plan.route.durationMin);
  assert.equal(sim.data.size, 1);
});

test('medical excursions and missing sensor values remain observations, never limits or training rows', () => {
  const sim = simulator();
  const { id } = sim.start({ minTempC: 3, maxTempC: 7, maxVibrationG: 1 });
  sim.tick(2_000);
  sim.api.inject(id, 'temperature');
  sim.tick(1_000);
  const finished = sim.finish(sim.api.inject(id, 'invalid_telemetry'));
  const [row] = extractHistoricalMissions([finished]);
  assert.equal(row.receiptRecorded, true);
  assert.equal(row.needsMedicalReview, true);
  assert.equal(row.eligible, false);
  assert.deepEqual(row.configuredLimits, { minTempC: 3, maxTempC: 7, maxVibrationG: 1 });
  assert.ok(row.telemetry.some(reading => reading.temperatureC === 9));
  assert.ok(row.telemetry.some(reading => reading.temperatureC === null));
  assert.deepEqual(row.alerts.map(alert => alert.code), ['TEMPERATURE_HIGH', 'SAMPLE_TELEMETRY_INVALID']);
  assert.equal(row.incidents.length, 2);
  const rec = recommendMission(finished.request, [row]);
  assert.equal(rec.payloadKg, null);
  assert.deepEqual(rec.profile, configured);
  assert.equal(rec.profileSource, 'configured');
});

test('recovery history preserves the intended lab, reached lab and actually traveled path; aborted paths stay partial', () => {
  const sim = simulator();
  const dispatched = sim.start();
  sim.tick(5_000);
  sim.api.inject(dispatched.id, 'moderate_drain');
  const proposal = sim.api.proposeRecovery(dispatched.id);
  const diverted = sim.finish(sim.api.applyRecovery(dispatched.id, proposal.recommendedCandidateId, proposal.snapshotRevision));
  const [row] = extractHistoricalMissions([diverted]);
  assert.equal(row.destinationId, 'meridian');
  assert.equal(row.actualDestinationId, 'summit');
  assert.equal(row.plannedDistanceKm, dispatched.plan.route.distanceKm);
  const leg = diverted.recovery.leg;
  const flown = [...leg.completedPoints.slice(0, -1), ...leg.route.points];
  assert.deepEqual(row.route.completedPoints, flown);
  assert.deepEqual(row.route.approvedPoints, leg.route.points);
  near(row.distanceKm, flown.slice(1).reduce((sum, point, i) => sum + distance(flown[i], point), 0) * MAP_KM_PER_UNIT);
  near(row.modeledDurationMin, routeDurationMin(row.distanceKm));
  assert.equal(row.eligible, false);
  assert.equal(row.recoveryActions.length, 1);
  assert.equal(row.incidents.length, 1);
  sim.tick(1_000);
  const second = sim.start();
  sim.tick(6_000);
  const stopped = sim.api.inject(second.id, 'battery');
  const [aborted] = extractHistoricalMissions([stopped]);
  assert.equal(aborted.status, 'aborted');
  assert.equal(aborted.actualDestinationId, null);
  assert.equal(aborted.receiptRecorded, false);
  assert.equal(aborted.eligible, false);
  near(aborted.distanceKm, stopped.plan.route.distanceKm * stopped.progress);
  assert.deepEqual(aborted.route.completedPoints.at(-1), stopped.position);
});

test('dedup uses identity and prefers a receipt, independently of malformed and excluded records', () => {
  const sim = simulator();
  const live = sim.start();
  const arrived = sim.finish(live, false);
  const delivered = sim.api.handover(live.id, 'Test lab');
  const another = simulator(undefined, 60_000);
  const later = another.finish(another.start());
  assert.equal(later.id, delivered.id);
  const invalid = [null, {}, { ...delivered, createdAt: 'yesterday' }, { ...delivered, request: { ...delivered.request, weightKg: 0 } },
    { ...delivered, readings: [{ ...delivered.readings[0], batteryPct: 110 }] }, { ...delivered, handover: null }];
  const excluded = ['benchmark', 'experiment'].map(source => ({ ...delivered, source }));
  const optIn = simulator({ experiment: { initialBatteryPct: 86, reservePct: 30, requiredCapability: 'none', deadlineMin: null, unavailableDestinationIds: [] } });
  const experimental = optIn.finish(optIn.start());
  assert.deepEqual(extractHistoricalMissions([...invalid, ...excluded, live, experimental, { ...delivered, experiment: {} }]), []);
  const rows = extractHistoricalMissions([...invalid, ...excluded, arrived, delivered, delivered, later]);
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].key, rows[1].key);
  assert.equal(rows[0].receiptRecorded, true);
});

test('blocked missions retain the plan without inventing a destination, telemetry or distance traveled', () => {
  const sim = simulator();
  const mission = sim.api.evaluate(sim.api.register({ ...DEFAULT_REQUEST, weightKg: 3 }).id);
  const [row] = extractHistoricalMissions([mission]);
  assert.equal(row.status, 'blocked');
  assert.equal(row.plannedDistanceKm, mission.plan.route.distanceKm);
  assert.equal(row.actualDestinationId, null);
  assert.equal(row.distanceKm, null);
  assert.equal(row.modeledDurationMin, null);
  assert.equal(row.initialBatteryPct, null);
  assert.equal(row.finalBatteryPct, null);
  assert.deepEqual(row.route.completedPoints, []);
  assert.equal(row.eligible, false);
});

test('demo history is retained but excluded, and seed retrieval is available only for a separately supplied seed dataset', () => {
  const sim = simulator();
  const demo = sim.finish(sim.start({}, 'medical'));
  const [row] = extractHistoricalMissions([demo]);
  assert.equal(row.source, 'demo');
  assert.equal(row.eligible, false);
  const seeds = [modelRow(1, .4, { source: 'seed' }), modelRow(2, .6, { source: 'seed' })];
  assert.equal(recommendMission(DEFAULT_REQUEST, [row, ...seeds]).payloadKg, null);
  assert.equal(recommendMission(DEFAULT_REQUEST, [{ ...row, eligible: true }]).relevantCount, 0);
  const rec = recommendMission({ ...DEFAULT_REQUEST, distanceKm: 9 }, seeds);
  assert.equal(rec.payloadKg, .5);
  assert.ok(rec.neighbors.every(n => n.source === 'seed'));
  assert.match(rec.warnings.join(), /synthetic/i);
  assert.deepEqual(evaluatePayloadModel(seeds), notMeasured);
});

test('KNN hard-filters specimens, ranks by endpoints, normalized plan distance and container, and limits the weighted median to five rows', () => {
  const input = { ...DEFAULT_REQUEST, distanceKm: 9, containerType: 'hard shell' };
  const rows = [modelRow(1, .8, { containerType: 'hard shell', distanceKm: 12, plannedDistanceKm: 9 }),
    modelRow(2, .9, { containerType: 'hard shell', distanceKm: 10 }), modelRow(3, 2.5, { containerType: 'soft shell' }),
    modelRow(4, .7), modelRow(5, 2, { originId: 'haven' }), modelRow(6, 2.4, { destinationId: 'summit' }),
    modelRow(7, .1, { sampleType: 'Swab sample', containerType: 'hard shell' }),
    modelRow(8, .1, { originId: 'haven', destinationId: 'summit' }), modelRow(9, 3)];
  const result = recommendMission(input, [rows[0], ...rows]);
  assert.equal(result.relevantCount, 6);
  assert.deepEqual(result.neighbors.map(n => n.id), ['SD-1002', 'SD-1003', 'SD-1005', 'SD-1004', 'SD-1006']);
  assert.deepEqual(result.neighbors.map(n => n.distance), [0, .1, .25, .5, 1.25]);
  assert.equal(result.payloadKg, .9);
  assert.deepEqual(result.payloadRange, { min: .7, max: 2.5 });
  assert.deepEqual(recommendMission(input, [...rows].reverse()), result);
});

test('cold start abstains and only a valid, matching operator-approved profile overrides configured illustrative limits', () => {
  const profile = { minTempC: 4, maxTempC: 12, maxVibrationG: .9 };
  const input = { ...DEFAULT_REQUEST, minTempC: 1, maxTempC: 9, maxVibrationG: 1 };
  const approved = { [profileKey(input)]: profile };
  const rec = recommendMission(input, [modelRow(1, .7)], approved);
  assert.equal(rec.payloadKg, null);
  assert.equal(rec.relevantCount, 1);
  assert.match(rec.warnings.join(), /insufficient/i);
  assert.deepEqual(rec.profile, profile);
  assert.equal(rec.profileSource, 'approved');
  assert.equal(isLimitsProfile(profile), true);
  assert.equal(isLimitsProfile({ ...profile, maxVibrationG: '1' }), false);
  assert.equal(isLimitsProfile({ ...profile, minTempC: 12 }), false);
  const wrong = recommendMission({ ...input, destinationId: 'summit' }, [], approved);
  assert.deepEqual(wrong.profile, configured);
  assert.equal(wrong.profileSource, 'configured');
  assert.equal(wrong.payloadRange, null);
  assert.equal(recommendMission(input, [], { [profileKey(input)]: { ...profile, maxTempC: 80 } }).profileSource, 'configured');
  assert.equal(profileKey({ ...input, destinationId: '__proto__' }), null);
});

test('held-out evaluation only uses completed earlier user missions and compares the same targets with a median baseline', () => {
  const rows = [.4, .8, 1, 1.4].map((weight, i) => modelRow(i, weight));
  const synthetic = modelRow(0, 2, { source: 'seed' });
  const late = modelRow(0, 2, { key: 'late', handover: { at: modelRow(4, 2).createdAt } });
  const simultaneous = modelRow(0, 2, { key: 'simultaneous', handover: { at: rows[3].createdAt } });
  const noReceipt = modelRow(0, 2, { key: 'without receipt', handover: null });
  const malformed = modelRow(0, 2, { key: 'malformed receipt', handover: { at: 'unknown' } });
  assert.deepEqual(evaluatePayloadModel(rows.slice(0, 3)), notMeasured);
  const metrics = evaluatePayloadModel([simultaneous, rows[3], late, noReceipt, malformed, rows[1], synthetic, rows[2], rows[0], rows[0]]);
  assert.equal(metrics.count, 2);
  near(metrics.mae, .5);
  near(metrics.baselineMae, .5);
});

test('an operator-confirmed autofill stays subject to the live deterministic energy and dispatch checks', () => {
  const sim = simulator();
  const request = { ...DEFAULT_REQUEST, destinationId: 'summit', weightKg: DRONE.maxPayloadKg };
  sim.finish(sim.start(request));
  sim.tick(1_000);
  sim.finish(sim.start(request));
  const longer = { ...request, originId: 'haven' };
  const suggested = recommendMission(longer, extractHistoricalMissions(sim.api.list()));
  assert.equal(suggested.payloadKg, 2.5);
  const { id } = sim.api.register({ ...longer, weightKg: suggested.payloadKg, ...suggested.profile });
  const blocked = sim.api.evaluate(id);
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.plan.checks.battery, false);
  assert.equal(blocked.plan.energy.reserveWh, DRONE.capacityWh * DRONE.reservePct / 100);
  assert.equal(blocked.dispatchedAt, null);
  assert.throws(() => sim.api.dispatch(id), /approved/i);
});
