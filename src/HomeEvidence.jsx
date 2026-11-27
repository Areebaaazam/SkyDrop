import { useEffect, useRef } from 'react'
import { ArrowUpRight } from 'lucide-react'
import evidence from './signature-evidence.json'
import './signature-ui.css'

export default function HomeEvidence() {
  const panel = useRef(null)
  useEffect(() => {
    if (!window.IntersectionObserver) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      entry.target.dataset.revealed = 'true'
      observer.disconnect()
    }, { threshold: .15 })
    observer.observe(panel.current)
    return () => observer.disconnect()
  }, [])
  const stats = [
    [evidence.paired, 'Paired synthetic scenarios'],
    [evidence.initiallyFeasible, 'Initially feasible missions'],
    [`+${evidence.relativeGainPct.toFixed(2)}%`, 'Relative improvement in simulated deliveries'],
    [`+${evidence.additionalDeliveries}`, 'Additional simulated laboratory deliveries'],
    [evidence.verifiedTests, 'Verified passing automated tests'],
  ]
  return <section className="signature-evidence" ref={panel} aria-labelledby="signature-evidence-heading">
    <div className="signature-evidence-copy"><h2 id="signature-evidence-heading">Designed for disruption. Tested against it.</h2>
      <p>Controlled synthetic experiments compare identical missions under two policies. They do not measure field performance or clinical outcomes.</p>
      <div className="judge-experience-links"><a href="#comparison">Watch the comparison <ArrowUpRight size={16} aria-hidden="true"/></a><a href="#benchmark">Explore the benchmark <ArrowUpRight size={16} aria-hidden="true"/></a></div>
      <div className="entrance-benchmark" aria-label="Simulated laboratory deliveries, out of the initially feasible missions">
        {[[evidence.staticDeliveries, 'Static policy'], [evidence.adaptiveDeliveries, 'Adaptive policy']].map(([value, label]) => <div key={label}>
          <span>{label}</span><strong>{value} / {evidence.initiallyFeasible}</strong>
          <meter min={0} max={evidence.initiallyFeasible} value={value} aria-label={`${label} deliveries`}/>
        </div>)}
      </div>
    </div>
    <dl className="signature-evidence-stats">{stats.map(([value, label]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>
}
