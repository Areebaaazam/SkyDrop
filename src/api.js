import { DEFAULT_REQUEST, DRONE, MAP_KM_PER_UNIT, MISSION_EXPERIMENT, SITES, distance, findSite, makePlan, point, validateRequest } from './constraints.js';
import { DEMO_SCENARIOS } from './demo-scenarios.js';
import { validateExperimentSettings } from './experiment-config.js';
import { DEMO_MS, DEMO_SECONDS, completedFlightPoints, flightDestination, flightMs, flightRoute, flightStart, flightTime, modeledBattery, positionAt, splitRoute } from './flight.js';
import { validateMissionStore } from './mission-record.js';
import { eligibleAlternateIds, evaluateRecoveryCandidates, evaluateStaticRemainder, generateRecoveryCandidates } from './recovery-planner.js';
import { assessConstraints, resolveRecommendations, specialists } from './recovery.js';
import { assessSensors, validSensor } from './sensors.js';

export { DEFAULT_REQUEST, DRONE, MAP_KM_PER_UNIT, SITES, ZONES } from './constraints.js';
export { DEMO_SECONDS } from './flight.js';

const STORAGE_KEY = 'skydrop.missions.v1';
const SAMPLE_MS = 3000;
const RECOVERY_INCIDENTS = ['moderate_drain', 'destination_unavailable', 'alternate_unavailable'];
const INJECTIONS = ['temperature', 'temperature_low', 'vibration', 'battery', 'invalid_telemetry', ...RECOVERY_INCIDENTS];
const DRAIN_PCT = 14.1;

const iso = (ms) => new Date(ms).toISOString();
const name = id => SITES.find(site => site.id === id)?.name ?? id;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const missionConstraints = mission => mission[MISSION_EXPERIMENT]?.constraints ?? DRONE;

function reading(mission, at, progress, kind, drainPct = DRAIN_PCT) {
  const { minTempC, maxTempC, maxVibrationG } = mission.request;
  const phase = Math.sin(progress * 8 * Math.PI);
  let batteryPct = Math.min(modeledBattery(mission, progress), mission.readings.at(-1)?.batteryPct ?? 100);
  if (kind === 'moderate_drain') batteryPct = Math.max(0, batteryPct - drainPct);
  if (kind === 'battery') batteryPct = Math.min(batteryPct, Math.max(0, missionConstraints(mission).reservePct - 10));
  return {
    at: iso(at),
    temperatureC: kind === 'invalid_telemetry' ? null : kind === 'temperature' ? maxTempC + 2 : kind === 'temperature_low' ? minTempC - 2 : minTempC + (maxTempC - minTempC) * (0.5 + 0.1 * phase),
    vibrationG: kind === 'vibration' ? maxVibrationG + 0.4 : maxVibrationG * (0.3 + 0.1 * phase),
    batteryPct,
  };
}

function log(mission, at, title, detail) {
  mission.events.push({ at: iso(at), title, detail });
}

function runAssessment(mission, missions, at, trigger, progress = mission.progress) {
  const previous = mission.intelligence?.decision;
  const constraints = missionConstraints(mission);
  const revised = trigger === 'incident' && !!mission.recovery?.leg;
  const route = flightRoute(mission);
  const snapshot = {
    missionId: mission.id, snapshotRevision: (previous?.snapshotRevision ?? 0) + 1, timestamp: iso(at), trigger,
    status: mission.status, position: trigger === 'incident' ? positionAt(route, progress) : mission.position,
    progress, request: mission.request, route: revised ? { ...route, directBlocked: false } : route,
    ...(revised ? { activeDestinationId: flightDestination(mission) } : {}),
    latestTelemetry: mission.readings.at(-1) ?? null,
    constraints, energy: mission.plan.energy, droneAvailable: !missions.some(m => m.status === 'in_transit'),
    needsMedicalReview: mission.needsMedicalReview, needsOperatorReview: mission.needsOperatorReview,
  };
  const launchPaid = revised || mission.launchOverheadPaid === true;
  const recommendations = specialists.map(agent => agent(snapshot, launchPaid, constraints));
  const decision = resolveRecommendations(snapshot, recommendations, launchPaid, constraints);
  mission.intelligence = { assessedAt: snapshot.timestamp, trigger, recommendations, decision };
  mission.needsMedicalReview ||= decision.medicalReviewRequired;
  mission.needsOperatorReview ||= decision.operatorReviewRequired;
  if (revised || !previous || ['action', 'severity', 'medicalReviewRequired', 'operatorReviewRequired'].some(key => previous[key] !== decision[key]) ||
      previous.reasons.join('|') !== decision.reasons.join('|')) {
    mission.events.push({ at: snapshot.timestamp, title: 'Mission intelligence', detail: decision.explanation, decision });
  }
  return snapshot;
}

function makeProposal(mission) {
  const recovery = mission.recovery;
  const experiment = mission[MISSION_EXPERIMENT];
  const snapshot = {
    missionId: mission.id, snapshotRevision: recovery.revision, timestamp: mission.readings.at(-1).at,
    status: mission.status, position: mission.position, request: mission.request, latestTelemetry: mission.readings.at(-1),
    unavailableDestinationIds: recovery.unavailableDestinationIds,
    needsMedicalReview: mission.needsMedicalReview, needsOperatorReview: mission.needsOperatorReview,
  };
  if (experiment) {
    const flown = completedFlightPoints(mission);
    const elapsedKm = flown.slice(1).reduce((sum, next, i) => sum + distance(flown[i], next), 0) * MAP_KM_PER_UNIT;
    Object.assign(snapshot, { experiment, elapsedKm, constraints: missionConstraints(mission) });
  }
  if (recovery.policy === 'static') {
    return evaluateStaticRemainder(snapshot, splitRoute(flightRoute(mission), mission.progress, mission.position).remaining);
  }
  return evaluateRecoveryCandidates(snapshot, generateRecoveryCandidates(snapshot));
}

function openRecovery(mission, at, incident, policy = mission.recovery?.policy) {
  const before = mission.recovery;
  const unavailable = new Set([...(before?.unavailableDestinationIds ?? []), ...(mission[MISSION_EXPERIMENT]?.unavailableDestinationIds ?? [])]);
  if (incident === 'destination_unavailable') {
    const destination = flightDestination(mission);
    if (findSite(destination, 'lab')) unavailable.add(destination);
  }
  if (incident === 'alternate_unavailable') for (const id of eligibleAlternateIds(mission.request.destinationId)) unavailable.add(id);
  mission.recovery = {
    revision: (before?.revision ?? 0) + 1, incident, unavailableDestinationIds: [...unavailable],
    ...(policy === 'static' ? { policy } : {}),
    pausedAt: mission.status === 'in_transit' ? iso(at) : null, proposal: null, leg: before?.leg ?? null,
    originalRemainingPoints: before?.originalRemainingPoints ?? splitRoute(mission.plan.route, mission.progress, mission.position).remaining,
  };
  mission.needsOperatorReview = true;
  mission.recovery.proposal = makeProposal(mission);
}

function recordReading(mission, sample, missions, policy) {
  const reservePct = missionConstraints(mission).reservePct;
  const previous = new Set(mission.readings.length ? assessSensors(mission.readings.at(-1), mission.request, reservePct).map(a => a.code) : []);
  const started = assessSensors(sample, mission.request, reservePct).filter(a => !previous.has(a.code));
  for (const key of ['batteryPct', 'temperatureC', 'vibrationG']) if (!validSensor(key, sample[key])) sample[key] = null;
  mission.readings.push(sample);
  if (!started.length) return;
  const at = Date.parse(sample.at), progress = (at - flightStart(mission)) / flightMs(mission);
  for (const { code, kind, message, medical, operator } of started) {
    mission.alerts.push({ at: sample.at, code, kind, message });
    mission.needsMedicalReview ||= medical;
    mission.needsOperatorReview ||= operator;
    log(mission, at, 'Sensor event', message);
  }
  runAssessment(mission, missions, at, 'incident', progress);
  if (started.some(a => a.code === 'BATTERY_LOW')) {
    mission.status = 'aborted';
    mission.progress = progress;
    mission.position = positionAt(flightRoute(mission), progress);
    log(mission, at, 'Aborted', 'Simulation stopped below reserve. No physical landing is represented.');
    openRecovery(mission, at, 'battery', policy);
  }
}

function requirePreparedIncident(mission) {
  if (mission.demo && !mission.demo.firedAt) throw new Error('Wait for the prepared incident before adding a manual incident.');
}

function injectIncident(mission, at, missions, kind, drainPct, recoveryPolicy) {
  const recoveryIncident = RECOVERY_INCIDENTS.includes(kind);
  if (mission.recovery?.pausedAt && !recoveryIncident && kind !== 'battery') throw new Error('Approve a plan to resume the simulation before injecting sample telemetry.');
  if (mission.recovery?.pausedAt) at = Date.parse(mission.recovery.pausedAt);
  if (recoveryIncident && !mission.launchOverheadPaid) mission.launchOverheadPaid = true;
  recordReading(mission, reading(mission, at, mission.progress, kind, drainPct), missions, recoveryPolicy);
  if (recoveryIncident && mission.status === 'in_transit') {
    log(mission, at, 'Recovery incident', kind === 'moderate_drain' ? `Simulated battery decreased by up to ${drainPct} percentage points.` :
      `${kind === 'destination_unavailable' ? name(flightDestination(mission)) : 'The alternate lab'} is unavailable for this mission.`);
    openRecovery(mission, at, kind, recoveryPolicy);
  }
}

function refresh(missions, at, recoveryPolicy) {
  let changed = false;
  for (const mission of missions) {
    if (mission.status !== 'in_transit' || mission.recovery?.pausedAt) continue;
    const start = flightStart(mission), duration = flightMs(mission);
    const last = Date.parse(mission.readings.at(-1).at);
    const prepared = mission.demo && !mission.demo.firedAt ? DEMO_SCENARIOS[mission.demo.id] : null;
    const dueAt = prepared ? start + prepared.delayMs : Infinity;
    const elapsed = Math.min(duration, Math.max(Math.min(at, dueAt) - start, last - start, Math.round(mission.progress * duration)));
    if (mission.progress !== elapsed / duration) {
      mission.progress = elapsed / duration;
      mission.position = positionAt(flightRoute(mission), mission.progress);
      changed = true;
    }

    // Replay scheduled readings when the browser was closed or polled late.
    for (let offset = (Math.floor((last - start) / SAMPLE_MS) + 1) * SAMPLE_MS; offset <= elapsed; offset += SAMPLE_MS) {
      recordReading(mission, reading(mission, start + offset, offset / duration), missions);
      changed = true;
      if (mission.status === 'aborted') break;
    }
    if (mission.status === 'aborted') continue;
    if (prepared && at >= dueAt) {
      mission.demo.firedAt = iso(dueAt);
      log(mission, dueAt, 'Prepared incident', `${prepared.title} demo reached its scheduled incident.`);
      injectIncident(mission, dueAt, missions, prepared.kind, prepared.drainPct, recoveryPolicy);
      // Catch up after a delayed poll, unless the real incident handler paused or stopped the flight.
      if (at > dueAt && mission.status === 'in_transit' && !mission.recovery?.pausedAt) refresh(missions, at, recoveryPolicy);
      changed = true;
      continue;
    }
    if (elapsed === duration) {
      if (Date.parse(mission.readings.at(-1).at) < start + duration) recordReading(mission, reading(mission, start + duration, 1), missions);
      if (mission.status === 'aborted') continue;
      const destination = flightDestination(mission);
      mission.status = destination === mission.request.originId ? 'returned' : 'arrived';
      mission.arrivedAt = iso(start + duration);
      log(mission, start + duration, mission.status === 'returned' ? 'Returned' : 'Arrived',
        mission.status === 'returned' ? `Simulation returned to ${name(destination)}. No laboratory handover.` : `Simulation reached ${name(destination)}. Receipt is pending.`);
      changed = true;
    }
  }
  return changed;
}

export function createApi(storage, now = Date.now, { recoveryPolicy = 'adaptive', experiment: settings } = {}) {
  if (!['static', 'adaptive'].includes(recoveryPolicy)) throw new Error('Unknown recovery policy.');
  const experiment = settings === undefined ? null : validateExperimentSettings(settings);
  if (experiment) {
    const { initialBatteryPct, reservePct } = experiment;
    experiment.constraints = Object.freeze({ ...DRONE, initialBatteryPct, reservePct });
    Object.freeze(experiment.unavailableDestinationIds);
    Object.freeze(experiment);
  }
  let experimentalRecords = null;
  const attachExperiment = mission => {
    if (experiment) Object.defineProperty(mission, MISSION_EXPERIMENT, { value: experiment });
    return mission;
  };

  function load() {
    try {
      const value = experiment ? experimentalRecords : storage.getItem(STORAGE_KEY);
      const missions = value == null ? [] : JSON.parse(value);
      if (experiment) missions.forEach(attachExperiment);
      return validateMissionStore(missions);
    } catch {
      throw new Error('Could not read saved SkyDrop missions. Existing records were not changed.');
    }
  }

  function save(missions) {
    try {
      validateMissionStore(missions);
      const records = JSON.stringify(missions);
      if (experiment) experimentalRecords = records;
      else storage.setItem(STORAGE_KEY, records);
    } catch {
      throw new Error('Could not save SkyDrop missions to this browser.');
    }
  }

  function time() {
    const at = now();
    if (!Number.isFinite(at) || !Number.isFinite(new Date(at).getTime())) throw new Error('The simulation clock is unavailable.');
    return Math.trunc(at);
  }

  function change(action) {
    const missions = load();
    const at = time();
    refresh(missions, at, recoveryPolicy);
    const result = action(missions, at);
    save(missions);
    return result;
  }

  function update(id, action) {
    return change((missions, at) => {
      const mission = missions.find((entry) => entry.id === id);
      if (!mission) throw new Error('Mission not found.');
      const lastEvent = Date.parse(mission.events.at(-1).at);
      const lastReading = Date.parse(mission.readings.at(-1)?.at ?? mission.createdAt);
      const shownAt = mission.dispatchedAt ? flightTime(mission) : lastReading;
      const lastAssessment = mission.intelligence ? Date.parse(mission.intelligence.assessedAt) : lastEvent;
      action(mission, Math.max(at, lastEvent, lastReading, shownAt, lastAssessment), missions);
      return mission;
    });
  }

  function register(input, demoId) {
    const request = validateRequest(input);
    return change((missions, at) => {
      const mission = {
        id: `SD-${1001 + missions.length}`, request, status: 'pending', plan: null,
        createdAt: iso(at), dispatchedAt: null, arrivedAt: null, handover: null,
        progress: 0, position: point(findSite(request.originId, 'clinic')),
        readings: [], alerts: [], events: [], needsMedicalReview: false, needsOperatorReview: false, intelligence: null,
        ...(demoId ? { demo: { id: demoId, firedAt: null } } : {}),
      };
      log(mission, at, 'Registered', demoId ? `${DEMO_SCENARIOS[demoId].title} demo registered; checks are pending.` : 'Fictional request registered; checks are pending.');
      attachExperiment(mission);
      missions.unshift(mission);
      return mission;
    });
  }

  return {
    list() {
      const missions = load();
      if (refresh(missions, time(), recoveryPolicy)) save(missions);
      return missions;
    },
    plan(input) {
      return makePlan(validateRequest(input), experiment?.constraints);
    },
    register: input => register(input),
    registerDemo(demoId) {
      if (typeof demoId !== 'string' || !Object.hasOwn(DEMO_SCENARIOS, demoId)) throw new Error('Choose a prepared demonstration.');
      return register(DEFAULT_REQUEST, demoId);
    },
    evaluate(id) {
      return update(id, (mission, at, missions) => {
        if (mission.status !== 'pending') throw new Error('Only pending missions can be evaluated.');
        mission.plan = makePlan(mission.request, missionConstraints(mission));
        runAssessment(mission, missions, at, 'evaluation');
        mission.status = mission.plan.feasible ? 'approved' : 'blocked';
        const failed = Object.keys(mission.plan.checks).filter((check) => !mission.plan.checks[check]);
        log(mission, at, mission.plan.feasible ? 'Approved' : 'Blocked',
          mission.plan.feasible ? 'Route, payload and battery checks passed.' : `Checks failed: ${failed.join(', ')}.`);
      });
    },
    dispatch(id) {
      const mission = update(id, (mission, at, missions) => {
        if (mission.status !== 'approved') throw new Error('Only approved missions can be dispatched.');
        for (const previous of missions) {
          const releasedAt = previous.arrivedAt ?? (previous.status === 'aborted' ? previous.events.at(-1).at : null);
          if (releasedAt) at = Math.max(at, Date.parse(releasedAt));
        }
        const snapshot = runAssessment(mission, missions, at, 'dispatch');
        if (mission.intelligence.decision.action !== 'READY_FOR_DISPATCH') return;
        const { route, energy } = assessConstraints(snapshot, false, missionConstraints(mission));
        mission.plan = {
          route: { points: snapshot.route.points, distanceKm: route.distanceKm, durationMin: route.distanceKm * 60 / 48, directBlocked: route.directBlocked },
          energy: { flightWh: energy.flightWh, reserveWh: energy.reserveWh, availableWh: energy.availableWh,
            landingPct: Math.max(experiment?.reservePct ?? 0, (energy.availableWh - energy.flightWh) / DRONE.capacityWh * 100) },
          checks: { route: true, battery: true, payload: true }, feasible: true,
        };
        mission.status = 'in_transit';
        mission.progress = 0;
        mission.position = [...mission.plan.route.points[0]];
        mission.dispatchedAt = iso(at);
        mission.launchOverheadPaid = true;
        log(mission, at, 'Dispatched', `${DRONE.id} started the ${DEMO_SECONDS}-second simulation.`);
        recordReading(mission, reading(mission, at, 0), missions);
      });
      if (mission.status !== 'in_transit') {
        const { reasons, explanation } = mission.intelligence.decision;
        throw new Error(reasons.includes('DRONE_UNAVAILABLE') ? 'The simulated drone is already in use.' : explanation);
      }
      return mission;
    },
    inject(id, kind, drainPct = DRAIN_PCT) {
      if (!INJECTIONS.includes(kind)) throw new Error('Select a simulated sensor event.');
      if (kind === 'moderate_drain' && (!Number.isFinite(drainPct) || drainPct <= 0 || drainPct > 100)) throw new Error('Drain must be in (0, 100] percentage points.');
      return update(id, (mission, at, missions) => {
        if (mission.status !== 'in_transit') throw new Error('Sensor events can only be injected during a simulated flight.');
        requirePreparedIncident(mission);
        if (kind === 'destination_unavailable' && !findSite(flightDestination(mission), 'lab')) throw new Error('There is no laboratory on the active leg.');
        injectIncident(mission, at, missions, kind, drainPct, recoveryPolicy);
      });
    },
    reviewRecovery(id) {
      return update(id, (mission, at, missions) => {
        if (mission.status !== 'in_transit') throw new Error('Recovery review requires an active simulated flight.');
        requirePreparedIncident(mission);
        if (mission.recovery?.pausedAt) return;
        at = flightTime(mission);
        if (mission.readings.at(-1).at !== iso(at)) recordReading(mission, reading(mission, at, mission.progress), missions, recoveryPolicy);
        if (mission.status !== 'in_transit') return;
        log(mission, at, 'Recovery incident', 'The operator requested a review of the remaining simulated flight.');
        openRecovery(mission, at, 'review', recoveryPolicy);
      });
    },
    proposeRecovery(id) {
      const mission = load().find(m => m.id === id);
      if (!mission?.recovery?.proposal || (!mission.recovery.pausedAt && mission.recovery.incident !== 'battery')) throw new Error('No recovery incident is awaiting review.');
      const proposal = makeProposal(mission);
      if (!same(proposal, mission.recovery.proposal)) throw new Error('Saved recovery proposal was modified.');
      return proposal;
    },
    applyRecovery(id, candidateId, snapshotRevision) {
      return update(id, (mission, at, missions) => {
        const recovery = mission.recovery;
        if (mission.status !== 'in_transit' || !recovery?.pausedAt) throw new Error('No paused recovery is awaiting approval.');
        if (snapshotRevision !== recovery.revision) throw new Error('Stale recovery proposal. Review the latest alternatives.');
        const proposal = makeProposal(mission);
        if (!same(recovery.proposal, proposal)) throw new Error('Saved recovery proposal was modified.');
        const candidate = proposal.candidates.find(c => c.id === candidateId);
        if (!candidate?.feasible) throw new Error('This recovery candidate is not feasible.');
        recovery.pausedAt = null;
        const incident = { moderate_drain: 'moderate battery drain', destination_unavailable: 'original lab unavailable', alternate_unavailable: 'alternate lab unavailable', review: 'operator review' }[recovery.incident];
        log(mission, at, 'Recovery approved', `Operator approved ${candidate.destinationId ? name(candidate.destinationId) : 'stopping the simulation'} (revision ${snapshotRevision}). Original destination: ${name(mission.request.destinationId)}. Incident: ${incident ?? 'battery depletion'}.`);
        if (candidate.action === 'ABORT_SIMULATION') {
          mission.status = 'aborted';
          log(mission, at, 'Aborted', 'The operator stopped the simulation. No physical landing is represented.');
          return;
        }
        recovery.leg = {
          startedAt: iso(at), durationMs: Math.max(1, Math.round(DEMO_MS * candidate.distanceKm / mission.plan.route.distanceKm)),
          route: { points: candidate.points, distanceKm: candidate.distanceKm, durationMin: candidate.durationMin },
          startBatteryPct: mission.readings.at(-1).batteryPct, landingBatteryPct: candidate.landingPct,
          destinationId: candidate.destinationId, completedPoints: completedFlightPoints(mission),
        };
        mission.progress = 0;
        recordReading(mission, reading(mission, at, 0), missions);
      });
    },
    handover(id, recipient) {
      const label = typeof recipient === 'string' ? recipient.trim() : '';
      if (!label || [...label].length > 60) throw new Error('Enter a fictional operator label of 1–60 characters.');
      return update(id, (mission, at) => {
        if (mission.status !== 'arrived') throw new Error('Receipt can only be recorded after the mission arrives, and only once.');
        const destinationId = flightDestination(mission);
        if (!findSite(destinationId, 'lab') || mission.recovery?.unavailableDestinationIds.includes(destinationId)) throw new Error('Handover requires an eligible reached laboratory.');
        mission.handover = { recipient: label, at: iso(at), ...(mission.recovery?.leg ? { destinationId } : {}) };
        mission.status = 'delivered';
        log(mission, at, 'Receipt recorded', `Received by ${label} at ${name(destinationId)}. Receipt does not confirm sample acceptance.`);
      });
    },
  };
}
