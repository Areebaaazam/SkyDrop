import test from 'node:test'
import assert from 'node:assert/strict'
import { benchmarkScenarios, runScenario } from '../src/benchmark.js'
import { buildComparison } from '../src/signature-comparison.js'

const scenario = benchmarkScenarios().find(row => row.id === 'cedar-meridian-0.8kg-5s-drain-14.1')

test('signature comparison reproduces the verified benchmark outcomes and candidate evidence', () => {
  const benchmark = runScenario(scenario)
  const run = buildComparison()
  assert.deepEqual(run.scenario, scenario)
  const byPhase = phase => run.frames.find(frame => frame.phase === phase)
  for (const policy of ['static', 'adaptive']) {
    const expected = benchmark[policy]
    const actual = run.results[policy]
    const { outcome, destinationId, batteryPct, modeledMinutes, simulatedMs } = expected
    assert.deepEqual(actual, { outcome, destinationId, batteryPct, modeledMinutes, simulatedMs })
    assert.deepEqual(byPhase('plan').lanes[policy].mission.plan, expected.initial.plan)
    const { mission } = byPhase('incident').lanes[policy]
    assert.equal(Date.parse(mission.recovery.pausedAt) - Date.parse(mission.dispatchedAt), expected.observedIncidents[0].atMs)
    assert.equal(mission.readings.at(-1).batteryPct, expected.observedIncidents[0].batteryPct)
    assert.equal(byPhase('incident').lanes[policy].chosen, undefined)
    const { proposal, chosen } = byPhase('proposal').lanes[policy]
    assert.equal(chosen.id, proposal.recommendedCandidateId)
    assert.equal(chosen.action, expected.choices[0].action)
    assert.deepEqual(proposal.candidates.map(candidate => Object.fromEntries(Object.keys(expected.choices[0].candidates[0]).map(key => [key, candidate[key]]))), expected.choices[0].candidates)
  }
  const approval = byPhase('approval')
  assert.equal(approval.lanes.static.mission.status, 'aborted')
  assert.equal(approval.lanes.static.mission.handover, null)
  assert.equal(approval.lanes.adaptive.mission.recovery.pausedAt, null)
  assert.deepEqual(approval.lanes.adaptive.mission.recovery.leg.route.points, approval.lanes.adaptive.chosen.points)
  assert.equal(byPhase('arrival').lanes.adaptive.mission.status, 'arrived')
  assert.equal(byPhase('arrival').lanes.adaptive.mission.handover, null)
  assert.equal(run.recordedMission, byPhase('receipt').lanes.adaptive.mission)
  assert.equal(run.recordedMission.handover.destinationId, benchmark.adaptive.destinationId)
  assert.equal(run.recordedMission.handover.at, run.recordedMission.arrivedAt)
  assert.ok(run.frames.some(frame => frame.phase === 'transit' && frame.lanes.adaptive.mission.progress > 0 && frame.lanes.adaptive.mission.progress < 1))
  assert.ok(run.frames.every((frame, i) => i === 0 || frame.atMs >= run.frames[i - 1].atMs))
})

test('comparison sessions are deterministic and never touch browser storage', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => assert.fail('Comparison accessed browser storage') })
  t.after(() => original ? Object.defineProperty(globalThis, 'localStorage', original) : delete globalThis.localStorage)
  const first = buildComparison()
  const second = buildComparison()
  assert.deepEqual(first, second)
  assert.notEqual(first.recordedMission, second.recordedMission)
  assert.equal(first.frames[1].lanes.static.mission.id, first.frames[1].lanes.adaptive.mission.id)
  assert.notEqual(first.frames[1].lanes.static.mission, first.frames[1].lanes.adaptive.mission)
})
