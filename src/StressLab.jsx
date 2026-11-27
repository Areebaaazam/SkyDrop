import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Download, Pause, Play, RotateCcw } from 'lucide-react'
import { DRONE, SITES } from './constraints.js'
import { DEFAULT_STRESS_CONFIG, LAB_CAPABILITIES, SPECIMENS } from './experiment-config.js'
import { runStressExperiment } from './stress-experiment.js'
import { Attribution, ExportAttribution } from './Attribution.jsx'
import './stress-lab.css'

const policies = {
  static: ['Static policy', 'Checks the original route only.'],
  adaptive: ['Adaptive policy', 'Ranks feasible deliveries by modeled time, then landing battery; considers return before stopping.'],
}
const lanes = Object.keys(policies)
const phases = { plan: 'Plan', dispatch: 'Dispatch', incident: 'Incident', proposal: 'Proposal', approval: 'Approval', transit: 'Transit', arrival: 'Arrival', receipt: 'Receipt', preflight: 'Preflight blocked' }
const dwell = { plan: 400, dispatch: 700, incident: 1000, proposal: 1400, approval: 850, transit: 170, arrival: 700 }
const actions = { CONTINUE_ORIGINAL: 'Continue to', DIVERT_TO_ALTERNATE_LAB: 'Divert to', RETURN_TO_ORIGIN: 'Return to', ABORT_SIMULATION: 'Stop simulation' }
const checks = { route: 'Route geometry', battery: 'Battery with reserve', payload: 'Payload limit', capability: 'Lab capability', deadline: 'Modeled deadline', availability: 'Lab availability' }
const rejectionLabels = {
  INSUFFICIENT_ENERGY: 'Not enough energy to retain the configured reserve.',
  DESTINATION_UNAVAILABLE: 'The destination is unavailable.',
  DESTINATION_INELIGIBLE: 'This policy cannot use this destination.',
  ROUTE_UNSUPPORTED: 'No modeled route is available.',
  POSITION_IN_EXCLUSION_ZONE: 'The incident position is inside the exclusion zone.',
  PAYLOAD_EXCEEDED: 'The payload exceeds the modeled limit.',
  MISSION_NOT_ACTIVE: 'The mission is no longer active.',
  LAB_CAPABILITY_MISMATCH: 'The lab does not have the required capability.',
  DEADLINE_EXCEEDED: 'The modeled trip would miss the deadline.',
}
const numbers = {
  initialBatteryPct: ['Initial battery (%)', 0, 100], reservePct: ['Reserve (%)', 0, 100], weightKg: ['Payload (kg)', .01, 20],
  drainPct: ['Battery drain (percentage points)', 0, 100], incidentSeconds: ['Incident time (simulator seconds)', 0, 44.999],
  deadlineMin: ['Modeled deadline (min, optional)', .1, 240], minTempC: ['Min. temperature (°C)', -30, 50],
  maxTempC: ['Max. temperature (°C)', -30, 50], maxVibrationG: ['Vibration limit (g)', .01, 20],
}
const flags = { originalAvailable: 'Meridian Diagnostics available', alternateAvailable: 'Summit Lab available', temperatureIncident: 'Inject a temperature excursion', vibrationIncident: 'Inject a vibration excursion' }
const capabilityName = { none: 'None', routine: 'Routine', molecular: 'Molecular', 'cold-chain': 'Cold chain' }
const words = value => value?.toLowerCase().replaceAll('_', ' ')
const site = id => SITES.find(entry => entry.id === id)?.name ?? id ?? '—'
const measurement = (value, unit, digits = 2) => Number.isFinite(value) ? `${value.toFixed(digits)}${unit}` : '—'
const seconds = ms => measurement(ms == null ? null : ms / 1000, ' s', 3)
const wh = value => measurement(value, ' Wh')
const minutes = value => measurement(value, ' min', 3)
const percent = value => measurement(value, '%')
const choiceLabel = candidate => `${actions[candidate.action] ?? words(candidate.action)}${candidate.destinationId ? ` ${site(candidate.destinationId)}` : ''}`
const jsonUrl = value => `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(value, null, 2))}`

function Settings({ draft, dirty, edit, restore, onRun, error }) {
  const number = key => {
    const [label, min, max] = numbers[key]
    return <label>{label}<input name={key} data-testid={`stress-${key}`} type="number" min={min} max={max} step="any" required={key !== 'deadlineMin'} value={draft[key] ?? ''} aria-describedby={`stress-range-${key}`} onChange={event => edit({ [key]: event.target.value })}/><small id={`stress-range-${key}`}>{min < 0 ? '−' + Math.abs(min) : min} to {max}{key === 'weightKg' && ` · flight limit ${DRONE.maxPayloadKg} kg`}</small></label>
  }
  const select = (key, label, options, change) => <label>{label}<select name={key} data-testid={`stress-${key}`} value={draft[key]} onChange={event => change ? change(event.target.value) : edit({ [key]: event.target.value })}>
    {Object.entries(options).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
  </select></label>
  function specimen(id) {
    const { minTempC, maxTempC, maxVibrationG, requiredCapability, deadlineMin } = SPECIMENS[id]
    edit({ specimen: id, minTempC, maxTempC, maxVibrationG, requiredCapability, deadlineMin })
  }
  return <section className="panel" aria-labelledby="stress-settings">
    <header className="panel-head"><div><h2 id="stress-settings">Experiment settings</h2><p>Same departure, payload, and incident in both lanes. Start with the pinned Comparison case or change its inputs.</p></div></header>
    <form className="section-body stress-settings" onSubmit={onRun} data-testid="stress-config-form" onChange={event => {
      if (['minTempC', 'maxTempC', 'specimen'].includes(event.target.name)) event.currentTarget.elements.maxTempC.setCustomValidity('')
    }}>
      <div className="stress-fields">
        <fieldset className="form"><legend>Flight &amp; approval</legend>
          {select('mode', 'Approval mode', { manual: 'Manual approval', scripted: 'Scripted approval' })}
          <p className="muted">{draft.mode === 'manual' ? 'Each lane that reaches recovery pauses for your choice. Nothing is selected for you.' : 'The simulator applies each policy’s recommendation. No operator input.'}</p>
          <div className="stress-fields-pair">{number('initialBatteryPct')}{number('reservePct')}</div>
          {number('weightKg')}
        </fieldset>
        <fieldset className="form"><legend>Incident &amp; lab availability</legend>
          <div className="stress-fields-pair">{number('drainPct')}{number('incidentSeconds')}</div>
          <div className="stress-flags">{Object.entries(flags).map(([key, label]) => <label className="stress-toggle" key={key}><input name={key} data-testid={`stress-${key}`} type="checkbox" checked={draft[key]} onChange={event => edit({ [key]: event.target.checked })}/>{label}</label>)}</div>
        </fieldset>
        <fieldset className="form"><legend>Specimen &amp; limits</legend>
          {select('specimen', 'Illustrative profile', Object.fromEntries(Object.entries(SPECIMENS).map(([id, profile]) => [id, profile.label])), specimen)}
          <div className="stress-fields-pair">{select('requiredCapability', 'Required lab capability', capabilityName)}{number('deadlineMin')}</div>
          <div className="stress-fields-pair">{number('minTempC')}{number('maxTempC')}</div>
          {number('maxVibrationG')}
        </fieldset>
      </div>
      <div className="stress-actions">
        <button className="btn primary" type="submit" data-testid="stress-run"><Play size={16} aria-hidden="true"/>Run experiment</button>
        <button className="btn secondary" type="button" onClick={restore} data-testid="stress-reset-preset">Restore pinned preset</button>
        {dirty && <span className="muted" role="status">Run to apply your changes.</span>}
      </div>
      {error && <p className="notice danger" role="alert" data-testid="stress-error">{error}</p>}
    </form>
  </section>
}

function Metrics({ rows }) {
  return <dl className="stress-metrics">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

function Candidate({ candidate, policy, recommended, applied, mode, selectable, selected, choose }) {
  const evidence = candidate.evidence ?? {}
  const stop = candidate.action === 'ABORT_SIMULATION'
  const rejection = candidate.rejectionReasons ?? []
  const route = stop ? 'No flight leg' : candidate.routeFeasible === false ? 'No modeled route' : candidate.points?.length ? `${candidate.points.length - 1} segment${candidate.points.length === 2 ? '' : 's'}` : '—'
  return <li className="stress-candidate" data-testid={`stress-candidate-${policy}`} data-candidate-id={candidate.id} data-feasible={Boolean(candidate.feasible)} data-selected={selected || undefined}>
    <div className="stress-between">
      <strong>{choiceLabel(candidate)}</strong>
      <span className={`badge ${applied ? 'green' : !candidate.feasible ? 'red' : recommended ? 'blue' : 'neutral'}`}>{applied ? (mode === 'manual' ? 'Operator-approved' : 'Script-applied') : !candidate.feasible ? 'Rejected' : recommended ? 'Recommended' : 'Feasible'}</span>
    </div>
    <p className="muted">Route: {route} · Destination: {stop ? 'Not applicable' : candidate.destinationAvailable === false ? 'Unavailable' : candidate.destinationAvailable === true ? 'Available' : '—'}</p>
    {rejection.length > 0 && <p className="stress-rejection"><strong>Hard constraint:</strong> {rejection.map(reason => rejectionLabels[reason] ?? words(reason)).join(' · ')}</p>}
    {selectable && <label className="stress-option"><input type="radio" name={`stress-approval-${policy}`} value={candidate.id} checked={selected} onChange={() => choose(candidate.id)} data-testid={`stress-choice-${policy}`}/>Select: {choiceLabel(candidate)}</label>}
    <details className="stress-candidate-evidence">
      <summary>{stop ? 'Stop decision evidence' : `Measurements for ${site(candidate.destinationId)}`}</summary>
      <Metrics rows={[
        ['Distance', measurement(candidate.distanceKm, ' km', 3)], ['Leg duration', minutes(candidate.durationMin)],
        ['Available energy', wh(candidate.availableWh)], ['Required with reserve', wh(candidate.requiredWh)],
        ['Propulsion', wh(evidence.propulsionWh)], ['Reserve', wh(evidence.reserveWh)], ['Energy margin', wh(evidence.marginWh)],
        ['Projected landing', percent(candidate.landingPct)], ['Modeled elapsed', minutes(evidence.modeledElapsedMin)],
        ['Modeled total', minutes(evidence.totalModeledMin)], ['Deadline', evidence.deadlineMin === null ? 'Not set' : minutes(evidence.deadlineMin)],
        ['Lab capability', evidence.capabilityMatch === true ? 'Matches' : evidence.capabilityMatch === false ? 'Does not match' : 'Not applicable'],
      ]}/>
    </details>
  </li>
}

function Lane({ policy, lane, result, phase, config, awaiting, canChoose, options, selected, choose }) {
  const { mission, chosen, proposal } = lane ?? {}
  const [name, detail] = policies[policy]
  const stopped = mission?.status === 'aborted'
  const blocked = phase === 'preflight'
  const failures = Object.entries(mission?.plan?.checks ?? {}).filter(([, passed]) => !passed).map(([key]) => checks[key] ?? words(key))
  const events = mission?.events ?? []
  const latest = mission?.readings?.at(-1)
  const elapsed = mission?.dispatchedAt && latest?.at ? Date.parse(latest.at) - Date.parse(mission.dispatchedAt) : null
  const approved = phase !== 'proposal' && !mission?.recovery?.pausedAt ? chosen : null
  const candidates = proposal?.candidates ?? []
  const noFlightOption = candidates.length > 0 && !candidates.some(candidate => candidate.feasible && candidate.destinationId)
  const label = blocked ? 'Preflight blocked' : stopped ? 'Stopped' : result?.outcome === 'delivered' ? 'Receipt recorded' : mission?.status === 'returned' ? 'Returned' : mission?.arrivedAt ? 'Arrived' : mission?.recovery?.pausedAt ? (phase === 'incident' ? 'Review paused' : config.mode === 'scripted' ? 'Scripted proposal' : awaiting ? 'Awaiting approval' : 'Recorded proposal') : mission?.dispatchedAt ? 'In transit' : 'Preflight'
  return <section className="panel stress-lane" aria-labelledby={`stress-lane-${policy}`} data-testid={`stress-lane-${policy}`} data-outcome={result?.outcome}>
    <header className="panel-head"><div className="stress-between"><h2 id={`stress-lane-${policy}`}>{name}</h2><span className={`badge ${blocked || stopped ? 'red' : awaiting && mission?.recovery?.pausedAt ? 'orange' : mission?.arrivedAt ? 'green' : 'neutral'}`}>{label}</span></div><p>{detail}</p></header>
    <div className="section-body stress-lane-body">
      <Metrics rows={[
        [mission?.dispatchedAt ? 'Recorded battery' : 'Configured battery', percent(latest?.batteryPct ?? result?.batteryPct ?? (!mission?.dispatchedAt ? config.initialBatteryPct : null))],
        ['Destination', blocked || stopped ? 'No landing' : site(result?.destinationId ?? approved?.destinationId ?? mission?.request?.destinationId)],
        ['Flight time (simulator)', seconds(result ? result.simulatedMs : elapsed)],
        [result ? 'Modeled trip' : 'Modeled trip estimate', minutes(result ? result.modeledMinutes : stopped ? null : approved?.evidence?.totalModeledMin ?? mission?.plan?.route?.durationMin)],
      ]}/>
      {blocked && <p className="notice danger" data-testid={`stress-preflight-${policy}`}>Not dispatched. {failures.length > 0 ? `Failed preflight checks: ${failures.join(', ')}.` : 'No shared preflight route passed.'}</p>}
      {stopped && <p className="notice danger">{events.findLast(event => event.title === 'Aborted')?.detail ?? 'The simulator stopped this lane.'} No landing or receipt was simulated.</p>}
      {mission?.handover && <p>{events.findLast(event => event.title === 'Receipt recorded')?.detail ?? 'A simulated receipt was recorded.'}</p>}
      {(mission?.needsMedicalReview || mission?.needsOperatorReview) && <p className="stress-review">{[mission.needsMedicalReview && 'Specimen review flagged', mission.needsOperatorReview && 'Operator review flagged'].filter(Boolean).join(' · ')}</p>}
      {proposal && <div className="stress-evidence">
        <h3>Decision evidence</h3>
        {proposal.explanation && <p className="muted">{proposal.explanation}</p>}
        {config.mode === 'scripted' && <p className="muted">The script applies the recommendation; no operator input is recorded.</p>}
        {noFlightOption && <p className="stress-review">No flight option passed the hard constraints. Stopping does not model a landing.</p>}
        <fieldset className="stress-candidate-list">
          <legend>{canChoose ? `Choose for ${name.toLowerCase()}` : `${name} options`}</legend>
          <ul>{candidates.map(candidate => <Candidate key={candidate.id} candidate={candidate} policy={policy} mode={config.mode} recommended={proposal.recommendedCandidateId === candidate.id} applied={approved?.id === candidate.id} selectable={canChoose && options.some(option => option.id === candidate.id)} selected={selected === candidate.id} choose={choose}/>)}</ul>
        </fieldset>
      </div>}
    </div>
    <Attribution compact/>
  </section>
}

function compute(config, approvals = null) {
  try {
    return { experiment: runStressExperiment(config, approvals), error: '' }
  } catch (error) {
    return { experiment: null, error: error instanceof Error ? error.message : 'The experiment could not be calculated.' }
  }
}

export default function StressLab({ titleRef } = {}) {
  const [draft, setDraft] = useState(DEFAULT_STRESS_CONFIG)
  const [dirty, setDirty] = useState(false)
  const [{ experiment, error }, setRun] = useState(() => compute(DEFAULT_STRESS_CONFIG))
  const [approvalError, setApprovalError] = useState('')
  const [selected, setSelected] = useState({})
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(false)
  const playbackTitle = useRef(null)
  const focusPlayback = () => requestAnimationFrame(() => playbackTitle.current?.focus())
  const frame = experiment?.frames[cursor]
  const finalFrame = Boolean(frame && cursor === experiment.frames.length - 1)
  const awaiting = Boolean(finalFrame && frame.phase === 'proposal' && experiment.pendingApproval)
  const results = finalFrame ? experiment.results : null
  const phase = frame?.phase
  const showOutcome = Boolean(results)
  const options = Object.fromEntries(lanes.map(policy => [policy, (experiment?.candidates?.[policy] ?? []).filter(candidate => candidate.feasible)]))
  const waiting = awaiting ? lanes.filter(policy => Boolean(frame.lanes[policy]?.mission?.recovery?.pausedAt)) : []
  const selectedCount = waiting.filter(policy => options[policy].some(option => option.id === selected[policy])).length
  const canApprove = !dirty && waiting.length > 0 && selectedCount === waiting.length

  useEffect(() => {
    if (!playing || !frame) return
    if (finalFrame) {
      setPlaying(false)
      return
    }
    const timer = setTimeout(() => setCursor(cursor + 1), dwell[phase] ?? 400)
    return () => clearTimeout(timer)
  }, [cursor, finalFrame, frame, phase, playing])

  function seek(index) {
    setPlaying(false)
    setCursor(index)
  }

  function load(config, autoplay) {
    const next = compute(config)
    setRun(previous => next.experiment ? next : { ...previous, error: next.error })
    setPlaying(Boolean(autoplay && next.experiment))
    setApprovalError('')
    if (next.experiment) {
      setDraft(next.experiment.config)
      setDirty(false)
      setSelected({})
      setCursor(0)
      if (autoplay) focusPlayback()
    }
  }

  function edit(change) {
    setDraft(current => ({ ...current, ...change }))
    setPlaying(false)
    setDirty(true)
    setRun(current => current.error ? { ...current, error: '' } : current)
    setApprovalError('')
  }

  function run(event) {
    event.preventDefault()
    const config = { ...draft }
    for (const key of Object.keys(numbers)) config[key] = key === 'deadlineMin' && (draft[key] == null || draft[key] === '') ? null : Number(draft[key])
    if (config.minTempC >= config.maxTempC) {
      const field = event.currentTarget.elements.maxTempC
      field.setCustomValidity('Maximum temperature must be above the minimum.')
      field.reportValidity()
      return
    }
    load(config, true)
  }

  function approve() {
    if (!awaiting || !canApprove) return
    const approvals = Object.fromEntries(waiting.map(policy => [policy, selected[policy]]))
    const next = compute(experiment.config, approvals)
    if (!next.experiment) {
      setApprovalError(next.error)
      return
    }
    setRun(next)
    setApprovalError('')
    setCursor(Math.max(0, next.experiment.frames.findIndex(event => event.phase === 'approval')))
    setPlaying(true)
    focusPlayback()
  }

  const config = experiment?.config
  const events = experiment?.frames ?? []
  const request = experiment?.scenario?.request
  const distinctPhases = [...new Set(events.map(event => event.phase))]
  const hasSkippedRecovery = phase === 'approval' && !lanes.some(policy => frame.lanes[policy]?.chosen)
  const exportOutcome = showOutcome ? {
    schema: 'stress-lab-v1', config,
    decisions: Object.fromEntries(lanes.map(policy => [policy, frame.lanes[policy]?.chosen?.id ?? null])),
    evidence: Object.fromEntries(lanes.map(policy => [policy, {
      proposal: frame.lanes[policy]?.mission?.recovery?.proposal ?? null,
      alerts: frame.lanes[policy]?.mission?.alerts ?? [],
    }])), results,
  } : null

  return <div className="stress-lab" data-testid="stress-lab">
    <header className="page-title stress-title"><div><h1 tabIndex={-1} ref={titleRef}>Stress Lab</h1><p>Change the conditions and compare what each policy can do. Inspect rejected routes before you approve a decision.</p></div><a className="btn secondary" href="#comparison"><ArrowLeft size={16} aria-hidden="true"/>Back to Comparison</a></header>
    <Settings draft={draft} dirty={dirty} error={error} edit={edit} restore={event => { event.currentTarget.form.elements.maxTempC.setCustomValidity(''); load(DEFAULT_STRESS_CONFIG, false) }} onRun={run}/>

    {frame && <>
      <section className="panel stress-timeline" aria-labelledby="stress-playback" data-testid="stress-timeline" data-phase={phase}>
        <header className="panel-head"><div><h2 id="stress-playback" ref={playbackTitle} tabIndex={-1}>Synchronized playback</h2><p className="stress-route">{request && <>{site(request.originId)} <ArrowRight size={14} aria-label="to" role="img"/> {site(request.destinationId)} · </>}{config.mode === 'manual' ? 'Manual approval' : 'Scripted approval'} · {config.weightKg} kg · {config.reservePct}% reserve</p></div></header>
        <div className="section-body stress-timeline-body">
          {dirty && <p className="stress-dirty">This playback uses the previous settings. Run the experiment to apply your edits.</p>}
          <div className="stress-between"><p>Simulator clock <strong className="stress-clock">T+{seconds(frame.atMs)}</strong></p><span className={awaiting ? 'badge orange' : 'badge neutral'} role="status" aria-live={playing && !finalFrame ? 'off' : 'polite'} data-testid="stress-status">{awaiting ? 'Paused for approval' : phase === 'preflight' ? 'Preflight blocked' : hasSkippedRecovery ? 'No approval to apply' : finalFrame ? 'Experiment complete' : phases[phase]}</span></div>
          <label className="stress-scrub">Playback step <span aria-hidden="true">{cursor + 1} / {events.length}</span>
            <input type="range" min="0" max={events.length - 1} value={cursor} onChange={event => seek(Number(event.target.value))} aria-label="Playback step" aria-valuetext={`${cursor + 1} of ${events.length}: ${phases[phase]}, T+${seconds(frame.atMs)}`} />
          </label>
          <ol className="stress-steps" aria-label="Jump to a phase">{distinctPhases.map(step => <li key={step}><button className="btn secondary" type="button" aria-current={phase === step ? 'step' : undefined} onClick={() => seek(events.findIndex(event => event.phase === step))} data-testid={`stress-phase-${step}`}>{phases[step]}</button></li>)}</ol>
          <div className="stress-actions" role="group" aria-label="Playback controls">
            <button className="btn secondary" type="button" disabled={playing || finalFrame} onClick={() => setPlaying(true)} data-testid="stress-play"><Play size={16} aria-hidden="true"/>Play</button>
            <button className="btn secondary" type="button" disabled={!playing} onClick={() => setPlaying(false)} data-testid="stress-pause"><Pause size={16} aria-hidden="true"/>Pause</button>
            <button className="btn secondary" type="button" disabled={cursor === 0 && !playing} onClick={() => seek(0)} data-testid="stress-restart"><RotateCcw size={16} aria-hidden="true"/>Restart</button>
            <button className="btn secondary" type="button" disabled={cursor === 0} onClick={() => seek(cursor - 1)} data-testid="stress-previous">Previous step</button>
            <button className="btn secondary" type="button" disabled={finalFrame} onClick={() => seek(cursor + 1)} data-testid="stress-next">Next step</button>
          </div>
          <p className="muted">Scheduled at T+{seconds(experiment.scenario.atMs)}: {[
            config.drainPct > 0 && `${config.drainPct} percentage points of battery drain`, config.temperatureIncident && 'temperature excursion', config.vibrationIncident && 'vibration excursion',
          ].filter(Boolean).join(' · ') || 'Recovery review without an injected fault'}. Steps show recorded states, not equal time intervals. Review adds no modeled trip time. Restart rewinds; Run experiment starts a new trial.</p>
        </div>
      </section>
      {awaiting && <section className="notice warning stress-approval" aria-labelledby="stress-approval-heading" data-testid="stress-approval-gate">
        <h2 id="stress-approval-heading">Playback paused for approval</h2>
        <p>{dirty ? 'Run the experiment to review and approve choices using your edited settings.' : waiting.length === 1 ? 'Select a feasible option for the paused lane. The other lane does not need approval.' : 'Select a feasible option for each paused lane below. A recommendation is not an approval.'}</p>
        {waiting.some(policy => options[policy].length === 0) && <p>No feasible option is selectable for one of the paused lanes. Adjust settings and run again.</p>}
      </section>}
      <div className="stress-lanes">{lanes.map(policy => <Lane key={policy} policy={policy} lane={frame.lanes[policy]} phase={phase} result={results?.[policy]} config={config} awaiting={awaiting} canChoose={!dirty && waiting.includes(policy)} options={options[policy]} selected={selected[policy]} choose={id => { setSelected(current => ({ ...current, [policy]: id })); setApprovalError('') }}/>)}</div>
      {awaiting && <section className="panel section-body stress-apply" aria-label="Confirm manual approvals">
        <p id="stress-approval-count" className="muted" role="status">{dirty ? 'Run the experiment to apply your edited settings.' : `${selectedCount} of ${waiting.length} paused lanes have a selection.`}</p>
        <button className="btn primary" type="button" disabled={!canApprove} onClick={approve} aria-describedby="stress-approval-count" data-testid="stress-approve">Apply approvals</button>
        {approvalError && <p className="notice danger" role="alert">{approvalError}</p>}
      </section>}
      <footer className="stress-scope">
        <div><p><strong>Fictional simulation.</strong> Hard constraints determine feasibility; ranking orders options that pass. The static policy is a control, not a commercial baseline. Lab capabilities and specimen limits are illustrative, not clinical criteria.</p>
        <p>{Object.entries(LAB_CAPABILITIES).map(([id, values]) => `${site(id)}: ${values.map(value => capabilityName[value] ?? value).join(', ')}`).join(' · ')}.</p></div>
        <div className="stress-actions" role="group" aria-label="Experiment exports">
           <ExportAttribution artifact="skydrop-stress-lab"/>
          <a className="btn secondary" download="stress-config.json" href={jsonUrl(config)} data-testid="stress-export-config"><Download size={16} aria-hidden="true"/>Export config JSON</a>
          {showOutcome ? <a className="btn secondary" download="stress-outcome.json" href={jsonUrl(exportOutcome)} data-testid="stress-export-outcome"><Download size={16} aria-hidden="true"/>Export outcome JSON</a> : <button type="button" className="btn secondary" disabled data-testid="stress-export-outcome"><Download size={16} aria-hidden="true"/>Export outcome JSON</button>}
        </div>
      </footer>
    </>}
  </div>
}
