import { createApi, DRONE } from './api.js'
import { benchmarkScenarios } from './benchmark.js'
import { distance, MAP_KM_PER_UNIT, routeDurationMin } from './constraints.js'
import { flightDestination, flightMs, flightStart } from './flight.js'

const SCENARIO_ID = 'cedar-meridian-0.8kg-5s-drain-14.1'
const EPOCH = Date.UTC(2026, 0, 1)
const SAMPLE_MS = 3000

function modeledTime(mission) {
  if (!mission.arrivedAt) return null
  const leg = mission.recovery?.leg
  if (!leg) return mission.plan.route.durationMin
  const traveledKm = leg.completedPoints.slice(1).reduce((sum, point, i) => sum + distance(leg.completedPoints[i], point), 0) * MAP_KM_PER_UNIT
  return routeDurationMin(traveledKm + leg.route.distanceKm)
}

function outcome(mission) {
  return {
    outcome: mission.status === 'aborted' ? 'stopped' : mission.status,
    destinationId: mission.arrivedAt ? flightDestination(mission) : null,
    batteryPct: mission.readings.at(-1).batteryPct,
    modeledMinutes: modeledTime(mission),
    simulatedMs: Date.parse(mission.arrivedAt ?? mission.events.at(-1).at) - Date.parse(mission.dispatchedAt),
  }
}

export function buildComparison() {
  const scenario = benchmarkScenarios().find(scenario => scenario.id === SCENARIO_ID)
  let now = EPOCH
  const lanes = ['static', 'adaptive'].map(policy => {
    const storage = new Map()
    const api = createApi({ getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }, () => now, { recoveryPolicy: policy })
    return { policy, api, mission: api.evaluate(api.register(scenario.request).id) }
  })
  const frames = []
  function capture(phase) {
    frames.push({ phase, atMs: now - EPOCH, lanes: Object.fromEntries(lanes.map(({ policy, mission, proposal, chosen }) => [policy, { mission, proposal, chosen }])) })
  }

  capture('plan')
  for (const lane of lanes) lane.mission = lane.api.dispatch(lane.mission.id)
  capture('dispatch')

  now = EPOCH + scenario.atMs
  for (const lane of lanes) {
    lane.beforeIncident = lane.api.list()[0]
    for (const { kind, drainPct } of scenario.incidents) lane.mission = lane.api.inject(lane.mission.id, kind, drainPct)
  }
  capture('incident')

  for (const lane of lanes) {
    lane.proposal = lane.api.proposeRecovery(lane.mission.id)
    lane.chosen = lane.proposal.candidates.find(c => c.id === lane.proposal.recommendedCandidateId)
  }
  capture('proposal')

  for (const lane of lanes) {
    if (lane.mission.recovery.pausedAt) lane.mission = lane.api.applyRecovery(lane.mission.id, lane.chosen.id, lane.proposal.snapshotRevision)
  }
  capture('approval')

  const [staticLane, adaptiveLane] = lanes
  const arrivalTimes = lanes.filter(lane => lane.mission.status === 'in_transit').map(({ mission }) => flightStart(mission) + flightMs(mission))
  const end = Math.max(now, ...arrivalTimes)
  const times = new Set(arrivalTimes)
  for (let sample = now + SAMPLE_MS; sample < end; sample += SAMPLE_MS) times.add(sample)
  for (const time of [...times].sort((a, b) => a - b)) {
    now = time
    for (const lane of lanes) if (lane.mission.status === 'in_transit') lane.mission = lane.api.list()[0]
    capture(arrivalTimes.includes(now) ? 'arrival' : 'transit')
  }
  for (const lane of lanes) if (lane.mission.status === 'arrived') lane.mission = lane.api.handover(lane.mission.id, 'Benchmark lab')
  capture('receipt')

  return {
    scenario, frames,
    reservePct: DRONE.reservePct,
    beforeIncident: Object.fromEntries(lanes.map(({ policy, beforeIncident }) => [policy, beforeIncident])),
    results: { static: outcome(staticLane.mission), adaptive: outcome(adaptiveLane.mission) },
    recordedMission: adaptiveLane.mission,
  }
}
