import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw } from 'lucide-react'
import { buildComparison } from './signature-comparison.js'
import { replayTimeline, readReplayMissions, replaySummary } from './mission-replay.js'
import { SITES } from './constraints.js'
import { validDecision, validRecommendation } from './recovery.js'
import { Attribution } from './Attribution.jsx'
import './replay-ui.css'

const fixtureId = 'judge-fixture'
const site = id => SITES.find(item => item.id === id)?.name ?? 'Not recorded'
const metric = (number, digits, unit) => Number.isFinite(number) ? `${number.toFixed(digits)} ${unit}` : 'Not recorded'
const clock = at => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 })
const label = key => key.toLowerCase().replaceAll('_', ' ')

export default function MissionReplay({ titleRef }) {
  const [{ records, error }] = useState(() => {
    try { return { records: readReplayMissions(window.localStorage), error: '' } }
    catch { return { records: [], error: 'Saved missions could not be read. The judge fixture is still available.' } }
  })
  const [selection, setSelection] = useState(fixtureId)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const eventList = useRef(null)
  const fixture = useMemo(() => buildComparison().recordedMission, [])
  const mission = selection === fixtureId ? fixture : records.find(row => row.id === selection) ?? fixture
  const timeline = useMemo(() => replayTimeline(mission), [mission])
  const last = timeline.length - 1
  const running = playing && index < last
  const { event, sample, incident } = timeline[index]
  const summary = useMemo(() => replaySummary(mission), [mission])
  const decision = validDecision(event.decision) ? event.decision : null
  const intelligence = mission.intelligence
  const specialists = decision && intelligence?.decision?.snapshotRevision === decision.snapshotRevision && Array.isArray(intelligence.recommendations)
    ? intelligence.recommendations.filter(validRecommendation) : []
  const proposal = mission.recovery?.proposal
  const prior = proposal?.candidates.find(candidate => candidate.id === proposal.recommendedCandidateId)
  const isFixture = selection === fixtureId

  useEffect(() => {
    if (!running) return
    const timer = setTimeout(() => setIndex(index + 1), 1100)
    return () => clearTimeout(timer)
  }, [running, index])

  useEffect(() => {
    const list = eventList.current
    const active = list.querySelector('[aria-current]')
    if (!active || list.contains(document.activeElement)) return
    const visible = list.getBoundingClientRect()
    const row = active.getBoundingClientRect()
    if (row.top < visible.top) list.scrollTop -= visible.top - row.top
    else if (row.bottom > visible.bottom) list.scrollTop += row.bottom - visible.bottom
  }, [index, selection])

  function jump(next) { setPlaying(false); setIndex(Math.max(0, Math.min(last, next))) }
  function play() {
    if (running) setPlaying(false)
    else {
      if (index === last) setIndex(0)
      setPlaying(true)
    }
  }

  return <>
    <header className="page-title"><div><h1 tabIndex={-1} ref={titleRef}>Mission replay</h1>
      <p>Read-only event playback. No dispatches, edits or interpolated positions.</p></div>
      <a className="btn secondary" href="#comparison">Open comparison</a>
    </header>
    {error && <p className="notice warning" role="status">{error}</p>}
    <section className="panel replay-panel" aria-label="Recorded mission replay">
      <div className="panel-head replay-head"><div><h2>Recorded mission</h2><p>{site(mission.request.originId)} → {site(mission.request.destinationId)}</p></div>
        <label className="replay-select">Replay source<select value={selection} onChange={e => { setSelection(e.target.value); jump(0) }}>
          <option value={fixtureId}>Judge fixture · recorded adaptive run</option>
          {records.map(row => <option key={row.id} value={row.id}>{row.id} · {site(row.request.destinationId)}</option>)}
        </select></label>
      </div>
      <div className="section-body replay-body">
        <div className="replay-transport">
          <div className="replay-controls" role="group" aria-label="Playback controls">
            <button className="btn primary" type="button" onClick={play} disabled={last < 1}>{running ? <Pause size={15} aria-hidden="true"/> : <Play size={15} aria-hidden="true"/>} {running ? 'Pause' : 'Play events'}</button>
            <button className="btn secondary" type="button" onClick={() => jump(index - 1)} disabled={index === 0}><ArrowLeft size={15} aria-hidden="true"/> Previous</button>
            <button className="btn secondary" type="button" onClick={() => jump(index + 1)} disabled={index >= last}>Next <ArrowRight size={15} aria-hidden="true"/></button>
            <button className="btn text-btn" type="button" onClick={() => jump(0)} disabled={index === 0 && !running}><RotateCcw size={15} aria-hidden="true"/> Restart</button>
          </div>
          <p className="muted">{isFixture ? 'Judge fixture · scripted approval' : 'Saved simulator record'}<br/>Playback advances by event, not by elapsed time.</p>
          <label className="replay-scrub">Replay event <span aria-hidden="true">{index + 1} / {timeline.length}</span>
            <input type="range" min="0" max={last} step="1" value={index} onChange={e => jump(Number(e.target.value))} aria-label="Replay event" aria-valuetext={`${index + 1} of ${timeline.length}: ${event.title}`} disabled={last < 1}/>
          </label>
        </div>
        <div className="replay-grid">
          <ol className="replay-events" ref={eventList} aria-label="Recorded events">{timeline.map((row, i) => <li key={`${row.event.at}/${i}`}>
            <button type="button" aria-current={index === i ? 'step' : undefined} onClick={() => jump(i)}><time dateTime={row.event.at}>{clock(row.event.at)}</time><span>{row.event.title}</span>{row.incident && <span className="replay-incident">Incident</span>}</button>
          </li>)}</ol>
          <div className="replay-detail">
            <div role="status" aria-live={running ? 'off' : 'polite'}>
              <p className="muted replay-event-position">Event {index + 1} of {timeline.length} · <time dateTime={event.at}>{clock(event.at)}</time></p>
              <h3>{event.title} {incident && <span className="replay-incident">Incident</span>}</h3>
            </div>
            {isFixture && event.title === 'Recovery approved' && <p className="muted">The fixture’s script applied this approval. No operator input was recorded.</p>}
            <p>{event.detail}</p>
            {decision && <div className="replay-assessment"><strong>Recorded deterministic decision</strong><p>{label(decision.action)} · {decision.reasons.map(label).join(' · ')}</p>
              {specialists.length > 0 && <ul>{specialists.map(row => <li key={row.agentId}>{label(row.agentId)}: {row.message}</li>)}</ul>}
            </div>}
            <div className="replay-reading"><h4>Recorded telemetry</h4><p className="muted">{sample ? `Latest saved sample at or before this event: ${clock(sample.at)}. Events with identical times share that sample.` : 'No telemetry was recorded for this event.'}</p>
              {sample && <dl><div><dt>Temperature</dt><dd>{metric(sample.temperatureC, 1, '°C')}</dd></div><div><dt>Vibration</dt><dd>{metric(sample.vibrationG, 2, 'g')}</dd></div><div><dt>Battery</dt><dd>{metric(sample.batteryPct, 1, '%')}</dd></div></dl>}
            </div>
          </div>
        </div>
        <details className="replay-route-record">
          <summary>Saved routes and outcome</summary>
          <dl><div><dt>Original destination</dt><dd>{site(summary.originalId)}</dd></div><div><dt>Revised destination</dt><dd>{site(summary.revisedId)}</dd></div><div><dt>Recorded arrival</dt><dd>{site(summary.reachedId)}</dd></div><div><dt>Saved mission status</dt><dd className="capitalize">{label(summary.status)}</dd></div></dl>
          {summary.receipt && <p>Laboratory receipt recorded at <time dateTime={summary.receipt.at}>{clock(summary.receipt.at)}</time>.</p>}
          {(summary.planned.length > 1 || summary.approved.length > 1) && <figure><svg viewBox="0 0 800 440" role="img" aria-label="Saved original plan and approved recovery route" fill="none" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
            {summary.planned.length > 1 && <polyline stroke="var(--sky-blue)" points={summary.planned.map(point => point.join(',')).join(' ')} strokeDasharray="16 12"/>}
            {summary.approved.length > 1 && <polyline stroke="var(--sky-teal)" points={summary.approved.map(point => point.join(',')).join(' ')}/>}
          </svg><figcaption>Blue dashed: original plan. Teal: latest approved recovery route. These are saved paths, not reconstructed positions.</figcaption></figure>}
        </details>
        {prior && <details className="replay-recommendation">
          <summary>Latest saved recovery recommendation</summary>
          <p>Revision {proposal.snapshotRevision} · {label(prior.action)}{prior.destinationId ? ` · ${site(prior.destinationId)}` : ''}. {proposal.explanation}</p>
          <p className="muted">This is from the saved mission summary, not necessarily from the selected event. A recommendation is not an approval.</p>
        </details>}
        <p className="muted">Receipt does not imply clinical sample acceptance.</p>
        <Attribution compact/>
      </div>
    </section>
  </>
}
