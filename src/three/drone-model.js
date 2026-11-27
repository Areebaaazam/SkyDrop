import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Separate cap vertices keep the deck seams crisp even on smoothed panels.
function loft(rings, { smooth = false, caps = true } = {}) {
  const width = rings[0].length
  const vertices = rings.flat(2)
  const indices = []
  for (let row = 1; row < rings.length; row++) {
    const a = (row - 1) * width, b = row * width
    for (let i = 0; i < width; i++) {
      const j = (i + 1) % width
      indices.push(a + i, a + j, b + j, a + i, b + j, b + i)
    }
  }
  if (caps) {
    const a = vertices.length / 3, b = a + width
    vertices.push(...rings[0].flat(), ...rings.at(-1).flat())
    for (let i = 1; i < width - 1; i++) indices.push(a, a + i + 1, a + i, b, b + i, b + i + 1)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  const surface = smooth ? geometry : geometry.toNonIndexed()
  surface.computeVertexNormals()
  return surface
}

function cutRing(y, w, back, front, c, offset = 0) {
  return [
    [-w + c, front], [w - c, front], [w, front - c], [w, back + c],
    [w - c, back], [-w + c, back], [-w, back + c], [-w, front - c],
  ].map(([x, z]) => [x, y, z + offset])
}

const chamfer = (rows) => loft(rows.map((row) => cutRing(...row)))
const fairing = { smooth: true }
const open = { smooth: true, caps: false }

function plate(w, h, d, corner, bevel) {
  corner = Math.min(corner, w / 2 - bevel - 0.001, d / 2 - bevel - 0.001)
  return chamfer([
    [-h / 2, w / 2 - bevel, -d / 2 + bevel, d / 2 - bevel, corner],
    [-h / 2 + bevel, w / 2, -d / 2, d / 2, corner],
    [h / 2 - bevel, w / 2, -d / 2, d / 2, corner],
    [h / 2, w / 2 - bevel, -d / 2 + bevel, d / 2 - bevel, corner],
  ])
}

const tube = (top, bottom, height, y, segments = 16) => (
  new THREE.CylinderGeometry(top, bottom, height, segments).translate(0, y, 0)
)

const toFront = (geometry) => geometry.rotateX(Math.PI / 2)

function roundedRect(y, w, d, r, shift = 0) {
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].flatMap(([x, z], corner) => (
    [0, 1, 2, 3].map((step) => {
      const a = (corner + step / 3) * Math.PI / 2
      return [x * (w - r) + r * Math.sin(a), y, shift + z * (d - r) + r * Math.cos(a)]
    })
  ))
}

const roundedBox = (rows, options = fairing) => loft(rows.map((row) => roundedRect(...row)), options)

const contour = [
  [-0.35, 1.02], [0.35, 1.02], [0.56, 0.91], [0.70, 0.66], [0.75, 0.30],
  [0.69, -0.41], [0.54, -0.77], [0.32, -0.98], [-0.32, -0.98], [-0.54, -0.77],
  [-0.69, -0.41], [-0.75, 0.30], [-0.70, 0.66], [-0.56, 0.91],
]
// Ease the plan-view corners without losing the long straight shoulder lines.
const outline = contour.flatMap(([x, z], i) => [-1, 1].map((step) => {
  const [nx, nz] = contour[(i + step + contour.length) % contour.length]
  return [x + 0.24 * (nx - x), z + 0.24 * (nz - z)]
}))
const hull = (rows) => loft(rows.map(([y, width, length, offset = 0]) => (
  outline.map(([x, z]) => [x * width, y, z * length + offset])
)), fairing)

function radial(rows, segments, options = fairing) {
  const angles = Array.from({ length: segments }, (_, i) => i * Math.PI * 2 / segments)
  return loft(rows.map(([y, r]) => angles.map((a) => [r * Math.sin(a), y, r * Math.cos(a)])), options)
}

function finish(group, materials, parts) {
  const bins = new Map()
  for (const [key, original] of parts) {
    const geometry = original.index ? original.toNonIndexed() : original
    geometry.deleteAttribute('uv')
    if (!bins.has(key)) bins.set(key, [])
    bins.get(key).push(geometry)
  }
  for (const [key, shapes] of bins) {
    const mesh = new THREE.Mesh(shapes.length === 1 ? shapes[0] : mergeGeometries(shapes), materials[key])
    mesh.name = key
    group.add(mesh)
  }
  return group
}

function makeHull(root, palette) {
  const visor = (rows, options) => toFront(roundedBox(rows, options)).translate(0, -0.153, 0)
  const parts = [
    ['graphite', hull([[-0.385, 0.71, 0.74], [-0.355, 0.88, 0.87], [-0.265, 0.985, 0.96]])],
    ['ceramic', hull([[-0.35, 0.865, 0.865], [-0.297, 0.958, 0.955], [-0.208, 1.01, 1.005], [-0.126, 1.019, 1.015]])],
    ['ink', hull([[-0.131, 1.008, 1.007], [-0.105, 1.015, 1.012]])],
    ['ceramic', hull([[-0.113, 1.022, 1.016], [-0.058, 1.026, 1.01], [0.092, 0.96, 0.945, -0.02],
      [0.200, 0.79, 0.805, -0.066], [0.222, 0.65, 0.74, -0.085]])],
    ['ink', roundedBox([[0.211, 0.488, 0.567, 0.145, -0.11], [0.227, 0.477, 0.555, 0.145, -0.11]])],
    ['ceramic', roundedBox([[0.222, 0.486, 0.565, 0.146, -0.11], [0.253, 0.455, 0.532, 0.151, -0.12],
      [0.302, 0.393, 0.469, 0.137, -0.136], [0.315, 0.353, 0.424, 0.123, -0.147]])],
    // The lip rolls into an open pocket; lenses sit below its forward edge.
    ['ceramic', visor([[0.914, 0.560, 0.180, 0.1], [1.028, 0.553, 0.167, 0.104],
      [1.106, 0.485, 0.148, 0.120], [1.137, 0.432, 0.134, 0.114]], open)],
    ['steel', visor([[1.137, 0.432, 0.134, 0.114], [1.145, 0.411, 0.123, 0.106],
      [1.131, 0.392, 0.112, 0.098]], open)],
    ['ink', visor([[1.132, 0.393, 0.113, 0.099], [1.085, 0.372, 0.10, 0.091],
      [1.071, 0.371, 0.099, 0.09]])],
    ['graphite', plate(0.99, 0.09, 0.93, 0.10, 0.018).translate(0, -0.382, 0.08)],
  ]
  for (const side of [-1, 1]) {
    const optic = (rows, options) => toFront(radial(rows, 16, options)).translate(side * 0.195, -0.153, 0)
    const marker = (w, h, d, bevel, z) => toFront(plate(w, d, h, 0.013, bevel))
      .translate(0, 0, z).rotateY(side * 0.72).translate(side * 0.503, -0.145, 1.105)
    parts.push(
      ['steel', optic([[1.078, 0.100], [1.102, 0.099], [1.116, 0.085], [1.116, 0.077]], open)],
      ['glass', optic([[1.098, 0.077], [1.109, 0.064], [1.118, 0.038], [1.121, 0.017]])],
      ['sky', new THREE.SphereGeometry(1, 8, 4).scale(0.013, 0.008, 0.004).rotateZ(-0.40)
        .translate(side * 0.195 - 0.025, -0.127, 1.118)],
      ['ink', marker(0.177, 0.049, 0.045, 0.006, -0.007)],
      ['sky', marker(0.126, 0.018, 0.01, 0.003, 0.016)],
    )
  }
  finish(root, palette, parts)
}

const spine = (rows) => toFront(chamfer(rows))

function makeArm(palette, span) {
  const motor = (rows, options = open) => radial(rows, 24, options).translate(0, 0, span)
  const teeth = Array.from({ length: 24 }, (_, i) => [-0.44, -0.23, 0.23, 0.44].map((offset) => (
    [(i + offset) * Math.PI / 12, Math.abs(offset) < 0.3 ? 0.014 : 0]
  ))).flat()
  const ribs = loft([[-0.335, 0.183], [0.033, 0.207]].map(([y, r]) => (
    teeth.map(([a, rise]) => [(r + rise) * Math.sin(a), y, span + (r + rise) * Math.cos(a)])
  )), { caps: false })
  return finish(new THREE.Group(), palette, [
    ['graphite', spine([[-0.11, 0.165, -0.118, 0.141, 0.034], [0.19, 0.164, -0.118, 0.137, 0.035],
      [0.42, 0.132, -0.095, 0.126, 0.031], [span, 0.113, -0.061, 0.146, 0.026]])],
    ['steel', spine([[0.06, 0.167, -0.127, 0.146, 0.04], [0.085, 0.179, -0.141, 0.158, 0.042],
      [0.23, 0.179, -0.141, 0.158, 0.042], [0.27, 0.151, -0.121, 0.141, 0.039]])],
    ['graphite', ribs],
    ['steel', motor([[-0.389, 0.118], [-0.378, 0.155], [-0.352, 0.185], [-0.319, 0.201]], fairing)],
    ['steel', motor([[0.014, 0.221], [0.066, 0.229], [0.095, 0.220], [0.103, 0.214]])],
    ['blue', motor([[0.097, 0.217], [0.118, 0.216]])],
    ['graphite', motor([[0.118, 0.216], [0.148, 0.205], [0.177, 0.164], [0.185, 0.128],
      [0.210, 0.122], [0.235, 0.101], [0.271, 0.101]])],
  ])
}

function makeRotor(palette) {
  const bladeRing = (...row) => cutRing(...row).map(([x, y, z]) => [x + z * (0.34 - y * 0.24), y, z])
  const blade = (rings, options) => loft(rings, options).rotateZ(-Math.PI / 2).translate(0, 0.018, 0)
  const joint = bladeRing(0.849, 0.012, -0.030, 0.027, 0.008, -0.105)
  const foil = blade([
    bladeRing(0.102, 0.028, -0.036, 0.035, 0.01),
    bladeRing(0.272, 0.036, -0.084, 0.067, 0.019, -0.014),
    bladeRing(0.55, 0.025, -0.074, 0.057, 0.016, -0.048),
    bladeRing(0.743, 0.017, -0.053, 0.042, 0.012, -0.084), joint,
  ], open)
  const tip = blade([joint, bladeRing(0.924, 0.005, -0.010, 0.012, 0.003, -0.128)], fairing)
  return finish(new THREE.Group(), palette, [
    ['blade', foil], ['blade', foil.clone().rotateY(Math.PI)],
    ['blue', tip], ['blue', tip.clone().rotateY(Math.PI)],
    ['graphite', tube(0.126, 0.132, 0.060, 0.018)],
    ['steel', tube(0.105, 0.126, 0.023, 0.059)],
    ['ink', tube(0.078, 0.095, 0.016, 0.076, 12)],
  ])
}

function makeLanding(root, palette) {
  const frame = new THREE.Group()
  frame.name = 'Landing frame'
  const parts = []
  for (const side of [-1, 1]) {
    const x = side * 1.014
    parts.push(['graphite', plate(0.117, 0.097, 2.117, 0.030, 0.017).translate(x, -1.373, 0.075)])
    for (const end of [-1, 1]) {
      const z = end * 0.895 + 0.075
      parts.push(
        ['ink', plate(0.148, 0.108, 0.255, 0.03, 0.02).translate(x, -1.389, z + end * 0.04)],
        ['steel', plate(0.246, 0.106, 0.205, 0.026, 0.02).translate(side * 0.651, -0.345, end * 0.543)],
      )
      const from = new THREE.Vector3(side * 0.718, -0.365, end * 0.548)
      const slope = new THREE.Vector3(x, -1.363, z).sub(from)
      const axisY = slope.clone().normalize()
      const axisX = new THREE.Vector3(0, 0, 1).cross(axisY).normalize()
      const basis = new THREE.Matrix4().makeBasis(axisX, axisY, axisX.clone().cross(axisY))
      const strut = (rows) => chamfer(rows.map(([t, ...row]) => [t * slope.length(), ...row]))
        .applyMatrix4(basis).translate(...from)
      parts.push(
        ['graphite', strut([[0, 0.080, -0.069, 0.069, 0.024], [0.21, 0.071, -0.064, 0.064, 0.020],
          [0.85, 0.048, -0.049, 0.049, 0.016], [1, 0.061, -0.058, 0.058, 0.020]])],
        ['steel', strut([[0.18, 0.043, -0.013, 0.014, 0.007, -end * 0.061],
          [0.82, 0.026, -0.010, 0.011, 0.005, -end * 0.046]])],
      )
    }
  }
  root.add(finish(frame, palette, parts))
}

function makePayload(palette) {
  const pod = new THREE.Group()
  pod.name = 'Medical cassette'
  pod.position.set(0, -0.554, 0.16)
  return finish(pod, palette, [
    ['ceramic', roundedBox([[-0.324, 0.52, 0.57, 0.137], [-0.300, 0.596, 0.644, 0.143],
      [-0.244, 0.627, 0.681, 0.147], [0.004, 0.639, 0.694, 0.15]])],
    ['ink', roundedBox([[-0.006, 0.641, 0.697, 0.15], [0.047, 0.641, 0.697, 0.15]])],
    ['blue', roundedBox([[0.013, 0.646, 0.703, 0.15], [0.033, 0.646, 0.703, 0.15]], open)],
    ['ceramic', roundedBox([[0.039, 0.646, 0.702, 0.153], [0.091, 0.645, 0.699, 0.152],
      [0.126, 0.608, 0.664, 0.143], [0.144, 0.555, 0.609, 0.137]])],
    ['graphite', plate(0.66, 0.071, 0.56, 0.08, 0.015).translate(0, 0.150, -0.015)],
    ['graphite', toFront(plate(0.172, 0.046, 0.178, 0.022, 0.009)).translate(0, -0.01, 0.699)],
    ['steel', toFront(plate(0.114, 0.018, 0.044, 0.01, 0.005)).translate(0, 0.02, 0.723)],
  ])
}

// Each repeated part keeps its original geometry and material; only the draw submission is shared.
function instanceParts(root, template, groups, dynamic = false) {
  const meshes = template.children.map(({ geometry, material, name }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, groups.length)
    mesh.name = name
    if (dynamic) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.frustumCulled = false // Inspection can move the instances outside their initial bounds.
    }
    root.add(mesh)
    return mesh
  })
  const update = () => {
    groups.forEach((group, i) => {
      group.updateMatrix()
      for (const mesh of meshes) mesh.setMatrixAt(i, group.matrix)
    })
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true
  }
  update()
  return update
}

export function createDroneModel() {
  const material = (color, roughness, metalness, emissive = 0, emissiveIntensity = 0) => (
    new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity })
  )
  const palette = {
    ceramic: material(0xe5eaf0, 0.39, 0.10),
    graphite: material(0x303945, 0.51, 0.16),
    steel: material(0x626e7c, 0.37, 0.35),
    ink: material(0x141b25, 0.49, 0.13),
    glass: material(0x19243a, 0.18, 0.35),
    blade: material(0x354151, 0.42, 0.23),
    blue: material(0x3775d7, 0.37, 0.17, 0x3b82f6, 0.25),
    sky: material(0x6099df, 0.29, 0.15, 0x60a5fa, 0.44),
  }
  const root = new THREE.Group()
  root.name = 'SkyDrop airframe'
  const hull = new THREE.Group()
  makeHull(hull, palette)
  makeLanding(root, palette)
  root.add(hull)

  const reachX = 1.09, reachZ = 1.10
  const arm = makeArm(palette, Math.hypot(reachX, reachZ))
  const propeller = makeRotor(palette)
  const spars = [], rotors = []
  for (const [x, z, phase] of [[-1, 1, 0.26], [1, 1, -0.43], [-1, -1, -0.24], [1, -1, 0.91]]) {
    const spar = new THREE.Group()
    spar.position.set(x * 0.57, -0.071, z * 0.52)
    spar.rotation.y = Math.atan2(x * reachX, z * reachZ)
    spars.push(spar)

    const rotor = new THREE.Group()
    rotor.name = 'Rotor'
    rotor.position.set(x * (0.57 + reachX), 0.203, z * (0.52 + reachZ))
    rotor.rotation.y = phase
    rotors.push(rotor)
    root.add(rotor)
  }
  instanceParts(root, arm, spars)
  const updateRotors = instanceParts(root, propeller, rotors, true)

  const payload = makePayload(palette)
  root.add(payload)
  return { root, hull, rotors, payload, updateRotors }
}
