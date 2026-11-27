import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Activity, ArrowLeft, ArrowRight, BatteryMedium, Box, ChartNoAxesColumn, Check, ChevronRight, CircleAlert, ClipboardList, Clock3, FlaskConical, History, LayoutDashboard, MapPinned, Navigation, Plus, Radio, Route, ShieldCheck, Thermometer, TriangleAlert, Waves } from 'lucide-react'
import Entrance from './Entrance.jsx'
import { Attribution } from './Attribution.jsx'
import { createApi, DEFAULT_REQUEST, DRONE, SITES } from './api.js'
import { flightDestination, flightMs } from './flight.js'
import FlightMap from './FlightMap.jsx'
import IntelligencePanel from './IntelligencePanel.jsx'
import { usePlanningIntelligence } from './use-planning-intelligence.js'
import JudgeDemo from './JudgeDemo.jsx'
import { DEMO_SCENARIOS } from './demo-scenarios.js'
import MissionIntelligence from './MissionIntelligence.jsx'
import { MissionLog, ReviewFlags, Telemetry, Status } from './records.jsx'
import './style.css'
import './recovery-ui.css'
import './cinematic.css'
import './console-cinematic.css'
import './identity-ui.css'
import './functional-ui.css'

const Benchmark = lazy(() => import('./Benchmark.jsx'))
const SignatureComparison = lazy(() => import('./SignatureComparison.jsx'))
const MissionReplay = lazy(() => import('./MissionReplay.jsx'))
const StressLab = lazy(() => import('./StressLab.jsx'))

class ToolBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="notice danger" role="alert">This view could not open. Your mission records have not been changed by opening it. <button type="button" className="btn secondary" onClick={() => location.reload()}>Reload view</button></div>
  }
}
const api = createApi({ getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) })
const preview = api.plan(DEFAULT_REQUEST)
const siteName = id => SITES.find(site => site.id === id)?.name ?? id
const fmt = (value, digits = 1) => value.toFixed(digits)
const nav = [ ['Overview', LayoutDashboard, 'Overview'], ['Flight Planning', Route, 'Plan'], ['Live Monitoring', Radio, 'Monitor'], ['Sample Tracking', FlaskConical, 'Samples'], ['Mission History', History, 'History'], ['Benchmark', ChartNoAxesColumn, 'Bench'] ]
const workspaceLinks = new Set([...nav.map(([name]) => `#${name.toLowerCase().replaceAll(' ', '-')}`), '#judge-demo', '#comparison', '#replay', '#stress-lab'])
const closed = m => ['delivered', 'returned', 'aborted'].includes(m.status)
const pending = m => ['pending', 'approved', 'blocked'].includes(m.status)
const pageFor = fragment => {
  if (!fragment || fragment === '#intro') return -1
  if (fragment === '#comparison') return nav.length
  if (fragment === '#replay') return nav.length + 1
  if (fragment === '#stress-lab') return nav.length + 2
  const i = nav.findIndex(([name]) => `#${name.toLowerCase().replaceAll(' ', '-')}` === fragment)
  return i < 0 ? 0 : i
}

function App() {
  const [fragment, setFragment] = useState(() => location.hash)
  const page = pageFor(fragment)
  const consoleOpen = page >= 0
  const comparisonOpen = page === nav.length
  const replayOpen = page === nav.length + 1
  const stressOpen = page === nav.length + 2
  const liveConsole = consoleOpen && !comparisonOpen && !replayOpen && !stressOpen
  const [missions, setMissions] = useState([])
  const [selected, setSelected] = useState(null)
  const [draft, setDraft] = useState(DEFAULT_REQUEST)
  const [draftVersion, resetDraft] = useState(0)
  const [error, setError] = useState('')
  const titleRef = useRef(null)
  const lastConsole = useRef(null)
  if (lastConsole.current === null) {
    lastConsole.current = '#overview'
    try {
      const saved = sessionStorage.getItem('skydrop.workspace.v1')
      if (workspaceLinks.has(saved)) lastConsole.current = saved
    } catch { /* Navigation still works. */ }
  }
  useEffect(() => {
    if (!workspaceLinks.has(fragment)) return
    lastConsole.current = fragment
    try { sessionStorage.setItem('skydrop.workspace.v1', fragment) } catch { /* Navigation still works. */ }
  }, [consoleOpen, fragment])
  const inFlight = missions.find(m => m.status === 'in_transit')
  const current = missions.find(m => m.id === selected)
  const monitor = inFlight ?? (current?.dispatchedAt ? current : missions.find(m => m.dispatchedAt))
  const tracked = current ?? inFlight ?? missions[0]
  const openPlan = current && pending(current) ? current : null

  const flying = Boolean(inFlight && !inFlight.recovery?.pausedAt)
  useEffect(() => {
    if (!liveConsole) return
    function refresh() { if (!document.hidden) { try { setMissions(api.list()) } catch (e) { setError(e.message) } } }
    const onStorage = event => { if (event.key === null || event.key === 'skydrop.missions.v1') refresh() }
    refresh()
    const id = flying ? setInterval(refresh, 250) : undefined
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('storage', onStorage)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('storage', onStorage)
    }
  }, [liveConsole, flying])

  useEffect(() => {
    const updatePage = () => { setFragment(location.hash); setError(''); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', updatePage)
    return () => window.removeEventListener('hashchange', updatePage)
  }, [])
  const previousFragment = useRef(fragment)
  useEffect(() => {
    if (previousFragment.current === fragment) return
    previousFragment.current = fragment
    const target = titleRef.current ?? document.getElementById('workspace')
    target?.focus({ preventScroll: true })
  }, [fragment])

  function go(i, mission) {
    if (mission) setSelected(mission.id)
    setError('')
    if (i === page) { window.scrollTo(0, 0); titleRef.current?.focus({ preventScroll: true }); return }
    location.hash = nav[i][0].toLowerCase().replaceAll(' ', '-')
    setFragment(location.hash)
  }
  function fresh(request = DEFAULT_REQUEST) { setSelected(null); setDraft(request); resetDraft(v => v + 1); go(1) }
  function act(fn, next) {
    try {
      const mission = fn()
      setMissions(api.list()); setSelected(mission.id); setError('')
      if (next != null) go(next, mission)
    } catch (e) { setError(e.message) }
  }
  if (!consoleOpen) return <Entrance resumeHref={lastConsole.current} titleRef={titleRef}/>
  const subtitle = ['Plan, monitor, and document clinic-to-lab sample transport.', 'Register a sample and check its simulated flight constraints.', 'Follow the simulated flight and its sample conditions.', 'Review sample conditions and confirm lab receipt.', 'Review delivered, returned, and aborted missions and their custody records.', 'Controlled synthetic simulation benchmark — not real-world flight or clinical validation.'][page]

  return <div className="app-shell">
    <a className="skip" href="#workspace" onClick={e => { e.preventDefault(); (titleRef.current ?? document.getElementById('workspace'))?.focus() }}>Skip to workspace</a>
    <aside className="sidebar">
      <a className="brand" href="#intro" aria-label="SkyDrop home"><img src={`${import.meta.env.BASE_URL}sky-mark.svg`} alt=""/><span><strong>SkyDrop</strong><small>Mission control</small></span></a>
      <nav aria-label="Workspace"><span className="nav-label">WORKSPACE</span>{nav.map(([name, Icon, shortName], i) => <a key={name} href={`#${name.toLowerCase().replaceAll(' ', '-')}`} aria-label={name} aria-current={i === page && fragment !== '#judge-demo' ? 'page' : undefined} title={name}><Icon size={19}/><span className="nav-full">{name}</span><span className="nav-short">{shortName}</span>{i === 2 && inFlight && <i className="nav-dot"/>}</a>)}</nav>
      <nav className="review-nav" aria-label="Review and demos"><span className="nav-label">REVIEW &amp; DEMOS</span>{[
        ['#comparison', 'Static vs Adaptive Comparison', 'Compare', Route], ['#stress-lab', 'Stress Lab', 'Stress Lab', FlaskConical],
        ['#replay', 'Mission Replay', 'Replay', History], ['#judge-demo', 'Judge Demo', 'Demo', Navigation],
      ].map(([href, name, short, Icon]) => <a key={href} href={href} aria-label={name} aria-current={fragment === href ? 'page' : undefined} title={name}><Icon size={19}/><span className="nav-full">{name}</span><span className="nav-short">{short}</span></a>)}</nav>
      <div className="sidefoot"><span className="sim-symbol"><Activity size={18}/></span><div><strong>Simulation environment</strong><small>Fictional data only</small></div></div>
    </aside>
    <div className="surface">
      <header className="topbar"><span className="breadcrumb">Operations <ChevronRight size={14}/> <strong>{comparisonOpen ? 'Comparison' : replayOpen ? 'Replay' : stressOpen ? 'Stress Lab' : nav[page][0]}</strong></span><div className="topbar-actions"><a className="back-to-skydrop" href="#intro"><ArrowLeft size={14} aria-hidden="true"/>Back to SkyDrop</a><span className="sim-tag"><span/> Simulation mode</span></div></header>
      <main className="workspace" id="workspace" tabIndex={-1} data-page={page}>
        <p className="notice warning"><span><strong>Use one writable tab.</strong> Close other SkyDrop tabs before running or editing missions. Previews on this site share browser records; simultaneous edits can overwrite each other.</span></p>
        {!comparisonOpen && !replayOpen && !stressOpen && <header className="page-title"><div><h1 tabIndex={-1} ref={titleRef}>{page === 0 ? 'Operations overview' : nav[page][0]}</h1><p>{subtitle}</p></div>{page !== 1 && page !== 5 && <button className="btn primary" onClick={() => fresh()}><Plus size={18}/> New request</button>}</header>}
        {error && <div className="notice danger" role="alert"><CircleAlert size={18}/>{error}</div>}
        {page === 0 && <>
          <div className="metrics" aria-label="Mission counts">
            <Metric icon={ClipboardList} label="Total requests" value={missions.length}/>
            <Metric icon={Radio} label="Active missions" value={inFlight ? 1 : 0} tone="blue"/>
            <Metric icon={Check} label="Completed" value={missions.filter(m => m.status === 'delivered').length} tone="green"/>
            <Metric icon={Clock3} label="Awaiting dispatch" value={missions.filter(m => m.status === 'pending' || m.status === 'approved').length}/>
            <Metric icon={TriangleAlert} label="Alerts in flight" value={inFlight?.alerts.filter(a => a.kind !== 'battery').length ?? 0} tone="orange"/>
          </div>
          <JudgeDemo key={fragment === '#judge-demo' ? 'open' : 'default'} startOpen={fragment === '#judge-demo'} onPrepare={id => act(() => api.registerDemo(id), 1)}/>
          <div className="split overview-grid">
            <FlightMap request={inFlight?.request ?? DEFAULT_REQUEST} plan={inFlight?.plan ?? preview} mission={inFlight}/>
            <section className="panel queue-panel">
              <div className="panel-head"><div><h2>Mission control</h2><p>Simulated fleet</p></div><span className={`badge ${inFlight ? 'blue' : 'green'}`}><i/>{inFlight ? '1 in use' : '1 available'}</span></div>
              <div className="queue-body"><div className="aircraft"><span className="aircraft-icon"><Navigation size={22}/></span><div><strong>{DRONE.id}</strong><small>{inFlight ? `${inFlight.id} ${inFlight.recovery?.pausedAt ? 'paused' : 'in transit'}` : 'Medical transport drone'}</small></div><span className="badge neutral">{inFlight ? 'Busy' : 'Standby'}</span></div>
              <dl className="specs"><div><dt><BatteryMedium size={17}/> {inFlight ? 'Battery' : 'Configured prelaunch battery'}</dt><dd>{inFlight ? (inFlight.readings.at(-1).batteryPct === null ? 'Missing' : `${inFlight.readings.at(-1).batteryPct.toFixed(1)}%`) : `${DRONE.initialBatteryPct.toFixed(1)}%`}</dd></div><div><dt><Box size={16}/> Payload capacity</dt><dd>{DRONE.maxPayloadKg} kg</dd></div><div><dt><ShieldCheck size={17}/> Battery reserve</dt><dd>{DRONE.reservePct}%</dd></div></dl>
              <div className="queue-action">{inFlight ? <><p>Monitor location and sample conditions during transit.</p><button className="btn primary wide" onClick={() => go(2, inFlight)}>Monitor mission <ArrowRight size={17}/></button></> : <><p>Register a sample to check its route, payload, and battery before dispatch.</p><button className="btn secondary wide" onClick={() => fresh()}>Plan a flight <ArrowRight size={17}/></button></>}</div></div>
            </section>
          </div>
          <MissionList title="Recent missions" missions={missions.slice(0, 5)} open={m => go(pending(m) ? 1 : m.status === 'in_transit' ? 2 : 3, m)} action={() => go(4)} emptyText="Requests will appear here once registered."/>
        </>}
        {page === 1 && <>
          <Planning key={draftVersion} mission={openPlan} missions={missions} draft={draft} setDraft={setDraft} inFlight={inFlight} fresh={fresh} act={act}/>
          {missions.some(pending) && <MissionList title="Saved requests" missions={missions.filter(pending)} open={m => go(1, m)} selected={openPlan?.id}/>}
        </>}
        {page === 2 && (monitor ? <LiveMonitoring key={monitor.id} mission={monitor} go={go} act={act}/> : <Empty title="No flights to monitor" description="Evaluate and dispatch a request to start the flight simulator." label="Go to Flight Planning" onClick={() => go(1)}/>)}
        {page === 3 && <>
          <MissionList title="Sample register" missions={missions} open={m => go(3, m)} selected={tracked?.id} emptyText="Register a sample in Flight Planning to start tracking it."/>
          {tracked && <MissionLog mission={tracked} onHandover={recipient => act(() => api.handover(tracked.id, recipient))}/>}
        </>}
        {page === 4 && <MissionHistory missions={missions} current={current} open={m => go(4, m)}/>}
        {(page === 5 || comparisonOpen || replayOpen || stressOpen) && <ToolBoundary key={page}>
          <Suspense fallback={<p className="route-loading" role="status">Opening {comparisonOpen ? 'comparison' : replayOpen ? 'mission replay' : stressOpen ? 'stress lab' : 'benchmark'}…</p>}>
            {comparisonOpen ? <SignatureComparison titleRef={titleRef}/> : replayOpen ? <MissionReplay titleRef={titleRef}/> : stressOpen ? <StressLab titleRef={titleRef}/> : <Benchmark/>}
          </Suspense>
        </ToolBoundary>}
        <footer className="workspace-foot"><a href="#intro">SkyDrop · Beyond Delivery</a><span>Simulated flights only · Not for navigation</span><Attribution/></footer>
      </main>
    </div>
  </div>
}

function Metric({ icon: Icon, label, value, tone = 'neutral' }) { return <div className="metric"><span className={`metric-icon ${tone}`}><Icon size={18}/></span><div><span className="metric-label">{label}</span><strong>{value}</strong></div></div> }

function MissionList({ title, missions, open, action, selected, emptyText }) {
  return <section className="panel records"><header className="panel-head"><h2>{title}</h2>{action && <button className="btn text-btn" onClick={action}>Mission history <ArrowRight size={16}/></button>}</header>
    {missions.length ? <div className="table-wrap"><table><thead><tr><th scope="col">Mission</th><th scope="col">Route</th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">Review</th></tr></thead><tbody>{missions.map(m => <tr key={m.id} data-selected={m.id === selected}>
      <th scope="row"><button className="btn row-link" aria-current={m.id === selected ? 'true' : undefined} onClick={() => open(m)}>{m.id} <ChevronRight size={14}/></button></th>
      <td>{siteName(m.request.originId)} <span className="route-arrow">→</span> {siteName(flightDestination(m))}</td><td className="capitalize">{m.request.priority}</td><td><Status status={m.status} paused={!!m.recovery?.pausedAt}/></td><td>{m.needsMedicalReview || m.needsOperatorReview ? <ReviewFlags mission={m}/> : <span className="muted">None</span>}</td>
    </tr>)}</tbody></table></div> : <div className="list-empty"><ClipboardList size={19}/><div><strong>No missions yet</strong><p>{emptyText}</p></div></div>}
  </section>
}

function MissionHistory({ missions, current, open }) {
  const [filter, setFilter] = useState('all')
  const completed = missions.filter(closed)
  const visible = filter === 'all' ? completed : completed.filter(m => m.status === filter)
  const selected = visible.find(m => m.id === current?.id) ?? visible[0]
  return <>
    <div className="history-toolbar"><label>Flight outcome <select value={filter} onChange={e => setFilter(e.target.value)}>
      <option value="all">All completed flights</option><option value="delivered">Delivered</option>
      <option value="returned">Returned</option><option value="aborted">Stopped</option>
    </select></label><a className="btn secondary" href="#replay">Open Mission Replay <ArrowRight size={16}/></a></div>
    <MissionList title="Transportation records" missions={visible} open={open} selected={selected?.id}
      emptyText={filter === 'all' ? 'Delivered, returned, and stopped flights will appear here.' : 'No records match this outcome. Try All completed flights.'}/>
    {selected && <MissionLog mission={selected}/>}
  </>
}

function Empty({ title, description, label, onClick }) { return <section className="panel big-empty"><MapPinned size={26}/><h2>{title}</h2><p>{description}</p><button className="btn secondary" onClick={onClick}>{label} <ArrowRight size={17}/></button></section> }

function Planning({ mission, missions, draft, setDraft, inFlight, fresh, act }) {
  const request = mission?.request ?? draft
  let plan = mission?.plan
  if (!mission) { try { plan = api.plan(request) } catch { plan = null } }
  const intelligence = usePlanningIntelligence({ missions, draft, distanceKm: plan?.route?.distanceKm, setDraft, enabled: !mission })
  const change = (e, name) => { const input = e.target; intelligence.invalidate(); setDraft({ ...draft, [name]: input.type === 'number' ? (input.value === '' ? '' : input.valueAsNumber) : input.value }) }
  const number = (label, name, min, max) => <label>{label}<input type="number" inputMode="decimal" step="any" min={min} max={max} required value={request[name]} onChange={e => change(e, name)}/></label>
  const select = (label, name, options) => <label>{label}<select value={request[name]} onChange={e => change(e, name)}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
  const sites = kind => SITES.filter(s => s.kind === kind).map(s => [s.id, s.name])
  const dispatchBlocked = mission?.intelligence?.decision.action === 'BLOCK_DISPATCH'
  return <><div className="split planning-grid">
    <div className="stack">{!mission && <IntelligencePanel {...intelligence}/>}<FlightMap request={request} plan={plan}/>{plan && <PlanChecks plan={plan} request={request} previewOnly={!mission}/>}</div>
    <section className="panel"><header className="panel-head"><div><h2>{mission ? mission.id : 'Sample request'}</h2><p>{mission ? 'Registered sample' : 'Defaults are for the demo only'}</p></div>{mission && <Status status={mission.status}/>}</header>
      {mission ? <div className="section-body stack">
        <dl className="specs"><div><dt>Clinic</dt><dd>{siteName(request.originId)}</dd></div><div><dt>Lab</dt><dd>{siteName(request.destinationId)}</dd></div><div><dt>Sample</dt><dd>{request.sampleType}</dd></div><div><dt>Priority</dt><dd className="capitalize">{request.priority}</dd></div><div><dt>Payload</dt><dd>{request.weightKg} kg</dd></div><div><dt>Temperature</dt><dd>{request.minTempC} to {request.maxTempC} °C</dd></div><div><dt>Vibration limit</dt><dd>{request.maxVibrationG} g</dd></div></dl>
        {mission.status === 'pending' && <button className="btn primary wide" onClick={() => act(() => api.evaluate(mission.id))}>Evaluate mission <ArrowRight size={17}/></button>}
        {mission.status === 'approved' && <><button className="btn primary wide" disabled={!!inFlight || dispatchBlocked} onClick={() => act(() => api.dispatch(mission.id), 2)}>Dispatch simulation <Navigation size={17}/></button>{inFlight && !dispatchBlocked && <p className="muted">{DRONE.id} is in use. Dispatch becomes available after arrival or abort.</p>}</>}
        {(mission.status === 'blocked' || dispatchBlocked) && <div className="notice danger"><CircleAlert size={18}/> Dispatch is blocked. Check Mission Intelligence before submitting a revised request.</div>}
        <button className="btn secondary wide" onClick={() => fresh(request)}>Duplicate as new request</button>
      </div> : <form className="form section-body" onSubmit={e => { e.preventDefault(); act(() => intelligence.register(api)) }}>
        {select('Pickup clinic', 'originId', sites('clinic'))}{select('Destination lab', 'destinationId', sites('lab'))}
        <div className="inputs-pair">{select('Sample type', 'sampleType', ['Blood sample','Swab sample','Other sample'].map(v => [v,v]))}{select('Priority', 'priority', [['routine','Routine'], ['urgent','Urgent'], ['critical','Critical']])}</div>
        <div className="inputs-pair">{number('Payload (kg)', 'weightKg', 0, 20)}{number('Vibration limit (g)', 'maxVibrationG', 0, 20)}</div>
        <div className="inputs-pair">{number('Min. temp (°C)', 'minTempC', -30, 50)}{number('Max. temp (°C)', 'maxTempC', -30, 50)}</div>
        <label><span><input className="profile-save-checkbox" type="checkbox" checked={intelligence.saveProfile} onChange={e => intelligence.setSaveProfile(e.target.checked)}/> Save these illustrative limits as a profile for this specimen and lab</span></label>
        <button className="btn secondary wide" type="button" onClick={intelligence.confirm}>Confirm parameters <Check size={17}/></button>
        {intelligence.confirmationIsCurrent && <p role="status" className="muted">Payload and configured limits confirmed. Evaluation is a separate step.</p>}
        {intelligence.error && <p role="alert" className="notice danger">{intelligence.error}</p>}
        <button className="btn primary wide" type="submit" disabled={!intelligence.confirmationIsCurrent}>Register sample <ArrowRight size={17}/></button>
      </form>}
    </section>
  </div><MissionIntelligence assessment={mission?.intelligence}/></>
}

function PlanChecks({ plan, request, previewOnly }) {
  const checks = [ ['Route', plan.checks.route, plan.checks.route ? plan.route.directBlocked ? 'Detour clears the exclusion zone.' : 'No zone conflict on the direct path.' : 'No permitted route found.'], ['Payload', plan.checks.payload, `${request.weightKg} kg / ${DRONE.maxPayloadKg} kg limit`], ['Battery', plan.checks.battery, `${fmt(plan.energy.flightWh)} Wh flight + ${fmt(plan.energy.reserveWh, 0)} Wh reserve / ${fmt(plan.energy.availableWh)} Wh available`] ]
  return <section className="panel"><header className="panel-head"><div><h2>Feasibility checks</h2><p>{previewOnly ? 'Estimate only until evaluated' : 'Simulated constraints'}</p></div><span className={`badge ${plan.feasible ? 'green' : 'red'}`}>{plan.feasible ? 'Checks pass' : 'Checks fail'}</span></header>
    <div className="section-body"><div className="route-stats"><span><strong>{fmt(plan.route.distanceKm)} km</strong> Route distance</span><span><strong>{fmt(plan.route.durationMin, 0)} min</strong> Estimated flight time</span><span><strong>{fmt(plan.energy.landingPct, 0)}%</strong> Estimated landing battery</span></div>
    <ul className="checks">{checks.map(([name, pass, detail]) => <li key={name}>{pass ? <Check className="ok" size={17}/> : <CircleAlert className="bad" size={17}/>}<span><strong>{name} · {pass ? 'Pass' : 'Fail'}</strong>{detail}</span></li>)}</ul></div>
  </section>
}

const recoveryIncidents = { moderate_drain: 'Moderate battery drain', destination_unavailable: 'Active destination unavailable', alternate_unavailable: 'Alternate destination unavailable', battery: 'Critical battery depletion', review: 'Recovery review requested' }

function LiveMonitoring({ mission, go, act }) {
  const [selection, setSelection] = useState(null)
  const decisionRef = useRef(null)
  const { pausedAt, proposal, incident, leg, revision } = mission.recovery ?? {}
  const state = mission.status === 'aborted' ? 'stopped'
    : pausedAt && mission.status === 'in_transit' && proposal?.snapshotRevision === revision ? 'pending'
      : !pausedAt && leg ? 'applied' : 'stale'
  const recommended = proposal?.candidates.find(c => c.id === proposal.recommendedCandidateId)
  const staleSelection = !!selection && selection.revision !== proposal?.snapshotRevision
  const candidate = staleSelection ? null : selection ? proposal?.candidates.find(c => c.id === selection.id) : recommended ?? proposal?.candidates[0]
  const batteryPct = proposal?.candidates[0]?.recommendations.find(r => r.agentId === 'energy')?.evidence.batteryPct
  const review = () => {
    decisionRef.current?.focus({ preventScroll: true })
    decisionRef.current?.scrollIntoView({ block: 'start' })
  }
  const proposalAt = pausedAt ?? mission.events.findLast(event => event.title === (incident === 'battery' ? 'Aborted' : 'Recovery incident'))?.at
  const intelligence = <MissionIntelligence assessment={mission.intelligence} monitoring={mission} recovery={proposal && {
    proposal, proposalAt, recommended, candidate, decisionRef, state, staleSelection, appliedDestination: leg && siteName(leg.destinationId),
    onSelect: id => setSelection({ id, revision: proposal.snapshotRevision }),
    onApprove: id => act(() => api.applyRecovery(mission.id, id, proposal.snapshotRevision)),
  }}/>
  return <>
    <div className="split">
      <div className="stack tracking-map">
        {proposal && <section className="panel recovery-incident" data-state={state} aria-label="Recovery incident">
          <div><TriangleAlert size={18} aria-hidden="true"/><h2>{recoveryIncidents[incident]}</h2></div>
          {state === 'pending' ? <p role="alert" className="recovery-hold-text">Simulation paused at the recorded position. Review the assessed routes before resuming.</p> : <p className="muted">Recorded recovery incident · not a new alert</p>}
          <dl>
            <div><dt>Battery at incident</dt><dd>{Number.isFinite(batteryPct) ? `${fmt(batteryPct, 2)}%` : 'Unavailable'}</dd></div>
            <div><dt>Original destination</dt><dd>{siteName(mission.request.destinationId)}</dd></div>
            <div><dt>{state === 'pending' ? 'Recommended destination' : 'Recommended at assessment'}</dt><dd>{recommended?.destinationId ? siteName(recommended.destinationId) : recommended ? 'Stop simulation' : 'None'}</dd></div>
          </dl>
          <button type="button" className="btn primary" onClick={review}>Review Recovery Decision <ArrowRight size={16}/></button>
        </section>}
        <FlightMap request={mission.request} plan={mission.plan} mission={mission} candidate={state === 'pending' ? candidate : null} allowIsometric/>
      </div>
      <Monitor mission={mission} go={go} act={act}/>
    </div>
    {proposal && intelligence}
    <Telemetry mission={mission}/>
    {!proposal && intelligence}
  </>
}

function Monitor({ mission, go, act }) {
  const { request, status, alerts, progress, recovery } = mission
  const [x, y] = mission.position
  const inTransit = status === 'in_transit'
  const paused = !!recovery?.pausedAt
  const revised = !!recovery?.leg
  const progressLabel = revised ? 'Active leg progress' : 'Flight progress'
  const demo = mission.demo && DEMO_SCENARIOS[mission.demo.id]
  const demoScheduled = inTransit && demo && !mission.demo.firedAt
  const activeLab = SITES.find(site => site.id === flightDestination(mission) && site.kind === 'lab')
  const incidents = paused ? [] : [['temperature', 'Temperature excursion', Thermometer], ['vibration', 'Vibration spike', Waves], ['moderate_drain', 'Moderate battery drain', BatteryMedium]]
  if (!paused && activeLab) incidents.push(['destination_unavailable', 'Destination unavailable', MapPinned])
  if (paused && recovery.proposal.candidates.some(c => c.action === 'DIVERT_TO_ALTERNATE_LAB' && c.destinationAvailable)) incidents.push(['alternate_unavailable', 'Alternate unavailable', MapPinned])
  incidents.push(['battery', 'Low battery', BatteryMedium])
  return <section className="panel"><header className="panel-head"><div><h2>{mission.id}</h2><p>{siteName(request.originId)} → {siteName(flightDestination(mission))}</p></div><Status status={status} paused={paused}/></header>
    <div className="section-body monitor-body">
      <div className="progress-line"><strong>{progressLabel}</strong><span>{fmt(progress * 100, 0)}%</span></div><progress max="1" value={progress} aria-label={progressLabel}/>
      <dl className="specs"><div><dt><Clock3 size={17}/> Sim. time to arrival</dt><dd>{paused ? 'Paused' : inTransit ? `${Math.ceil(flightMs(mission) * (1 - progress) / 1000)} s` : status === 'aborted' ? 'Stopped' : status === 'returned' ? 'Returned' : 'Arrived'}</dd></div><div><dt><MapPinned size={17}/> Position (map units)</dt><dd>{fmt(x, 0)}, {fmt(y, 0)}</dd></div><div><dt><Radio size={17}/> Telemetry</dt><dd>{paused ? 'Simulation paused' : inTransit ? 'Simulated link' : 'Recorded'}</dd></div><div><dt><Box size={17}/> Payload</dt><dd>{request.weightKg} kg</dd></div></dl>
      <div aria-live="polite">{alerts.length > 0 && <div className="notice warning"><TriangleAlert size={17}/><span>Latest recorded sensor alert: {alerts.at(-1).message} <time dateTime={alerts.at(-1).at}>{alerts.at(-1).at.replace('T', ' ').replace('Z', ' UTC')}</time></span></div>}<ReviewFlags mission={mission}/></div>
      {demoScheduled ? <div className="scenarios"><h3>{demo.title} demo</h3><p>The prepared incident will run automatically at {demo.delayMs / 1000} simulated seconds.</p></div> : inTransit && <div className="scenarios"><h3>Test an incident</h3><p>{paused ? 'Additional incidents replace the current proposal.' : 'Inject a simulated incident.'}</p><div className="scenario-buttons">{incidents.map(([kind, label, Icon]) => <button className="btn secondary" key={kind} onClick={() => act(() => api.inject(mission.id, kind))}><Icon size={16}/>{label}</button>)}</div></div>}
      {!inTransit && <button className="btn primary wide" onClick={() => go(3, mission)}>{status === 'arrived' ? 'Go to lab handover' : 'Open sample record'} <ArrowRight size={17}/></button>}
    </div>
  </section>
}

createRoot(document.getElementById('root')).render(<App />)
