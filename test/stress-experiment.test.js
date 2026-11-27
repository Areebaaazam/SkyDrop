import test from 'node:test';
import assert from 'node:assert/strict';
import { runStressExperiment } from '../src/stress-experiment.js';
import { DEFAULT_STRESS_CONFIG, validateStressConfig, laboratoryCapabilityMatches } from '../src/experiment-config.js';

const run = config => runStressExperiment({ ...config, mode: 'scripted' });
const proposal = (result, policy = 'adaptive') => result.frames.find(frame => frame.phase === 'proposal').lanes[policy].proposal;
const lab = (result, id) => proposal(result).candidates.find(candidate => candidate.destinationId === id);

test('the validated trial has bounded numbers, real booleans and nullable deadlines', () => {
  for (const patch of [{ initialBatteryPct: -1 }, { weightKg: 20.01 }, { drainPct: 101 }, { reservePct: Infinity }, { incidentSeconds: 45 },
    { originalAvailable: 'false' }, { requiredCapability: 'imaging' }, { deadlineMin: '' }, { minTempC: 10, maxTempC: 9 }, { unknown: true }]) {
    assert.throws(() => validateStressConfig(patch));
  }
  assert.deepEqual(validateStressConfig({}), DEFAULT_STRESS_CONFIG);
});

test('manual trial pauses both lanes and rejects forged or incomplete approvals', () => {
  const pending = runStressExperiment({});
  assert.equal(pending.pendingApproval, true);
  assert.equal(pending.results, null);
  for (const lane of Object.values(pending.frames.at(-1).lanes)) assert.ok(lane.mission.recovery.pausedAt);
  assert.throws(() => runStressExperiment({}, { static: 'ABORT_SIMULATION' }), /feasible/i);
  assert.throws(() => runStressExperiment({}, { static: 'CONTINUE_ORIGINAL:meridian', adaptive: 'DIVERT_TO_ALTERNATE_LAB:summit' }), /feasible/i);
  const result = runStressExperiment({}, { static: 'ABORT_SIMULATION', adaptive: 'DIVERT_TO_ALTERNATE_LAB:summit' });
  assert.equal(result.pendingApproval, false);
  assert.equal(result.results.static.outcome, 'stopped');
  assert.equal(result.results.adaptive.destinationId, 'summit');
  assert.equal(result.results.adaptive.simulatedMs, 41683);
});

test('real policies cover dual delivery, dual stop, and preflight rejection', () => {
  const noDrain = run({ drainPct: 0 });
  assert.equal(noDrain.results.static.outcome, 'delivered');
  assert.equal(noDrain.results.adaptive.outcome, 'delivered');
  const severe = run({ drainPct: 100 });
  assert.deepEqual(Object.values(severe.results).map(lane => lane.outcome), ['stopped', 'stopped']);
  const late = run({ incidentSeconds: 36 });
  assert.ok(late.frames.some(frame => frame.phase === 'incident' && frame.atMs === 36000));
  for (const patch of [{ weightKg: 4 }, { initialBatteryPct: 35 }, { reservePct: 95 }]) {
    const blocked = run(patch);
    assert.deepEqual(Object.values(blocked.results).map(lane => lane.outcome), ['preflight_blocked', 'preflight_blocked']);
    assert.ok(blocked.frames.every(frame => frame.phase === 'plan' || frame.phase === 'preflight'));
  }
});

test('illustrative compatibility, deadlines, and closures are hard constraints', () => {
  assert.equal(laboratoryCapabilityMatches('meridian', 'molecular'), true);
  assert.equal(laboratoryCapabilityMatches('summit', 'molecular'), false);
  const incompatible = run({ requiredCapability: 'molecular' });
  assert.ok(lab(incompatible, 'summit').rejectionReasons.includes('LAB_CAPABILITY_MISMATCH'));
  assert.equal(incompatible.results.adaptive.outcome, 'returned');
  const deadline = run({ deadlineMin: .1 });
  assert.ok(lab(deadline, 'summit').rejectionReasons.includes('DEADLINE_EXCEEDED'));
  assert.ok(lab(deadline, 'summit').evidence.modeledElapsedMin > .1);
  assert.equal(deadline.results.adaptive.outcome, 'returned');
  for (const patch of [{ alternateAvailable: false }, { originalAvailable: false, alternateAvailable: false }]) {
    const closed = run(patch);
    assert.ok(lab(closed, 'summit').rejectionReasons.includes('DESTINATION_UNAVAILABLE'));
    assert.equal(closed.results.adaptive.outcome, 'returned');
  }
});

test('paired settings affect actual energy and both recorded sensor excursions retain medical review', () => {
  const experiment = run({ initialBatteryPct: 90, reservePct: 28, temperatureIncident: true, vibrationIncident: true });
  const atIncident = experiment.frames.find(frame => frame.phase === 'incident');
  const s = atIncident.lanes.static.mission, a = atIncident.lanes.adaptive.mission;
  assert.deepEqual(s.readings, a.readings);
  assert.equal(s.readings.at(-1).batteryPct, a.readings.at(-1).batteryPct);
  assert.equal(lab(experiment, 'summit').evidence.reserveWh, 28 * 2.4);
  assert.ok(a.alerts.some(alert => alert.code.startsWith('TEMP')) && a.alerts.some(alert => alert.code.startsWith('VIBRATION')));
  assert.equal(experiment.results.adaptive.medicalReview, true);
  assert.equal(experiment.results.static.medicalReview, true);
});
