import {
  DRONE, batteryEnergyWh, flightEnergyWh, remainingFlightEnergyWh,
  findSite, MAP_KM_PER_UNIT, payloadFits, point, requestEndpoints, routeLength, routeOptions, validateRequest,
} from './constraints.js';
import { between, nonempty, record, validPoint, validTime } from './mission-record.js';
import { assessSensors, validSensor } from './sensors.js';

const SNAPSHOT_FIELDS = [
  'missionId', 'snapshotRevision', 'timestamp', 'trigger', 'status', 'position', 'progress', 'request',
  'route', 'latestTelemetry', 'constraints', 'energy', 'droneAvailable', 'needsMedicalReview', 'needsOperatorReview',
];
const DRONE_FIELDS = Object.keys(DRONE);
const SENSOR_FIELDS = ['temperatureC', 'vibrationG', 'batteryPct'];
const TRIGGER_STATUS = { evaluation: 'pending', dispatch: 'approved', incident: 'in_transit' };
const exactFields = (value, fields) => record(value) && Reflect.ownKeys(value).length === fields.length &&
  fields.every(key => Object.hasOwn(value, key));
const flag = value => typeof value === 'boolean';
const revision = value => Number.isSafeInteger(value) && value > 0;
const nonnegative = value => Number.isFinite(value) && value >= 0;
const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
const inFlight = snapshot => snapshot.trigger === 'incident';

export function validateSnapshot(snapshot, drone = DRONE) {
  const require = condition => { if (!condition) throw new Error('Invalid recovery snapshot.'); };
  const revised = record(snapshot) && Object.hasOwn(snapshot, 'activeDestinationId');
  require(exactFields(snapshot, revised ? [...SNAPSHOT_FIELDS, 'activeDestinationId'] : SNAPSHOT_FIELDS));
  const { missionId, snapshotRevision, timestamp, trigger, status, position, progress, request,
    route, energy, constraints, latestTelemetry, droneAvailable, needsMedicalReview, needsOperatorReview } = snapshot;
  require(nonempty(missionId) && revision(snapshotRevision) && validTime(timestamp) &&
    typeof trigger === 'string' && Object.hasOwn(TRIGGER_STATUS, trigger) && status === TRIGGER_STATUS[trigger]);
  require(validPoint(position) && between(progress, 0, 1));
  validateRequest(request);
  if (revised) require(inFlight(snapshot) && (snapshot.activeDestinationId === request.originId || findSite(snapshot.activeDestinationId, 'lab')));
  require(exactFields(constraints, DRONE_FIELDS) && DRONE_FIELDS.every(key => constraints[key] === drone[key]));
  require(flag(droneAvailable) && flag(needsMedicalReview) && flag(needsOperatorReview));
  require(exactFields(route, ['points', 'distanceKm', 'durationMin', 'directBlocked']) &&
    Array.isArray(route.points) && route.points.length !== 1 && [...route.points].every(validPoint) &&
    nonnegative(route.distanceKm) && nonnegative(route.durationMin) && flag(route.directBlocked));
  require(exactFields(energy, ['flightWh', 'reserveWh', 'availableWh', 'landingPct']) &&
    ['flightWh', 'reserveWh', 'availableWh'].every(key => nonnegative(energy[key])) && between(energy.landingPct, 0, 100));
  require(inFlight(snapshot) ? !droneAvailable : latestTelemetry === null);
  require(latestTelemetry === null || (exactFields(latestTelemetry, ['at', ...SENSOR_FIELDS]) &&
    validTime(latestTelemetry.at) && Date.parse(latestTelemetry.at) <= Date.parse(timestamp) &&
    SENSOR_FIELDS.every(key => latestTelemetry[key] === null || Number.isFinite(latestTelemetry[key]))));
  return snapshot;
}

const REASONS = {
  navigation: ['ROUTE_CLEAR', 'DETOUR_REQUIRED', 'ROUTE_UNSUPPORTED'],
  energy: ['ENERGY_WITHIN_RESERVE', 'INSUFFICIENT_ENERGY', 'BATTERY_LOW', 'BATTERY_TELEMETRY_INVALID'],
  medical: ['SENSORS_NORMAL', 'TELEMETRY_NOT_EXPECTED', 'MEDICAL_REVIEW_PENDING', 'TEMPERATURE_LOW', 'TEMPERATURE_HIGH',
    'VIBRATION_HIGH', 'SAMPLE_TELEMETRY_INVALID'],
  logistics: ['DRONE_AVAILABLE', 'DRONE_UNAVAILABLE', 'PAYLOAD_EXCEEDED', 'DRONE_ASSIGNED'],
};
const RECOVERY_REASONS = {
  navigation: ['POSITION_IN_EXCLUSION_ZONE', 'NO_FLIGHT_PATH'],
  energy: ['NO_FLIGHT_ESTIMATE'],
  medical: ['LAB_CAPABILITY_MISMATCH', 'DEADLINE_EXCEEDED'],
  logistics: ['MISSION_NOT_ACTIVE', 'DESTINATION_UNAVAILABLE', 'DESTINATION_INELIGIBLE'],
};
const ACTIONS = ['READY_FOR_DISPATCH', 'BLOCK_DISPATCH', 'HOLD', 'MANUAL_REQUEUE', 'CONTINUE_MONITORING',
  'LAB_REVIEW', 'OPERATOR_REVIEW', 'ABORT_SIMULATION'];
const SEVERITIES = ['info', 'warning', 'critical'];

function jsonData(value, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || flag(value) || Number.isFinite(value)) return true;
  if (typeof value !== 'object' || ancestors.has(value)) return false;
  const array = Array.isArray(value);
  if (!array && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
  const keys = Reflect.ownKeys(value);
  if (array && keys.length !== value.length + 1) return false;
  ancestors.add(value);
  const valid = keys.every((key, index) => {
    if (array && key === 'length') return true;
    const field = Object.getOwnPropertyDescriptor(value, key);
    return typeof key === 'string' && (!array || key === String(index)) && field.enumerable &&
      Object.hasOwn(field, 'value') && jsonData(field.value, ancestors);
  });
  ancestors.delete(value);
  return valid;
}

export function validRecommendation(recommendation) {
  try {
    if (!exactFields(recommendation, ['agentId', 'missionId', 'snapshotRevision', 'action', 'severity', 'reasonCode', 'message', 'evidence']) ||
        !jsonData(recommendation)) return false;
    const { agentId, missionId, snapshotRevision, action, severity, reasonCode, message, evidence } = recommendation;
    return typeof agentId === 'string' && Object.hasOwn(REASONS, agentId) && nonempty(missionId) && revision(snapshotRevision) &&
      ACTIONS.includes(action) && SEVERITIES.includes(severity) &&
      (REASONS[agentId].includes(reasonCode) || RECOVERY_REASONS[agentId].includes(reasonCode)) && nonempty(message) && record(evidence);
  } catch {
    return false;
  }
}

function routeEvidence({ request, route: { points }, activeDestinationId }) {
  if (activeDestinationId !== undefined) {
    const destination = point(findSite(activeDestinationId, activeDestinationId === request.originId ? 'clinic' : 'lab'));
    const endpointsMatch = points.length >= 2 && samePoint(points.at(-1), destination);
    const length = endpointsMatch ? routeLength(points) * MAP_KM_PER_UNIT : Infinity;
    const distanceKm = Number.isFinite(length) ? length : null;
    const directBlocked = endpointsMatch && !Number.isFinite(routeLength([points[0], destination]));
    return { distanceKm, directBlocked, endpointsMatch, pointCount: points.length,
      candidates: distanceKm === null ? [] : [{ points, distanceKm }], activeDestinationId };
  }
  const [origin, destination] = requestEndpoints(request);
  const endpointsMatch = points.length >= 2 && samePoint(points[0], origin) && samePoint(points.at(-1), destination);
  const { directBlocked, candidates } = routeOptions(request);
  const selected = endpointsMatch && candidates.find(candidate => candidate.points.length === points.length && candidate.points.every((p, i) => samePoint(p, points[i])));
  return { distanceKm: selected ? selected.distanceKm : null, directBlocked, endpointsMatch, pointCount: points.length, candidates };
}

function energyEvidence(snapshot, { distanceKm }, postLaunch = false, launchPaid = false) {
  const flying = inFlight(snapshot);
  const { initialBatteryPct, reservePct } = snapshot.constraints ?? DRONE;
  const measuredPct = flying ? snapshot.latestTelemetry?.batteryPct : initialBatteryPct;
  const batteryPct = Number.isFinite(measuredPct) ? measuredPct : null;
  const availableWh = validSensor('batteryPct', batteryPct) ? batteryEnergyWh(batteryPct) : null;
  const estimate = postLaunch || (flying && launchPaid) ? remainingFlightEnergyWh : flightEnergyWh;
  const flightWh = distanceKm === null ? null : estimate(distanceKm, snapshot.request.weightKg);
  const remainingFlightWh = flightWh === null ? null : flightWh * (1 - (flying && !postLaunch ? snapshot.progress : 0));
  const reserveWh = batteryEnergyWh(reservePct);
  const requiredWh = remainingFlightWh === null ? null : remainingFlightWh + reserveWh;
  const marginWh = availableWh === null || requiredWh === null ? null : availableWh - requiredWh;
  return { batteryPct, reservePct, availableWh, reserveWh, flightWh, remainingFlightWh, requiredWh, marginWh };
}

function assessNavigation(snapshot, evidence) {
  if (evidence.distanceKm === null) return ['ROUTE_UNSUPPORTED', inFlight(snapshot) ? 'OPERATOR_REVIEW' : 'BLOCK_DISPATCH',
    'The selected schematic path is missing, has wrong endpoints, or crosses the exclusion zone.'];
  if (evidence.directBlocked) return ['DETOUR_REQUIRED', inFlight(snapshot) ? 'CONTINUE_MONITORING' : 'READY_FOR_DISPATCH',
    'The selected detour clears the exclusion zone.'];
  return ['ROUTE_CLEAR', inFlight(snapshot) ? 'CONTINUE_MONITORING' : 'READY_FOR_DISPATCH',
    'The selected schematic path clears the exclusion zone.'];
}

function assessEnergy(snapshot, evidence) {
  const flying = inFlight(snapshot);
  if (evidence.availableWh === null) return ['BATTERY_TELEMETRY_INVALID', 'OPERATOR_REVIEW', 'Battery telemetry is missing or invalid.'];
  if (flying && evidence.batteryPct < evidence.reservePct) return ['BATTERY_LOW', 'ABORT_SIMULATION',
    'The measured simulated battery is below reserve.'];
  if (evidence.marginWh === null || evidence.marginWh < 0) return ['INSUFFICIENT_ENERGY', flying ? 'OPERATOR_REVIEW' : 'BLOCK_DISPATCH',
    evidence.marginWh === null ? 'The energy margin cannot be confirmed without a supported route.' :
      'The modeled flight energy plus reserve exceeds available energy.'];
  return ['ENERGY_WITHIN_RESERVE', flying ? 'CONTINUE_MONITORING' : 'READY_FOR_DISPATCH',
    'The modeled flight energy fits within the available energy after reserve.'];
}

function medicalEvidence(snapshot) {
  const { minTempC, maxTempC, maxVibrationG } = snapshot.request;
  const reading = snapshot.latestTelemetry;
  const temperatureC = Number.isFinite(reading?.temperatureC) ? reading.temperatureC : null;
  const vibrationG = Number.isFinite(reading?.vibrationG) ? reading.vibrationG : null;
  const issues = inFlight(snapshot) ? assessSensors(reading, snapshot.request, (snapshot.constraints ?? DRONE).reservePct).filter(issue => issue.medical) : [];
  return {
    temperatureC, minTempC, maxTempC, vibrationG, maxVibrationG,
    temperatureMarginC: temperatureC === null ? null : Math.min(temperatureC - minTempC, maxTempC - temperatureC),
    vibrationMarginG: validSensor('vibrationG', vibrationG) ? maxVibrationG - vibrationG : null,
    issueCodes: issues.map(issue => issue.code),
  };
}

function assessMedical(snapshot, evidence) {
  if (evidence.issueCodes.length) return [evidence.issueCodes[0], 'LAB_REVIEW', 'Sample telemetry requires lab review.'];
  if (snapshot.needsMedicalReview) return ['MEDICAL_REVIEW_PENDING', 'LAB_REVIEW', 'Earlier sample telemetry still requires lab review.'];
  if (!inFlight(snapshot)) return ['TELEMETRY_NOT_EXPECTED', 'CONTINUE_MONITORING', 'Sample telemetry is not expected before dispatch.'];
  return ['SENSORS_NORMAL', 'CONTINUE_MONITORING', 'Sample telemetry is within the requested limits.'];
}

function logisticsEvidence({ request: { weightKg, priority }, droneAvailable }) {
  return { weightKg, maxPayloadKg: DRONE.maxPayloadKg, payloadMarginKg: DRONE.maxPayloadKg - weightKg, droneAvailable, priority };
}

function assessLogistics(snapshot) {
  if (!payloadFits(snapshot.request.weightKg)) return ['PAYLOAD_EXCEEDED', inFlight(snapshot) ? 'OPERATOR_REVIEW' : 'MANUAL_REQUEUE',
    'The request exceeds the payload limit of the simulated drone.'];
  if (inFlight(snapshot)) return ['DRONE_ASSIGNED', 'CONTINUE_MONITORING', 'The simulated drone is assigned to this flight.'];
  if (!snapshot.droneAvailable) return ['DRONE_UNAVAILABLE', 'HOLD', snapshot.request.priority === 'routine' ?
    'Hold the routine request until the simulated drone is free.' : 'Hold for the drone. Ask the operator to review the priority manually.'];
  return ['DRONE_AVAILABLE', 'READY_FOR_DISPATCH', 'Payload fits and the simulated drone is free.'];
}

const severityFor = action => ['ABORT_SIMULATION', 'BLOCK_DISPATCH'].includes(action) ? 'critical' :
  ['READY_FOR_DISPATCH', 'CONTINUE_MONITORING'].includes(action) ? 'info' : 'warning';

function recommendation({ missionId, snapshotRevision }, agentId, [reasonCode, action, message], evidence) {
  return { agentId, missionId, snapshotRevision, action, severity: severityFor(action), reasonCode, message, evidence };
}

export function navigationAgent(snapshot, launchPaid, drone = DRONE) {
  validateSnapshot(snapshot, drone);
  const evidence = routeEvidence(snapshot);
  return recommendation(snapshot, 'navigation', assessNavigation(snapshot, evidence), evidence);
}

export function energyAgent(snapshot, launchPaid = false, drone = DRONE) {
  validateSnapshot(snapshot, drone);
  const evidence = energyEvidence(snapshot, routeEvidence(snapshot), false, launchPaid);
  return recommendation(snapshot, 'energy', assessEnergy(snapshot, evidence), evidence);
}

export function medicalIntegrityAgent(snapshot, launchPaid, drone = DRONE) {
  validateSnapshot(snapshot, drone);
  const evidence = medicalEvidence(snapshot);
  return recommendation(snapshot, 'medical', assessMedical(snapshot, evidence), evidence);
}

export function logisticsAgent(snapshot, launchPaid, drone = DRONE) {
  validateSnapshot(snapshot, drone);
  return recommendation(snapshot, 'logistics', assessLogistics(snapshot), logisticsEvidence(snapshot));
}

export const specialists = Object.freeze([navigationAgent, energyAgent, medicalIntegrityAgent, logisticsAgent]);

export function assessRecoveryCandidate(snapshot, { route, stop, positionExcluded, destinationId, destinationAvailable, destinationEligible, active, evidence, deadlineExceeded }) {
  snapshot = { ...snapshot, trigger: 'incident', droneAvailable: false };
  const energy = energyEvidence(snapshot, route, true);
  const sample = { ...medicalEvidence(snapshot), remainingModeledMin: route.distanceKm === null ? null : route.distanceKm * 60 / 48 };
  if (evidence) {
    const { modeledElapsedMin, totalModeledMin, deadlineMin, capabilityMatch } = evidence;
    Object.assign(sample, { modeledElapsedMin, totalModeledMin, deadlineMin, capabilityMatch });
  }
  const logistics = { ...logisticsEvidence(snapshot), destinationId, destinationAvailable, destinationEligible, returningToOrigin: destinationId === snapshot.request.originId };
  const navigationAdvice = stop ? ['NO_FLIGHT_PATH', 'OPERATOR_REVIEW', 'Stopping the simulation does not select a flight path.'] :
    positionExcluded ? ['POSITION_IN_EXCLUSION_ZONE', 'OPERATOR_REVIEW', 'The simulated position is inside or on the exclusion zone.'] :
      assessNavigation(snapshot, route);
  let energyAdvice = assessEnergy(snapshot, energy);
  if (snapshot.status === 'aborted' && energyAdvice[0] === 'BATTERY_LOW') {
    energyAdvice = ['BATTERY_LOW', 'OPERATOR_REVIEW', 'Battery is below reserve and the simulation has already stopped.'];
  } else if (stop && energy.availableWh !== null && energy.batteryPct >= energy.reservePct) {
    energyAdvice = ['NO_FLIGHT_ESTIMATE', 'OPERATOR_REVIEW', 'Stopping the simulation does not verify landing battery or reserve compliance.'];
  }
  let medicalAdvice = assessMedical(snapshot, sample);
  if (medicalAdvice[1] !== 'LAB_REVIEW') {
    if (sample.capabilityMatch === false) medicalAdvice = ['LAB_CAPABILITY_MISMATCH', 'OPERATOR_REVIEW', 'The laboratory lacks the required fictional capability.'];
    else if (deadlineExceeded) medicalAdvice = ['DEADLINE_EXCEEDED', 'OPERATOR_REVIEW', 'The modeled total exceeds the fictional deadline.'];
  }
  const logisticsAdvice = !active ? ['MISSION_NOT_ACTIVE', 'OPERATOR_REVIEW', 'No recovery action can be applied to an inactive mission.'] :
    !destinationEligible ? ['DESTINATION_INELIGIBLE', 'OPERATOR_REVIEW', 'This site is not eligible for the selected recovery action.'] :
      !destinationAvailable ? ['DESTINATION_UNAVAILABLE', 'OPERATOR_REVIEW', 'This destination is unavailable for the mission.'] :
        assessLogistics(snapshot);
  return [
    recommendation(snapshot, 'navigation', navigationAdvice, route),
    recommendation(snapshot, 'energy', energyAdvice, energy),
    recommendation(snapshot, 'medical', medicalAdvice, sample),
    recommendation(snapshot, 'logistics', logisticsAdvice, logistics),
  ];
}

export function assessConstraints(snapshot, launchPaid = false, drone = DRONE) {
  validateSnapshot(snapshot, drone);
  const route = routeEvidence(snapshot);
  return { route, energy: energyEvidence(snapshot, route, false, launchPaid), payload: payloadFits(snapshot.request.weightKg), droneAvailable: snapshot.droneAvailable };
}

const INVALID = 'INVALID_RECOMMENDATIONS';
const CONFLICTING = 'CONFLICTING_RECOMMENDATIONS';
const DECISION_REASONS = new Set([...Object.values(REASONS).flat(), INVALID, CONFLICTING]);
const EXPLANATIONS = {
  READY_FOR_DISPATCH: 'Preflight checks passed. A separate operator action starts the simulation.',
  BLOCK_DISPATCH: 'A required preflight check failed. Review the reasons before trying again.',
  HOLD: 'Wait or reassess before dispatch.',
  CONTINUE_MONITORING: 'Continue monitoring the simulated flight.',
  LAB_REVIEW: 'Flag the sample for lab review and continue the simulation. Review does not confirm acceptance.',
  OPERATOR_REVIEW: 'Flag the flight for operator review and continue the simulation.',
  ABORT_SIMULATION: 'Battery is below reserve. Stop the simulation and flag operator review.',
};

export function validDecision(decision) {
  try {
    if (!exactFields(decision, ['missionId', 'snapshotRevision', 'action', 'severity', 'reasons',
      'medicalReviewRequired', 'operatorReviewRequired', 'explanation']) || !jsonData(decision)) return false;
    const { missionId, snapshotRevision, action, severity, reasons, medicalReviewRequired, operatorReviewRequired, explanation } = decision;
    return nonempty(missionId) && revision(snapshotRevision) && typeof action === 'string' && Object.hasOwn(EXPLANATIONS, action) &&
      SEVERITIES.includes(severity) && Array.isArray(reasons) && reasons.length > 0 && reasons.every(reason => DECISION_REASONS.has(reason)) &&
      flag(medicalReviewRequired) && flag(operatorReviewRequired) && nonempty(explanation);
  } catch {
    return false;
  }
}

function recommendationIssue({ missionId, snapshotRevision }, recommendations, expected) {
  try {
    const count = Object.keys(expected).length;
    if (!Array.isArray(recommendations) || recommendations.length !== count) return INVALID;
    const seen = new Set();
    let conflict = false;
    for (let index = 0; index < count; index++) {
      if (!Object.hasOwn(recommendations, index)) return INVALID;
      const item = recommendations[index];
      if (!validRecommendation(item) || item.missionId !== missionId || item.snapshotRevision !== snapshotRevision || seen.has(item.agentId)) return INVALID;
      seen.add(item.agentId);
      const [reasonCode, action] = expected[item.agentId];
      if (item.reasonCode !== reasonCode || item.action !== action || item.severity !== severityFor(action)) conflict = true;
    }
    return conflict ? CONFLICTING : null;
  } catch {
    return INVALID;
  }
}

export function resolveRecommendations(snapshot, recommendations, launchPaid = false, drone = DRONE) {
  const { route, energy, payload, droneAvailable } = assessConstraints(snapshot, launchPaid, drone);
  const flying = inFlight(snapshot);
  const sample = medicalEvidence(snapshot);
  const expected = {
    navigation: assessNavigation(snapshot, route),
    energy: assessEnergy(snapshot, energy),
    medical: assessMedical(snapshot, sample),
    logistics: assessLogistics(snapshot),
  };
  const recommendationProblem = recommendationIssue(snapshot, recommendations, expected);
  const reasons = Object.values(expected).map(([reasonCode]) => reasonCode);
  reasons.push(...sample.issueCodes);
  if (!flying && !droneAvailable) reasons.push('DRONE_UNAVAILABLE');
  if (recommendationProblem) reasons.push(recommendationProblem);

  const mandatoryFailure = route.distanceKm === null || !payload || (energy.marginWh !== null && energy.marginWh < 0);
  const hardBatteryIncident = expected.energy[0] === 'BATTERY_LOW';
  const medicalReviewRequired = expected.medical[1] === 'LAB_REVIEW';
  const operatorReviewRequired = snapshot.needsOperatorReview || Boolean(recommendationProblem) || hardBatteryIncident || mandatoryFailure ||
    (flying && (energy.availableWh === null || sample.issueCodes.includes('SAMPLE_TELEMETRY_INVALID')));

  let action;
  if (hardBatteryIncident) action = 'ABORT_SIMULATION';
  else if (!flying) {
    if (mandatoryFailure) action = 'BLOCK_DISPATCH';
    else action = droneAvailable && !operatorReviewRequired ? 'READY_FOR_DISPATCH' : 'HOLD';
  } else if (operatorReviewRequired) action = 'OPERATOR_REVIEW';
  else action = medicalReviewRequired ? 'LAB_REVIEW' : 'CONTINUE_MONITORING';

  const { missionId, snapshotRevision } = snapshot;
  return { missionId, snapshotRevision, action, severity: severityFor(action), reasons: [...new Set(reasons)],
    medicalReviewRequired, operatorReviewRequired, explanation: EXPLANATIONS[action] };
}
