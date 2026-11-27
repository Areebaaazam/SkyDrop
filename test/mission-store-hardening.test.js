import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, DEFAULT_REQUEST, DEMO_SECONDS } from '../src/api.js';
import { readReplayMissions } from '../src/mission-replay.js';

const key = 'skydrop.missions.v1';
const epoch = Date.UTC(2026, 10, 27);
const stamp = ms => new Date(epoch + ms).toISOString();

function fixture() {
  const data = new Map();
  let now = 0, writes = 0;
  const storage = {
    getItem: k => data.get(k) ?? null,
    setItem(k, raw) { writes++; data.set(k, raw); },
  };
  const api = createApi(storage, () => epoch + now);
  function start(demo) {
    const { id } = demo ? api.registerDemo(demo) : api.register(DEFAULT_REQUEST);
    api.evaluate(id);
    api.dispatch(id);
    return id;
  }
  return { api, start, storage, at: ms => { now = ms; }, writes: () => writes,
    raw: () => data.get(key), seed: mission => data.set(key, JSON.stringify([mission])) };
}

const waitForIncident = /wait for the prepared incident/i;

test('manual recovery review cannot pause a prepared flight before its scheduled incident', () => {
  const f = fixture();
  const id = f.start('medical');
  const before = f.raw(), writes = f.writes();
  f.at(7999);
  assert.throws(() => f.api.inject(id, 'vibration'), waitForIncident);
  assert.throws(() => f.api.reviewRecovery(id), waitForIncident);
  assert.equal(f.writes(), writes);
  assert.equal(f.raw(), before);

  f.at(8000);
  const reviewed = f.api.reviewRecovery(id);
  assert.equal(reviewed.demo.firedAt, stamp(8000));
  assert.equal(reviewed.recovery.incident, 'review');
  assert.equal(reviewed.recovery.pausedAt, stamp(8000));
  assert.equal(reviewed.alerts[0].code, 'TEMPERATURE_HIGH');
  assert.equal(reviewed.events.filter(e => e.title === 'Prepared incident').length, 1);
});

test('a schema-invalid refresh is not persisted by a read or a mutation', () => {
  const f = fixture();
  f.start();
  const end = DEMO_SECONDS * 1000;
  const [flying] = f.api.list();
  // A dated note is valid on load, but the newly appended arrival would be out of order.
  flying.events.push({ at: stamp(end + 1), title: 'Operator note', detail: 'Review pending.' });
  f.seed(flying);
  assert.deepEqual(f.api.list(), [flying]);
  const before = f.raw(), writes = f.writes();
  f.at(end);
  assert.throws(() => f.api.list(), /could not save/i);
  assert.throws(() => f.api.register(DEFAULT_REQUEST), /could not save/i);
  assert.equal(f.writes(), writes);
  assert.equal(f.raw(), before);
});

test('live storage and replay reject invalid recovery candidate fields without rewriting', () => {
  const f = fixture();
  const id = f.start();
  f.at(5000);
  const paused = f.api.reviewRecovery(id);
  assert.deepEqual(readReplayMissions(f.storage), [paused]);
  const writes = f.writes();
  for (const [field, value] of Object.entries({
    action: 'unknown', destinationId: 'cedar', missionId: 'SD-1002', snapshotRevision: 2,
    durationMin: '5', landingPct: 101, destinationAvailable: 'yes',
    recommendations: paused.recovery.proposal.candidates[0].recommendations.map((r, i) => i === 0 ? { ...r, message: null } : r),
  })) {
    const invalid = structuredClone(paused);
    invalid.recovery.proposal.candidates[0][field] = value;
    f.seed(invalid);
    const before = f.raw();
    assert.throws(() => f.api.list(), /could not read saved/i, field);
    assert.throws(() => readReplayMissions(f.storage), /invalid mission record/i, field);
    assert.equal(f.raw(), before, field);
  }
  assert.equal(f.writes(), writes);
});

test('replay validates stored decisions and still reads pre-assessment v1 records as-is', () => {
  const f = fixture();
  f.start();
  const [mission] = f.api.list();
  const invalid = structuredClone(mission);
  invalid.events.find(event => event.decision).decision.reasons = ['unknown'];
  f.seed(invalid);
  const corrupt = f.raw(), writes = f.writes();
  assert.throws(() => readReplayMissions(f.storage), /invalid mission record/i);
  assert.throws(() => f.api.list(), /could not read saved/i);
  assert.equal(f.raw(), corrupt);

  const { intelligence, needsMedicalReview, needsOperatorReview, ...legacy } = mission;
  legacy.events = legacy.events.filter(event => !event.decision);
  legacy.needsReview = false;
  f.seed(legacy);
  const raw = f.raw();
  assert.deepEqual(readReplayMissions(f.storage), f.api.list());
  assert.equal(f.raw(), raw);
  assert.equal(f.writes(), writes);
});
