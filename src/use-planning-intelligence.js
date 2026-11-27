import { useEffect, useMemo, useRef, useState } from 'react'
import { extractHistoricalMissions, evaluatePayloadModel, profileKey, recommendMission } from './mission-intelligence.js'
import { makeIntelligenceDemoMissions } from './intelligence-demo.js'
import { confirmDraft, logConfirmedMission, missionMemoryKey, readIntelligence, recordRecommendation, requireConfirmedDraft } from './intelligence-memory.js'

const storage = { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) }
let demonstrationRecords
function syntheticExamples() {
  demonstrationRecords ??= extractHistoricalMissions(makeIntelligenceDemoMissions()).map((record, i) => ({
    ...record, id: `EXAMPLE-${String(i + 1).padStart(2, '0')}`, key: `seed:${record.key}`, source: 'seed',
  }))
  return demonstrationRecords
}

export function usePlanningIntelligence({ missions, draft, distanceKm, setDraft, enabled }) {
  const [memory, setMemory] = useState(() => readIntelligence(storage))
  const [useDemo, setUseDemo] = useState(false)
  const [applied, setApplied] = useState(null)
  const [confirmed, setConfirmed] = useState(null)
  const [saveProfileKey, setSaveProfileKey] = useState(null)
  const [error, setError] = useState('')
  const accepted = useRef(null)
  const currentProfileKey = profileKey(draft)
  const saveProfile = saveProfileKey !== null && saveProfileKey === currentProfileKey
  if (saveProfileKey !== null && !saveProfile) setSaveProfileKey(null)
  const historyVersion = missions.map(m => `${m.id}@${m.createdAt}/${m.status}/${m.arrivedAt ?? ''}/${m.handover?.at ?? ''}`).join('|')
  // During a live flight the app polls every 250 ms. Model fitting is needed only for terminal history changes.
  const history = useMemo(() => extractHistoricalMissions(missions.filter(m => ['delivered','returned','aborted','blocked'].includes(m.status)).map(mission => {
    const meta = memory.confirmations[missionMemoryKey(mission)]
    return meta?.corrected ? { ...mission, operatorCorrection: { suggestedPayloadKg: meta.estimatedKg, confirmedPayloadKg: meta.confirmedKg } } : mission
  })), [historyVersion, memory.confirmations])
  const examples = useMemo(syntheticExamples, [])
  const evaluation = useMemo(() => evaluatePayloadModel(history), [history])
  const recommendations = useMemo(() => recommendMission({ sampleType: draft.sampleType, originId: draft.originId, destinationId: draft.destinationId, distanceKm },
    useDemo ? examples : history, memory.profiles), [draft.sampleType, draft.originId, draft.destinationId, distanceKm, useDemo, examples, history, memory.profiles])
  const fingerprint = JSON.stringify([draft.sampleType, draft.originId, draft.destinationId, distanceKm, useDemo,
    recommendations.payloadKg, recommendations.profileSource, recommendations.profile, recommendations.neighbors.map(n => n.key ?? n.id)])
  useEffect(() => {
    if (!enabled || accepted.current === fingerprint) return
    accepted.current = fingerprint
    try { setMemory(recordRecommendation(storage, fingerprint, { ...recommendations, demo: useDemo })) }
    catch { /* Recommendations remain usable without auxiliary storage. */ }
  }, [enabled, fingerprint])

  let confirmationIsCurrent = false
  try { confirmationIsCurrent = confirmed !== null && confirmDraft(draft) === confirmed } catch { /* Invalid draft. */ }

  function invalidate() { setConfirmed(null); setError('') }
  function apply() {
    invalidate()
    setApplied({ payloadKg: recommendations.payloadKg, demo: useDemo, target: `${draft.sampleType}/${draft.originId}/${draft.destinationId}` })
    setDraft({ ...draft, ...recommendations.profile, ...(recommendations.payloadKg === null ? {} : { weightKg: recommendations.payloadKg }) })
  }
  function confirm() {
    try { setConfirmed(confirmDraft(draft)); setError('') }
    catch (e) { setError(e.message) }
  }
  function register(api) {
    const request = requireConfirmedDraft(draft, confirmed)
    const mission = api.register(request)
    const context = `${request.sampleType}/${request.originId}/${request.destinationId}`
    try { setMemory(logConfirmedMission(storage, mission, applied?.target === context ? applied : null, saveProfile ? saveProfileKey : null)) }
    catch { setError('Mission saved, but the recommendation history could not be stored.') }
    setApplied(null); setConfirmed(null); setSaveProfileKey(null)
    return mission
  }

  return {
    recommendation: recommendations, counts: {
      historical: history.length, operator: history.filter(record => record.source === 'user' && record.eligible).length,
      prepared: history.filter(record => record.source === 'demo').length, seed: examples.length,
      recommendations: memory.recommendations, corrections: Object.values(memory.confirmations).filter(row => row?.corrected === true).length,
    }, useDemo, onDemoChange: setUseDemo, applied: applied !== null, onApply: apply, evaluation, confirmationIsCurrent,
    invalidate, confirm, register, error, saveProfile, setSaveProfile: checked => setSaveProfileKey(checked ? currentProfileKey : null),
  }
}
