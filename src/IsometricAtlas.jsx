import { memo, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Crosshair, Minus, Plus, RotateCcw, RotateCw } from 'lucide-react'
import { SITES } from './constraints.js'

const WIDTH = 1000, HEIGHT = 620
const corners = [[0, 0], [800, 0], [800, 440], [0, 440]]
const signalLevel = 48
const HOME = { yaw: 32, tilt: 42, zoom: 1 }
const CENTER = [400, 220]
const limits = { yaw: [-46, 68], tilt: [31, 57], zoom: [1, 1.4] }
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const radians = value => value * Math.PI / 180
const polygon = points => points.map(point => point.join(',')).join(' ')
const translate = point => `translate(${point.join(' ')})`

// All SVG planes and billboard anchors use the same orthographic basis.
function projection({ yaw, tilt, zoom }, center = CENTER) {
  const s = Math.sin(radians(yaw)), c = Math.cos(radians(yaw))
  const lift = Math.cos(radians(tilt)) * zoom, slope = Math.sin(radians(tilt)) * zoom
  const a = c * zoom, b = s * slope, d = c * slope, e = -s * zoom
  const [cx, cy] = center
  const tx = WIDTH / 2 - a * cx - e * cy, ty = HEIGHT / 2 + 20 - b * cx - d * cy
  return {
    project: ([x, y], z = 0) => [a * x + e * y + tx, b * x + d * y + ty - lift * z],
    plane: (z = 0) => `matrix(${a} ${b} ${e} ${d} ${tx} ${ty - lift * z})`,
    depth: (x, y) => s * x + c * y,
    front: s >= 0,
    yaw: radians(yaw),
  }
}

function useCamera() {
  const [camera, setCamera] = useState(HOME)
  const view = useRef({ current: HOME, target: HOME, frame: 0, time: 0, reduce: null })

  useEffect(() => {
    const state = view.current
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    state.reduce = preference
    function onPreference() {
      if (!preference.matches || !state.frame) return
      cancelAnimationFrame(state.frame)
      state.frame = 0
      setCamera(state.current = state.target)
    }
    preference.addEventListener('change', onPreference)
    return () => {
      preference.removeEventListener('change', onPreference)
      cancelAnimationFrame(state.frame)
      state.frame = 0
    }
  }, [])

  function move(delta, immediate = false) {
    const state = view.current
    const next = delta ? {
      yaw: clamp(state.target.yaw + (delta.yaw ?? 0), ...limits.yaw),
      tilt: clamp(state.target.tilt + (delta.tilt ?? 0), ...limits.tilt),
      zoom: clamp(state.target.zoom + (delta.zoom ?? 0), ...limits.zoom),
    } : HOME
    if (immediate || state.reduce?.matches) {
      cancelAnimationFrame(state.frame)
      state.frame = 0
      state.target = next
      if (Object.keys(next).some(key => state.current[key] !== next[key])) setCamera(state.current = next)
      return
    }
    if (Object.keys(next).every(key => state.target[key] === next[key])) return
    state.target = next
    if (state.frame) return
    state.time = performance.now()
    function damp(now) {
      const weight = 1 - Math.exp(-Math.max(0, now - state.time) / 32)
      state.time = now
      const { target, current } = state
      const yaw = current.yaw + (target.yaw - current.yaw) * weight
      const tilt = current.tilt + (target.tilt - current.tilt) * weight
      const zoom = current.zoom + (target.zoom - current.zoom) * weight
      const settled = Math.abs(yaw - target.yaw) < .08 && Math.abs(tilt - target.tilt) < .08 && Math.abs(zoom - target.zoom) < .001
      setCamera(state.current = settled ? target : { yaw, tilt, zoom })
      state.frame = settled ? 0 : requestAnimationFrame(damp)
    }
    state.frame = requestAnimationFrame(damp)
  }

  return [camera, move]
}

// Fictional footprints and heights; none are inputs to the flight planner.
const blocks = [
  [29, 23, 29, 21, 18], [71, 22, 24, 18, 13], [106, 24, 31, 20, 18], [13, 92, 20, 23, 20], [26, 125, 26, 31, 37],
  [76, 151, 26, 22, 20], [107, 151, 26, 23, 29], [163, 42, 24, 34, 31], [196, 31, 34, 25, 45], [241, 30, 32, 23, 58],
  [281, 36, 23, 24, 31], [235, 79, 29, 22, 26], [275, 84, 24, 19, 42], [307, 104, 21, 21, 29], [347, 20, 40, 29, 51],
  [397, 21, 28, 25, 31], [432, 33, 29, 22, 48], [469, 28, 40, 32, 70], [411, 72, 35, 21, 37], [454, 72, 30, 20, 44],
  [587, 14, 29, 18, 24], [668, 19, 29, 27, 35], [713, 38, 23, 30, 48], [756, 24, 29, 33, 29], [764, 68, 20, 24, 18],
  [702, 133, 27, 27, 43], [763, 133, 21, 29, 33], [716, 174, 35, 25, 57], [668, 176, 31, 22, 24], [765, 181, 21, 26, 31],
  [562, 176, 25, 20, 23], [591, 167, 21, 33, 38], [615, 187, 21, 23, 26], [557, 125, 18, 25, 30], [22, 191, 34, 23, 20],
  [70, 185, 35, 26, 42], [112, 189, 27, 26, 31], [146, 199, 24, 30, 23], [25, 246, 32, 23, 28], [60, 260, 32, 22, 34],
  [101, 278, 22, 25, 25], [131, 283, 29, 23, 16], [34, 295, 44, 21, 16], [253, 169, 25, 32, 43], [284, 158, 23, 19, 28],
  [284, 185, 25, 23, 38], [316, 207, 26, 24, 25], [269, 225, 28, 20, 19], [231, 223, 29, 28, 32], [244, 263, 25, 25, 23],
  [25, 349, 26, 23, 21], [67, 373, 37, 30, 43], [116, 380, 33, 25, 26], [158, 397, 32, 25, 19], [199, 397, 30, 26, 39],
  [228, 351, 29, 28, 36], [262, 377, 29, 18, 27], [302, 373, 26, 32, 45], [338, 383, 19, 19, 19],
  [509, 273, 30, 22, 29], [551, 279, 31, 23, 44], [519, 313, 29, 24, 27], [558, 332, 30, 19, 22], [478, 382, 28, 22, 32],
  [530, 403, 30, 23, 27], [583, 391, 29, 30, 40], [625, 399, 32, 24, 55], [673, 379, 29, 22, 30], [711, 369, 34, 26, 45],
  [762, 361, 22, 25, 34], [696, 420, 25, 12, 16], [751, 420, 29, 12, 20],
].map((size, i) => [...size, i % 5])
const facilities = SITES.map(({ x, y, kind }) => [x - 23, y + 14, 46, 23, 16, kind === 'clinic' ? 5 : 6])
const buildings = [...blocks, ...facilities]
const palettes = [
  ['#657b88', '#384e60', '#4a6572'], ['#938d7c', '#544f47', '#716c5c'], ['#587c83', '#2c5159', '#41666f'],
  ['#8f766b', '#514549', '#694f4e'], ['#7b8c8e', '#445d66', '#5d727a'], ['#a4bcc7', '#4a6381', '#5a8099'], ['#a2c2bf', '#43656a', '#5b8686'],
]

function Building({ size: [x, y, w, d, z, style], camera, uid }) {
  const { project, plane, front } = camera
  const [roof, wall, facade] = palettes[style]
  const a = [x, y], b = [x + w, y], c = [x + w, y + d], e = [x, y + d]
  const sideX = front ? x + w : x
  const outline = [front ? b : a, front ? c : e]
  const side = (start, end, length, tone) => {
    const [sx, sy] = project(start, z), [ex, ey] = project(end, z), [, gy] = project(start)
    return <g transform={`matrix(${(ex - sx) / length} ${(ey - sy) / length} 0 ${(gy - sy) / z} ${sx} ${sy})`}>
      <rect width={length} height={z} fill={tone}/>
      {z > 20 && <rect x="3" y="6" width={length - 6} height={z - 9} fill={`url(#${uid}-windows)`}/>}
    </g>
  }
  const facility = style > 4
  return <g className="atlas-building">
    {side(...outline, d, front ? wall : facade)}
    {side(e, c, w, facade)}
    <g transform={plane(z)}>
      <rect x={x} y={y} width={w} height={d} fill={roof}/>
      <path d={`M${sideX} ${y}H${front ? x : x + w}V${y + d}`} className="atlas-roof-edge"/>
      {facility ? <path className="atlas-facility-roof" d={`M${x + 11} ${y + 11.5}h9m-4.5 -4.5v9m13-7h11m-11 5h11`}/>
        : style % 2 === 0 ? <rect x={x + 5} y={y + 5} width={w * .4} height={d - 10} className="atlas-rooftop"/>
          : <path className="atlas-roof-seam" d={`M${x + 3} ${y + d / 2}h${w - 6}m${-w / 2 + 3} ${-d / 2 + 3}v${d - 6}`}/>
      }
    </g>
  </g>
}

const groves = [
  [61, 82], [77, 69], [97, 65], [112, 77], [120, 98], [96, 107], [80, 118], [108, 121],
  [293, 320], [307, 308], [319, 320], [337, 311], [348, 327], [330, 344], [309, 343],
  [694, 320], [708, 332], [725, 313], [737, 302], [744, 319], [756, 309], [731, 339],
  [611, 52], [622, 62], [634, 47], [646, 57], [656, 66], [638, 73],
]

const Ground = memo(function Ground({ terrain: { districts, roads, river, parks }, uid }) {
  return <>
    <rect width="800" height="440" fill={`url(#${uid}-ground)`}/>
    <g clipPath={`url(#${uid}-extent)`}>
      {districts.map((d, i) => <path key={d} className="atlas-district" d={d} fill={['#29434d', '#304952', '#2e444e'][i % 3]}/>)}
      <rect width="800" height="440" fill={`url(#${uid}-survey)`}/>
      {roads.map(d => <path key={d} className="atlas-road-edge" d={d}/>)}
      {roads.map(d => <path key={d} className="atlas-road" d={d}/>)}
      {roads.map(d => <path key={d} className="atlas-lane" d={d}/>)}
      <path className="atlas-park" d={parks}/>
      <path className="atlas-park-path" d="M60 106Q85 92 124 89L149 70M277 323q30-8 61 15l24 19M688 321q29-19 67 7M600 62q26-4 58 13"/>
      {groves.map(([x, y], i) => <circle key={x} cx={x} cy={y} r={4 + i % 4} fill={['#2b675b', '#387668', '#4c8170'][i % 3]} className="atlas-tree"/>)}
      <path className="atlas-river-bank" d={river}/>
      <path className="atlas-river" d={river}/>
      <path className="atlas-waterlines" d="M551 15l-3 19m5 13-2 17M533 88l-8 14m-10 12-19 10m-17 10-10 8m-18 41 6 19m-3 19-5 23m-8 15-4 15m-4 22v23m-4 19-7 15m-15 21-15 16m-16 10-20 13"/>
      <path className="atlas-bridge-edge" d="m493 79 66-34M418 145l52 23m-65 140 63 10m-113 78 39 25"/>
      <path className="atlas-bridge" d="m493 79 66-34M418 145l52 23m-65 140 63 10m-113 78 39 25"/>
      {buildings.map(([x, y, w, d, z, style]) => <g key={`${x}/${y}`}>
        <rect x={x - 3} y={y - 3} width={w + 6} height={d + 6} className="atlas-parcel" data-campus={style > 4 || undefined}/>
        <rect x={x + z * .32} y={y + z * .24} width={w} height={d} className="atlas-shadow"/>
      </g>)}
    </g>
    <rect className="atlas-rim" x=".5" y=".5" width="799" height="439"/>
  </>
})

const AtlasTerrain = memo(function AtlasTerrain({ terrain, camera, uid }) {
  const { project, plane, front, depth } = camera
  const [a, b, c, d] = corners
  const side = (start, end) => polygon([project(start), project(end), project(end, -15), project(start, -15)])
  return <g aria-hidden="true">
    <polygon points={side(...(front ? [b, c] : [a, d]))} className="atlas-slab atlas-slab-side"/>
    <polygon points={side(c, d)} className="atlas-slab"/>
    <g transform={plane()}><Ground terrain={terrain} uid={uid}/></g>
    {[...buildings].sort(([x, y, w, d], [x2, y2, w2, d2]) => depth(x + w / 2, y + d / 2) - depth(x2 + w2 / 2, y2 + d2 / 2))
      .map(size => <Building key={`${size[0]}/${size[1]}`} size={size} camera={camera} uid={uid}/>)}
  </g>
})

function Zone({ zone: { x, y, radius }, camera, uid }) {
  const edges = Array.from({ length: 19 }, (_, i) => {
    const a = -camera.yaw + Math.PI * i / 18
    return [x + radius * Math.cos(a), y + radius * Math.sin(a)]
  })
  const [sx, sy] = camera.project([x, y])
  return <>
    <circle className="atlas-zone-base" cx={x} cy={y} r={radius} transform={camera.plane()}/>
    <polygon className="atlas-zone-wall" points={polygon([
      ...edges.map(p => camera.project(p, signalLevel)), ...edges.reverse().map(p => camera.project(p)),
    ])}/>
    <circle className="atlas-zone-cap" cx={x} cy={y} r={radius} transform={camera.plane(signalLevel)} fill={`url(#${uid}-hazard)`}/>
    <text className="atlas-zone-label" x={sx} y={sy + 25} textAnchor="middle">EXCLUSION ZONE</text>
  </>
}

function Site({ site, camera }) {
  const { id, x, y, name, pickup, alternate, unavailable, applied, proposed, tone } = site
  const [sx, sy] = camera.project([x, y])
  const tip = camera.project([x, y], signalLevel)
  const role = pickup ? 'PICKUP CLINIC' : alternate ? 'ALTERNATE LAB' : 'ORIGINAL LAB'
  const state = unavailable ? 'UNAVAILABLE' : applied ? 'APPLIED' : proposed ? 'PROPOSED' : ''
  const width = Math.max(name.length * 14, (role.length + state.length + 3) * 10)
  const labelX = clamp(sx, width / 2 + 10, WIDTH - width / 2 - 10)
  const labelY = tip[1] - 31
  return <g data-site={id} data-tone={tone}>
    <g transform={camera.plane()}>
      <circle className="atlas-pad" cx={x} cy={y} r="21"/>
      {applied && <circle className="atlas-pad-applied" cx={x} cy={y} r="27"/>}
      {proposed && <path className="atlas-pad-proposed" d={`M${x} ${y - 32}l32 32-32 32-32-32Z`}/>}
    </g>
    <path className="atlas-site-mast" d={`M${sx} ${sy}V${tip[1]}`}/>
    <g transform={translate(tip)}>
      {pickup ? <path className="atlas-pin" d="M-12-12h24v24h-24Z"/> : <path className="atlas-pin" d="M0-15 17 0 0 15-17 0Z"/>}
      <path className="atlas-pin-symbol" d={unavailable ? 'M-5-5 5 5M-5 5 5-5' : pickup ? 'M-6 0H6M0-6V6' : 'M-4 0h8'}/>
    </g>
    <g textAnchor="middle" className="atlas-site-label">
      <text className="atlas-site-role" x={labelX} y={labelY - 26}>{role}{state && ` · ${state}`}</text>
      <text className="atlas-site-name" x={labelX} y={labelY}>{name}</text>
    </g>
  </g>
}

function MapMarker({ position, paused, stopped, camera }) {
  const tip = camera.project(position, signalLevel)
  const [, groundY] = camera.project(position)
  return <g className="drone-marker atlas-marker" data-position={position.join(' ')} data-paused={paused} data-stopped={stopped} transform={translate(tip)}>
    <path className="atlas-marker-tether" d={`M0 15V${groundY - tip[1]}`}/>
    {stopped || paused ? <>
      <rect className="atlas-marker-hold" x="-18" y="-18" width="36" height="36" rx="5"/>
      {stopped ? <rect className="atlas-marker-stop" x="-6" y="-6" width="12" height="12" rx="1"/>
        : <path className="atlas-marker-pause" d="M-5-7V7M5-7V7"/>}
    </> : <>
      <path className="atlas-marker-wing" d="M0-13 28 2 16 9 0 5-16 9-28 2Z"/>
      <path className="atlas-marker-body" d="M0-16 11 1 0 13-11 1Z"/>
      <path className="atlas-marker-facet" d="M0-16 11 1 0 13Z"/>
    </>}
  </g>
}

const actions = [
  ['orbit-left', 'Rotate left', RotateCcw, { yaw: -15 }, 'yaw', 0],
  ['orbit-right', 'Rotate right', RotateCw, { yaw: 15 }, 'yaw', 1],
  ['zoom-out', 'Zoom out', Minus, { zoom: -.2 }, 'zoom', 0],
  ['zoom-in', 'Zoom in', Plus, { zoom: .2 }, 'zoom', 1],
  ['reset', 'Reset camera', Crosshair, null],
]
const keys = new Map([
  ['ArrowLeft', { yaw: -10 }], ['ArrowRight', { yaw: 10 }], ['ArrowUp', { tilt: 6 }], ['ArrowDown', { tilt: -6 }],
  ['+', { zoom: .2 }], ['=', { zoom: .2 }], ['-', { zoom: -.2 }], ['Home', null],
])

export default function IsometricAtlas({ terrain, sites, blocked, position, paused, stopped, mapLabel, children }) {
  const uid = useId()
  const [camera, move] = useCamera()
  const [following, setFollowing] = useState(false)
  const basis = useMemo(() => projection(camera), [camera])
  const focus = following && position
  const projected = focus ? projection(camera, focus) : basis
  // Following translates the whole terrain tile without rebuilding its buildings on each position sample.
  const fieldCenter = basis.project(CENTER)
  const terrainOffset = focus ? translate(projected.project(CENTER).map((value, i) => value - fieldCenter[i])) : undefined
  const drag = useRef(null)
  const alternates = sites.filter(site => site.alternate).map(site => `${site.name}${site.unavailable ? ' (unavailable)' : ''}`)
  const label = `Isometric view. ${mapLabel}${alternates.length ? ` Alternate lab: ${alternates.join(', ')}.` : ''}`

  function startDrag(event) {
    if (!event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }
  function orbit(event) {
    const current = drag.current
    if (current?.id !== event.pointerId) return
    const yaw = (event.clientX - current.x) * .24
    const tilt = event.pointerType === 'touch' ? 0 : (current.y - event.clientY) * .24
    current.x = event.clientX
    current.y = event.clientY
    move({ yaw, tilt })
  }
  function stopDrag(event) {
    if (drag.current?.id === event.pointerId) drag.current = null
  }
  function keyboard(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || !keys.has(event.key)) return
    event.preventDefault()
    if (event.key === 'Home') setFollowing(false)
    move(keys.get(event.key), true)
  }

  return <div className="atlas-view">
    <div className="atlas-viewport" role="group" aria-label="Interactive atlas" aria-describedby={`${uid}-gestures`} tabIndex={0}
      onKeyDown={keyboard} onPointerDown={startDrag} onPointerMove={orbit} onLostPointerCapture={stopDrag}>
      <span id={`${uid}-gestures`} className="atlas-sr">Use the left and right arrow keys to rotate, up and down to tilt, plus and minus to zoom, and Home to reset.</span>
      <svg id={`${uid}-scene`} className="isometric-atlas" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label} aria-describedby={`${uid}-note`}>
        <defs>
          <radialGradient id={`${uid}-field`} cx="49%" cy="49%" r="67%"><stop stopColor="#192e41"/><stop offset="1" stopColor="#0a1423"/></radialGradient>
          <linearGradient id={`${uid}-ground`} x2="100%" y2="100%"><stop stopColor="#253c47"/><stop offset="1" stopColor="#1a3440"/></linearGradient>
          <pattern id={`${uid}-survey`} width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#86b0b7" strokeOpacity=".14"/><path d="M0 0H4M0 0V4" stroke="#a1c1c3" strokeOpacity=".3"/></pattern>
          <pattern id={`${uid}-windows`} width="8" height="8" patternUnits="userSpaceOnUse"><path d="M1 1h4v3H1Z" fill="#142e42" fillOpacity=".56"/><path d="M1 1h4" stroke="#c4ddd9" strokeWidth=".7" strokeOpacity=".56"/></pattern>
          <pattern id={`${uid}-hazard`} width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
            <rect width="12" height="12" fill="#b53a51" fillOpacity=".24"/><path d="M0 0V12" stroke="#ff7884" strokeOpacity=".44" strokeWidth="3"/>
          </pattern>
          <clipPath id={`${uid}-extent`}><rect width="800" height="440"/></clipPath>
        </defs>
        <rect width={WIDTH} height={HEIGHT} fill={`url(#${uid}-field)`}/>
        <path className="atlas-frame" d="M19 73v-25h24M957 48h24v25m0 477v24h-24m-914 0H19v-24"/>
        <g transform={terrainOffset}><AtlasTerrain terrain={terrain} camera={basis} uid={uid}/></g>
        {terrain.zones.map(zone => <Zone key={zone.name} zone={zone} camera={projected} uid={uid}/>)}
        <g className="atlas-flight-plane" transform={projected.plane(signalLevel)}>
          {blocked && <path className="map-blocked" d={blocked}/>}
          {children}
        </g>
        {sites.map(site => <Site key={site.id} site={site} camera={projected}/>)}
        {position && <MapMarker position={position} paused={paused} stopped={stopped} camera={projected}/>}
      </svg>
    </div>
    <div className="atlas-tools">
      <div className="atlas-controls" role="group" aria-label="3D camera controls">
        {actions.map(([action, name, Icon, delta, axis, bound]) => <button key={action} type="button"
          data-camera-action={action} aria-label={name} title={name} aria-controls={`${uid}-scene`}
          aria-disabled={axis ? Math.abs(camera[axis] - limits[axis][bound]) < .0001 : undefined}
          onClick={event => { if (action === 'reset') setFollowing(false); move(delta, event.detail === 0) }}><Icon size={17} aria-hidden="true"/></button>)}
        <button className="atlas-follow" type="button" aria-pressed={following} disabled={!position} onClick={() => setFollowing(on => !on)}>Follow drone</button>
      </div>
      <p id={`${uid}-note`} className="atlas-note">Fictional terrain. Route checks match 2D and ignore buildings.</p>
    </div>
  </div>
}
