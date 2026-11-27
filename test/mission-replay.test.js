import test from 'node:test';
import assert from 'node:assert/strict';
import { buildComparison } from '../src/signature-comparison.js';
import { replayTimeline, readReplayMissions, replaySummary } from '../src/mission-replay.js';

test('event replay never substitutes future or invented telemetry', () => {
  const { recordedMission: mission } = buildComparison();
  const replay = replayTimeline(mission);
  assert.deepEqual(replay.map(row => row.event), mission.events);
  const dispatched = replay.find(row => row.event.title === 'Dispatched').index;
  assert.ok(replay.slice(0, dispatched).every(row => row.sample === null));
  assert.ok(replay.every(({ event, sample }) => !sample || mission.readings.includes(sample) && Date.parse(sample.at) <= Date.parse(event.at)));
  assert.equal(replay.at(-1).event.title, 'Receipt recorded');
  assert.equal(replay.at(-1).sample.batteryPct, mission.readings.at(-1).batteryPct);
});

test('saved replay only reads storage and does not advance or rewrite the live mission', () => {
  const { recordedMission } = buildComparison();
  const actual = JSON.stringify([recordedMission]);
  const storage = { getItem: () => actual, setItem: () => assert.fail('Replay wrote storage') };
  const [read] = readReplayMissions(storage);
  assert.deepEqual(read, recordedMission);
  read.events.pop();
  assert.equal(storage.getItem(), actual);
  assert.throws(() => readReplayMissions({ getItem: () => 'corrupt' }));
});

test('replay labels recorded incidents and distinguishes a revised route from an arrival', () => {
  const { recordedMission, frames } = buildComparison();
  const adaptive = replaySummary(recordedMission);
  assert.equal(adaptive.originalId, 'meridian');
  assert.equal(adaptive.revisedId, 'summit');
  assert.equal(adaptive.reachedId, 'summit');
  assert.equal(adaptive.receipt.destinationId, 'summit');
  assert.deepEqual(adaptive.approved, recordedMission.recovery.leg.route.points);
  assert.deepEqual(replayTimeline(recordedMission).filter(row => row.incident).map(row => row.event.title), ['Recovery incident']);
  const stopped = replaySummary(frames.at(-1).lanes.static.mission);
  assert.equal(stopped.reachedId, null);
  assert.equal(stopped.receipt, null);
  assert.deepEqual(stopped.approved, []);
});
