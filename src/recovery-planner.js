import {
  DRONE, batteryEnergyWh, findSite, inExclusionZone, payloadFits, point,
  MAP_KM_PER_UNIT, remainingFlightEnergyWh, routeDurationMin, routeLength, routeOptionsBetween, validateRequest,
} from './constraints.js';
import { laboratoryCapabilityMatches } from './experiment-config.js';
import { nonempty, record, validPoint, validTime } from './mission-record.js';
import { assessSensors, validSensor } from './sensors.js';
import { assessRecoveryCandidate } from './recovery.js';

const CONTINUE = 'CONTINUE_ORIGINAL';
const DIVERT = 'DIVERT_TO_ALTERNATE_LAB';
const RETURN = 'RETURN_TO_ORIGIN';
const ABORT = 'ABORT_SIMULATION';
const ACTIONS = [CONTINUE, DIVERT, RETURN, ABORT];
const candidateId = (action, destinationId) => destinationId === null ? action : `${action}:${destinationId}`;
const isDelivery = action => action === CONTINUE || action === DIVERT;

export function eligibleAlternateIds(originalLabId) {
  if (originalLabId === 'meridian') return ['summit'];
  if (originalLabId === 'summit') return ['meridian'];
  return [];
}

function definitions(snapshot) {
  if (!record(snapshot) || !nonempty(snapshot.missionId) || !Number.isSafeInteger(snapshot.snapshotRevision) ||
      snapshot.snapshotRevision <= 0 || !validTime(snapshot.timestamp) || !nonempty(snapshot.status) ||
      !validPoint(snapshot.position) || !Array.isArray(snapshot.unavailableDestinationIds) ||
      ![...snapshot.unavailableDestinationIds].every(id => findSite(id, 'lab')) ||
      typeof snapshot.needsMedicalReview !== 'boolean' || typeof snapshot.needsOperatorReview !== 'boolean') {
    throw new Error('Invalid recovery snapshot.');
  }
  const { originId, destinationId } = validateRequest(snapshot.request);
  return [
    [CONTINUE, destinationId],
    ...eligibleAlternateIds(destinationId).map(id => [DIVERT, id]),
    [RETURN, originId],
    [ABORT, null],
  ].map(([action, destinationId]) => {
    const destination = findSite(destinationId, action === RETURN ? 'clinic' : 'lab');
    const route = destination ? routeOptionsBetween(snapshot.position, point(destination)) : null;
    return { id: candidateId(action, destinationId), action, destinationId, route };
  });
}

function assess(snapshot, { id, action, destinationId, route }, invalid = false, destinationEligible = true, withAdvice = true) {
  const { missionId, snapshotRevision } = snapshot;
  const stop = action === ABORT;
  const active = snapshot.status === 'in_transit';
  const positionExcluded = !stop && inExclusionZone(snapshot.position);
  const selected = invalid ? null : route?.candidates[0];
  const points = selected?.points.map(p => [...p]) ?? [];
  const distanceKm = selected?.distanceKm ?? null;
  const durationMin = distanceKm === null ? null : routeDurationMin(distanceKm);
  const routeFeasible = distanceKm !== null;
  const payloadFeasible = payloadFits(snapshot.request.weightKg);
  const destinationAvailable = destinationId === null || !snapshot.unavailableDestinationIds.includes(destinationId);
  const reservePct = (snapshot.constraints ?? DRONE).reservePct;
  // Mandatory decisions use the shared model, not specialist advice.
  const batteryPct = snapshot.latestTelemetry?.batteryPct;
  const availableWh = validSensor('batteryPct', batteryPct) ? batteryEnergyWh(batteryPct) : null;
  const remainingFlightWh = distanceKm === null ? null : remainingFlightEnergyWh(distanceKm, snapshot.request.weightKg);
  const reserveWh = batteryEnergyWh(reservePct);
  const requiredWh = remainingFlightWh === null ? null : remainingFlightWh + reserveWh;
  const energyFeasible = availableWh !== null && requiredWh !== null && availableWh >= requiredWh;
  const experiment = snapshot.experiment;
  const landingPct = availableWh === null || remainingFlightWh === null ? null :
    Math.min(experiment ? batteryPct : Infinity, Math.max(energyFeasible && experiment ? reservePct : 0,
      (availableWh - remainingFlightWh) / DRONE.capacityWh * 100));
  const needsMedicalReview = snapshot.needsMedicalReview || assessSensors(snapshot.latestTelemetry, snapshot.request, reservePct).some(issue => issue.medical);
  const evidence = experiment ? {
    propulsionWh: remainingFlightWh, reserveWh, marginWh: availableWh === null || requiredWh === null ? null : availableWh - requiredWh,
    modeledElapsedMin: routeDurationMin(snapshot.elapsedKm),
    totalModeledMin: distanceKm === null ? null : routeDurationMin(snapshot.elapsedKm + distanceKm),
    deadlineMin: experiment.deadlineMin, capabilityMatch: isDelivery(action) ? laboratoryCapabilityMatches(destinationId, experiment.requiredCapability) : null,
  } : null;
  // A split path can differ from its unsplit length by a few floating-point ULPs.
  const deadlineExceeded = isDelivery(action) && evidence?.deadlineMin != null && evidence.totalModeledMin !== null &&
    evidence.totalModeledMin - evidence.deadlineMin > 4 * Number.EPSILON * evidence.deadlineMin;
  const recommendations = withAdvice ? assessRecoveryCandidate(snapshot, {
    route: { distanceKm, directBlocked: route?.directBlocked ?? false, candidates: invalid ? [] : route?.candidates ?? [] },
    stop, positionExcluded, destinationId, destinationAvailable, destinationEligible, active, evidence, deadlineExceeded,
  }) : [];
  const rejectionReasons = [];
  if (invalid) rejectionReasons.push('INVALID_CANDIDATE');
  if (!active) rejectionReasons.push('MISSION_NOT_ACTIVE');
  if (!stop) {
    if (!routeFeasible) rejectionReasons.push(positionExcluded ? 'POSITION_IN_EXCLUSION_ZONE' : 'ROUTE_UNSUPPORTED');
    if (availableWh === null) rejectionReasons.push('BATTERY_TELEMETRY_INVALID');
    else if (requiredWh !== null && !energyFeasible) rejectionReasons.push('INSUFFICIENT_ENERGY');
    if (!payloadFeasible) rejectionReasons.push('PAYLOAD_EXCEEDED');
    if (!destinationAvailable) rejectionReasons.push('DESTINATION_UNAVAILABLE');
    if (evidence?.capabilityMatch === false) rejectionReasons.push('LAB_CAPABILITY_MISMATCH');
    if (deadlineExceeded) rejectionReasons.push('DEADLINE_EXCEEDED');
  }
  if (!destinationEligible) rejectionReasons.push('DESTINATION_INELIGIBLE');
  return {
    id, missionId, snapshotRevision, action, destinationId, points, distanceKm, durationMin, availableWh, requiredWh,
    landingPct, routeFeasible, energyFeasible, payloadFeasible, destinationAvailable, destinationEligible,
    needsMedicalReview, feasible: rejectionReasons.length === 0, rejectionReasons, recommendations,
    ...(evidence ? { evidence } : {}),
  };
}

// Experimental baseline: check the exact unflown suffix without searching for routes.
export function evaluateStaticRemainder(snapshot, points) {
  const destinationId = snapshot.request.destinationId;
  const lab = findSite(destinationId, 'lab');
  const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
  const matches = lab && points.length > 0 && points.every(validPoint) &&
    samePoint(points[0], snapshot.position) && samePoint(points.at(-1), point(lab));
  const km = matches ? routeLength(points) * MAP_KM_PER_UNIT : Infinity;
  const original = assess(snapshot, { id: candidateId(CONTINUE, destinationId), action: CONTINUE, destinationId,
    route: { candidates: Number.isFinite(km) ? [{ points, distanceKm: km }] : [] } }, false, Boolean(lab), false);
  const stop = assess(snapshot, { id: ABORT, action: ABORT, destinationId: null, route: null }, false, true, false);
  const selected = original.feasible ? original : stop.feasible ? stop : null;
  return { missionId: snapshot.missionId, snapshotRevision: snapshot.snapshotRevision, candidates: [original, stop],
    recommendedCandidateId: selected?.id ?? null,
    explanation: selected === original ? 'Original remaining route satisfies the modeled constraints.' :
      selected === stop ? 'Original remaining route fails the modeled constraints. Static policy stops.' :
        snapshot.experiment && snapshot.status === 'aborted' ? explain(snapshot) : 'Simulation has already stopped.' };
}

export function generateRecoveryCandidates(snapshot) {
  return definitions(snapshot).map(option => assess(snapshot, option));
}

function matches(submitted, option, { missionId, snapshotRevision }) {
  const { points } = submitted;
  const expected = option.route?.candidates[0]?.points ?? [];
  return submitted.missionId === missionId && submitted.snapshotRevision === snapshotRevision &&
    submitted.action === option.action && submitted.destinationId === option.destinationId &&
    Array.isArray(points) && points.length === expected.length && expected.every((p, i) =>
      Object.hasOwn(points, i) && validPoint(points[i]) && p[0] === points[i][0] && p[1] === points[i][1]);
}

function explain(snapshot, recommended) {
  if (snapshot.status === 'aborted') {
    const batteryPct = snapshot.latestTelemetry?.batteryPct;
    const reservePct = (snapshot.constraints ?? DRONE).reservePct;
    return Number.isFinite(batteryPct) && batteryPct >= 0 && batteryPct < reservePct ?
      `Battery is below the ${reservePct}% reserve. The simulation has already stopped; no recovery can be applied.` :
      'The simulation has already stopped; no recovery can be applied.';
  }
  if (snapshot.status !== 'in_transit') return 'This mission is not active. No recovery can be applied.';
  if (!recommended) return 'None of the submitted candidates passed the recovery checks.';
  if (recommended.action === ABORT) return 'No flight option passed the checks. The operator can stop the simulation.';
  const name = findSite(recommended.destinationId, recommended.action === RETURN ? 'clinic' : 'lab').name;
  if (recommended.action === RETURN) return `No delivery option passed the checks. The operator can approve a return to ${name}.`;
  return `${name} has the shortest modeled time of the feasible delivery options. The operator must approve the route.`;
}

export function evaluateRecoveryCandidates(snapshot, candidates) {
  const options = new Map(definitions(snapshot).map(option => [option.id, option]));
  const { missionId, snapshotRevision } = snapshot;
  const submitted = Array.isArray(candidates) ? Array.from(candidates) : [];
  const seen = new Set();
  const duplicates = new Set();
  for (const candidate of submitted) {
    if (seen.has(candidate?.id)) duplicates.add(candidate?.id);
    seen.add(candidate?.id);
  }
  const evaluated = submitted.map(candidate => {
    const option = options.get(candidate?.id);
    if (option && !duplicates.has(option.id) && matches(candidate, option, snapshot)) return assess(snapshot, option);
    const id = typeof candidate?.id === 'string' ? candidate.id : null;
    const action = ACTIONS.includes(candidate?.action) ? candidate.action : option?.action ?? null;
    const destinationId = typeof candidate?.destinationId === 'string' ? candidate.destinationId : null;
    const destinationEligible = options.has(candidateId(action, destinationId));
    return assess(snapshot, { id, action, destinationId, route: null }, true, destinationEligible);
  });
  const feasible = evaluated.filter(candidate => candidate.feasible);
  const deliveries = feasible.filter(candidate => isDelivery(candidate.action)).sort((a, b) =>
    a.durationMin - b.durationMin || b.landingPct - a.landingPct || (a.id < b.id ? -1 : 1));
  const recommended = deliveries[0] ?? feasible.find(candidate => candidate.action === RETURN) ?? feasible.find(candidate => candidate.action === ABORT);
  return { missionId, snapshotRevision, candidates: evaluated, recommendedCandidateId: recommended?.id ?? null, explanation: explain(snapshot, recommended) };
}
