import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, DEFAULT_REQUEST } from '../src/api.js';
import { makeIntelligenceDemoMissions } from '../src/intelligence-demo.js';
import { confirmDraft, logConfirmedMission, missionMemoryKey, readIntelligence, recordRecommendation, requireConfirmedDraft } from '../src/intelligence-memory.js';
import { extractHistoricalMissions, profileKey, recommendMission } from '../src/mission-intelligence.js';

const memory = () => { const map = new Map(); return { getItem: k => map.get(k), setItem: (k,v) => map.set(k,v) }; };

test('operator confirmation rejects altered values and cannot override payload limits', () => {
  const storage = memory();
  const api = createApi(storage, () => Date.UTC(2026, 0, 1));
  const draft = { ...DEFAULT_REQUEST, weightKg: 4 };
  const token = confirmDraft(draft);
  assert.throws(() => requireConfirmedDraft({ ...draft, weightKg: 5 }, token), /confirm/i);
  const mission = api.register(requireConfirmedDraft(draft, token));
  assert.equal(api.evaluate(mission.id).status, 'blocked');
  assert.throws(() => api.dispatch(mission.id), /approved/i);
});

test('corrections and approved limits persist separately, while repeated recommendation contexts are deduplicated', () => {
  const storage = memory();
  const api = createApi(storage, () => Date.UTC(2026, 0, 1));
  const recommendation = { payloadKg: .8, neighbors: [], profileSource: 'configured', demo: true };
  recordRecommendation(storage, 'same context', recommendation);
  recordRecommendation(storage, 'same context', recommendation);
  const mission = api.register({ ...DEFAULT_REQUEST, weightKg: .91 });
  logConfirmedMission(storage, mission, recommendation, profileKey(mission.request));
  const persisted = readIntelligence(storage);
  assert.equal(persisted.recommendations, 1);
  assert.deepEqual(persisted.confirmations[missionMemoryKey(mission)], { confirmedKg: .91, estimatedKg: .8, corrected: true, usedDemo: true });
  assert.equal(recommendMission(mission.request, [], persisted.profiles).profileSource, 'approved');
  assert.equal(api.list()[0].request.weightKg, .91);
  assert.equal(api.list()[0].operatorCorrection, undefined);
});

test('stored profiles and confirmations discard invalid entries without dropping valid v1 data', () => {
  const storage = memory();
  const key = 'skydrop.intelligence.v1';
  const at = '2026-01-01T00:00:00.000Z';
  const profile = { minTempC: 4, maxTempC: 10, maxVibrationG: .8, approvedAt: at };
  const correction = { confirmedKg: .91, estimatedKg: .8, corrected: true, usedDemo: false };
  const noEstimate = { confirmedKg: 20, estimatedKg: null, corrected: false, usedDemo: false };
  storage.setItem(key, JSON.stringify({ profiles: {
    'Blood sample:meridian': profile,
    'Blood sample:summit': { ...profile, maxVibrationG: '0.8' },
    'Swab sample:meridian': { ...profile, approvedAt: 'unknown' },
    'Swab sample:summit': { minTempC: 4, maxTempC: 10, maxVibrationG: .8 },
    'Unknown sample:meridian': profile,
    'Other sample:cedar': profile,
    'Other sample:meridian:extra': profile,
  }, confirmations: {
    [`SD-1001@${at}`]: correction,
    [`SD-1002@${at}`]: noEstimate,
    [`SD-1003@${at}`]: { ...correction, estimatedKg: .91 },
    [`SD-1004@${at}`]: { ...correction, estimatedKg: 3 },
    [`SD-1005@${at}`]: { ...correction, confirmedKg: 0 },
    [`SD-1006@${at}`]: { ...correction, usedDemo: 'false' },
    [`SD-1007@${at}`]: { ...correction, corrected: 1 },
    [`SD-1008@${at}`]: { ...correction, estimatedKg: null },
    [`SD-1009@${at}`]: [],
    'SD-1010@unknown': correction,
    [`unknown@${at}`]: correction,
  }, seen: ['existing context'], recommendations: 1 }));
  const { profiles, confirmations, seen, recommendations } = readIntelligence(storage);
  assert.deepEqual(profiles, { 'Blood sample:meridian': profile });
  assert.deepEqual(confirmations, { [`SD-1001@${at}`]: correction, [`SD-1002@${at}`]: noEstimate });
  assert.deepEqual(seen, ['existing context']);
  assert.equal(recommendations, 1);
});

test('saving a confirmation cannot approve a profile for a different specimen or lab', () => {
  const storage = memory();
  const api = createApi(storage, () => Date.UTC(2026, 0, 1));
  const mission = api.register(DEFAULT_REQUEST);
  for (const request of [{ ...DEFAULT_REQUEST, destinationId: 'summit' }, { ...DEFAULT_REQUEST, sampleType: 'Swab sample' }]) {
    logConfirmedMission(storage, mission, null, profileKey(request));
  }
  const { profiles, confirmations } = readIntelligence(storage);
  assert.deepEqual(profiles, {});
  assert.deepEqual(confirmations[missionMemoryKey(mission)], { confirmedKg: .8, estimatedKg: null, corrected: false, usedDemo: false });
});

test('stored or curated synthetic examples stay separate from operator history', () => {
  const examples = extractHistoricalMissions(makeIntelligenceDemoMissions()).map(row => ({ ...row, source: 'seed' }));
  assert.equal(examples.length, 9);
  const synthetic = recommendMission(DEFAULT_REQUEST, examples);
  assert.ok(Number.isFinite(synthetic.payloadKg));
  assert.ok(synthetic.neighbors.every(row => row.source === 'seed'));
  assert.equal(recommendMission(DEFAULT_REQUEST, [...examples, { source: 'demo' }]).payloadKg, null);
});