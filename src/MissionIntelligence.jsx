import { DRONE, SITES } from './api.js'

const names = { navigation: 'Navigation', energy: 'Energy', medical: 'Medical Integrity', logistics: 'Logistics' }
const actions = {
  READY_FOR_DISPATCH: 'Ready for manual dispatch', BLOCK_DISPATCH: 'Dispatch blocked', HOLD: 'Hold dispatch',
  MANUAL_REQUEUE: 'Review and re-queue manually', CONTINUE_MONITORING: 'Continue monitoring',
  LAB_REVIEW: 'Lab review required', OPERATOR_REVIEW: 'Operator review required', ABORT_SIMULATION: 'Simulation aborted',
}
const reasonHeadings = {
  ROUTE_CLEAR: 'Route clears simulated exclusion zone', DETOUR_REQUIRED: 'Detour clears simulated exclusion zone', ROUTE_UNSUPPORTED: 'No supported route',
  POSITION_IN_EXCLUSION_ZONE: 'Position inside exclusion zone', NO_FLIGHT_PATH: 'No flight path for a stop',
  ENERGY_WITHIN_RESERVE: 'Battery meets reserve', INSUFFICIENT_ENERGY: 'Reserve cannot be confirmed',
  BATTERY_LOW: 'Battery below reserve', BATTERY_TELEMETRY_INVALID: 'Battery reading invalid', NO_FLIGHT_ESTIMATE: 'No landing estimate for a stop',
  SENSORS_NORMAL: 'Sample readings within limits', TELEMETRY_NOT_EXPECTED: 'No in-flight readings yet',
  MEDICAL_REVIEW_PENDING: 'Earlier alert still needs lab review', TEMPERATURE_LOW: 'Temperature below limit',
  TEMPERATURE_HIGH: 'Temperature above limit', VIBRATION_HIGH: 'Vibration above limit', SAMPLE_TELEMETRY_INVALID: 'Sample reading invalid',
  DRONE_AVAILABLE: 'Drone available', DRONE_UNAVAILABLE: 'Drone unavailable', PAYLOAD_EXCEEDED: 'Payload exceeds limit',
  DRONE_ASSIGNED: 'Drone assigned', MISSION_NOT_ACTIVE: 'Mission inactive', DESTINATION_UNAVAILABLE: 'Destination unavailable',
  DESTINATION_INELIGIBLE: 'Destination ineligible',
}
const triggers = { evaluation: 'Mission evaluation', dispatch: 'Dispatch check', incident: 'Incident assessment' }
const tones = { info: 'blue', warning: 'orange', critical: 'red' }
const labels = { info: 'Assessed', warning: 'Attention', critical: 'Critical' }
const number = (n, unit, digits = 1) => Number.isFinite(n) ? `${n.toFixed(digits)}${unit === '%' ? '' : ' '}${unit}` : 'Unavailable'
const labelCode = code => code.toLowerCase().replaceAll('_', ' ')
const timestamp = at => at ? <time dateTime={at}>{at.replace('T', ' ').replace('Z', ' UTC')}</time> : 'Time not recorded'

function evidenceLines(agent, e) {
  switch (agent) {
    case 'navigation': return [
      [e.activeDestinationId ? 'Approved leg' : 'Selected path', number(e.distanceKm, 'km', 2)],
      ['Eligible paths', (Array.isArray(e.candidates) ? e.candidates.map(c => number(c?.distanceKm, 'km', 2)).join(' · ') : '') || 'None'],
    ]
    case 'energy': return [
      ['Available / required', `${number(e.availableWh, 'Wh')} / ${number(e.requiredWh, 'Wh')}`],
      ['Illustrative reserve', number(e.reservePct, '%', 0)],
      ['Battery at assessment', number(e.batteryPct, '%', 2)],
    ]
    case 'medical': return [
      ['Temperature at assessment', number(e.temperatureC, '°C')],
      ['Temperature range', `${number(e.minTempC, '°C')} to ${number(e.maxTempC, '°C')}`],
      ['Vibration at assessment', number(e.vibrationG, 'g', 2)],
      ['Vibration limit', number(e.maxVibrationG, 'g', 2)],
    ]
    case 'logistics': return [
      ['Payload / limit', `${number(e.weightKg, 'kg', 2)} / ${number(e.maxPayloadKg, 'kg', 2)}`],
      ['Request priority', typeof e.priority === 'string' ? e.priority : 'Unavailable'],
    ]
    default: return []
  }
}

function DecisionCircuit({ recommendations, outcome }) {
  if (recommendations.length !== 4) return null
  return <div className="decision-circuit" aria-label="Specialist assessment overview">
    <ul>{recommendations.map(r => <li key={r.agentId} data-severity={r.severity}>
      <strong>{names[r.agentId]}</strong><span>{labels[r.severity]}</span>
    </li>)}</ul>
    <svg viewBox="0 0 400 36" preserveAspectRatio="none" aria-hidden="true">
      {recommendations.map((r, i) => <path key={r.agentId} data-severity={r.severity} d={`M${50 + 100 * i} 0V${i === 0 || i === 3 ? 12 : 21}H200V36`}/>)}
    </svg>
    <div className="circuit-decision"><span>Rule-based decision</span><strong>{outcome}</strong></div>
  </div>
}

function Specialists({ recommendations, heading: Heading = 'h3', contextual, trace = false }) {
  return <>
    {trace && <div className="assessment-trace" aria-hidden="true"><span>Mission snapshot</span><i/><span>Four rule checks</span><i/><span>Deterministic decision</span></div>}
    <div className={`intelligence-grid${trace ? ' assessment-reveal' : ''}`}>{recommendations.map((r, i) => <article className="specialist" key={r.agentId} style={trace ? { '--trace-delay': `${i * 55}ms` } : undefined}>
    <header>{contextual ? <span className="muted">{names[r.agentId]}</span> : <Heading>{names[r.agentId]}</Heading>}<span className={`badge ${tones[r.severity]}`}>{labels[r.severity]}</span></header>
    {contextual ? <Heading className="specialist-title">{r.reasonCode === 'INSUFFICIENT_ENERGY' && r.evidence.marginWh < 0 ? 'Insufficient remaining energy' : r.reasonCode === 'DRONE_ASSIGNED' && r.evidence.destinationEligible && r.evidence.destinationAvailable && r.evidence.destinationId ? (r.evidence.returningToOrigin ? 'Origin clinic available' : 'Eligible lab available') : reasonHeadings[r.reasonCode] ?? labelCode(r.reasonCode)}</Heading> : <strong>{actions[r.action]}</strong>}
    <p className="muted">{r.message}</p>
    <dl>{evidenceLines(r.agentId, r.evidence).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
  </article>)}</div></>
}

const recoveryActions = {
  CONTINUE_ORIGINAL: 'Continue to original lab', DIVERT_TO_ALTERNATE_LAB: 'Divert to alternate lab',
  RETURN_TO_ORIGIN: 'Return to origin', ABORT_SIMULATION: 'Stop simulation',
}
const candidateName = c => recoveryActions[c.action] ?? 'Unknown option'
const recoveryReasons = {
  MISSION_NOT_ACTIVE: 'The mission is not active.', ROUTE_UNSUPPORTED: 'No supported route clears the exclusion zone.',
  POSITION_IN_EXCLUSION_ZONE: 'The simulated position is inside or on the exclusion zone.',
  INSUFFICIENT_ENERGY: `Not enough battery to complete this route with a ${DRONE.reservePct}% reserve.`,
  BATTERY_TELEMETRY_INVALID: 'Battery telemetry is invalid.', PAYLOAD_EXCEEDED: 'Payload exceeds the drone limit.',
  DESTINATION_UNAVAILABLE: 'This destination is unavailable.', DESTINATION_INELIGIBLE: 'This destination is not eligible.',
  INVALID_CANDIDATE: 'The candidate is invalid.',
}
const marginText = margin => Number.isFinite(margin) ? `${margin > 0 ? '+' : margin < 0 ? '−' : ''}${Math.abs(margin) < .01 && margin !== 0 ? '<0.01 pp' : number(Math.abs(margin), 'pp', 2)}` : 'Unavailable'

function RecoveryDecision({ proposal, proposalAt, recommended, candidate, decisionRef, state, appliedDestination, staleSelection, onSelect, onApprove }) {
  const { candidates, snapshotRevision, explanation } = proposal
  const approvalBlock = c => {
    if (state === 'stopped') return 'Approvals are closed. The simulation has already stopped; no physical landing is represented.'
    if (state === 'applied') return 'Approvals are closed. This proposal was already resolved.'
    if (state === 'stale') return 'Approvals are closed. This proposal is no longer current.'
    if (!c) return 'Select a candidate from this revision.'
    if (c.snapshotRevision !== snapshotRevision) return 'This candidate is from an earlier revision.'
    return c.feasible ? '' : 'This candidate did not pass the recovery checks.'
  }
  const recommendedBlock = approvalBlock(recommended)
  const selectedBlock = approvalBlock(candidate)
  const awaiting = state === 'pending'
  const status = { pending: 'Awaiting operator approval', stopped: 'Simulation stopped', applied: 'Recovery applied', stale: 'Superseded proposal' }[state]
  const note = awaiting ? staleSelection ? 'The proposal changed. Select a candidate from this revision to approve a selection.'
    : selectedBlock || (recommended ? recommendedBlock : 'No candidate was recommended.') : selectedBlock
  const destination = c => SITES.find(site => site.id === c?.destinationId)?.name
  return <section className="recovery-decision" aria-labelledby="recovery-decision-heading">
    <div className="recovery-lead" data-state={state}>
      <header><h3 id="recovery-decision-heading" tabIndex={-1} ref={decisionRef}>Recovery Decision</h3><span className={`badge ${awaiting ? 'orange' : state === 'stopped' ? 'red' : state === 'applied' ? 'green' : 'neutral'}`}>{status}</span></header>
      <p className="recovery-outcome">{state === 'applied' ? `Approved destination: ${appliedDestination}` : state === 'stopped' ? 'No recovery can be applied' : recommended ? `${candidateName(recommended)}${destination(recommended) ? `: ${destination(recommended)}` : ''}` : 'No recommended option'}</p>
      <p className="muted">{awaiting ? 'Current recovery proposal' : 'Historical recovery assessment'} · {timestamp(proposalAt)}</p>
      <p className="muted" aria-live="polite">Revision {snapshotRevision} · {awaiting ? explanation : state === 'applied' ? 'The operator approved a recovery route.' : state === 'stale' ? 'Review the current proposal before approving any option.' : 'Saved options are for review only.'}</p>
    </div>
    <div className="intelligence-grid">{candidates.map(c => {
      const stop = c.action === 'ABORT_SIMULATION'
      const margin = Number.isFinite(c.landingPct) ? c.landingPct - DRONE.reservePct : null
      const isRecommended = c.id === recommended?.id
      return <article className="specialist recovery-candidate" key={c.id} data-candidate-id={c.id} data-recommended={isRecommended} data-selected={c.id === candidate?.id}>
        <header><h4>{candidateName(c)}</h4></header>
        {destination(c) && <strong>{destination(c)}</strong>}
        <div className="review-flags"><span className={`badge ${stop ? 'neutral' : c.feasible ? 'green' : 'red'}`}>{stop ? state === 'stopped' ? 'Already stopped' : awaiting && c.feasible ? 'Available termination option' : 'Closed option' : c.feasible ? 'Feasible at assessment' : 'Not feasible'}</span>{isRecommended && <span className="badge blue">{awaiting ? 'Recommended' : 'Snapshot recommendation'}</span>}</div>
        {stop ? <p className="muted">Ends the software simulation without a physical landing or a battery estimate.</p> : <dl>{[
          ['Distance', number(c.distanceKm, 'km', 2)], ['Modeled flight time', number(c.durationMin, 'min')],
          ['Available / required with reserve', `${number(c.availableWh, 'Wh', 2)} / ${number(c.requiredWh, 'Wh', 2)}`],
          ['Estimated landing battery', number(c.landingPct, '%', 2)],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          <div><dt>Margin vs {DRONE.reservePct}% reserve</dt><dd data-margin={margin == null ? undefined : margin < 0 ? 'below' : 'meets'}>{marginText(margin)}</dd></div>
        </dl>}
        {c.rejectionReasons.length > 0 && <ul className="recovery-reasons">{c.rejectionReasons.map(reason => <li key={reason}>{recoveryReasons[reason] ?? labelCode(reason)}</li>)}</ul>}
      </article>
    })}</div>
    <div className="form recovery-select"><label>Inspect recovery candidate<select value={candidate?.id ?? ''} onChange={event => onSelect(event.target.value)}>
      {!candidate && <option value="" disabled>Select a candidate</option>}{candidates.map(c => <option key={c.id} value={c.id}>{destination(c) ? `${candidateName(c)}: ${destination(c)}` : candidateName(c)}</option>)}
    </select></label></div>
    <div className="recovery-actions">
      <button type="button" className="btn primary" disabled={!!recommendedBlock} aria-describedby={note ? 'recovery-approval-note' : undefined} onClick={() => onApprove(recommended.id)}>{recommended?.action === 'ABORT_SIMULATION' ? 'Approve recommended stop' : 'Approve recommended'}</button>
      <button type="button" className="btn secondary" disabled={!!selectedBlock} aria-describedby={note ? 'recovery-approval-note' : undefined} onClick={() => onApprove(candidate.id)}>{candidate?.action === 'ABORT_SIMULATION' ? 'Stop simulation' : 'Approve selected'}</button>
    </div>
    <p id="recovery-approval-note" className="recovery-action-note" aria-live="polite">{note}</p>
    {candidate && <div className="recovery-evidence"><h4 className="specialist-title">Specialist assessments · {destination(candidate) ?? candidateName(candidate)}</h4>
      <DecisionCircuit recommendations={candidate.recommendations} outcome={state === 'stopped' ? 'Simulation stopped' : state === 'applied' ? 'Recovery applied' : state === 'stale' ? 'Proposal superseded' : !candidate.feasible ? 'Route rejected' : candidate.action === 'ABORT_SIMULATION' ? 'Stop option available' : 'Operator approval required'}/>
      <Specialists key={`${snapshotRevision}:${candidate.id}`} recommendations={candidate.recommendations} heading="h5" contextual trace/>
    </div>}
  </section>
}

function Assessment({ assessment, contextual, historical, monitoring }) {
  const { decision, recommendations, trigger, assessedAt } = assessment
  return <div className="assessment-content">
    <p className="muted">{historical ? 'Historical assessment · not a current decision · ' : monitoring ? 'Latest incident assessment · ' : ''}{triggers[trigger]} · Revision {decision.snapshotRevision} · {timestamp(assessedAt)}</p>
    {!historical && decision.medicalReviewRequired && monitoring && <p>Lab review required for this incident. Receipt is not acceptance.</p>}
    <DecisionCircuit recommendations={recommendations} outcome={actions[decision.action]}/>
    <Specialists recommendations={recommendations} contextual={contextual}/>
    <div className="central-decision" aria-live={historical ? undefined : 'polite'}>
      <h3>Central decision</h3>
      <span className={`badge ${tones[decision.severity]}`}>{actions[decision.action]}</span>
      <p>{decision.explanation}</p>
      <ul aria-label="Decision reasons">{decision.reasons.map(reason => <li className="capitalize" key={reason}>{labelCode(reason)}</li>)}</ul>
      {(decision.medicalReviewRequired || decision.operatorReviewRequired) && <p className="muted">{[decision.medicalReviewRequired && 'Lab review required', decision.operatorReviewRequired && 'Operator review required'].filter(Boolean).join(' · ')}</p>}
    </div>
  </div>
}

function isHistorical(assessment, mission) {
  if (!mission) return false
  if (assessment.trigger !== 'incident' || mission.recovery?.pausedAt) return true
  if (mission.status === 'aborted') return assessment.decision.action !== 'ABORT_SIMULATION' || assessment.assessedAt !== mission.events.at(-1)?.at
  if (mission.status !== 'in_transit') return true
  const revision = assessment.decision.snapshotRevision
  const decisionIndex = mission.events.findLastIndex(event => event.decision?.snapshotRevision === revision)
  return mission.events.some((event, i) => ['Recovery incident', 'Recovery approved', 'Sensor event'].includes(event.title) &&
    (event.at > assessment.assessedAt || (event.at === assessment.assessedAt && decisionIndex >= 0 && i > decisionIndex)))
}

export default function MissionIntelligence({ assessment, recovery, monitoring }) {
  const historical = assessment && isHistorical(assessment, monitoring)
  return <section className="panel" aria-label="Mission Intelligence">
    <header className="panel-head"><div><h2>Mission Intelligence</h2><p>Rule-based specialist decision engine on simulated mission data</p></div></header>
    {!assessment && !recovery ? <p className="list-empty">No assessment saved for this mission yet.</p> : <div className="section-body intelligence-body">
      {assessment && !historical && <Assessment assessment={assessment} contextual monitoring={monitoring}/>}
      {recovery && <RecoveryDecision {...recovery}/>}
      {historical && <details className="earlier-assessment">
        <summary>Historical assessment · {triggers[assessment.trigger]} · {timestamp(assessment.assessedAt)}</summary>
        <Assessment assessment={assessment} contextual historical/>
      </details>}
    </div>}
  </section>
}
