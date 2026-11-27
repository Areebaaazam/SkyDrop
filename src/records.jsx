import { useId } from 'react'
import { BatteryMedium, ClipboardCheck, Thermometer, TriangleAlert, Waves } from 'lucide-react'
import { DRONE, LAUNCH_ENERGY_WH, SITES } from './constraints.js'
import { flightDestination, flightTime } from './flight.js'
import './telemetry-ui.css'

const statuses = { pending: ['Pending', 'neutral'], blocked: ['Blocked', 'red'], approved: ['Approved', 'green'], in_transit: ['In transit', 'blue'], paused: ['Paused', 'orange'], arrived: ['Arrived', 'green'], delivered: ['Delivered', 'green'], returned: ['Returned', 'neutral'], aborted: ['Aborted', 'red'] }
const timestamp = at => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const fullTime = at => new Date(at).toLocaleString()
const name = id => SITES.find(site => site.id === id)?.name ?? id
export function Status({ status, paused }) { const [label, tone] = statuses[paused ? 'paused' : status]; return <span className={`badge ${tone}`}><i/>{label}</span> }
export function ReviewFlags({ mission }) { return mission.needsMedicalReview || mission.needsOperatorReview ? <span className="review-flags">{mission.needsMedicalReview && <span className="badge orange">Lab review required</span>}{mission.needsOperatorReview && <span className="badge orange">Operator review required</span>}</span> : null }
const numberOrMissing = (value, digits) => Number.isFinite(value) ? value.toFixed(digits) : 'Missing'

function SensorCell({ value, digits, outside }) {
  return <td className={outside ? 'bad' : value === null ? 'muted' : undefined}>{numberOrMissing(value, digits)}{outside && <small>Out of range</small>}</td>
}

const elapsedSeconds = ms => (ms / 1000).toLocaleString(undefined, { maximumFractionDigits: ms < 1000 ? 3 : 1 })
const isRecoveryIncident = event => event.title === 'Recovery incident'
const isRecoveryApproval = event => event.title === 'Recovery approved'
const isAbort = event => event.title === 'Aborted'

function recordedIncidents(mission) {
  return [...mission.alerts.map(({ at, message }) => ({ at, title: 'Sensor event', detail: message })),
    ...mission.events.filter(isRecoveryIncident)].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

function telemetryTimeline(mission) {
  const started = Date.parse(mission.dispatchedAt)
  const readings = mission.readings.map(reading => ({ ...reading, time: Date.parse(reading.at) }))
  const pauses = []
  let pauseStart = null
  for (const event of mission.events) {
    if (isRecoveryIncident(event)) pauseStart ??= Date.parse(event.at)
    if (pauseStart !== null && (isRecoveryApproval(event) || isAbort(event))) {
      pauses.push([pauseStart, Date.parse(event.at)])
      pauseStart = null
    }
  }
  const pausedAt = mission.recovery?.pausedAt
  if (pausedAt) {
    const start = Date.parse(pausedAt)
    pauses.push([start, Math.max(start, Date.now())])
  }
  const stop = mission.events.findLast(isAbort)
  const ended = Math.max(flightTime(mission), readings.at(-1).time, pauses.at(-1)?.[1] ?? started, Date.parse(stop?.at ?? mission.dispatchedAt))
  const sampleTimes = new Set(readings.map(r => r.at))
  const markers = new Map()
  for (const entry of [...recordedIncidents(mission), ...mission.events.filter(isRecoveryApproval)]) {
    if (!sampleTimes.has(entry.at)) continue
    if (!markers.has(entry.at)) markers.set(entry.at, [])
    markers.get(entry.at).push(entry)
  }
  return { readings, started, span: ended - started, pauses: pauses.filter(([start, end]) => end > start), markers }
}

export function Telemetry({ mission }) {
  const { request, readings } = mission
  const timeline = readings.length ? telemetryTimeline(mission) : null
  const firstBattery = readings[0]?.batteryPct
  const dispatchModel = DRONE.initialBatteryPct - LAUNCH_ENERGY_WH / DRONE.capacityWh * 100
  const overheadRecorded = mission.launchOverheadPaid === true && firstBattery?.toFixed(1) === dispatchModel.toFixed(1)
  return <section className="panel telemetry-panel"><header className="panel-head"><div><h2>Flight telemetry</h2><p>Latest simulated readings · {mission.id}</p></div><span className="badge neutral">{readings.length} {readings.length === 1 ? 'reading' : 'readings'}</span></header>
    {timeline ? <><div className="telemetry-grid">
      <Sensor label="Temperature" icon={Thermometer} dataKey="temperatureC" unit="°C" digits={1} limits={[request.minTempC, request.maxTempC]} timeline={timeline}/>
      <Sensor label="Vibration" icon={Waves} dataKey="vibrationG" unit="g" digits={2} limits={[null, request.maxVibrationG]} timeline={timeline}/>
      <Sensor label="Battery" icon={BatteryMedium} dataKey="batteryPct" unit="%" digits={1} limits={[DRONE.reservePct, null]} timeline={timeline}>
        <p className="sensor-note muted">Prelaunch model: {DRONE.initialBatteryPct}%; first reading: {Number.isFinite(firstBattery) ? `${numberOrMissing(firstBattery, 1)}%` : 'Missing'}.{overheadRecorded && ` Modeled launch overhead: ${LAUNCH_ENERGY_WH} Wh.`}</p>
      </Sensor>
    </div><div className="telemetry-key muted">
      <strong>Time since dispatch (s), including pauses</strong>
      {timeline.markers.size > 0 && <span><i className="telemetry-key-event"/>Recorded incident or recovery approval</span>}
      {timeline.pauses.length > 0 && <span><i className="telemetry-key-pause"/>Paused simulation</span>}
    </div></> : <div className="list-empty">Readings are recorded after dispatch.</div>}
  </section>
}

function Sensor({ label, icon: Icon, dataKey, unit, digits, limits, timeline, children }) {
  const id = useId()
  const { readings, started, span, pauses, markers } = timeline
  const [min, max] = limits
  const bounds = [[min, dataKey === 'batteryPct' ? 'Reserve' : 'Lower limit', 'lower'], [max, dataKey === 'vibrationG' ? 'Ceiling' : 'Upper limit', 'upper']].filter(([n]) => n !== null)
  const out = n => n !== null && ((min !== null && n < min) || (max !== null && n > max))
  const values = readings.map(r => r[dataKey]).filter(n => n !== null).concat(bounds.map(([n]) => n))
  const lo = Math.min(...values), hi = Math.max(...values)
  const y = n => hi === lo ? 42 : 70 - 53 * (n - lo) / (hi - lo)
  const x = time => 6 + 256 * (time - started) / (span || 1)
  const connected = i => readings[i - 1]?.[dataKey] != null && readings[i]?.[dataKey] != null && !pauses.some(([start, end]) => readings[i - 1].time < end && readings[i].time > start)
  const last = readings.at(-1)[dataKey]
  const ticks = span > 0 ? [0, span / 2, span] : [0]
  return <div className="sensor"><h3><Icon size={17} aria-hidden="true"/>{label}</h3><div className={`sensor-value ${out(last) ? 'bad' : ''}`}>{numberOrMissing(last, digits)} {last !== null && <small>{unit}</small>}{out(last) && <span className="badge red">Out of range</span>}</div>
    <svg className="sensor-chart" viewBox="0 0 268 80" role="img" aria-labelledby={id}>
      <title id={id}>{`${label} (${unit}) by wall elapsed time, 0 to ${elapsedSeconds(span)} seconds, including pauses`}</title>
      {pauses.map(([start, end]) => <rect key={start} className="sensor-pause" x={x(start)} y="12" width={x(end) - x(start)} height="64"/>)}
      {bounds.map(([n, , kind]) => <path key={kind} className={`sensor-bound ${kind}`} d={`M6 ${y(n)}H262`}/>)}
      <path d={readings.map((r, i) => r[dataKey] === null ? '' : `${connected(i) ? 'L' : 'M'}${x(r.time)} ${y(r[dataKey])}`).join(' ')} fill="none" stroke="var(--blue-ink)" strokeWidth="2"/>
      {readings.map((r, i) => r[dataKey] !== null && (out(r[dataKey]) || i === readings.length - 1 || (!connected(i) && !connected(i + 1))) && <circle key={i} cx={x(r.time)} cy={y(r[dataKey])} r="3" fill={out(r[dataKey]) ? 'var(--red)' : 'var(--blue-ink)'}/>)}
      <path className="sensor-axis-line" d={`M6 76H262${ticks.map(ms => `M${x(started + ms)} 76v4`).join('')}`}/>
      {[...markers].map(([at, entries]) => <g key={at} className="sensor-event" transform={`translate(${x(Date.parse(at))} 0)`}>
        <title>{`${timestamp(at)}: ${entries.map(({ title, detail }) => `${title}: ${detail}`).join(' ')}`}</title>
        <path d="M0 12V76"/><path d="M0 1L5 6L0 11L-5 6Z"/>
      </g>)}
    </svg>
    <div className="sensor-axis muted" aria-hidden="true">{ticks.map(ms => <span key={ms}>{elapsedSeconds(ms)}</span>)}</div>
    <div className="sensor-bounds muted">{bounds.map(([n, title, kind]) => <span key={kind}><i className={kind}/>{title} {n}{unit === '%' ? unit : ` ${unit}`}</span>)}</div>
    {children}
  </div>
}

export function MissionLog({ mission, onHandover }) {
  const { request, events, status, needsMedicalReview, handover, readings, dispatchedAt, arrivedAt } = mission
  const reached = arrivedAt ? name(handover?.destinationId ?? flightDestination(mission)) : null
  const revised = mission.recovery?.leg?.destinationId
  const intendedOnly = status === 'aborted' ? ' (intended only)' : ''
  const paused = !!mission.recovery?.pausedAt
  const incidents = recordedIncidents(mission)
  const outcome = { aborted: 'Aborted; no destination reached', returned: 'Returned to pickup clinic', delivered: 'Lab receipt recorded', arrived: 'Awaiting lab receipt', in_transit: paused ? 'Paused for operator review' : 'In transit', approved: 'Awaiting dispatch', blocked: 'Blocked before dispatch', pending: 'Awaiting checks' }[status]
  return <div className="stack mission-log">
    <div className="split">
      <section className="panel"><header className="panel-head"><div><h2>{mission.id}</h2><p>{request.sampleType} · {request.weightKg} kg</p></div><Status status={status} paused={paused}/></header>
        <div className="section-body stack"><dl className="specs"><div><dt>Pickup clinic</dt><dd>{name(request.originId)}</dd></div><div><dt>Drone</dt><dd>{dispatchedAt ? DRONE.id : 'Not dispatched'}</dd></div><div><dt>Temperature range</dt><dd>{request.minTempC} to {request.maxTempC} °C</dd></div><div><dt>Vibration limit</dt><dd>{request.maxVibrationG} g</dd></div></dl>
          <ReviewFlags mission={mission}/>
          {needsMedicalReview && <div className="notice warning"><TriangleAlert size={18}/><span>Only qualified lab staff can assess sample suitability.</span></div>}
          {incidents.length > 0 && <div><h3>Incident log</h3><ul className="incidents">{incidents.map((event, i) => <li key={i}><time dateTime={event.at}>{fullTime(event.at)}</time><span>{event.detail}</span></li>)}</ul></div>}
        </div>
      </section>
      <section className="panel"><header className="panel-head"><div><h2>Lab handover</h2><p>Receipt does not imply sample acceptance.</p></div><ClipboardCheck size={20}/></header>
        <div className="section-body">{handover ? <><span className="badge green"><i/> Receipt confirmed</span><p>Received by <strong>{handover.recipient}</strong> at <strong>{reached}</strong>.</p><time dateTime={handover.at}>{fullTime(handover.at)}</time></> : status === 'arrived' && onHandover ? <form key={mission.id} className="form" onSubmit={e => { e.preventDefault(); onHandover(new FormData(e.currentTarget).get('recipient')) }}>
          <p>Receiving lab: <strong>{reached}</strong></p><label>Fictional recipient label<input name="recipient" type="text" required pattern=".*\S.*" title="Enter a fictional recipient label with at least one non-space character." maxLength={60} placeholder="Lab Demo" autoComplete="off"/></label><button className="btn primary" type="submit">Confirm lab receipt</button>
        </form> : <p className="muted">{status === 'aborted' ? 'No handover.' : status === 'returned' ? 'No lab handover after return to the pickup clinic.' : 'Receipt becomes available after arrival at a lab.'}</p>}</div>
      </section>
    </div>
    <section className="panel"><header className="panel-head"><div><h2>Chain of custody</h2><p>Transportation events · {mission.id}</p></div></header>
      <dl className="custody-summary section-body">
        <div><dt>Original destination</dt><dd>{name(request.destinationId)}{intendedOnly}</dd></div>
        <div><dt>Revised destination</dt><dd>{revised && revised !== request.destinationId ? `${name(revised)}${intendedOnly}` : 'No change approved'}</dd></div>
        <div><dt>Site reached</dt><dd>{reached ?? 'No site reached'}</dd></div>
        <div><dt>{['aborted', 'returned', 'delivered', 'blocked'].includes(status) ? 'Final outcome' : 'Current outcome'}</dt><dd>{outcome}</dd></div>
      </dl>
      <ol className="timeline">{events.map((event, i) => {
        const tone = isRecoveryApproval(event) ? 'green' : isRecoveryIncident(event) || event.title === 'Sensor event' ? 'orange' : null
        return <li key={i}><time dateTime={event.at}>{fullTime(event.at)}</time><div><strong className={tone ? `badge ${tone}` : undefined}>{event.title}</strong><p>{event.detail}</p></div></li>
      })}</ol>
    </section>
    {readings.length > 0 && <>
      <Telemetry mission={mission}/>
      <section className="panel sensor-history" aria-labelledby="sensor-history-heading">
        <header className="panel-head"><div><h2 id="sensor-history-heading">Sensor history</h2><p>Newest first · Time since dispatch includes pauses</p></div><span className="badge neutral">{readings.length} {readings.length === 1 ? 'reading' : 'readings'}</span></header>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Recorded sensor readings"><table aria-labelledby="sensor-history-heading">
          <thead><tr><th scope="col">Local time</th><th scope="col">Elapsed (s)</th><th scope="col">Temperature (°C)</th><th scope="col">Vibration (g)</th><th scope="col">Battery (%)</th></tr></thead>
          <tbody>{[...readings].reverse().map((r, i) => <tr key={i}>
            <td><time dateTime={r.at}>{timestamp(r.at)}</time></td><td>{elapsedSeconds(Date.parse(r.at) - Date.parse(dispatchedAt))}</td>
            <SensorCell value={r.temperatureC} digits={2} outside={r.temperatureC !== null && (r.temperatureC < request.minTempC || r.temperatureC > request.maxTempC)}/>
            <SensorCell value={r.vibrationG} digits={2} outside={r.vibrationG !== null && r.vibrationG > request.maxVibrationG}/>
            <SensorCell value={r.batteryPct} digits={1} outside={r.batteryPct !== null && r.batteryPct < DRONE.reservePct}/>
          </tr>)}</tbody>
        </table></div>
      </section>
    </>}
  </div>
}
