import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, DEFAULT_REQUEST, DEMO_SECONDS, DRONE, MAP_KM_PER_UNIT, SITES, ZONES } from '../src/api.js';
import { assessSensors } from '../src/sensors.js';

const STORAGE_KEY = 'skydrop.missions.v1';
const EPOCH = Date.UTC(2026, 10, 27, 9);
const DEMO_MS = DEMO_SECONDS * 1000;
const stamp = (offset) => new Date(EPOCH + offset).toISOString();
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

function fixture() {
  const data = new Map();
  let elapsed = 0;
  let writes = 0;
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem(key, value) {
      writes++;
      data.set(key, value);
    },
  };
  const reopen = () => createApi(storage, () => EPOCH + elapsed);
  return { api: reopen(), reopen, advance: (ms) => { elapsed += ms; }, writes: () => writes, data };
}

function approve(api, request = DEFAULT_REQUEST) {
  return api.evaluate(api.register(request).id).id;
}

function sitePoint(id) {
  const { x, y } = SITES.find((site) => site.id === id);
  return [x, y];
}
const legs = (points) => points.slice(1).map((end, i) => [points[i], end]);
const length = (points) => legs(points).reduce((sum, [[ax, ay], [bx, by]]) => sum + Math.hypot(bx - ax, by - ay), 0);
function clearance([ax, ay], [bx, by], { x, y }) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx ** 2 + dy ** 2)));
  return Math.hypot(ax + t * dx - x, ay + t * dy - y);
}

function assertClear(points) {
  for (const zone of ZONES) {
    for (const leg of legs(points)) assert.ok(clearance(...leg, zone) > zone.radius, `Restricted leg: ${leg}`);
  }
}

test('plans the shortest allowed default detour without writing to storage', () => {
  const { api, writes } = fixture();
  const plan = api.plan(DEFAULT_REQUEST);
  const a = sitePoint('cedar'), b = sitePoint('meridian');
  const central = ZONES.find((zone) => zone.name === 'Central exclusion zone');
  assert.ok(clearance(a, b, central) < 12, 'default direct leg crosses well inside the 61-unit zone');
  assert.equal(plan.route.directBlocked, true);
  assert.deepEqual(plan.checks, { route: true, payload: true, battery: true });
  assert.equal(plan.feasible, true);
  assert.deepEqual(plan.route.points, [a, [340, 140], [494, 140], b]);
  assertClear(plan.route.points);
  near(plan.route.distanceKm, length(plan.route.points) * MAP_KM_PER_UNIT);
  assert.ok(plan.route.durationMin > DEMO_SECONDS / 60);
  near(plan.energy.reserveWh, DRONE.capacityWh * 0.3);
  assert.ok(plan.energy.availableWh >= plan.energy.flightWh + plan.energy.reserveWh);
  assert.equal(writes(), 0);
  assert.deepEqual(api.list(), []);
});

test('checks every leg, including a near-boundary crossing from an apparently clear waypoint', () => {
  const { api } = fixture();
  const [zone] = ZONES;
  const start = sitePoint('cedar'), end = sitePoint('meridian');
  const shortTop = [417, 148], shortBottom = [417, 289];
  const plan = api.plan(DEFAULT_REQUEST);
  assert.ok(Math.hypot(shortTop[0] - zone.x, shortTop[1] - zone.y) > zone.radius);
  assert.ok(clearance(start, shortTop, zone) < zone.radius);
  assert.ok(zone.radius - clearance(start, shortTop, zone) < 0.1);
  assert.ok(clearance(start, shortBottom, zone) > zone.radius);
  assert.ok(clearance(shortBottom, end, zone) < zone.radius);
  for (const waypoint of [shortTop, shortBottom]) {
    assert.ok(length([start, waypoint, end]) * MAP_KM_PER_UNIT < plan.route.distanceKm);
  }

  for (const [originId, destinationId, blocked] of [
    ['cedar', 'summit', false], ['haven', 'meridian', false], ['haven', 'summit', true],
  ]) {
    const { route, checks } = api.plan({ ...DEFAULT_REQUEST, originId, destinationId });
    assert.equal(route.directBlocked, blocked);
    assert.equal(checks.route, true);
    assertClear(route.points);
    if (!blocked) assert.deepEqual(route.points, [sitePoint(originId), sitePoint(destinationId)]);
  }
  assert.deepEqual(api.plan({ ...DEFAULT_REQUEST, originId: 'haven', destinationId: 'summit' }).route.points,
    [sitePoint('haven'), shortBottom, sitePoint('summit')]);
});

test('payload and energy checks block independently and cannot be overridden on dispatch', () => {
  const { api, writes } = fixture();
  const energyOnly = api.plan({ ...DEFAULT_REQUEST, weightKg: DRONE.maxPayloadKg });
  assert.deepEqual(energyOnly.checks, { route: true, payload: true, battery: false });
  assert.ok(energyOnly.energy.flightWh + energyOnly.energy.reserveWh > energyOnly.energy.availableWh);
  assert.ok(energyOnly.energy.landingPct < DRONE.reservePct);
  const payloadOnly = api.plan({ ...DEFAULT_REQUEST, destinationId: 'summit', weightKg: 2.51 });
  assert.deepEqual(payloadOnly.checks, { route: true, payload: false, battery: true });
  const pending = api.register({ ...DEFAULT_REQUEST, weightKg: 20 });
  assert.equal(pending.status, 'pending');
  assert.equal(pending.plan, null);
  const blocked = api.evaluate(pending.id);
  assert.equal(blocked.status, 'blocked');
  assert.deepEqual(blocked.plan.checks, { route: true, payload: false, battery: false });
  assert.ok(blocked.plan.energy.flightWh > energyOnly.energy.flightWh);
  const before = writes();
  assert.throws(() => api.dispatch(blocked.id), /approved/i);
  assert.deepEqual(api.list(), [blocked]);
  assert.equal(writes(), before);
});

test('reserves one drone, then dispatch can notice the previous arrival without a poll', () => {
  const { api, advance, writes } = fixture();
  const first = approve(api), second = approve(api);
  assert.deepEqual([first, second], ['SD-1001', 'SD-1002']);
  assert.deepEqual(api.list().map(({ id }) => id), [second, first]);
  const dispatched = api.dispatch(first);
  assert.equal(dispatched.status, 'in_transit');
  assert.equal(dispatched.dispatchedAt, stamp(0));
  assert.equal(dispatched.progress, 0);
  assert.deepEqual(dispatched.position, sitePoint('cedar'));
  const before = writes();
  advance(DEMO_MS - 1);
  assert.throws(() => api.dispatch(second), /already in use/i);
  assert.equal(writes(), before + 1);
  const [held] = api.list();
  assert.equal(held.status, 'approved');
  assert.equal(held.intelligence.decision.action, 'HOLD');
  assert.ok(held.intelligence.decision.reasons.includes('DRONE_UNAVAILABLE'));
  advance(1);
  assert.equal(api.dispatch(second).status, 'in_transit');
  assert.equal(writes(), before + 2);
  const [, arrived] = api.list();
  assert.equal(arrived.status, 'arrived');
  assert.equal(arrived.arrivedAt, stamp(DEMO_MS));
});

test('polls persist interpolated progress as the clock advances, even between samples', () => {
  const { api, advance, writes } = fixture();
  const dispatched = api.dispatch(approve(api));
  const before = writes();
  advance(250);
  const [firstPoll] = api.list();
  assert.ok(firstPoll.progress > 0);
  assert.notDeepEqual(firstPoll.position, dispatched.position);
  assert.equal(writes(), before + 1);
  advance(250);
  const [secondPoll] = api.list();
  assert.ok(secondPoll.progress > firstPoll.progress);
  assert.equal(secondPoll.readings.length, 1);
  assert.equal(writes(), before + 2);
  assert.deepEqual(api.list(), [secondPoll]);
  assert.equal(writes(), before + 2);
  advance(2500);
  assert.equal(api.list()[0].readings.at(-1).at, stamp(3000));
  assert.equal(writes(), before + 3);
  api.list();
  assert.equal(writes(), before + 3);

  advance(DEMO_MS / 2 - 3000);
  const [halfway] = api.list();
  assert.equal(halfway.progress, 0.5);
  const points = dispatched.plan.route.points;
  near(halfway.position[0], points[1][0] + length(points) / 2 - length(points.slice(0, 2)));
  near(halfway.position[1], points[1][1]);
  assert.equal(writes(), before + 4);
});

test('injected pulses persist and alert once per continuous episode, including after reopening', () => {
  const { api, reopen, advance, writes } = fixture();
  const id = approve(api);
  api.dispatch(id);
  advance(1750);
  const before = writes();
  const temperature = api.inject(id, 'temperature');
  assert.equal(temperature.readings.at(-1).at, stamp(1750));
  assert.ok(temperature.readings.at(-1).temperatureC > DEFAULT_REQUEST.maxTempC);
  assert.equal(writes(), before + 1);
  const resumed = reopen();
  assert.deepEqual(resumed.list()[0], temperature);
  const continuous = resumed.inject(id, 'temperature');
  assert.equal(continuous.readings.length, temperature.readings.length + 1);
  assert.deepEqual(continuous.alerts, temperature.alerts);
  assert.deepEqual(continuous.events, temperature.events);
  const vibration = api.inject(id, 'vibration');
  assert.ok(vibration.readings.at(-1).vibrationG > DEFAULT_REQUEST.maxVibrationG);
  assert.equal(vibration.needsMedicalReview, true);
  assert.equal(vibration.needsOperatorReview, false);
  const repeated = api.inject(id, 'temperature');
  assert.equal(repeated.readings.length, vibration.readings.length + 1);
  assert.deepEqual(repeated.alerts.map(({ code, kind }) => [code, kind]), [
    ['TEMPERATURE_HIGH', 'temperature'], ['VIBRATION_HIGH', 'vibration'], ['TEMPERATURE_HIGH', 'temperature'],
  ]);
  assert.equal(repeated.events.filter(({ at, title }) => at === stamp(1750) && title === 'Sensor event').length, 3);
  advance(1250);
  const [settled] = reopen().list();
  const latest = settled.readings.at(-1);
  assert.equal(latest.at, stamp(3000));
  assert.ok(latest.temperatureC >= DEFAULT_REQUEST.minTempC && latest.temperatureC <= DEFAULT_REQUEST.maxTempC);
  assert.ok(latest.vibrationG >= 0 && latest.vibrationG <= DEFAULT_REQUEST.maxVibrationG);
  assert.equal(settled.status, 'in_transit');
  assert.deepEqual(settled.alerts, repeated.alerts);
  assert.equal(settled.needsMedicalReview, true);
  assert.equal(settled.needsOperatorReview, false);
  advance(500);
  const recurring = api.inject(id, 'temperature');
  assert.equal(recurring.alerts.length, settled.alerts.length + 1);
  assert.equal(recurring.alerts.at(-1).code, 'TEMPERATURE_HIGH');
  assert.equal(recurring.alerts.at(-1).at, stamp(3500));
});

test('low temperature requires medical review only', () => {
  const { api } = fixture();
  const id = approve(api);
  const dispatched = api.dispatch(id);
  assert.equal(dispatched.needsMedicalReview, false);
  assert.equal(dispatched.needsOperatorReview, false);
  const low = api.inject(id, 'temperature_low');
  assert.ok(low.readings.at(-1).temperatureC < DEFAULT_REQUEST.minTempC);
  assert.deepEqual(low.alerts.map(({ code, kind }) => [code, kind]), [['TEMPERATURE_LOW', 'temperature']]);
  assert.equal(low.needsMedicalReview, true);
  assert.equal(low.needsOperatorReview, false);
});

test('invalid sample telemetry requires both reviews without aborting', () => {
  const { api, reopen, advance } = fixture();
  const id = approve(api);
  api.dispatch(id);
  const invalid = api.inject(id, 'invalid_telemetry');
  assert.equal(invalid.readings.at(-1).temperatureC, null);
  assert.deepEqual(invalid.alerts.map(({ code, kind }) => [code, kind]), [['SAMPLE_TELEMETRY_INVALID', 'telemetry']]);
  assert.equal(invalid.needsMedicalReview, true);
  assert.equal(invalid.needsOperatorReview, true);
  assert.equal(invalid.status, 'in_transit');
  advance(3000);
  const [settled] = reopen().list();
  assert.ok(Number.isFinite(settled.readings.at(-1).temperatureC));
  assert.deepEqual(settled.alerts, invalid.alerts);
  assert.equal(settled.needsMedicalReview, true);
  assert.equal(settled.needsOperatorReview, true);
});

test('sensor assessment distinguishes invalid readings from valid limit breaches', () => {
  const baseline = { temperatureC: DEFAULT_REQUEST.minTempC, vibrationG: DEFAULT_REQUEST.maxVibrationG, batteryPct: DRONE.reservePct };
  const sampleInvalid = ['SAMPLE_TELEMETRY_INVALID', true, true];
  const batteryInvalid = ['BATTERY_TELEMETRY_INVALID', false, true];
  for (const [overrides, expected] of [
    [{}, []],
    [{ temperatureC: DEFAULT_REQUEST.maxTempC }, []],
    [{ temperatureC: null }, [sampleInvalid]],
    [{ vibrationG: -1 }, [sampleInvalid]],
    [{ temperatureC: NaN, vibrationG: Infinity }, [sampleInvalid]],
    [{ temperatureC: undefined, batteryPct: null }, [sampleInvalid, batteryInvalid]],
    ...[null, -1, 101, String(DRONE.reservePct)].map((batteryPct) => [{ batteryPct }, [batteryInvalid]]),
    [{ temperatureC: null, vibrationG: DEFAULT_REQUEST.maxVibrationG + 1, batteryPct: 0 },
      [sampleInvalid, ['VIBRATION_HIGH', true, false], ['BATTERY_LOW', false, true]]],
  ]) {
    const issues = assessSensors({ ...baseline, ...overrides }, DEFAULT_REQUEST, DRONE.reservePct);
    assert.deepEqual(issues.map(({ code, medical, operator }) => [code, medical, operator]), expected);
  }
});

test('reload backfills readings at a late arrival, then records receipt without clearing review', () => {
  const { api, reopen, advance, writes } = fixture();
  const id = approve(api);
  api.dispatch(id);
  advance(500);
  api.inject(id, 'temperature');
  const before = writes();
  assert.throws(() => api.handover(id, 'Lab Demo'), /after.*arrives/i);
  assert.equal(writes(), before);
  advance(DEMO_MS + 5000 - 500);
  const refreshed = reopen();
  const [arrived] = refreshed.list();
  assert.equal(arrived.status, 'arrived');
  assert.equal(arrived.arrivedAt, stamp(DEMO_MS));
  assert.equal(arrived.events.at(-1).at, stamp(DEMO_MS));
  assert.equal(arrived.progress, 1);
  assert.deepEqual(arrived.position, sitePoint('meridian'));
  assert.deepEqual(arrived.readings.map(({ at }) => at),
    [stamp(0), stamp(500), ...Array.from({ length: DEMO_MS / 3000 }, (_, i) => stamp((i + 1) * 3000))]);
  near(arrived.readings.at(-1).batteryPct, arrived.plan.energy.landingPct);
  assert.deepEqual(reopen().list(), [arrived]);
  assert.equal(writes(), before + 1);

  const delivered = refreshed.handover(id, '   Lab Demo  ');
  assert.equal(delivered.status, 'delivered');
  assert.deepEqual(delivered.handover, { recipient: 'Lab Demo', at: stamp(DEMO_MS + 5000) });
  assert.match(delivered.events.at(-1).detail, /does not confirm sample acceptance/i);
  assert.equal(delivered.needsMedicalReview, true);
  assert.equal(delivered.needsOperatorReview, false);
  assert.deepEqual(delivered.alerts, arrived.alerts);
  assert.throws(() => refreshed.handover(id, 'Different label'), /once/i);
  assert.throws(() => refreshed.inject(id, 'vibration'), /during.*flight/i);
  assert.deepEqual(reopen().list(), [delivered]);
  assert.equal(writes(), before + 2);
});

test('battery injection aborts immediately and releases the drone without later arrival', () => {
  const { api, reopen, advance } = fixture();
  const id = approve(api), next = approve(api);
  api.dispatch(id);
  advance(12000);
  const aborted = api.inject(id, 'battery');
  assert.equal(aborted.status, 'aborted');
  assert.equal(aborted.arrivedAt, null);
  assert.equal(aborted.handover, null);
  assert.equal(aborted.needsMedicalReview, false);
  assert.equal(aborted.needsOperatorReview, true);
  assert.equal(aborted.alerts[0].kind, 'battery');
  assert.equal(aborted.alerts[0].code, 'BATTERY_LOW');
  assert.equal(aborted.alerts[0].at, stamp(12000));
  assert.ok(aborted.readings.at(-1).batteryPct < DRONE.reservePct);
  assert.ok(aborted.progress > 0 && aborted.progress < 1);
  assert.throws(() => api.handover(id, 'Lab Demo'), /after.*arrives/i);
  assert.throws(() => api.inject(id, 'temperature'), /during.*flight/i);
  assert.equal(api.dispatch(next).status, 'in_transit');
  advance(DEMO_MS);
  assert.deepEqual(reopen().list()[1], aborted);
});

test('rejects malformed requests, labels and transitions without writing invalid changes', () => {
  const { api, writes, advance } = fixture();
  const { weightKg, ...withoutWeight } = DEFAULT_REQUEST;
  for (const [input, message] of [
    [null, /fields/i], [[], /fields/i], [withoutWeight, /fields/i],
    [Object.create(DEFAULT_REQUEST), /fields/i], [{ ...DEFAULT_REQUEST, patientName: '' }, /fields/i],
    [{ ...DEFAULT_REQUEST, originId: 'meridian' }, /clinic/i], [{ ...DEFAULT_REQUEST, destinationId: 'haven' }, /lab/i],
    [{ ...DEFAULT_REQUEST, sampleType: 'custom' }, /sample type/i], [{ ...DEFAULT_REQUEST, priority: 'soon' }, /priority/i],
    ...[NaN, Infinity, String(weightKg), 0, -1, 20.01].map((value) => [{ ...DEFAULT_REQUEST, weightKg: value }, /weight/i]),
    ...[-30.01, 8, NaN].map((value) => [{ ...DEFAULT_REQUEST, minTempC: value }, /temperatures/i]),
    ...[50.01, 1, Infinity].map((value) => [{ ...DEFAULT_REQUEST, maxTempC: value }, /temperatures/i]),
    ...[0, -1, 20.01, '1.5'].map((value) => [{ ...DEFAULT_REQUEST, maxVibrationG: value }, /vibration/i]),
  ]) {
    assert.throws(() => api.plan(input), message);
    assert.throws(() => api.register(input), message);
  }
  assert.equal(writes(), 0);
  assert.equal(api.plan({ ...DEFAULT_REQUEST, minTempC: -30, maxTempC: 50, maxVibrationG: 20 }).feasible, true);
  const request = { ...DEFAULT_REQUEST };
  const pending = api.register(request);
  request.weightKg = 20;
  pending.request.originId = 'invalid';
  assert.equal(writes(), 1);
  assert.throws(() => api.dispatch(pending.id), /approved/i);
  assert.throws(() => api.evaluate('missing'), /not found/i);
  assert.throws(() => api.inject(pending.id, '__proto__'), /select.*event/i);
  assert.equal(writes(), 1);
  const approved = api.evaluate(pending.id);
  assert.deepEqual(approved.request, DEFAULT_REQUEST);
  assert.throws(() => api.evaluate(pending.id), /pending/i);
  api.dispatch(pending.id);
  advance(DEMO_MS);
  const before = writes();
  for (const label of [null, 123, '  ', 'x'.repeat(61)]) assert.throws(() => api.handover(pending.id, label), /label/i);
  assert.equal(writes(), before);
  assert.equal(api.handover(pending.id, 'x'.repeat(60)).status, 'delivered');
  assert.equal(api.list()[0].arrivedAt, stamp(DEMO_MS));
});

test('a clock rollback across reopen preserves progress and does not misorder or duplicate timestamps', () => {
  const { api, reopen, advance, writes } = fixture();
  const id = approve(api);
  api.dispatch(id);
  advance(6750);
  const [forward] = api.list();
  assert.equal(forward.progress, 6750 / DEMO_MS);
  assert.equal(forward.readings.at(-1).at, stamp(6000));

  const before = writes();
  advance(-3250);
  const resumed = reopen();
  assert.deepEqual(resumed.list(), [forward]);
  assert.equal(writes(), before);
  const injected = resumed.inject(id, 'temperature');
  assert.equal(injected.progress, forward.progress);
  assert.deepEqual(injected.position, forward.position);
  assert.equal(injected.readings.at(-1).at, stamp(6750));
  assert.equal(injected.alerts[0].at, stamp(6750));
  assert.equal(injected.events.at(-1).at, stamp(6750));
  assert.equal(writes(), before + 1);
  advance(3250);
  assert.deepEqual(reopen().list(), [injected]);
  assert.equal(writes(), before + 1);

  advance(2250);
  const [caughtUp] = reopen().list();
  assert.equal(caughtUp.progress, 9000 / DEMO_MS);
  assert.deepEqual(caughtUp.readings.map(({ at }) => at), [0, 3000, 6000, 6750, 9000].map(stamp));
  assert.equal(writes(), before + 2);

  advance(-1000);
  assert.equal(resumed.inject(id, 'temperature').alerts.at(-1).at, stamp(9000));
  advance(4000);
  assert.deepEqual(reopen().list()[0].readings.map(({ at }) => at), [0, 3000, 6000, 6750, 9000, 9000, 12000].map(stamp));
});

test('a new dispatch cannot predate the previous flight ending after a clock rollback', () => {
  const { api, advance, reopen } = fixture();
  const first = approve(api), second = approve(api);
  api.dispatch(first);
  advance(1750);
  api.list();
  advance(-750);
  const aborted = api.inject(first, 'battery');
  assert.equal(aborted.readings.at(-1).at, stamp(1750));
  assert.equal(reopen().dispatch(second).dispatchedAt, stamp(1750));
});

test('assesses evaluation, dispatch and incident starts, but not ordinary motion polls', () => {
  const { api, advance, reopen } = fixture();
  const mission = api.evaluate(api.register(DEFAULT_REQUEST).id);
  const { id } = mission;
  assert.equal(mission.intelligence.trigger, 'evaluation');
  assert.equal(mission.intelligence.decision.action, 'READY_FOR_DISPATCH');
  assert.equal(mission.intelligence.decision.snapshotRevision, 1);
  assert.equal(mission.intelligence.recommendations.length, 4);

  const dispatched = api.dispatch(id);
  assert.equal(dispatched.intelligence.trigger, 'dispatch');
  assert.equal(dispatched.intelligence.decision.snapshotRevision, 2);
  assert.equal(dispatched.events.filter(e => e.decision).length, 1);
  advance(3000);
  assert.deepEqual(api.list()[0].intelligence, dispatched.intelligence);
  const hot = api.inject(id, 'temperature');
  assert.equal(hot.intelligence.decision.action, 'LAB_REVIEW');
  assert.equal(hot.intelligence.decision.snapshotRevision, 3);
  assert.equal(hot.status, 'in_transit');
  assert.deepEqual(api.inject(id, 'temperature').intelligence, hot.intelligence);
  advance(3000);
  assert.deepEqual(api.list()[0].intelligence, hot.intelligence);
  const recurring = api.inject(id, 'temperature');
  assert.equal(recurring.intelligence.decision.snapshotRevision, 4);
  assert.equal(recurring.alerts.length, 2);
  assert.equal(recurring.events.filter(e => e.decision).length, 2);
  const aborted = api.inject(id, 'battery');
  assert.equal(aborted.intelligence.decision.action, 'ABORT_SIMULATION');
  assert.equal(aborted.intelligence.decision.snapshotRevision, 5);
  assert.ok(aborted.intelligence.decision.medicalReviewRequired && aborted.intelligence.decision.operatorReviewRequired);
  assert.deepEqual(reopen().list(), [aborted]);
  assert.equal(aborted.events.filter(e => e.decision).length, 3);
});

test('dispatch reevaluates stored route geometry instead of trusting the approved status or estimates', () => {
  const { api, data } = fixture();
  const id = approve(api);
  const [m] = api.list();
  m.plan.route.points = [m.plan.route.points[0], m.plan.route.points.at(-1)];
  data.set(STORAGE_KEY, JSON.stringify([m]));
  assert.throws(() => api.dispatch(id), /preflight check failed/i);
  const [held] = api.list();
  assert.equal(held.dispatchedAt, null);
  assert.equal(held.intelligence.decision.action, 'BLOCK_DISPATCH');
  assert.ok(held.intelligence.decision.reasons.includes('ROUTE_UNSUPPORTED'));
  assert.equal(held.needsOperatorReview, true);
  assert.equal(held.needsMedicalReview, false);
});

test('rejects malformed or mismatched saved decision metadata without replacing storage', () => {
  const { api, data, writes } = fixture();
  const id = approve(api);
  const [m] = api.list();
  m.intelligence.recommendations[0].snapshotRevision++;
  const raw = JSON.stringify([m]);
  data.set(STORAGE_KEY, raw);
  const before = writes();
  assert.throws(() => api.list(), /could not read saved/i);
  assert.throws(() => api.dispatch(id), /existing records were not changed/i);
  assert.equal(writes(), before);
  assert.equal(data.get(STORAGE_KEY), raw);
});

test('malformed stored JSON is not overwritten', () => {
  const api = createApi({ getItem: () => 'not json', setItem: () => assert.fail('unexpected overwrite') });
  assert.throws(() => api.list(), /could not read saved/i);
  assert.throws(() => api.register(DEFAULT_REQUEST), /existing records were not changed/i);
  assert.equal(api.plan(DEFAULT_REQUEST).feasible, true);
});

test('rejects malformed saved shapes before refreshing or mutating storage', () => {
  const { api, advance, writes, data } = fixture();
  const id = approve(api);
  api.dispatch(id);
  advance(1000);
  const valid = api.inject(id, 'temperature');
  advance(3000);
  const before = writes();
  for (const [label, value] of [
    ['null root', null], ['object root', { missions: [valid] }], ['null row', [null]],
    ['invalid request', [{ ...valid, request: {} }]],
    ['invalid route point', [{ ...valid, plan: { ...valid.plan, route: { ...valid.plan.route, points: [[0, 0], [801, 0]] } } }]],
    ['invalid progress', [{ ...valid, progress: 1.01 }]],
    ['invalid date', [{ ...valid, dispatchedAt: 'not a timestamp' }]],
    ['out-of-order readings', [{ ...valid, readings: [...valid.readings].reverse() }]],
    ['invalid sensor type', [{ ...valid, readings: [{ ...valid.readings[0], batteryPct: '86' }] }]],
    ['invalid alert code', [{ ...valid, alerts: [{ ...valid.alerts[0], code: 'unknown' }] }]],
    ['invalid events', [{ ...valid, events: {} }]],
    ['partial review flags', [{ ...valid, needsOperatorReview: undefined }]],
  ]) {
    const raw = JSON.stringify(value);
    data.set(STORAGE_KEY, raw);
    assert.throws(() => api.list(), /could not read saved/i, label);
    assert.throws(() => api.register(DEFAULT_REQUEST), /existing records were not changed/i, label);
    assert.throws(() => api.inject(id, 'temperature'), /existing records were not changed/i, label);
    assert.equal(writes(), before, label);
    assert.equal(data.get(STORAGE_KEY), raw, label);
  }
});

test('derives separate reviews from legacy alerts without writing until a successful save', () => {
  for (const [injections, needsReview, medical, operator] of [
    [[], false, false, false],
    [['temperature'], true, true, false],
    [['vibration'], true, true, false],
    [['battery'], true, false, true],
    [['temperature', 'battery'], true, true, true],
    [[], true, false, true],
  ]) {
    const { api, reopen, writes, data } = fixture();
    const id = approve(api);
    let mission = api.dispatch(id);
    for (const kind of injections) mission = api.inject(id, kind);
    const { needsMedicalReview, needsOperatorReview, ...fields } = mission;
    const alerts = mission.alerts.map(({ code, ...legacyAlert }) => legacyAlert);
    const legacy = { ...fields, alerts, needsReview };
    const expected = { ...fields, alerts, needsMedicalReview: medical, needsOperatorReview: operator };
    const raw = JSON.stringify([legacy]);
    data.set(STORAGE_KEY, raw);
    const before = writes();
    const resumed = reopen();
    assert.deepEqual(resumed.list(), [expected]);
    assert.equal(writes(), before);
    assert.equal(data.get(STORAGE_KEY), raw);

    resumed.register(DEFAULT_REQUEST);
    assert.equal(writes(), before + 1);
    assert.deepEqual(JSON.parse(data.get(STORAGE_KEY))[1], expected);
    assert.deepEqual(reopen().list()[1], expected);
  }
});
