import { createApi, DEFAULT_REQUEST } from './api.js';
import { distance, MAP_KM_PER_UNIT, routeDurationMin } from './constraints.js';
import { flightDestination, flightMs, flightStart } from './flight.js';
import { SPECIMENS, stressSettings, validateStressConfig } from './experiment-config.js';

const EPOCH = Date.UTC(2026, 0, 1);
const lanes = ['static', 'adaptive'];
const stepMs = 3000;

function result(mission) {
  const dispatched = mission.dispatchedAt != null;
  const leg = mission.recovery?.leg;
  const traveledKm = leg?.completedPoints.slice(1).reduce((total, point, i) => total + distance(leg.completedPoints[i], point), 0) * MAP_KM_PER_UNIT;
  return {
    outcome: mission.status === 'aborted' ? 'stopped' : mission.status === 'blocked' ? 'preflight_blocked' : mission.status,
    destinationId: mission.arrivedAt ? flightDestination(mission) : null,
    batteryPct: mission.readings.at(-1)?.batteryPct ?? null,
    modeledMinutes: mission.arrivedAt ? (leg ? routeDurationMin(traveledKm + leg.route.distanceKm) : mission.plan.route.durationMin) : null,
    simulatedMs: dispatched ? Date.parse(mission.arrivedAt ?? mission.events.at(-1).at) - Date.parse(mission.dispatchedAt) : null,
    medicalReview: mission.needsMedicalReview,
    operatorReview: mission.needsOperatorReview,
    preflightFailures: Object.entries(mission.plan.checks).filter(([, passed]) => !passed).map(([key]) => key),
    receipt: mission.handover ?? null,
  };
}

// Trials never use browser storage, wall time, or the live mission store. Decisions are recomputed
// from the same configuration on manual approval, and forwarded to the simulator's revalidation.
export function runStressExperiment(input, approvals = null) {
  const config = validateStressConfig(input);
  if (approvals !== null && (config.mode !== 'manual' || typeof approvals !== 'object' || Array.isArray(approvals) ||
    Object.keys(approvals).some(policy => !lanes.includes(policy)))) throw new Error('Invalid approval choices.');
  const settings = stressSettings(config);
  const request = { ...DEFAULT_REQUEST, sampleType: SPECIMENS[config.specimen].sampleType, weightKg: config.weightKg,
    minTempC: config.minTempC, maxTempC: config.maxTempC, maxVibrationG: config.maxVibrationG };
  const atMs = Math.round(config.incidentSeconds * 1000);
  const kinds = [config.temperatureIncident && 'temperature', config.vibrationIncident && 'vibration', config.drainPct > 0 && 'moderate_drain'].filter(Boolean);
  const scenario = { request, atMs, incidents: kinds.map(kind => kind === 'moderate_drain' ? { kind, drainPct: config.drainPct } : { kind }) };
  let now = EPOCH;
  const states = lanes.map(policy => {
    const data = new Map();
    const api = createApi({ getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) }, () => now, { recoveryPolicy: policy, experiment: settings });
    return { policy, api, mission: api.evaluate(api.register(request).id), proposal: undefined, chosen: undefined };
  });
  const frames = [];
  const capture = phase => frames.push({ phase, atMs: now - EPOCH,
    lanes: Object.fromEntries(states.map(({ policy, mission, proposal, chosen }) => [policy, { mission, proposal, chosen }])) });
  const output = (pendingApproval = false) => ({
    config, scenario, frames, pendingApproval, operatorReviewModeledSeconds: 0,
    candidates: Object.fromEntries(states.map(lane => [lane.policy, lane.mission.recovery?.pausedAt ? (lane.proposal?.candidates ?? []) : []])),
    results: pendingApproval ? null : Object.fromEntries(states.map(lane => [lane.policy, result(lane.mission)])),
  });

  capture('plan');
  if (states.some(lane => lane.mission.status !== 'approved')) {
    if (!states.every(lane => lane.mission.status === 'blocked')) throw new Error('Policies disagree on shared preflight conditions.');
    capture('preflight');
    return output();
  }
  for (const lane of states) lane.mission = lane.api.dispatch(lane.mission.id);
  capture('dispatch');
  now = EPOCH + atMs;
  for (const lane of states) {
    const id = lane.mission.id;
    for (const kind of kinds) {
      if (lane.mission.status !== 'in_transit') break;
      lane.mission = lane.api.inject(id, kind, config.drainPct);
    }
    if (lane.mission.status === 'in_transit' && !lane.mission.recovery?.pausedAt) lane.mission = lane.api.reviewRecovery(id);
  }
  capture('incident');
  for (const lane of states) {
    if (lane.mission.recovery?.proposal) {
      lane.proposal = lane.api.proposeRecovery(lane.mission.id);
      lane.chosen = lane.proposal.candidates.find(candidate => candidate.id === lane.proposal.recommendedCandidateId);
    }
  }
  capture('proposal');
  if (config.mode === 'manual' && approvals === null && states.some(lane => lane.mission.recovery?.pausedAt)) return output(true);

  for (const lane of states) {
    if (!lane.mission.recovery?.pausedAt) {
      if (approvals?.[lane.policy] != null && approvals[lane.policy] !== '') throw new Error(`${lane.policy} has no paused lane to approve.`);
      continue;
    }
    const selected = config.mode === 'scripted' ? lane.chosen?.id : approvals?.[lane.policy];
    const chosen = lane.proposal.candidates.find(candidate => candidate.id === selected && candidate.feasible);
    if (!chosen) throw new Error(`Approve a feasible option for the ${lane.policy} lane.`);
    lane.mission = lane.api.applyRecovery(lane.mission.id, chosen.id, lane.proposal.snapshotRevision);
    lane.chosen = chosen;
  }
  capture('approval');
  const arrivals = states.filter(lane => lane.mission.status === 'in_transit').map(lane => flightStart(lane.mission) + flightMs(lane.mission));
  const end = Math.max(now, ...arrivals);
  const times = new Set(arrivals);
  for (let sample = now + stepMs; sample < end; sample += stepMs) times.add(sample);
  for (const sample of [...times].sort((a, b) => a - b)) {
    now = sample;
    for (const lane of states) if (lane.mission.status === 'in_transit') lane.mission = lane.api.list()[0];
    capture(arrivals.includes(now) ? 'arrival' : 'transit');
  }
  if (states.some(lane => lane.mission.status === 'arrived')) {
    for (const lane of states) if (lane.mission.status === 'arrived') lane.mission = lane.api.handover(lane.mission.id, 'Experimental lab');
    capture('receipt');
  }
  return output();
}
