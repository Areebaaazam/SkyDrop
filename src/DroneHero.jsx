import { useEffect, useId, useRef, useState } from 'react'
import './immersive-ui.css'
import './hero-inspection.css'

const callouts = [
  'Navigation sensor housing', 'Energy system', 'Propulsion system',
  'Temperature monitoring module', 'Medical transport cassette', 'Vibration monitoring module',
]

function drawCallouts(points, leaders, markers) {
  let lines = '', dots = ''
  points.forEach(({ x, y }, i) => {
    const px = ((x + 1) * 500).toFixed(1)
    const py = ((1 - y) * 500).toFixed(1)
    const dock = 180 + (i % 3) * 320
    const top = i < 3
    lines += `M${dock} ${top ? 188 : 812}V${top ? 231 : 769}L${px} ${py}`
    dots += `M${px} ${py}h.01`
  })
  leaders.setAttribute('d', lines)
  markers.setAttribute('d', dots)
}

export default function DroneHero() {
  const plate = useRef(null)
  const canvas = useRef(null)
  const view = useRef(null)
  const leaders = useRef(null)
  const markers = useRef(null)
  const inspectionId = useId()
  const chosen = useRef(false)
  const [enabled, setEnabled] = useState(false)
  const [state, setState] = useState('still')
  const [inspected, setInspected] = useState(false)

  useEffect(() => {
    const automatic = window.matchMedia('(min-width: 900px) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches
    if (!automatic || navigator.connection?.saveData) return
    let idle = 0
    const cancel = () => {
      if (window.cancelIdleCallback) cancelIdleCallback(idle)
      else clearTimeout(idle)
      idle = 0
    }
    const observer = new IntersectionObserver(([entry]) => {
      cancel()
      if (!entry.isIntersecting) return
      const start = () => { observer.disconnect(); if (!chosen.current) setEnabled(true) }
      idle = window.requestIdleCallback ? requestIdleCallback(start, { timeout: 1300 }) : setTimeout(start, 200)
    })
    observer.observe(plate.current)
    return () => { observer.disconnect(); cancel() }
  }, [])

  useEffect(() => {
    if (!enabled) return
    let current = true
    let next = null
    setState('loading')
    const fail = () => { if (current) { setEnabled(false); setInspected(false); setState('failed') } }
    let context
    try {
      const flags = { alpha: true, stencil: false, powerPreference: 'low-power' }
      // failIfMajorPerformanceCaveat alone can still accept a software GPU. Probe a tiny surface.
      const probe = document.createElement('canvas')
      probe.width = probe.height = 2
      const gpu = probe.getContext('webgl2', { ...flags, failIfMajorPerformanceCaveat: true })
      const info = gpu?.getExtension('WEBGL_debug_renderer_info')
      const rendererName = info ? gpu.getParameter(info.UNMASKED_RENDERER_WEBGL) : ''
      const antialias = !!rendererName && !/SwiftShader|Software|llvmpipe/i.test(rendererName)
      gpu?.getExtension('WEBGL_lose_context')?.loseContext()
      context = canvas.current?.getContext('webgl2', { ...flags, antialias })
    } catch { /* Fall back without downloading Three.js. */ }
    if (!context) { fail(); return }
    import('./three/drone-view.js').then(({ mountDrone }) => {
      if (!current || !canvas.current) return
      const linePath = leaders.current, dotPath = markers.current
      next = mountDrone(canvas.current, {
        context,
        onReady: () => { if (current) setState('ready') },
        onLost: fail,
        onInspectPoints: points => drawCallouts(points, linePath, dotPath),
      })
      view.current = next
    }).catch(fail)
    return () => {
      current = false
      view.current = null
      if (next) next.dispose()
      else context.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }, [enabled])

  function point(event) {
    if (event.pointerType !== 'mouse' || !view.current) return
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    view.current.point(2 * (event.clientX - left) / width - 1, 2 * (event.clientY - top) / height - 1)
  }
  const ready = state === 'ready'
  const inspecting = ready && inspected
  return <figure className="entrance-figure drone-exhibit" data-view={state} data-inspecting={inspecting}>
    <div className="entrance-plate" ref={plate} onPointerEnter={point} onPointerMove={point} onPointerLeave={() => view.current?.point(0, 0, false)}>
      <div className="plate-grid" aria-hidden="true"/>
      <svg className="plate-lines" aria-hidden="true" viewBox="0 0 720 500" preserveAspectRatio="none" fill="none">
        <path d="M24 52V24H52m616 0h28v28M24 448v28h28m616 0h28v-28M24 250h22m628 0h22M360 24v22m0 408v22" stroke="currentColor" strokeWidth="1.2"/>
        <ellipse cx="360" cy="250" rx="244" ry="185" stroke="currentColor" strokeOpacity=".6" strokeDasharray="2 6"/>
        <path d="M117 250H603M360 65v370" stroke="currentColor" strokeOpacity=".19" strokeDasharray="4 8"/>
      </svg>
      <img className="drone-still" src={`${import.meta.env.BASE_URL}precision-drone-still.webp`} width="1280" height="854" fetchPriority="high" decoding="async" aria-hidden={ready} alt="Concept rendering of a satin-white and graphite medical quadrotor with a blue-trimmed sample cassette"/>
      {enabled && <canvas ref={canvas} className="drone-canvas" aria-label="Interactive 3D medical drone concept" role="img" aria-hidden={!ready}/>}
      <div className="drone-inspection" id={inspectionId} aria-hidden={!inspecting}>
        <svg className="inspection-leaders" aria-hidden="true" viewBox="0 0 1000 1000" preserveAspectRatio="none" fill="none" stroke="currentColor">
          <path ref={leaders} strokeOpacity=".66"/>
          <path ref={markers} strokeWidth="4" strokeLinecap="round"/>
        </svg>
        <ul className="inspection-labels" role="list" aria-label="Illustrative hardware locations">
          {callouts.map(label => <li key={label}>{label}</li>)}
        </ul>
      </div>
    </div>
    <figcaption><span>{inspecting ? 'Concept hardware' : 'Concept visualization'} <i aria-hidden="true">/</i> {inspecting ? 'Simulated telemetry only' : 'No physical aircraft'}</span>
      {ready ? <span className="exhibit-controls">
        <button type="button" aria-pressed={inspecting} aria-controls={inspectionId} onClick={() => { view.current?.inspect(!inspected); setInspected(!inspected) }}>Inspect payload</button>
        <button type="button" onClick={() => { chosen.current = true; setEnabled(false); setInspected(false); setState('still') }}>Use still image</button>
      </span> : state === 'still' && <span className="exhibit-controls"><button type="button" onClick={() => { chosen.current = true; setEnabled(true) }}>Enable 3D</button></span>}
      {(state === 'loading' || state === 'failed') && <span className="exhibit-status" role="status">{state === 'loading' ? 'Opening 3D concept…' : '3D unavailable · showing concept image'}</span>}
    </figcaption>
  </figure>
}
