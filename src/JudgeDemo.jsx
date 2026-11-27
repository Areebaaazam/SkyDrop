import { DEMO_SCENARIOS } from './demo-scenarios.js'
import './demo-ui.css'

export default function JudgeDemo({ onPrepare, startOpen = false }) {
  return <details className="panel judge-demo" open={startOpen || undefined}>
    <summary>Judge demo <span className="muted">Three prepared simulations</span></summary>
    <div className="section-body">
      <p className="muted">Prepare a new mission, evaluate it, then dispatch. The incident runs on the simulation clock. Existing records stay in place.</p>
      <div className="judge-experience-links" aria-label="Judge experiences"><a className="btn text-btn" href="#comparison">Compare static and adaptive recovery</a><a className="btn text-btn" href="#replay">Watch a recorded mission</a><a className="btn text-btn" href="#benchmark">Experimental benchmark</a><a className="btn text-btn" href="#intro">Interactive drone concept</a></div>
      <ul className="demo-grid">{Object.entries(DEMO_SCENARIOS).map(([id, scenario]) => <li key={id}>
        <h3>{scenario.title}</h3>
        <p>{scenario.detail}</p>
        <button className="btn secondary" onClick={() => onPrepare(id)}>Prepare {scenario.title.toLowerCase()}</button>
      </li>)}</ul>
    </div>
  </details>
}
