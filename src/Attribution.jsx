import './attribution.css'

const credit = 'SkyDrop © 2026 | Developed by TechRookies'
const disclaimer = 'Simulated flights only · Not for navigation'

export function Attribution({ compact = false }) {
  return <span className={`project-signature${compact ? ' project-signature-compact' : ''}`}>
    <img src={`${import.meta.env.BASE_URL}sky-mark.svg`} alt="" width="16" height="16" />
    <span>{compact ? <><strong>SkyDrop</strong> <span>· {disclaimer}</span></> : credit}</span>
  </span>
}

export function ExportAttribution({ artifact }) {
  function download() {
    const note = `${credit}\n${disclaimer}\nResearch prototype · Frozen simulation checkpoint 27b50b4\nArtifact: ${artifact}\nAttribution generated (UTC): ${new Date().toISOString()}\n`
    const link = document.createElement('a')
    link.download = `${artifact}-attribution.txt`
    link.href = `data:text/plain;charset=utf-8,${encodeURIComponent(note)}`
    link.click()
  }
  return <button type="button" className="btn secondary" onClick={download}>Export attribution</button>
}
