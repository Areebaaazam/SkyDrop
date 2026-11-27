import { useId, useState } from 'react'
import { ArrowDownToLine, TriangleAlert } from 'lucide-react'
import './intelligence-ui.css'

const countLabels = [
  ['historical', 'Historical missions'], ['operator', 'Operator examples'],
  ['prepared', 'Prepared demos'], ['seed', 'Synthetic seeds'],
  ['recommendations', 'Recommendations'], ['corrections', 'Corrections'],
]
const evidenceSources = { user: 'Operator mission', seed: 'Synthetic seed' }
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 3 })
const measure = (value, unit) => Number.isFinite(value) ? `${number.format(value)}\u00a0${unit}` : 'Not measured'

export default function IntelligencePanel({ recommendation, counts, useDemo, onDemoChange, onApply, evaluation }) {
  const id = useId()
  const [lastCopied, setLastCopied] = useState(null)
  const copied = lastCopied?.recommendation === recommendation && lastCopied?.useDemo === useDemo
  const { payloadKg, profile, profileSource, relevantCount, neighbors, payloadRange, warnings, explanation } = recommendation ?? {}
  const hasPayload = Number.isFinite(payloadKg)

  return <section className="panel planning-intelligence" aria-labelledby={`${id}-heading`}>
    <header className="panel-head">
      <div><h2 id={`${id}-heading`}>SkyDrop Intelligence</h2><p>Payload and sensor limits for the simulation draft</p></div>
    </header>
    <div className="section-body planning-intelligence-body">
      <div className="planning-intelligence-mode">
        <label><input type="checkbox" checked={useDemo} onChange={event => onDemoChange(event.target.checked)} aria-describedby={`${id}-mode`}/>Use synthetic demo examples</label>
        <p id={`${id}-mode`} role="status">{useDemo ? 'Payload evidence: synthetic examples only. Sensor limits are unchanged.' : 'Payload evidence: eligible operator missions only. Prepared demos are excluded.'}</p>
      </div>

      {recommendation ? <>
        <div className="planning-intelligence-readouts">
          <div key={hasPayload ? 'estimate' : 'empty'} data-payload={hasPayload ? 'estimated' : undefined}>
            <h3>Payload</h3>
            <strong>{hasPayload ? measure(payloadKg, 'kg') : 'No estimate'}</strong>
            <span className={`badge ${hasPayload ? 'blue' : 'orange'}`}>{hasPayload ? 'Similar examples' : 'Insufficient evidence'}</span>
            <p>{explanation.payload}</p>
            {payloadRange && <p>Example range: {number.format(payloadRange.min)}–{measure(payloadRange.max, 'kg')}</p>}
          </div>
          <div>
            <h3>Sensor limits</h3>
            <strong>{number.format(profile.minTempC)}–{measure(profile.maxTempC, '°C')} <span className="muted">/</span> ≤&nbsp;{measure(profile.maxVibrationG, 'g')}</strong>
            <span className="badge neutral">{profileSource === 'approved' ? 'Approved simulation profile' : 'Configured simulation profile'}</span>
            <p>{explanation.profile}</p>
          </div>
        </div>

        {warnings.length > 0 && <div className="notice warning planning-intelligence-notice">
          <TriangleAlert size={16} aria-hidden="true"/>
          <ul aria-label="Planning diagnostics">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
        </div>}

        <div className="planning-intelligence-action">
          <button type="button" className="btn secondary" onClick={() => { onApply(); setLastCopied({ recommendation, useDemo }) }} aria-describedby={`${id}-apply`}><ArrowDownToLine size={16} aria-hidden="true"/>Apply suggestions</button>
          <div>
            <p id={`${id}-apply`}>{hasPayload ? 'Copies the payload estimate and limits to the draft.' : 'Copies limits only. Enter the payload manually.'}</p>
            <p role="status">{copied ? 'Copied to draft. Review and confirm the current values separately.' : 'Review and confirm parameters separately.'}</p>
          </div>
        </div>

        <details className="planning-intelligence-evidence">
          <summary>Matching examples ({relevantCount})</summary>
          {neighbors.length > 0 ? <table aria-label="Closest planning examples">
            <thead><tr><th scope="col">Example</th><th scope="col">Payload</th><th scope="col">Match distance</th></tr></thead>
            <tbody>{neighbors.map(neighbor => <tr key={neighbor.key}>
              <th scope="row">{neighbor.id}<small>{evidenceSources[neighbor.source] ?? neighbor.source}</small></th>
              <td>{measure(neighbor.weightKg, 'kg')}</td><td>{number.format(neighbor.distance)}</td>
            </tr>)}</tbody>
          </table> : <p>No comparable examples for this request.</p>}
          {neighbors.length > 0 && <p>Showing {neighbors.length} of {relevantCount} matches. A lower match distance means a closer match; it is not a distance in kilometers.</p>}
        </details>
      </> : <p className="muted">Suggestions are unavailable for this draft.</p>}

      <section className="planning-intelligence-dashboard" aria-labelledby={`${id}-dashboard`}>
        <h3 id={`${id}-dashboard`}>Evidence dashboard</h3>
        <dl aria-label="Dataset and activity totals">
          {countLabels.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{number.format(counts[key])}</dd></div>)}
        </dl>
        <h4>Payload error <span>Operator history only · Mean absolute error (MAE)</span></h4>
        <dl aria-label="Payload evaluation">
          <div><dt>Evaluated examples</dt><dd>{evaluation?.count == null ? 'Not measured' : number.format(evaluation.count)}</dd></div>
          <div><dt>Model MAE</dt><dd>{measure(evaluation?.mae, 'kg')}</dd></div>
          <div><dt>Baseline MAE</dt><dd>{measure(evaluation?.baselineMae, 'kg')}</dd></div>
        </dl>
        <p className="planning-intelligence-evaluation-note">{evaluation?.count ? 'The baseline is the median payload of earlier eligible missions for the same specimen type.' : 'Error is not reported until at least two operator examples can be evaluated. Synthetic examples never count toward this measure.'}</p>
      </section>
    </div>
  </section>
}
