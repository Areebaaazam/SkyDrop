import { memo, useEffect, useRef, useState } from 'react'
import { ArrowRight, CircleAlert, Download, Play } from 'lucide-react'
import { SITES } from './constraints.js'
import { Attribution, ExportAttribution } from './Attribution.jsx'
import './benchmark-ui.css'

const policies = [['static', 'Static'], ['adaptive', 'Adaptive']]
const outcomes = {
  delivered: ['Delivered', 'green'], returned: ['Returned', 'blue'],
  stopped: ['Stopped', 'orange'], preflight_blocked: ['Preflight blocked', 'red'],
}
const actions = {
  CONTINUE_ORIGINAL: 'Continue to original lab', DIVERT_TO_ALTERNATE_LAB: 'Divert to alternate lab',
  RETURN_TO_ORIGIN: 'Return to origin', ABORT_SIMULATION: 'Stop simulation',
}
const incidents = {
  temperature: 'Temperature excursion', vibration: 'Vibration spike',
  moderate_drain: 'Moderate battery drain', battery: 'Critical battery depletion',
  destination_unavailable: 'Original lab unavailable', alternate_unavailable: 'Alternate lab unavailable',
}
const codeLabel = code => /^[A-Z0-9_]+$/i.test(code) ? code[0].toUpperCase() + code.slice(1).toLowerCase().replaceAll('_', ' ') : code
const reasonText = reasons => reasons.map(codeLabel).join('; ')
const siteName = id => SITES.find(site => site.id === id)?.name ?? id
const target = id => id ? ` · ${siteName(id)}` : ''
const actionText = ({ action, destinationId }) => `${actions[action] ?? codeLabel(action)}${target(destinationId)}`
const number = (value, unit = '') => Number.isFinite(value) ? `${Number(value.toFixed(1))}${unit}` : 'N/A'
const rate = value => Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : 'N/A'
const signed = (value, digits = 0, unit = '') => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${value.toFixed(digits)}${unit}` : 'N/A'
const elapsed = ms => number(Number.isFinite(ms) ? ms / 1000 : null, ' s')
const incidentText = ({ kind, drainPct }) => {
  const label = incidents[kind] ?? codeLabel(kind)
  return Number.isFinite(drainPct) ? `${label} (${number(drainPct, ' percentage points')})` : label
}
const outcomeText = policy => `${outcomes[policy.outcome][0]}${target(policy.destinationId)}`
const outcomeDiffers = ({ static: a, adaptive: b }) => a.outcome !== b.outcome || a.destinationId !== b.destinationId
const scenarioFilters = [
  ['all', 'All scenarios', () => true],
  ['outcome', 'Different outcomes', pair => pair.static.outcome !== pair.adaptive.outcome],
  ['endpoint', 'Same outcome, different endpoints', pair => pair.static.outcome === pair.adaptive.outcome && outcomeDiffers(pair)],
  ['blocked', 'Blocked at preflight', pair => pair.static.outcome === 'preflight_blocked'],
]

const counts = [
  ['Initially feasible', 'initiallyFeasible'], ['Preflight blocked', 'preflightBlocked'],
  ['Deliveries', 'deliveries'], ['Original lab deliveries', 'originalDeliveries'],
  ['Alternate lab deliveries', 'alternateDeliveries'], ['Returns', 'returns'], ['Stops', 'stops'],
  ['Recovery successes', 'recoverySuccesses'], ['Recovery-eligible scenarios', 'recoveryEligible'],
  ['Completed reserve violations', 'completedReserveViolations'], ['Authorized reserve violations', 'authorizedReserveViolations'],
  ['Incidents below reserve', 'incidentBelowReserve'], ['Medical reviews', 'medicalReviews'], ['Operator reviews', 'operatorReviews'],
]

function exportJson(result) {
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(result, null, 2)}\n`], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'skydrop-benchmark.json'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const chartOutcomes = [['delivered', 'deliveries'], ['returned', 'returns'], ['stopped', 'stops']]

function OutcomeChart({ metrics }) {
  return <div className="benchmark-outcomes">
    <h3>Outcomes after preflight</h3>
    {policies.map(([id, name]) => {
      const row = metrics[id]
      return <div key={id}>
        <h4>{name} <span>{row.initiallyFeasible} runs</span></h4>
        <div className="benchmark-outcome-track" aria-hidden="true">
          {chartOutcomes.map(([outcome, key]) => row[key] > 0 && <span key={key} data-outcome={outcome} style={{ width: `${row[key] / row.initiallyFeasible * 100}%` }}/>)}
        </div>
        <dl className="benchmark-outcome-counts">
          {chartOutcomes.map(([outcome, key]) => <div key={key} data-outcome={outcome}>
            <dt>{outcomes[outcome][0]}</dt><dd>{row[key]}</dd>
          </div>)}
        </dl>
      </div>
    })}
  </div>
}

function Comparison({ result }) {
  const { metrics, results, totalScenarios } = result
  const baseline = metrics.static
  const adaptive = metrics.adaptive
  const rateChange = Number.isFinite(baseline.deliveryRate) && Number.isFinite(adaptive.deliveryRate)
    ? (adaptive.deliveryRate - baseline.deliveryRate) * 100 : null
  const relative = rateChange !== null && baseline.deliveryRate > 0 ? rateChange / baseline.deliveryRate : null
  const blocked = results.filter(pair => pair.static.outcome === 'preflight_blocked')
  const operatorFlags = blocked.filter(pair => pair.static.operatorReview).length
  const medicalFlags = blocked.filter(pair => pair.static.medicalReview).length

  return <section className="panel" aria-labelledby="benchmark-deliveries">
    <header className="panel-head"><div>
      <h2 id="benchmark-deliveries">Delivery comparison</h2>
      <p>{totalScenarios} synthetic scenario pairs · {baseline.initiallyFeasible} initially feasible · {blocked.length} blocked at preflight</p>
    </div></header>
    <div className="section-body benchmark-columns benchmark-comparison-body">
      <div className="benchmark-headline">
        <h3>Deliveries</h3>
        <div className="benchmark-deliveries">
          {policies.map(([id, name], index) => <div className="benchmark-delivery" data-policy={id} key={id}>
            {index === 1 && <ArrowRight className="benchmark-delivery-arrow" size={24} aria-hidden="true"/>}
            <div>
              <span>{name}</span>
              <strong>{metrics[id].deliveries}</strong>
              <span>{rate(metrics[id].deliveryRate)} of {metrics[id].initiallyFeasible}</span>
            </div>
          </div>)}
        </div>
        <p className="benchmark-change"><strong>{signed(adaptive.deliveries - baseline.deliveries)} deliveries</strong><span>{signed(rateChange, 2)} <abbr title="percentage points">pp</abbr> · {signed(relative, 2, '%')} relative</span></p>
        <p className="muted benchmark-reserve">Authorized reserve violations: <strong>{baseline.authorizedReserveViolations} static, {adaptive.authorizedReserveViolations} adaptive</strong></p>
      </div>
      <OutcomeChart metrics={metrics}/>
    </div>
    <p className="benchmark-preflight"><strong>Preflight review flags:</strong> Of the {blocked.length} blocked pairs, {operatorFlags} were flagged for operator review and {medicalFlags} for medical review. Blocked runs did not dispatch and are excluded from delivery rates and the outcome chart.</p>
  </section>
}

function Summary({ metrics, paired }) {
  return <section className="panel" aria-labelledby="benchmark-metrics">
    <header className="panel-head"><div><h2 id="benchmark-metrics">Policy metrics</h2><p>Recovery rate counts deliveries among cases where the original route became infeasible. Modeled flight times include only the {paired.bothDelivered} pairs with deliveries under both policies. Landing battery includes deliveries and returns.</p></div></header>
    <div className="table-wrap benchmark-table"><table aria-labelledby="benchmark-metrics">
      <thead><tr><th scope="col">Metric</th>{policies.map(([id, name]) => <th scope="col" key={id}>{name}</th>)}</tr></thead>
      <tbody>
        <tr><th scope="row">Recovery rate</th>{policies.map(([id]) => <td key={id}>{rate(metrics[id].recoveryRate)}<small>{metrics[id].recoverySuccesses} of {metrics[id].recoveryEligible}</small></td>)}</tr>
        {counts.map(([label, key]) => <tr key={key}><th scope="row">{label}</th>{policies.map(([id]) => <td key={id}>{metrics[id][key]}</td>)}</tr>)}
        {[
          ['Modeled flight time (matched deliveries)', paired.matchedModeledMinutes, ' min'],
          ['Landing battery', { static: metrics.static.landingBattery, adaptive: metrics.adaptive.landingBattery }, '%'],
        ].map(([label, rows, unit]) => <tr key={label}>
          <th scope="row">{label}</th>
          {policies.map(([id]) => {
            const { mean, median, count } = rows[id]
            return <td key={id}>{count > 0 ? <>Mean {number(mean, unit)}<br/>Median {number(median, unit)}</> : 'N/A'}<small>n = {count}</small></td>
          })}
        </tr>)}
      </tbody>
    </table></div>
  </section>
}

function ScenarioPolicy({ name, policy }) {
  const [outcome, tone] = outcomes[policy.outcome]
  return <article className="benchmark-policy">
    <header><h3>{name}</h3><span className={`badge ${tone}`}>{outcome}</span></header>
    <dl className="specs">
      <div><dt>Endpoint</dt><dd>{siteName(policy.destinationId) ?? 'None'}</dd></div>
      <div><dt>Final battery</dt><dd>{number(policy.batteryPct, '%')}</dd></div>
      <div><dt>Modeled flight / sim. elapsed</dt><dd>{number(policy.modeledMinutes, ' min')} / {elapsed(policy.simulatedMs)}</dd></div>
      <div><dt>Reviews flagged</dt><dd>{[policy.medicalReview && 'Medical', policy.operatorReview && 'Operator'].filter(Boolean).join(', ') || 'None'}</dd></div>
    </dl>
    {policy.reasons.length > 0 && <p><strong>Reasons:</strong> {reasonText(policy.reasons)}</p>}
    {policy.choices.length > 0 ? <ol className="benchmark-choices" aria-label={`${name} recovery choices`}>
      {policy.choices.map((choice, i) => <li key={i}>
        <strong>{actionText(choice)}</strong>
        {typeof choice.originalFeasible === 'boolean' && <p className="muted">Original route: {choice.originalFeasible ? 'feasible' : 'not feasible'}{choice.originalReasons.length > 0 && ` (${reasonText(choice.originalReasons)})`}</p>}
        {choice.rejected.length > 0 && <details><summary>Rejected options ({choice.rejected.length})</summary>
          <ul>{choice.rejected.map((option, j) => <li key={j}>{actionText(option)}: {reasonText(option.reasons)}</li>)}</ul>
        </details>}
      </li>)}
    </ol> : <p className="muted">No recovery choice recorded.</p>}
  </article>
}

function Inspector({ results }) {
  const [selectedId, setSelectedId] = useState(() => results.find(outcomeDiffers)?.scenario.id ?? results[0]?.scenario.id)
  const [filter, setFilter] = useState('all')
  const matches = results.filter(scenarioFilters.find(([id]) => id === filter)[2])
  const selected = matches.find(result => result.scenario.id === selectedId) ?? matches[0]
  const scenario = selected?.scenario
  return <section className="panel" aria-labelledby="benchmark-inspector">
    <header className="panel-head"><div><h2 id="benchmark-inspector">Scenario inspector</h2><p>Compare both decisions for the same inputs.</p></div></header>
    <div className="section-body stack">
      <div className="form benchmark-filters">
        <label>Filter scenarios<select value={filter} onChange={event => setFilter(event.target.value)}>
          {scenarioFilters.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label>Scenario<select disabled={!scenario} value={scenario?.id ?? ''} onChange={event => setSelectedId(event.target.value)}>
          {!scenario && <option value="">No matching scenarios</option>}
          {matches.map(({ scenario }) => <option key={scenario.id} value={scenario.id}>{scenario.id}</option>)}
        </select></label>
      </div>
      <p className="benchmark-match-count muted" role="status">{matches.length} of {results.length} scenarios</p>
      {scenario ? <>
        <div className="benchmark-scenario">
          <strong>{siteName(scenario.request.originId)} → {siteName(scenario.request.destinationId)}</strong>
          <p className="muted">{scenario.request.sampleType} · {scenario.request.weightKg} kg</p>
          <p>{selected.static.outcome === 'preflight_blocked' ? 'No incidents were applied because neither policy dispatched.' : scenario.incidents.length ? <><strong>Scheduled incidents at {elapsed(scenario.atMs)}:</strong> {scenario.incidents.map(incidentText).join('; ')}</> : 'No injected incidents.'}</p>
          <p>{outcomeDiffers(selected) ? <><strong>Static:</strong> {outcomeText(selected.static)}. <strong>Adaptive:</strong> {outcomeText(selected.adaptive)}.</> : 'Both policies recorded the same outcome and endpoint.'}</p>
        </div>
        <div className="benchmark-policy-grid">{policies.map(([id, name]) => <ScenarioPolicy key={`${scenario.id}:${id}`} name={name} policy={selected[id]}/>)}</div>
      </> : <p>No scenarios match this filter. Choose another filter to continue.</p>}
    </div>
  </section>
}

export default memo(function Benchmark() {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)
  const workerRef = useRef(null)
  useEffect(() => () => workerRef.current?.terminate(), [])

  function run() {
    if (workerRef.current) return
    setError(''); setRunning(true)
    function finish({ result: next, error: message }) {
      workerRef.current?.terminate(); workerRef.current = null
      if (next) setResult(next)
      setError(message ?? ''); setRunning(false)
    }
    try {
      const worker = new Worker(new URL('./benchmark-worker.js', import.meta.url), { type: 'module' })
      workerRef.current = worker
      worker.onmessage = ({ data }) => finish(data)
      worker.onerror = event => { event.preventDefault(); finish({ error: 'The benchmark worker could not start.' }) }
      worker.postMessage(null)
    } catch { finish({ error: 'This browser could not start the benchmark worker.' }) }
  }

  return <>
    <section className="panel" aria-labelledby="benchmark-comparison">
      <header className="panel-head benchmark-toolbar">
        <div>
          <h2 id="benchmark-comparison">Policy comparison</h2>
          <p>Both policies run the same fixed synthetic cases. Static evaluates the original route; adaptive can also evaluate alternatives. The script applies each policy’s recommendation without an operator.</p>
          <p className="benchmark-status" role="status">{running ? 'Running the deterministic scenario pairs…' : result && `Benchmark complete. Compared ${result.totalScenarios} scenario pairs.`}</p>
        </div>
        <div className="benchmark-actions">
          <button className="btn primary" type="button" disabled={running} onClick={run}><Play size={16} aria-hidden="true"/> Run benchmark</button>
          <button className="btn secondary" type="button" disabled={!result} onClick={() => exportJson(result)}><Download size={16} aria-hidden="true"/> Export JSON</button>
          {result && <ExportAttribution artifact="skydrop-benchmark"/>}
        </div>
      </header>
      {error && <div className="section-body"><div className="notice danger" role="alert"><CircleAlert size={18}/>Benchmark could not run: {error}</div></div>}
    </section>
    {result && <>
      <Comparison result={result}/>
      <Attribution compact/>
      <div className="benchmark-results"><Inspector results={result.results}/><Summary metrics={result.metrics} paired={result.paired}/></div>
    </>}
  </>
})
