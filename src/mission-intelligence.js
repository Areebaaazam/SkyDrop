import { DEFAULT_REQUEST, DRONE, MAP_KM_PER_UNIT, MISSION_EXPERIMENT, distance, findSite, routeDurationMin, routeOptions, validateRequest } from './constraints.js';
import { completedFlightPoints, flightDestination } from './flight.js';
import { between, nonempty, record, validTime, validateStoredMissions } from './mission-record.js';
import { assessSensors } from './sensors.js';

const completed = ['arrived', 'delivered', 'returned'];
const historical = [...completed, 'aborted', 'blocked'];
const excludedSources = ['benchmark', 'experiment'];
const positive = n => Number.isFinite(n) && n > 0;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const identity = ({ id, createdAt }) => `${id}:${createdAt}`;
const limits = ({ minTempC, maxTempC, maxVibrationG }) => ({ minTempC, maxTempC, maxVibrationG });

export function isLimitsProfile(value) {
  return record(value) && ['minTempC', 'maxTempC', 'maxVibrationG'].every(key => Object.hasOwn(value, key)) &&
    between(value.minTempC, -30, 50) && between(value.maxTempC, -30, 50) && value.minTempC < value.maxTempC &&
    positive(value.maxVibrationG) && value.maxVibrationG <= 20;
}

export function profileKey(input) {
  try {
    const { sampleType, destinationId } = validateRequest({ ...DEFAULT_REQUEST, sampleType: input?.sampleType, destinationId: input?.destinationId });
    return `${sampleType}:${destinationId}`;
  } catch {
    return null;
  }
}

function extract(mission) {
  if (!record(mission) || !nonempty(mission.id) || !historical.includes(mission.status) ||
      excludedSources.includes(mission.source) || mission.experiment || mission[MISSION_EXPERIMENT]) return null;
  const { containerType = mission.containerType, ...request } = mission.request;
  if (containerType != null && !nonempty(containerType)) return null;
  const { recovery, id, createdAt, status } = mission;
  if (recovery && recovery.proposal?.missionId !== id) return null;
  // Validate one mission in isolation; the stored validator also checks positional IDs for a whole store.
  const validationId = 'SD-1001';
  const [valid] = validateStoredMissions([{
    ...mission, id: validationId, request,
    ...(recovery ? { recovery: { ...recovery, proposal: { ...recovery.proposal, missionId: validationId } } } : {}),
  }], validateRequest);
  const { readings, alerts, events, needsMedicalReview, needsOperatorReview, plan, arrivedAt, dispatchedAt, handover } = valid;
  const { sampleType, originId, destinationId, weightKg } = request;
  const leg = recovery?.leg;
  const source = mission.demo || mission.source === 'demo' ? 'demo' : 'user';
  const actualDestinationId = completed.includes(status) ? flightDestination(valid) : null;
  const incidents = events.filter(event => ['Prepared incident', 'Recovery incident', 'Sensor event'].includes(event.title));
  const flown = dispatchedAt ? completedFlightPoints(valid) : [];
  const distanceKm = dispatchedAt
    ? flown.slice(1).reduce((total, point, i) => total + distance(flown[i], point), 0) * MAP_KM_PER_UNIT
    : null;
  const eligible = source === 'user' && status === 'delivered' && handover !== null && actualDestinationId === destinationId && plan.feasible && weightKg <= DRONE.maxPayloadKg &&
    !needsMedicalReview && !needsOperatorReview && !recovery && !incidents.length && !alerts.length &&
    readings.every(reading => !assessSensors(reading, request, DRONE.reservePct).length);
  const correction = mission.operatorCorrection;
  return {
    key: identity(mission), id, createdAt, sampleType, originId, destinationId, actualDestinationId,
    weightKg, containerType: containerType ?? null, distanceKm, plannedDistanceKm: plan.checks.route ? plan.route.distanceKm : null,
    modeledDurationMin: distanceKm === null ? null : routeDurationMin(distanceKm), dispatchedAt, arrivedAt, status,
    configuredLimits: limits(request), telemetry: readings, initialBatteryPct: readings[0]?.batteryPct ?? null,
    finalBatteryPct: readings.at(-1)?.batteryPct ?? null,
    route: { plannedPoints: plan.route.points, completedPoints: flown, approvedPoints: leg?.route.points ?? [], approvedDestinationId: leg?.destinationId ?? null },
    incidents, alerts, recoveryActions: events.filter(event => event.title === 'Recovery approved'),
    needsMedicalReview, needsOperatorReview, receiptRecorded: handover !== null, handover,
    operatorCorrection: positive(correction?.suggestedPayloadKg) && correction.confirmedPayloadKg === weightKg &&
      correction.suggestedPayloadKg !== weightKg ? { suggestedPayloadKg: correction.suggestedPayloadKg, confirmedPayloadKg: weightKg } : null,
    source, eligible,
  };
}

export function extractHistoricalMissions(missions) {
  const unique = new Map();
  for (const mission of Array.isArray(missions) ? missions : []) {
    let row;
    try { row = extract(mission); } catch { continue; }
    if (!row) continue;
    const previous = unique.get(row.key);
    if (!previous || (row.source === 'demo' && previous.source !== 'demo') ||
        (row.source === previous.source && row.receiptRecorded && !previous.receiptRecorded)) unique.set(row.key, row);
  }
  return [...unique.values()];
}

const planDistance = row => row.plannedDistanceKm ?? row.distanceKm;

function candidates(records, source) {
  const unique = new Map();
  for (const row of Array.isArray(records) ? records : []) {
    if (row?.source !== source || row.eligible !== true || !nonempty(row.key) || !nonempty(row.id) || !validTime(row.createdAt) ||
        !profileKey(row) || !positive(planDistance(row)) || !positive(row.weightKg) || row.weightKg > DRONE.maxPayloadKg ||
        !findSite(row.originId, 'clinic') || unique.has(row.key)) continue;
    unique.set(row.key, row);
  }
  return [...unique.values()];
}

function neighborRows(input, rows) {
  if (!profileKey(input) || !findSite(input.originId, 'clinic')) return [];
  const km = input.plannedDistanceKm ?? input.distanceKm ?? input.plan?.route?.distanceKm ?? routeOptions(input).candidates[0]?.distanceKm;
  if (!positive(km)) return [];
  return rows.flatMap(row => {
    if (row.sampleType !== input.sampleType || (row.originId !== input.originId && row.destinationId !== input.destinationId)) return [];
    const plannedKm = planDistance(row);
    const routeDelta = Math.abs(plannedKm - km) / Math.max(plannedKm, km);
    // shortcut: fixed, illustrative similarity weights, revisit when there is enough held-out operator data to calibrate them.
    const containerDelta = nonempty(input.containerType) && row.containerType !== input.containerType ? (nonempty(row.containerType) ? 0.5 : 0.25) : 0;
    const distance = Number(row.originId !== input.originId) + 2 * Number(row.destinationId !== input.destinationId) + routeDelta + containerDelta;
    return [{ id: row.id, key: row.key, distance, weightKg: row.weightKg, source: row.source }];
  }).sort((a, b) => a.distance - b.distance || compare(a.key, b.key));
}

function weightedMedian(neighbors) {
  const values = neighbors.map(({ distance, weightKg }) => ({ weightKg, similarity: 1 / (1 + distance) }))
    .sort((a, b) => a.weightKg - b.weightKg);
  const half = values.reduce((total, { similarity }) => total + similarity, 0) / 2;
  let cumulative = 0;
  for (const [index, { similarity, weightKg }] of values.entries()) {
    cumulative += similarity;
    if (Math.abs(cumulative - half) <= Number.EPSILON) return (weightKg + values[index + 1].weightKg) / 2;
    if (cumulative > half) return weightKg;
  }
}

export function recommendMission(input, records, profiles = {}) {
  const userRows = candidates(records, 'user');
  // The caller must supply synthetic examples separately; prepared mission histories are never training rows.
  const seedMode = Array.isArray(records) && records.length > 0 && records.every(row => row?.source === 'seed');
  const relevant = neighborRows(input, seedMode ? candidates(records, 'seed') : userRows);
  const neighbors = relevant.slice(0, 5);
  const weights = neighbors.map(row => row.weightKg);
  const payloadKg = weights.length >= 2 ? weightedMedian(neighbors) : null;
  const key = profileKey(input);
  const approved = key && profiles && Object.hasOwn(profiles, key) ? profiles[key] : null;
  const validProfile = isLimitsProfile(approved);
  return {
    payloadKg, profile: limits(validProfile ? approved : DEFAULT_REQUEST), profileSource: validProfile ? 'approved' : 'configured',
    relevantCount: relevant.length, neighbors, payloadRange: weights.length ? { min: Math.min(...weights), max: Math.max(...weights) } : null,
    warnings: [
      ...(payloadKg === null ? ['Insufficient comparable history: confirm the payload manually.'] : []),
      ...(seedMode ? ['Synthetic examples illustrate the model; they are not operator history.'] : []),
    ],
    explanation: {
      payload: payloadKg === null ? 'At least two eligible missions with the same specimen and a shared endpoint are needed.' :
        `Weighted median of ${neighbors.length} nearest ${seedMode ? 'synthetic examples' : 'operator missions'}. Matches use the specimen, endpoints, planned distance and container when known. Confirm the actual payload before evaluation.`,
      profile: validProfile ? 'Operator-approved profile for this specimen and laboratory.' :
        'Configured illustrative limits, not learned from telemetry. Confirm the limits before evaluation.',
    },
  };
}

export function evaluatePayloadModel(records) {
  const rows = candidates(records, 'user')
    .filter(row => validTime(row.handover?.at) && Date.parse(row.handover.at) >= Date.parse(row.createdAt))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || compare(a.key, b.key));
  let count = 0, totalError = 0, baselineError = 0;
  for (const [index, target] of rows.entries()) {
    const cutoff = Date.parse(target.createdAt);
    const prior = rows.slice(0, index).filter(row => row.sampleType === target.sampleType && Date.parse(row.handover.at) < cutoff);
    const neighbors = neighborRows(target, prior).slice(0, 5);
    if (neighbors.length < 2) continue;
    const weights = prior.map(row => row.weightKg).sort((a, b) => a - b);
    const median = (weights[Math.floor((weights.length - 1) / 2)] + weights[Math.floor(weights.length / 2)]) / 2;
    totalError += Math.abs(weightedMedian(neighbors) - target.weightKg);
    baselineError += Math.abs(median - target.weightKg);
    count++;
  }
  return count >= 2 ? { count, mae: totalError / count, baselineMae: baselineError / count } : { count: 0, mae: null, baselineMae: null };
}
