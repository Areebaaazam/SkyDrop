import { useEffect, useState } from 'react'
import { ArrowRight, BatteryMedium, Clock3, FlaskConical, Pause, Play, RotateCcw } from 'lucide-react'
import { DRONE, SITES } from './api.js'
import { flightDestination, flightTime } from './flight.js'
import FlightMap from './FlightMap.jsx'
import { buildComparison } from './signature-comparison.js'
import './comparison-ui.css'

const policies = {
  static: { name: 'Static policy', detail: 'Checks the original path only' },
  adaptive: { name: 'Adaptive policy', detail: 'Checks the original route, alternates, and return' },
}
const steps = {
  plan: 'Plan', dispatch: 'Dispatch', incident: 'Incident', proposal: 'Proposal', approval: 'Approval', arrival: 'Arrival', receipt: 'Receipt',
}
const dwell = { plan: 350, dispatch: 1000, incident: 1450, proposal: 2500, approval: 1450, transit: 320, arrival: 1050 }
const actions = {
  CONTINUE_ORIGINAL: 'Continue to', DIVERT_TO_ALTERNATE_LAB: 'Divert to', RETURN_TO_ORIGIN: 'Return to', ABORT_SIMULATION: 'Stop simulation',
}
const site = id => SITES.find(entry => entry.id === id)?.name ?? id
const seconds = ms => `${(ms / 1000).toFixed(3)} s`
const percent = value => value == null ? '—' : `${value.toFixed(2)}%`
const wh = value => value == null ? '—' : `${value.toFixed(2)} Wh`
const minutes = value => value == null ? '—' : `${value.toFixed(3)} min`
const choiceLabel = candidate => [actions[candidate.action], site(candidate.destinationId)].filter(Boolean).join(' ')

function Lane({ policy, lane, result }) {
  const { mission, chosen } = lane
  const { status, recovery, plan, request, dispatchedAt, arrivedAt } = mission
  const stopped = status === 'aborted'
  const paused = !!recovery?.pausedAt
  const applied = !!recovery?.leg
  const label = stopped ? 'Stopped' : paused ? 'Awaiting approval' : status === 'delivered' ? 'Receipt recorded' : status === 'arrived' ? 'Arrived' : status === 'returned' ? 'Returned' : applied ? 'Recovery approved' : status === 'in_transit' ? 'In transit' : 'Ready to dispatch'
  const tone = stopped ? 'red' : paused ? 'orange' : applied || arrivedAt ? 'green' : 'blue'
  const detail = stopped ? 'No physical landing simulated' : chosen && paused ? choiceLabel(chosen) : policies[policy].detail
  const battery = dispatchedAt ? mission.readings.at(-1).batteryPct : DRONE.initialBatteryPct
  return <section className="comparison-lane" data-policy={policy} aria-label={policies[policy].name}>
    <header className="comparison-lane-head">
      <div><h2>{policies[policy].name}</h2><p>{detail}</p></div>
      <span className={`badge ${tone}`}><i aria-hidden="true"/>{label}</span>
    </header>
    <FlightMap request={request} plan={plan} mission={mission} candidate={chosen}/>
    <dl className="comparison-readouts">
      <div><dt>{!dispatchedAt ? 'Prelaunch battery' : arrivedAt ? 'Landing battery' : 'Battery'}</dt><dd>{percent(battery)}</dd></div>
      <div><dt>{stopped ? 'Arrival' : arrivedAt ? 'Reached' : applied ? 'Approved destination' : chosen?.destinationId ? 'Proposed destination' : 'Original destination'}</dt><dd>{stopped ? 'No arrival' : site(chosen?.destinationId ?? flightDestination(mission))}</dd></div>
      <div><dt>{stopped ? 'Stopped at' : arrivedAt ? 'Arrived at' : 'Flight clock'}</dt><dd>{seconds(stopped ? result.simulatedMs : dispatchedAt ? flightTime(mission) - Date.parse(dispatchedAt) : 0)}</dd></div>
      <div><dt>{stopped || arrivedAt ? 'Modeled trip' : 'Original trip model'}</dt><dd>{stopped ? 'Not completed' : minutes(arrivedAt ? result.modeledMinutes : plan.route.durationMin)}</dd></div>
    </dl>
  </section>
}

function Decision({ policy, lane, reservePct }) {
  const { mission, proposal, chosen } = lane
  const original = proposal?.candidates.find(candidate => candidate.action === 'CONTINUE_ORIGINAL')
  return <section className="comparison-decision" aria-label={`${policies[policy].name} decision`}>
    <h3>{policies[policy].name}</h3>
    {mission.handover && <p className="comparison-receipt">{mission.events.find(event => event.title === 'Receipt recorded').detail}</p>}
    {mission.status === 'aborted' && <p className="comparison-stop">{mission.events.find(event => event.title === 'Aborted').detail} No receipt recorded.</p>}
    {!proposal ? <p className="muted">{mission.recovery?.pausedAt ? 'Both lanes paused at the incident. Advance to Proposal to inspect the recorded options.' : 'Recovery options appear after an incident pauses the flight.'}</p> : <>
      <p>{proposal.explanation}</p>
      {original && <p className="comparison-energy"><strong>{policy === 'static' ? 'Fixed original route remainder' : 'Recalculated route to the original lab'}</strong>: {original.distanceKm?.toFixed(3) ?? '—'} km · {wh(original.requiredWh)} required with reserve · {wh(original.availableWh)} available.</p>}
      <ul className="comparison-candidates" aria-label={`${policies[policy].name} candidates`}>
        {proposal.candidates.map(candidate => {
          const picked = candidate.id === chosen?.id
          const state = picked ? mission.recovery.pausedAt ? 'Recommended' : 'Approved' : candidate.feasible ? 'Available' : 'Rejected'
          return <li key={candidate.id} data-picked={picked || undefined}>
            <div><strong>{choiceLabel(candidate)}</strong><span className={`badge ${picked ? mission.recovery.pausedAt ? 'orange' : 'green' : candidate.feasible ? 'neutral' : 'red'}`}>{state}</span></div>
            {candidate.destinationId && <p>{minutes(candidate.durationMin)} for this leg · <strong>{percent(candidate.landingPct)}</strong> projected landing</p>}
            {candidate.rejectionReasons.length > 0 && <p>{candidate.rejectionReasons.map(reason => reason === 'INSUFFICIENT_ENERGY' ? `Insufficient energy to preserve ${reservePct}% reserve` : reason.toLowerCase().replaceAll('_', ' ')).join(' · ')}</p>}
          </li>
        })}
      </ul>
    </>}
  </section>
}

export default function SignatureComparison({ titleRef } = {}) {
  const [{ scenario, frames, results, reservePct, beforeIncident }] = useState(buildComparison)
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(false)
  const frame = frames[cursor]
  const finished = cursor === frames.length - 1
  const activeStep = frames.slice(0, cursor + 1).findLast(frame => frame.phase !== 'transit').phase
  const incident = frame.lanes.static.mission.events.find(event => event.title === 'Recovery incident')

  useEffect(() => {
    if (!playing || finished) return
    const timer = setTimeout(() => {
      setCursor(cursor + 1)
      if (cursor === frames.length - 2) setPlaying(false)
    }, dwell[frame.phase])
    return () => clearTimeout(timer)
  }, [cursor, finished, frame.phase, frames.length, playing])

  function seek(index) {
    setPlaying(false)
    setCursor(index)
  }

  return <div className="comparison">
    <header className="page-title comparison-title">
      <div><h1 tabIndex={-1} ref={titleRef}>Same mission. Different decisions.</h1><p>One mission, two policies. Watch the same battery drain change each flight.</p></div>
      <div className="comparison-controls" role="group" aria-label="Comparison playback">
        <button type="button" className="btn primary" disabled={playing} onClick={() => { if (finished) setCursor(0); setPlaying(true) }}><Play size={17} aria-hidden="true"/>{cursor > 0 && !finished && !playing ? 'Resume' : 'Run comparison'}</button>
        <button type="button" className="btn secondary" disabled={!playing} onClick={() => setPlaying(false)}><Pause size={17} aria-hidden="true"/>Pause</button>
        <button type="button" className="btn secondary" disabled={!playing && cursor === 0} onClick={() => seek(0)}><RotateCcw size={16} aria-hidden="true"/>Restart</button>
      </div>
    </header>

    <section className="comparison-clock" aria-label="Synchronized timeline">
      <div className="comparison-scenario">
        <p><strong>{site(scenario.request.originId)} <ArrowRight size={15} aria-label="to"/> {site(scenario.request.destinationId)}</strong><span><FlaskConical size={15} aria-hidden="true"/>{scenario.request.weightKg} kg payload · {reservePct}% reserve</span></p>
        <p><span>Simulation clock</span><strong><Clock3 size={16} aria-hidden="true"/> T+{seconds(frame.atMs)}</strong></p>
      </div>
      <ol className="comparison-steps" aria-label="Jump to a comparison step">
        {frames.map(({ phase }, index) => steps[phase] && <li key={phase}><button type="button" aria-current={phase === activeStep ? 'step' : undefined} onClick={() => seek(index)}>{steps[phase]}</button></li>)}
      </ol>
      <p className="comparison-incident" data-occurred={!!incident}>
        <span>{incident ? 'Battery drain recorded' : 'Scheduled battery drain'} <strong>{scenario.incidents[0].drainPct} percentage points</strong></span>
        <span>{incident ? <time dateTime={incident.at}>T+{seconds(Date.parse(incident.at) - Date.parse(frame.lanes.static.mission.dispatchedAt))} · {incident.at.slice(11, 23)} UTC</time> : <>at T+{seconds(scenario.atMs)}</>}</span>
      </p>
      <p className="comparison-status" role="status">{steps[activeStep]}{finished ? ' · Comparison complete' : ''}</p>
    </section>

    <div className="comparison-lanes">
      {Object.keys(policies).map(policy => <Lane key={policy} policy={policy} lane={frame.lanes[policy]} result={results[policy]}/>)}
    </div>

    <section className="comparison-evidence" aria-labelledby="comparison-evidence-title">
      <h2 id="comparison-evidence-title">Decision evidence</h2>
      {incident && <p className="comparison-observation">Both lanes recorded <strong>{percent(frame.lanes.static.mission.readings.findLast(reading => reading.at === incident.at).batteryPct)}</strong> after the drain. The last scheduled reading before it was <strong>{percent(beforeIncident.static.readings.at(-1).batteryPct)}</strong>.</p>}
      <div className="comparison-decisions">
        {Object.keys(policies).map(policy => <Decision key={policy} policy={policy} lane={frame.lanes[policy]} reservePct={reservePct}/>)}
      </div>
    </section>
    <footer className="comparison-scope">
      <p><strong>Experimental simulation, not a commercial baseline.</strong> Both lanes use the same synthetic benchmark case. The static policy is a control, not a commercial product. The demo scripts the operator’s approval after showing each recommendation. No real flights, clinical validation, or sample acceptance are represented.</p>
      <p>The static policy evaluates the unflown portion of its original route. The adaptive policy generates candidate routes from the incident position. Both use the same propulsion and reserve model, so different route lengths can require different energy even when the destination is the same.</p>
      <a href="#stress-lab">Open the stress-test lab <ArrowRight size={15} aria-hidden="true"/></a>
      <a href="#benchmark">Open the benchmark <ArrowRight size={15} aria-hidden="true"/></a>
    </footer>
  </div>
}
