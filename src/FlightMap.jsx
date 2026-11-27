import { lazy, Suspense, useId, useLayoutEffect, useRef, useState } from 'react'
import { Crosshair, Minus, Plus } from 'lucide-react'
import { SITES, ZONES } from './api.js'
import { flightDestination, flightMs, flightRoute, positionAt, splitRoute } from './flight.js'
import { eligibleAlternateIds } from './recovery-planner.js'
import { Attribution } from './Attribution.jsx'
import './map-cinematic.css'
import './isometric-atlas.css'

const IsometricAtlas = lazy(() => import('./IsometricAtlas.jsx').catch(() => ({
  default: ({ fallback }) => fallback('Isometric view unavailable. Showing 2D.'),
})))

// Schematic neighborhoods are display geometry only. Feasibility uses SITES and ZONES.
const districts = [
  'M-15 25 134 20 209 103 150 192 6 167Z', 'M146 -18 309 -9 372 100 303 150 218 102Z',
  'M-16 191 128 199 219 278 175 361 6 318Z', 'M228 108 303 160 379 113 442 176 337 244 229 264 161 196Z',
  'M340 -12 528 -10 542 58 459 119 397 99Z', 'M550 -12 809 -8 818 104 690 114 577 62Z',
  'M577 76 677 128 812 116 818 234 712 256 552 198 517 142Z',
  'M234 280 333 259 450 291 423 372 309 402 190 366Z', 'M-10 345 181 374 291 416 258 463 -8 460Z',
  'M493 226 558 215 710 272 809 251 815 402 695 405 582 377 472 301Z',
  'M451 381 477 320 579 392 698 424 815 419 817 465 405 462Z',
]
const roads = [
  'M-20 172C120 192 144 179 214 105S343 117 392 121 503 77 554 19',
  'M141 -22C115 59 221 66 222 135S192 243 231 284 338 313 391 363 431 438 436 465',
  'M-8 324C154 329 176 370 254 392S397 426 530 381 691 368 814 410',
  'M-10 66C133 51 269 57 333 106S458 175 529 158 664 97 812 109',
  'M-15 241C81 211 154 265 251 274S411 209 516 220 690 287 820 242',
  'M323 -16C341 41 395 138 462 171S522 212 503 262 457 325 470 372 521 433 527 468',
  'M577 -15C547 31 578 90 641 115S690 184 674 231 631 299 631 365 653 418 683 462',
  'M720 -17C737 47 760 94 740 145S724 226 765 281 796 362 779 454',
]
const river = 'M567 -30C535 37 556 70 513 111S429 140 451 187 468 242 424 277 435 350 390 399 330 434 326 470'
const parks = 'M65 50l63-1 38 40-42 52-52-9-25-45Z M273 307l43-17 66 34-42 38-54-7Z M690 291l56-19 29 37-37 40-61-5Z M611 32l50 9 17 33-39 9-48-19Z'
const terrain = { districts, roads, river, parks, zones: ZONES }
const pointsStr = (points) => points.map(point => point.join(',')).join(' ')
const MARKER_MS = 200
const LATE_POLL_MS = 400
const translate = ([x, y]) => `translate(${x} ${y})`

function FlightMarker({ mission, route, paused, stopped }) {
  const marker = useRef(null)
  const motion = useRef({ frame: 0, progress: 0, sample: null })

  useLayoutEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const current = motion.current
    current.reduce = reduce
    function onPreferenceChange() {
      if (!reduce.matches || !current.sample) return
      cancelAnimationFrame(current.frame)
      current.progress = current.sample.progress
      marker.current.setAttribute('transform', translate(current.sample.position))
    }
    reduce.addEventListener('change', onPreferenceChange)
    return () => {
      reduce.removeEventListener('change', onPreferenceChange)
      cancelAnimationFrame(current.frame)
      current.sample = null
    }
  }, [])

  useLayoutEffect(() => {
    const { id, dispatchedAt, recovery, progress, position, status } = mission
    const leg = `${id}/${recovery?.leg?.startedAt ?? dispatchedAt}/${recovery?.revision ?? 0}/${pointsStr(route.points)}`
    const active = status === 'in_transit' && !paused
    const current = motion.current
    const previous = current.sample
    if (previous?.leg === leg && previous.active === active && previous.status === status &&
        previous.progress === progress && previous.position[0] === position[0] && previous.position[1] === position[1]) return

    const at = performance.now()
    current.sample = { at, leg, active, status, progress, position }
    cancelAnimationFrame(current.frame)
    const place = (value, point) => {
      current.progress = value
      marker.current.setAttribute('transform', translate(point))
    }
    if (current.reduce.matches || !active || !previous?.active || previous.leg !== leg ||
        progress <= previous.progress || !Number.isFinite(route.distanceKm) || route.distanceKm <= 0 ||
        at - previous.at > LATE_POLL_MS || (progress - previous.progress) * flightMs(mission) > LATE_POLL_MS) {
      place(progress, position)
      return
    }

    // Interpolate progress, not XY, so every frame follows the validated leg through its waypoints.
    const from = current.progress
    function step(now) {
      const t = Math.max(0, (now - at) / MARKER_MS)
      if (t >= 1) return place(progress, position)
      const value = from + (progress - from) * t
      place(value, positionAt(route, value))
      current.frame = requestAnimationFrame(step)
    }
    current.frame = requestAnimationFrame(step)
  })

  return <g ref={marker} className="drone-marker" data-position={mission.position.join(' ')} data-stopped={stopped} data-paused={paused}>
    <MarkerGlyph paused={paused} stopped={stopped}/>
  </g>
}

function MarkerGlyph({ paused, stopped }) {
  return stopped ? <>
    <rect className="marker-hold" x="-11" y="-11" width="22" height="22" rx="3"/>
    <rect className="marker-stop" x="-3.5" y="-3.5" width="7" height="7" rx="1"/>
  </> : <>
    <circle className="marker-ring" r="17"/>
    <circle className="marker-core" r="11"/>
    <path className="marker-glyph" d={paused ? 'M-2.5-4V4M2.5-4V4' : 'M-6 0H6M0-6V6'}/>
  </>
}

export default function FlightMap({ request, plan, mission, candidate, allowIsometric = false }) {
  const [zoom, setZoom] = useState(1)
  const [isometricSelected, setIsometric] = useState(false)
  const isometric = allowIsometric && isometricSelected
  const uid = useId()
  const origin = SITES.find(site => site.id === request.originId)
  const destination = SITES.find(site => site.id === request.destinationId)
  const points = plan?.route.points ?? []
  const marker = mission?.dispatchedAt && mission.position
  const { pausedAt, leg, originalRemainingPoints, unavailableDestinationIds } = mission?.recovery ?? {}
  const stopped = mission?.status === 'aborted'
  const active = mission?.status === 'in_transit'
  const proposal = active && pausedAt ? candidate : null
  const route = marker ? flightRoute(mission) : null
  const traveled = route ? splitRoute(route, mission.progress, marker) : null
  const reference = !!mission?.recovery || stopped
  const originalUnavailable = unavailableDestinationIds?.includes(destination.id)
  const assessedOriginal = mission?.recovery?.proposal?.candidates.find(option => option.action === 'CONTINUE_ORIGINAL')
  const originalRejected = originalUnavailable || (!stopped && assessedOriginal?.feasible === false)
  const paths = traveled ? [
    ['original', originalRemainingPoints ?? (!leg ? traveled.remaining : null), originalRejected ? 'Original route (rejected)' : reference ? 'Unflown original route (reference)' : 'Original remaining route', originalRejected ? 'rejected' : reference ? 'reference' : 'active'],
    ['approved', leg && !stopped ? traveled.remaining : null, pausedAt ? 'Applied recovery route (paused)' : 'Applied recovery route (remaining)', pausedAt ? 'paused' : 'active'],
    ['completed', leg ? [...leg.completedPoints.slice(0, -1), ...traveled.completed] : traveled.completed, 'Completed path'],
    ['proposal', proposal?.points, proposal?.feasible ? 'Proposed recovery route' : 'Proposed route (not feasible)', proposal?.feasible ? 'proposed' : 'rejected'],
  ].filter(([, path]) => path?.length > 1) : []
  const approved = leg ? SITES.find(site => site.id === flightDestination(mission)) : null
  const activeDestination = approved ?? destination
  const proposed = SITES.find(site => site.id === proposal?.destinationId)
  const alternateIds = isometric ? eligibleAlternateIds(destination.id) : []
  const alternates = SITES.filter(site => alternateIds.includes(site.id))
  const sites = [...new Set([origin, destination, approved, proposed, ...alternates].filter(Boolean))].map(site => {
    const pickup = site === origin
    const alternate = alternateIds.includes(site.id)
    const unavailable = unavailableDestinationIds?.includes(site.id)
    const tone = unavailable ? 'unavailable' : site === approved ? 'applied' : pickup ? 'entry' : site === destination ? 'destination' : site === proposed ? 'proposal' : 'alternate'
    return { ...site, pickup, alternate, unavailable, tone, applied: site === approved, proposed: site === proposed }
  })
  const paused = active && !!pausedAt
  const blocked = plan?.route.directBlocked && `M${origin.x} ${origin.y}L${destination.x} ${destination.y}`
  const mapLabel = stopped ? `Simulation stopped before recording an arrival. Original route from ${origin.name} to ${destination.name}.` :
    `Schematic route from ${origin.name} to ${destination.name}${originalUnavailable ? ' (unavailable)' : ''}.${pausedAt ? ' Simulation paused.' : ''}${approved ? ` Applied recovery destination: ${approved.name}.` : ''}${proposed ? ` Proposed destination: ${proposed.name}${proposal.feasible ? '' : ' (not feasible)'}.` : ''}`
  const mapState = stopped ? 'stopped' : pausedAt ? 'paused' : active ? leg ? 'applied' : 'live' : marker ? 'recorded' : 'preview'
  const statusLabel = { stopped: 'Simulation stopped', paused: 'Simulation paused', applied: 'Recovery route active', live: 'Live simulation', recorded: 'Recorded path', preview: 'Route preview' }[mapState]
  const w = 800 / zoom, h = 440 / zoom
  const cx = marker?.[0] ?? (origin.x + destination.x) / 2
  const cy = marker?.[1] ?? (origin.y + destination.y) / 2
  const view = `${Math.max(0, Math.min(800 - w, cx - w / 2))} ${Math.max(0, Math.min(440 - h, cy - h / 2))} ${w} ${h}`

  const routes = <g className="map-routes" fill="none" strokeLinejoin="round" strokeLinecap="round">
    {traveled ? paths.map(([kind, path, , disposition]) => <polyline key={kind} data-route={kind} data-disposition={disposition} points={pointsStr(path)}/>) : points.length > 1 && <>
      <polyline className="map-route-bed" points={pointsStr(points)}/>
      <polyline className="map-route-preview" points={pointsStr(points)}/>
    </>}
  </g>

  function flatMap(staticFallback = false) {
    return <svg viewBox={staticFallback ? '0 0 800 440' : view} role="img" aria-label={mapLabel}>
        <defs>
          <radialGradient id={`${uid}-field`} cx="49%" cy="45%" r="68%"><stop stopColor="#14263e"/><stop offset="1" stopColor="#080f1c"/></radialGradient>
          <radialGradient id={`${uid}-entry`}><stop className="map-entry-light" stopOpacity=".27"/><stop className="map-entry-light" offset="1" stopOpacity="0"/></radialGradient>
          <radialGradient id={`${uid}-destination`}><stop className="map-destination-light" stopOpacity=".23"/><stop className="map-destination-light" offset="1" stopOpacity="0"/></radialGradient>
          <pattern id={`${uid}-grid`} width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#6c93c2" strokeOpacity=".17"/><path d="M0 0H4M0 0V4" stroke="#8cadde" strokeOpacity=".4"/></pattern>
          <pattern id={`${uid}-blocks`} width="36" height="30" patternUnits="userSpaceOnUse" patternTransform="rotate(-23)"><path d="M0 0H36M0 0V30M0 14H36M17 0V30" stroke="#416184" strokeOpacity=".29" strokeWidth=".9"/><path d="M4 5h8v5H4zm17 12h9v7h-9z" fill="#213953" fillOpacity=".55"/></pattern>
          <pattern id={`${uid}-zone`} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(42)"><path d="M0 0V10" stroke="#f58f90" strokeOpacity=".22" strokeWidth="2.5"/></pattern>
        </defs>
        <rect width="800" height="440" fill={`url(#${uid}-field)`}/>
        {districts.map(d => <path key={d} d={d} fill={`url(#${uid}-blocks)`} stroke="#2a415b" strokeOpacity=".7"/>)}
        <path d={parks} fill="#122b33" stroke="#25464b"/>
        <path d={river} fill="none" stroke="#233c58" strokeWidth="37"/><path d={river} fill="none" stroke="#0c1c32" strokeWidth="34"/>
        {roads.map(d => <path key={d} d={d} fill="none" stroke="#3a536e" strokeOpacity=".71" strokeWidth="1.5"/>)}
        <rect width="800" height="440" fill={`url(#${uid}-grid)`}/>
        <path className="map-field-corners" d="M16 45V16h29m710 0h29v29m0 350v29h-29m-710 0H16v-29"/>
        <g className="district-label"><text x="105" y="81">NORTH PARK</text><text x="624" y="77">EAST DISTRICT</text><text x="101" y="364">CEDAR WEST</text><text x="661" y="368">SOUTH RIDGE</text></g>
        {!stopped && (marker || points.length > 1) && <>
          <circle cx={origin.x} cy={origin.y} r="50" fill={`url(#${uid}-entry)`}/>
          {!unavailableDestinationIds?.includes(activeDestination.id) && (approved || !originalRejected) && <circle cx={activeDestination.x} cy={activeDestination.y} r="50" fill={`url(#${uid}-destination)`}/>}
        </>}
        {blocked && <path className="map-blocked" d={blocked}/>}
        {ZONES.map(({ name, x, y, radius }) => <g key={name}>
          <circle className="map-zone-field" cx={x} cy={y} r={radius}/>
          <circle className="map-zone-boundary" cx={x} cy={y} r={radius} fill={`url(#${uid}-zone)`}/>
          <text x={x} y={y + 10} className="zone-label" textAnchor="middle">EXCLUSION ZONE</text>
        </g>)}
        {routes}
        {sites.map(({ id, x, y, name, tone, pickup, applied, proposed, unavailable }) =>
          <g key={id} data-site={id} data-tone={tone} transform={translate([x, y])}>
            <circle className="site-ring" r="12"/>
            <circle className="site-core" r="5"/>
            {applied && <circle className="site-applied" r="16"/>}
            {proposed && <path className="site-proposed" d="M0-20 20 0 0 20-20 0Z"/>}
            {unavailable && <path className="site-unavailable" d="M-8-8 8 8M-8 8 8-8"/>}
            <text className="site-label" x={pickup ? 14 : -14} y={pickup ? 32 : -23} textAnchor={pickup ? 'start' : 'end'}>{name}</text>
          </g>)}
        {marker && (staticFallback ? <g className="drone-marker" data-position={marker.join(' ')} data-stopped={stopped} data-paused={paused} transform={translate(marker)}>
          <MarkerGlyph paused={paused} stopped={stopped}/>
        </g> : <FlightMarker mission={mission} route={route} paused={paused} stopped={stopped}/>)}
      </svg>
  }

  const fallback = (message) => <>{flatMap(true)}<span className="map-view-status" role="status">{message}</span></>

  return <section className="map-panel map-cinematic panel" data-map-state={mapState} aria-label="Flight map">
    <header className="panel-head"><div><h2>Flight map</h2><p>Fictional sites and airspace</p></div><span className={`badge map-badge${stopped ? ' red' : pausedAt ? ' orange' : ''}`}><i /> {statusLabel}</span></header>
    {allowIsometric && <div className="map-view-options" role="group" aria-label="Map view">
      <button type="button" aria-pressed={!isometric} aria-controls={`${uid}-view`} onClick={() => setIsometric(false)}>2D</button>
      <button type="button" aria-pressed={isometric} aria-controls={`${uid}-view`} onClick={() => setIsometric(true)}>Isometric 3D</button>
    </div>}
    <div id={`${uid}-view`} className="map-canvas" data-atlas={isometric || undefined}>
      {isometric ? <Suspense fallback={fallback('Loading isometric view. Showing 2D.')}>
        <IsometricAtlas terrain={terrain} sites={sites} blocked={blocked} position={marker} paused={paused} stopped={stopped} mapLabel={mapLabel} fallback={fallback}>{routes}</IsometricAtlas>
      </Suspense> : <>
        {flatMap()}
        <div className="map-controls" aria-label="Map zoom">
          <button type="button" title="Zoom in" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => setZoom(n => Math.min(2, n + .25))}><Plus size={17}/></button>
          <button type="button" title="Zoom out" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(n => Math.max(1, n - .25))}><Minus size={17}/></button>
          <button type="button" title="Reset zoom" aria-label="Reset zoom" disabled={zoom === 1} onClick={() => setZoom(1)}><Crosshair size={16}/></button>
        </div>
      </>}
      <span className="map-stamp">SKYDROP TEST SECTOR</span>
    </div>
    <footer className="map-legend">
      {traveled ? paths.map(([kind, , label, disposition]) => <span key={kind}><i className={`legend-${kind}`} data-disposition={disposition}/> {label}</span>) : points.length > 1 && <span><i className="legend-route"/> Planned path</span>}
      {plan?.route.directBlocked && <span><i className="legend-blocked"/> Blocked direct path</span>}
      <span><i className="legend-zone"/> Exclusion zone</span>
      <span><i className="legend-pickup"/> <span className="endpoint-name">{origin.name}</span></span>
      <span><i className="legend-lab" data-disposition={originalUnavailable ? 'rejected' : undefined}/> <span className="recovery-endpoint">{reference && 'Original destination: '}{destination.name}{originalUnavailable && ' (unavailable)'}</span></span>
      {sites.filter(site => site.alternate && !site.applied && !site.proposed).map(({ id, name, unavailable }) => <span key={id}><i className="legend-alternate-site" data-disposition={unavailable ? 'rejected' : undefined}/> <span className="recovery-endpoint">Alternate lab: {name}{unavailable && ' (unavailable)'}</span></span>)}
      {approved && <span><i className="legend-applied-site"/> <span className="recovery-endpoint">{stopped ? 'Previously applied' : 'Applied'} destination: {approved.name}</span></span>}
      {proposed && <span><i className="legend-proposed-site" data-disposition={proposal.feasible ? 'proposed' : 'rejected'}/> <span className="recovery-endpoint">{proposal.action === 'DIVERT_TO_ALTERNATE_LAB' ? 'Proposed alternate' : 'Proposed destination'}: {proposed.name}</span></span>}
      {proposal?.action === 'ABORT_SIMULATION' && <span>Selected stop option has no route</span>}
      {stopped && <span><i className="legend-stopped"/> Last simulated position · No arrival recorded</span>}
    </footer>
    <Attribution compact/>
  </section>
}
