import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, DEFAULT_REQUEST, DRONE } from '../src/api.js';
import { DEMO_SCENARIOS } from '../src/demo-scenarios.js';

const epoch = Date.UTC(2026, 10, 27);
const stamp = ms => new Date(epoch + ms).toISOString();

function fixture() {
  let ms = 0;
  const data = new Map();
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  const open = () => createApi(storage, () => epoch + ms);
  const api = open();
  const dispatch = kind => {
    const { id } = api.registerDemo(kind);
    api.evaluate(id);
    return api.dispatch(id);
  };
  return { api, open, dispatch, at: value => { ms = value; } };
}

test('prepared diversion pauses at exactly five simulated seconds after a late poll and persists once', () => {
  const { api, open, at, dispatch } = fixture();
  const existing = api.register(DEFAULT_REQUEST);
  const { id, readings } = dispatch('diversion');
  assert.ok(Math.abs(readings[0].batteryPct - (86 - 14 / 240 * 100)) < 1e-9);
  at(4999);
  assert.equal(api.list()[0].demo.firedAt, null);
  assert.throws(() => api.inject(id, 'moderate_drain'), /wait for the prepared incident/i);
  at(30000);
  const reopened = open();
  const [paused, kept] = reopened.list();
  assert.deepEqual(kept, existing);
  assert.equal(paused.demo.firedAt, stamp(5000));
  assert.equal(paused.recovery.pausedAt, stamp(5000));
  assert.equal(paused.progress, 5 / 45);
  assert.ok(Math.abs(paused.readings.at(-1).batteryPct - 61.835867170728385) < 1e-9);
  assert.equal(paused.events.filter(e => e.title === 'Prepared incident').length, 1);
  const proposal = reopened.proposeRecovery(id);
  assert.equal(proposal.recommendedCandidateId, 'DIVERT_TO_ALTERNATE_LAB:summit');
  assert.equal(proposal.candidates.find(c => c.destinationId === 'meridian').feasible, false);
  assert.throws(() => reopened.applyRecovery(id, proposal.recommendedCandidateId, proposal.snapshotRevision - 1), /stale/i);
  const applied = reopened.applyRecovery(id, proposal.recommendedCandidateId, proposal.snapshotRevision);
  assert.deepEqual(applied.position, paused.position);
  assert.equal(applied.readings.at(-1).batteryPct, paused.readings.at(-1).batteryPct);
  at(30000 + applied.recovery.leg.durationMs);
  assert.equal(open().list()[0].status, 'arrived');
  assert.equal(reopened.handover(id, 'Lab Demo').handover.destinationId, 'summit');
  assert.equal(open().list()[0].events.filter(e => e.title === 'Prepared incident').length, 1);
});

test('prepared temperature incident is recorded before a late arrival and lab review survives receipt', () => {
  const { open, at, dispatch } = fixture();
  const { id } = dispatch('medical');
  at(60000);
  const api = open();
  const [arrived] = api.list();
  assert.equal(arrived.status, 'arrived');
  assert.equal(arrived.arrivedAt, stamp(45000));
  assert.equal(arrived.demo.firedAt, stamp(DEMO_SCENARIOS.medical.delayMs));
  assert.deepEqual(arrived.alerts.map(alert => alert.code), ['TEMPERATURE_HIGH']);
  const delivered = api.handover(id, 'Lab Demo');
  assert.equal(delivered.status, 'delivered');
  assert.equal(delivered.needsMedicalReview, true);
  assert.equal(delivered.needsOperatorReview, false);
  assert.equal(open().list()[0].needsMedicalReview, true);
});

test('prepared critical battery stops at the scheduled instant, with no receipt or lab flag', () => {
  const { api, open, at, dispatch } = fixture();
  const { id } = dispatch('critical');
  at(45000);
  const [stopped] = open().list();
  assert.equal(stopped.status, 'aborted');
  assert.equal(stopped.demo.firedAt, stamp(DEMO_SCENARIOS.critical.delayMs));
  assert.equal(stopped.arrivedAt, null);
  assert.equal(stopped.readings.at(-1).batteryPct, 20);
  assert.ok(stopped.readings.at(-1).batteryPct < DRONE.reservePct);
  assert.equal(stopped.needsMedicalReview, false);
  assert.equal(stopped.needsOperatorReview, true);
  assert.equal(api.proposeRecovery(id).recommendedCandidateId, null);
  assert.throws(() => api.handover(id, 'Lab Demo'), /only be recorded after/);
  assert.throws(() => api.applyRecovery(id, 'ABORT_SIMULATION', stopped.recovery.revision), /no paused/i);
});

test('invalid prepared scenario is rejected without registering a mission', () => {
  const { api } = fixture();
  assert.throws(() => api.registerDemo('__proto__'), /prepared demonstration/);
  assert.deepEqual(api.list(), []);
});
