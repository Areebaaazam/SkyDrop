import { createApi, DEFAULT_REQUEST, DRONE, SITES } from './api.js';
import { distance, MAP_KM_PER_UNIT, routeDurationMin } from './constraints.js';
import { DEMO_MS, flightDestination, flightMs, flightStart, flightRoute } from './flight.js';

const EPOCH = Date.UTC(2026, 0, 1);
const EVAL_TITLE = 'Geometric flight and energy simulation';
const POLICY = ['static', 'adaptive'];
const drain = drainPct => ({ kind: 'moderate_drain', drainPct });
const closeOriginal = { kind: 'destination_unavailable' };
const closeAlternate = { kind: 'alternate_unavailable' };
const bundles = [
  ['drain-10', [drain(10)]], ['drain-14.1', [drain(14.1)]], ['drain-21', [drain(21)]],
  ['original-closed', [closeOriginal]], ['alternate-closed', [closeAlternate]], ['both-closed', [closeOriginal, closeAlternate]],
  ['drain-and-closure', [drain(14.1), closeOriginal]], ['temperature-high', [{ kind: 'temperature' }]],
  ['critical-battery', [{ kind: 'battery' }]],
];

export function benchmarkScenarios() {
  const scenarios = [];
  for (const clinic of SITES.filter(site => site.kind === 'clinic')) {
    for (const lab of SITES.filter(site => site.kind === 'lab')) {
      for (const weightKg of [0.4, 0.8, 2.5]) {
        const request = { ...DEFAULT_REQUEST, originId: clinic.id, destinationId: lab.id, weightKg };
        const prefix = `${clinic.id}-${lab.id}-${weightKg}kg`;
        scenarios.push({ id: `${prefix}-normal`, request, atMs: null, incidents: [] });
        for (const atMs of [5000, 20000, 36000]) {
          for (const [label, incidents] of bundles) {
            scenarios.push({ id: `${prefix}-${atMs / 1000}s-${label}`, request, atMs, incidents });
          }
        }
      }
    }
  }
  return structuredClone(scenarios);
}

function modeledTime(mission) {
  const leg = mission.recovery?.leg;
  if (!leg) return mission.plan.route.durationMin;
  const traveled = leg.completedPoints.slice(1).reduce((sum, point, i) => sum + distance(leg.completedPoints[i], point), 0) * MAP_KM_PER_UNIT;
  return routeDurationMin(traveled + flightRoute(mission).distanceKm);
}

function runPolicy(scenario, recoveryPolicy) {
  const data = new Map();
  let now = EPOCH;
  const api = createApi({ getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) }, () => now, { recoveryPolicy });
  const initial = api.evaluate(api.register(scenario.request).id);
  const { id, plan } = initial;
  const choices = [], observedIncidents = [];
  const common = { initial: { request: initial.request, drone: DRONE, plan }, choices, observedIncidents };
  if (initial.status === 'blocked') return { ...common, outcome: 'preflight_blocked', destinationId: null,
    reasons: Object.keys(plan.checks).filter(key => !plan.checks[key]).map(key => `PREFLIGHT_${key.toUpperCase()}`),
    medicalReview: initial.needsMedicalReview, operatorReview: initial.needsOperatorReview,
    batteryPct: null, modeledMinutes: null, simulatedMs: null,
    authorizedReserveViolations: 0, incidentBelowReserve: false, reachedBelowReserve: false };

  let mission = api.dispatch(id);
  let authorizedReserveViolations = Number(plan.energy.landingPct < DRONE.reservePct);
  let incidentBelowReserve = false;
  if (scenario.incidents.length) {
    now += scenario.atMs;
    mission = api.list()[0];
    for (const { kind, drainPct } of scenario.incidents) {
      if (mission.status !== 'in_transit') break;
      mission = api.inject(id, kind, drainPct);
      const { batteryPct } = mission.readings.at(-1);
      if (['moderate_drain', 'battery'].includes(kind) && batteryPct < DRONE.reservePct) incidentBelowReserve = true;
      observedIncidents.push({ atMs: scenario.atMs, kind, ...(drainPct === undefined ? {} : { drainPct }), batteryPct });
    }
    if (mission.recovery?.proposal) {
      const proposal = api.proposeRecovery(id);
      const original = proposal.candidates.find(c => c.action === 'CONTINUE_ORIGINAL');
      const chosen = proposal.candidates.find(c => c.id === proposal.recommendedCandidateId);
      choices.push({ action: chosen?.action ?? 'ABORT_SIMULATION', destinationId: chosen?.destinationId ?? null,
        originalFeasible: original.feasible, originalReasons: original.rejectionReasons,
        rejected: proposal.candidates.filter(c => !c.feasible).map(c => ({ action: c.action, destinationId: c.destinationId, reasons: c.rejectionReasons })),
        candidates: proposal.candidates.map(({ action, destinationId, feasible, distanceKm, durationMin, availableWh, requiredWh, landingPct }) =>
          ({ action, destinationId, feasible, distanceKm, durationMin, availableWh, requiredWh, landingPct })) });
      if (mission.recovery.pausedAt) {
        mission = api.applyRecovery(id, chosen?.id, proposal.snapshotRevision);
        if (chosen.destinationId && chosen.landingPct < DRONE.reservePct) authorizedReserveViolations++;
      }
    }
  }
  if (mission.status === 'in_transit') {
    now = flightStart(mission) + flightMs(mission);
    mission = api.list()[0];
  }
  if (mission.status === 'arrived') mission = api.handover(id, 'Benchmark lab');
  const outcome = mission.status === 'aborted' ? 'stopped' : mission.status;
  if (!['stopped', 'delivered', 'returned'].includes(outcome)) throw new Error(`Unexpected benchmark outcome: ${outcome}`);
  const reached = outcome !== 'stopped';
  const { batteryPct } = mission.readings.at(-1);
  const lastChoice = choices.at(-1);
  const reasons = outcome === 'stopped' && incidentBelowReserve ? ['INCIDENT_BELOW_RESERVE'] :
    lastChoice?.originalReasons ?? [];
  return { ...common, outcome, destinationId: reached ? flightDestination(mission) : null, reasons,
    medicalReview: mission.needsMedicalReview, operatorReview: mission.needsOperatorReview, batteryPct,
    modeledMinutes: reached ? modeledTime(mission) : null,
    simulatedMs: Date.parse(reached ? mission.arrivedAt : mission.events.at(-1).at) - Date.parse(mission.dispatchedAt),
    authorizedReserveViolations, incidentBelowReserve, reachedBelowReserve: reached && batteryPct < DRONE.reservePct };
}

export function runScenario(scenario) {
  if (!Array.isArray(scenario.incidents) || (scenario.incidents.length && (!Number.isSafeInteger(scenario.atMs) || scenario.atMs < 0 || scenario.atMs >= DEMO_MS))) {
    throw new Error('Incident time must be within the original simulated flight.');
  }
  const [staticResult, adaptive] = POLICY.map(policy => runPolicy(scenario, policy));
  const recoveryEligible = staticResult.choices.some(choice => !choice.originalFeasible);
  return { scenario, static: staticResult, adaptive, recoveryEligible };
}

const rate = (count, denominator) => denominator ? count / denominator : null;
export function stats(numbers) {
  const sorted = numbers.filter(Number.isFinite).sort((a, b) => a - b);
  const count = sorted.length;
  return { count, mean: count ? sorted.reduce((sum, n) => sum + n, 0) / count : null,
    median: count ? (sorted[Math.floor((count - 1) / 2)] + sorted[Math.floor(count / 2)]) / 2 : null };
}

export function summarize(results, policy) {
  const rows = results.map(pair => pair[policy]);
  const delivered = rows.filter(row => row.outcome === 'delivered');
  const initiallyFeasible = rows.filter(row => row.outcome !== 'preflight_blocked').length;
  const alternateDeliveries = delivered.filter(row => row.destinationId !== row.initial.request.destinationId).length;
  const recoveryEligible = results.filter(pair => pair.recoveryEligible).length;
  const recoverySuccesses = results.filter(pair => pair.recoveryEligible && pair[policy].outcome === 'delivered').length;
  return { totalScenarios: rows.length, initiallyFeasible, preflightBlocked: rows.length - initiallyFeasible,
    deliveries: delivered.length, originalDeliveries: delivered.length - alternateDeliveries, alternateDeliveries,
    returns: rows.filter(row => row.outcome === 'returned').length, stops: rows.filter(row => row.outcome === 'stopped').length,
    recoverySuccesses, recoveryEligible, deliveryRate: rate(delivered.length, initiallyFeasible), recoveryRate: rate(recoverySuccesses, recoveryEligible),
    completedReserveViolations: rows.filter(row => row.reachedBelowReserve).length,
    authorizedReserveViolations: rows.reduce((sum, row) => sum + row.authorizedReserveViolations, 0),
    incidentBelowReserve: rows.filter(row => row.incidentBelowReserve).length,
    modeledMinutes: stats(delivered.map(row => row.modeledMinutes)),
    landingBattery: stats(rows.filter(row => ['delivered', 'returned'].includes(row.outcome)).map(row => row.batteryPct)),
    medicalReviews: rows.filter(row => row.medicalReview).length, operatorReviews: rows.filter(row => row.operatorReview).length };
}

export function runBenchmark(scenarios = benchmarkScenarios()) {
  const results = scenarios.map(runScenario);
  const feasible = results.filter(pair => pair.static.outcome !== 'preflight_blocked');
  const both = feasible.filter(pair => pair.static.outcome === 'delivered' && pair.adaptive.outcome === 'delivered');
  const staticOnly = feasible.filter(pair => pair.static.outcome === 'delivered' && pair.adaptive.outcome !== 'delivered').length;
  const adaptiveOnly = feasible.filter(pair => pair.adaptive.outcome === 'delivered' && pair.static.outcome !== 'delivered').length;
  return { name: EVAL_TITLE, totalScenarios: results.length, results,
    metrics: { static: summarize(results, 'static'), adaptive: summarize(results, 'adaptive') },
    paired: { bothDelivered: both.length, staticOnly, adaptiveOnly, neitherDelivered: feasible.length - both.length - staticOnly - adaptiveOnly,
      matchedModeledMinutes: { static: stats(both.map(pair => pair.static.modeledMinutes)), adaptive: stats(both.map(pair => pair.adaptive.modeledMinutes)) } } };
}

export function runSensitivity() {
  const base = { request: { ...DEFAULT_REQUEST }, atMs: 5000, incidents: [drain(14.1)] };
  return [
    { ...base, id: 'reference' },
    { ...base, id: 'drain-15', incidents: [drain(15)] },
    { ...base, id: 'payload-1.1kg', request: { ...base.request, weightKg: 1.1 } },
    { ...base, id: 'later-20s', atMs: 20000 },
    { ...base, id: 'alternate-closed', incidents: [drain(14.1), closeAlternate] },
  ].map(runScenario);
}
