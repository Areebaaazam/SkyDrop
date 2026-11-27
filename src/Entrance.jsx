import { useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import DroneHero from './DroneHero.jsx'
import HomeEvidence from './HomeEvidence.jsx'
import { Attribution } from './Attribution.jsx'

const sessionKey = 'skydrop.cinematic.wordmark'
const steps = [
  ['Detect', 'Monitor flight constraints and sample conditions.'],
  ['Replan', 'Compare validated options. An operator approves the route.'],
  ['Deliver', 'Record the actual destination and custody.'],
]

export default function Entrance({ resumeHref = '#overview', titleRef }) {
  const [firstView] = useState(() => {
    try { return sessionStorage.getItem(sessionKey) !== 'seen' } catch { return false }
  })
  useEffect(() => {
    if (firstView) { try { sessionStorage.setItem(sessionKey, 'seen') } catch { /* Static entrance remains usable. */ } }
  }, [firstView])
  return <div className="entrance">
    <header className="entrance-header">
      <a className={`entrance-brand${firstView ? ' wordmark-once' : ''}`} href="#intro" aria-label="SkyDrop — Beyond Delivery">
        <img src={`${import.meta.env.BASE_URL}sky-mark.svg`} width="34" height="34" alt=""/>
        <span><strong>SkyDrop</strong><small>Beyond Delivery</small></span>
      </a>
      <div><span className="entrance-mode">Public simulation</span><a className="entrance-skip" href={resumeHref}>Skip intro <ArrowUpRight size={14} aria-hidden="true"/></a></div>
    </header>
    <main className="entrance-main">
      <div className="entrance-hero">
        <div className="entrance-copy">
          <h1 ref={titleRef} tabIndex={-1}>When the route fails, the mission doesn’t have to.</h1>
          <p>Constraint-aware mission recovery for resilient medical drone logistics.</p>
          <div className="entrance-actions">
            <a className="entrance-primary" href={resumeHref}>Enter Mission Control <ArrowRight size={18} aria-hidden="true"/></a>
            <a className="entrance-secondary" href="#judge-demo">Experience the Judge Demo <ArrowUpRight size={16} aria-hidden="true"/></a>
          </div>
        </div>
        <DroneHero/>
      </div>
      <ol className="entrance-sequence" aria-label="Mission workflow">
        {steps.map(([label, description], index) => <li key={label}><span className="sequence-number" aria-hidden="true">0{index + 1}</span><div><h2>{label}</h2><p>{description}</p></div></li>)}
      </ol>
      <HomeEvidence/>
    </main>
    <footer className="entrance-signature"><Attribution/></footer>
  </div>
}
