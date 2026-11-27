import { DRONE, MISSION_EXPERIMENT, SITES, validateRequest } from './constraints.js';
import { DEMO_SCENARIOS } from './demo-scenarios.js';
import { flightDestination, flightTime } from './flight.js';
import { validDecision, validRecommendation } from './recovery.js';
import { SENSOR_ISSUES, validSensor } from './sensors.js';

export const between = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
export const validPoint = p => Array.isArray(p) && p.length === 2 && between(p[0], 0, 800) && between(p[1], 0, 440);
export const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
export const nonempty = value => typeof value === 'string' && value.trim().length > 0;
export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const flag = value => typeof value === 'boolean';
const positive = value => Number.isFinite(value) && value >= 0;
const sensorKeys = ['temperatureC', 'vibrationG', 'batteryPct'];
const statuses = ['pending', 'blocked', 'approved', 'in_transit', 'arrived', 'delivered', 'aborted', 'returned'];
const legacyKinds = ['temperature', 'vibration', 'battery'];
const assert = condition => { if (!condition) throw new Error('Invalid mission record.'); };

function validPlan(plan) {
  if (!record(plan) || !record(plan.route) || !record(plan.energy) || !record(plan.checks)) return false;
  const { route, energy, checks, feasible } = plan;
  return Array.isArray(route.points) && route.points.every(validPoint) && flag(route.directBlocked) &&
    positive(route.distanceKm) && positive(route.durationMin) &&
    ['flightWh', 'reserveWh', 'availableWh'].every(key => positive(energy[key])) && between(energy.landingPct, 0, 100) &&
    ['route', 'payload', 'battery'].every(key => flag(checks[key])) && feasible === (checks.route && checks.payload && checks.battery) &&
    (checks.route ? route.points.length >= 2 && route.distanceKm > 0 && route.durationMin > 0 : route.points.length === 0);
}

function validSeries(items, min, max, predicate) {
  if (!Array.isArray(items)) return false;
  let previous = min;
  return items.every(item => {
    if (!record(item) || !validTime(item.at) || !predicate(item)) return false;
    const at = Date.parse(item.at);
    if (!between(at, previous, max)) return false;
    previous = at;
    return true;
  });
}

function validRecommendations(items, missionId, snapshotRevision, count = 4) {
  if (!Array.isArray(items) || items.length !== count) return false;
  const agents = new Set();
  for (const r of items) {
    if (!validRecommendation(r) || r.missionId !== missionId || r.snapshotRevision !== snapshotRevision || agents.has(r.agentId)) return false;
    agents.add(r.agentId);
  }
  return true;
}

function validRecoveryCandidate(c, revision, request, labs, policy) {
  if (!record(c) || !nonempty(c.missionId) || c.snapshotRevision !== revision) return false;
  const { id, action, destinationId } = c;
  const destinationMatches = action === 'CONTINUE_ORIGINAL' ? destinationId === request.destinationId :
    action === 'DIVERT_TO_ALTERNATE_LAB' ? labs.includes(destinationId) && destinationId !== request.destinationId :
    action === 'RETURN_TO_ORIGIN' ? destinationId === request.originId :
    action === 'ABORT_SIMULATION' && destinationId === null;
  return destinationMatches && id === (destinationId === null ? action : `${action}:${destinationId}`) &&
    ['routeFeasible', 'energyFeasible', 'payloadFeasible', 'destinationAvailable', 'destinationEligible', 'needsMedicalReview', 'feasible'].every(key => flag(c[key])) &&
    ['distanceKm', 'durationMin', 'availableWh', 'requiredWh'].every(key => c[key] === null || positive(c[key])) &&
    (c.landingPct === null || between(c.landingPct, 0, 100)) &&
    Array.isArray(c.points) && c.points.every(validPoint) &&
    Array.isArray(c.rejectionReasons) && c.rejectionReasons.every(nonempty) && c.feasible === (c.rejectionReasons.length === 0) &&
    validRecommendations(c.recommendations, c.missionId, revision, policy === 'static' ? 0 : 4) &&
    c.recommendations.every(r => r.agentId !== 'energy' || r.evidence.marginWh === null || Number.isFinite(r.evidence.marginWh));
}

function validateRecovery(m) {
  if (m.launchOverheadPaid !== undefined) assert(flag(m.launchOverheadPaid));
  if (m.recovery === undefined) { assert(m.status !== 'returned'); return; }
  const r = m.recovery;
  const reservePct = m[MISSION_EXPERIMENT]?.reservePct ?? DRONE.reservePct;
  const labs = SITES.filter(s => s.kind === 'lab').map(s => s.id);
  assert(record(r) && Number.isSafeInteger(r.revision) && r.revision > 0 &&
    ['moderate_drain', 'destination_unavailable', 'alternate_unavailable', 'battery', 'review'].includes(r.incident) &&
    Array.isArray(r.unavailableDestinationIds) && r.unavailableDestinationIds.every(id => labs.includes(id)) &&
    Array.isArray(r.originalRemainingPoints) && r.originalRemainingPoints.length > 0 && r.originalRemainingPoints.every(validPoint));
  assert(r.pausedAt === null || (m.status === 'in_transit' && validTime(r.pausedAt)));
  if (r.leg !== null) {
    const l = r.leg;
    assert(record(l) && validTime(l.startedAt) && Date.parse(l.startedAt) >= Date.parse(m.dispatchedAt) && Number.isSafeInteger(l.durationMs) && l.durationMs >= 1 &&
      record(l.route) && Array.isArray(l.route.points) && l.route.points.length >= 2 && l.route.points.every(validPoint) && positive(l.route.distanceKm) && positive(l.route.durationMin) &&
      Array.isArray(l.completedPoints) && l.completedPoints.length >= 1 && l.completedPoints.every(validPoint) &&
      between(l.startBatteryPct, reservePct, 100) && between(l.landingBatteryPct, reservePct, l.startBatteryPct) &&
      (labs.includes(l.destinationId) || l.destinationId === m.request.originId));
  }
  const p = r.proposal;
  assert(record(p) && p.missionId === m.id && p.snapshotRevision === r.revision && nonempty(p.explanation) && Array.isArray(p.candidates) &&
    p.candidates.length > 0 && p.candidates.every(c => validRecoveryCandidate(c, r.revision, m.request, labs, r.policy)) &&
    new Set(p.candidates.map(c => c.id)).size === p.candidates.length &&
    (p.recommendedCandidateId === null || p.candidates.some(c => c.id === p.recommendedCandidateId && c.feasible)));
}

export function validateStoredMissions(missions, validateRequest) {
  assert(Array.isArray(missions));
  let active = 0;
  for (const [index, m] of missions.entries()) {
    assert(record(m) && m.id === `SD-${1000 + missions.length - index}` && statuses.includes(m.status));
    validateRequest(m.request);
    assert(validTime(m.createdAt) && between(m.progress, 0, 1) && validPoint(m.position));
    validateRecovery(m);
    const started = ['in_transit', 'arrived', 'delivered', 'aborted', 'returned'].includes(m.status);
    const arrived = ['arrived', 'delivered', 'returned'].includes(m.status);
    assert(m.status === 'pending' ? m.plan === null : validPlan(m.plan));
    assert(!(started || m.status === 'approved') || m.plan.feasible);
    assert(m.status !== 'blocked' || !m.plan.feasible);
    assert(started ? validTime(m.dispatchedAt) : m.dispatchedAt === null && m.progress === 0);
    if (m.demo !== undefined) {
      assert(record(m.demo) && typeof m.demo.id === 'string' && Object.hasOwn(DEMO_SCENARIOS, m.demo.id));
      assert(m.demo.firedAt === null || (started && validTime(m.demo.firedAt) &&
        Date.parse(m.demo.firedAt) === Date.parse(m.dispatchedAt) + DEMO_SCENARIOS[m.demo.id].delayMs));
    }
    assert(arrived ? validTime(m.arrivedAt) && m.progress === 1 : m.arrivedAt === null && m.progress < 1);
    const created = Date.parse(m.createdAt), dispatch = Date.parse(m.dispatchedAt), arrival = Date.parse(m.arrivedAt);
    const lastFlightTime = started ? flightTime(m) : NaN;
    assert(!started || dispatch >= created);
    if (m.recovery?.pausedAt) assert(Date.parse(m.recovery.pausedAt) === lastFlightTime);
    assert(!arrived || arrival === lastFlightTime);
    if (arrived) assert((m.status === 'returned') === (flightDestination(m) === m.request.originId));
    if (m.handover?.destinationId !== undefined) assert(m.handover.destinationId === flightDestination(m));
    if (m.status === 'delivered') {
      assert(record(m.handover) && validTime(m.handover.at) && Date.parse(m.handover.at) >= arrival &&
        nonempty(m.handover.recipient) && [...m.handover.recipient].length <= 60);
    } else assert(m.handover === null);
    assert(validSeries(m.readings, dispatch, lastFlightTime, r => sensorKeys.every(k => r[k] === null || validSensor(k, r[k]))));
    assert(started ? m.readings[0]?.at === m.dispatchedAt : m.readings.length === 0);
    assert(validSeries(m.events, created, Infinity, e => nonempty(e.title) && nonempty(e.detail)) && m.events[0]?.at === m.createdAt);
    assert(validSeries(m.alerts, dispatch, lastFlightTime, a => nonempty(a.message) &&
      (a.code === undefined ? legacyKinds.includes(a.kind) : Object.hasOwn(SENSOR_ISSUES, a.code) && SENSOR_ISSUES[a.code][0] === a.kind)));
    const legacy = m.needsMedicalReview === undefined && m.needsOperatorReview === undefined;
    assert(legacy ? flag(m.needsReview) : flag(m.needsMedicalReview) && flag(m.needsOperatorReview));
    if (legacy) {
      m.needsMedicalReview = m.alerts.some(a => ['temperature', 'vibration'].includes(a.kind));
      m.needsOperatorReview = m.status === 'aborted' || m.alerts.some(a => a.kind === 'battery') ||
        (m.needsReview && !m.needsMedicalReview);
    }
    delete m.needsReview;
    if (m.status === 'in_transit') active++;
  }
  assert(active <= 1);
  return missions;
}

function validStoredAssessment(mission) {
  const entry = mission.intelligence;
  const history = mission.events.filter(event => event.decision !== undefined);
  if (entry == null) return history.length === 0;
  if (!record(entry) || !validTime(entry.assessedAt) || !['evaluation', 'dispatch', 'incident'].includes(entry.trigger) ||
      !validDecision(entry.decision) || entry.decision.missionId !== mission.id ||
      history.length === 0 || Date.parse(entry.assessedAt) < Date.parse(history.at(-1).at)) return false;
  const { snapshotRevision } = entry.decision;
  if (!validRecommendations(entry.recommendations, mission.id, snapshotRevision)) return false;
  let revision = 0;
  return history.every(({ decision }) => {
    if (!validDecision(decision) || decision.missionId !== mission.id || decision.snapshotRevision <= revision || decision.snapshotRevision > snapshotRevision) return false;
    revision = decision.snapshotRevision;
    return true;
  });
}

export function validateMissionStore(missions) {
  // The historical extractor aliases IDs; check the original IDs at the store boundary.
  validateStoredMissions(missions, validateRequest);
  for (const m of missions) {
    assert(validStoredAssessment(m));
    if (m.recovery) assert(m.recovery.proposal.candidates.every(c => c.missionId === m.id));
  }
  return missions;
}
