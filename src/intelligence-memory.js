import { DRONE, validateRequest } from './constraints.js';
import { isLimitsProfile, profileKey } from './mission-intelligence.js';
import { record, validTime } from './mission-record.js';

const key = 'skydrop.intelligence.v1';
const empty = () => ({ profiles: {}, confirmations: {}, seen: [], recommendations: 0, latest: null });
const count = value => Number.isSafeInteger(value) && value >= 0;
const validPayload = (kg, maxKg) => Number.isFinite(kg) && kg > 0 && kg <= maxKg;
const validEstimate = kg => validPayload(kg, DRONE.maxPayloadKg);
const isCorrection = (estimated, confirmed) => estimated !== null && Math.abs(estimated - confirmed) > 1e-6;
const validSavedLimits = value => isLimitsProfile(value) && validTime(value.approvedAt);
const validEntries = (value, valid) => Object.fromEntries(record(value) ? Object.entries(value).filter(valid) : []);

function validProfile([key, value]) {
  const [sampleType, destinationId] = key.split(':');
  return profileKey({ sampleType, destinationId }) === key && validSavedLimits(value);
}

function validConfirmation([key, value]) {
  const [, id, at] = /^SD-([1-9]\d*)@(.+)$/.exec(key) ?? [];
  if (!Number.isSafeInteger(Number(id)) || Number(id) <= 1000 || !validTime(at) || !record(value)) return false;
  const { confirmedKg, estimatedKg, corrected, usedDemo } = value;
  return validPayload(confirmedKg, 20) && (estimatedKg === null || validEstimate(estimatedKg)) &&
    corrected === isCorrection(estimatedKg, confirmedKg) && typeof usedDemo === 'boolean';
}

export function readIntelligence(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(key) ?? 'null');
    if (!record(parsed)) return empty();
    return { profiles: validEntries(parsed.profiles, validProfile), confirmations: validEntries(parsed.confirmations, validConfirmation),
      seen: Array.isArray(parsed.seen) ? parsed.seen.filter(item => typeof item === 'string').slice(-256) : [],
      recommendations: count(parsed.recommendations) ? parsed.recommendations : 0,
      latest: record(parsed.latest) ? parsed.latest : null };
  } catch { return empty(); }
}

export function missionMemoryKey(mission) { return `${mission.id}@${mission.createdAt}`; }

export function recordRecommendation(storage, fingerprint, { payloadKg, neighbors, profileSource, demo }) {
  const current = readIntelligence(storage);
  if (current.seen.includes(fingerprint)) return current;
  current.seen = [...current.seen, fingerprint].slice(-256);
  current.recommendations++;
  current.latest = { payloadKg, neighbors: neighbors.map(({ id, weightKg }) => ({ id, weightKg })), profileSource, demo };
  storage.setItem(key, JSON.stringify(current));
  return current;
}

export function confirmDraft(draft) { return JSON.stringify(validateRequest(draft)); }

export function requireConfirmedDraft(draft, confirmation) {
  const request = validateRequest(draft);
  if (JSON.stringify(request) !== confirmation) throw new Error('Confirm the payload and configured limits before registering this request.');
  return request;
}

export function logConfirmedMission(storage, mission, suggestion, approvedProfileKey = null) {
  const memory = readIntelligence(storage);
  const { weightKg, minTempC, maxTempC, maxVibrationG } = mission.request;
  const estimatedKg = validEstimate(suggestion?.payloadKg) ? suggestion.payloadKg : null;
  memory.confirmations[missionMemoryKey(mission)] = {
    confirmedKg: weightKg, estimatedKg, corrected: isCorrection(estimatedKg, weightKg), usedDemo: suggestion?.demo === true,
  };
  const profile = { minTempC, maxTempC, maxVibrationG, approvedAt: mission.createdAt };
  if (approvedProfileKey && approvedProfileKey === profileKey(mission.request) && validSavedLimits(profile)) {
    memory.profiles[approvedProfileKey] = profile;
  }
  storage.setItem(key, JSON.stringify(memory));
  return memory;
}
