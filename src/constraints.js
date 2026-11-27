const freezeRows = (rows) => Object.freeze(rows.map(Object.freeze));

export const SITES = freezeRows([
  { id: 'cedar', name: 'Cedar Clinic', kind: 'clinic', x: 184, y: 280 },
  { id: 'haven', name: 'Haven Medical Center', kind: 'clinic', x: 143, y: 129 },
  { id: 'meridian', name: 'Meridian Diagnostics', kind: 'lab', x: 638, y: 135 },
  { id: 'summit', name: 'Summit Lab', kind: 'lab', x: 632, y: 320 },
]);
export const ZONES = freezeRows([{ name: 'Central exclusion zone', x: 417, y: 218, radius: 61 }]);
export const MAP_KM_PER_UNIT = 0.018;
export const DRONE = Object.freeze({ id: 'SD-01', capacityWh: 240, initialBatteryPct: 86, maxPayloadKg: 2.5, reservePct: 30 });
export const MISSION_EXPERIMENT = Symbol('mission experiment');
export const DEFAULT_REQUEST = Object.freeze({
  originId: 'cedar', destinationId: 'meridian', sampleType: 'Blood sample', priority: 'urgent',
  weightKg: 0.8, minTempC: 2, maxTempC: 8, maxVibrationG: 1.5,
});

const REQUEST_KEYS = Object.keys(DEFAULT_REQUEST);
const DETOURS = [
  [[417, 148]], [[417, 289]],
  [[340, 140], [494, 140]], [[340, 296], [494, 296]],
];

export const findSite = (id, kind) => SITES.find((site) => site.id === id && site.kind === kind);
export const point = ({ x, y }) => [x, y];
export const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const requestEndpoints = (request) => [point(findSite(request.originId, 'clinic')), point(findSite(request.destinationId, 'lab'))];

export function validateRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Reflect.ownKeys(input).length !== REQUEST_KEYS.length ||
      !REQUEST_KEYS.every((key) => Object.hasOwn(input, key))) {
    throw new Error('Check for missing or extra request fields.');
  }
  const request = Object.fromEntries(REQUEST_KEYS.map((key) => [key, input[key]]));
  const { originId, destinationId, sampleType, priority, weightKg, minTempC, maxTempC, maxVibrationG } = request;
  if (!findSite(originId, 'clinic')) throw new Error('Select a clinic as the origin.');
  if (!findSite(destinationId, 'lab')) throw new Error('Select a lab as the destination.');
  if (!['Blood sample', 'Swab sample', 'Other sample'].includes(sampleType)) throw new Error('Select a listed sample type.');
  if (!['routine', 'urgent', 'critical'].includes(priority)) throw new Error('Select a listed priority.');
  if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 20) throw new Error('Enter a weight greater than 0 and at most 20 kg.');
  if (!Number.isFinite(minTempC) || !Number.isFinite(maxTempC) || minTempC < -30 || maxTempC > 50 || minTempC >= maxTempC) {
    throw new Error('Enter temperatures from −30 to 50 °C, with the minimum below the maximum.');
  }
  if (!Number.isFinite(maxVibrationG) || maxVibrationG <= 0 || maxVibrationG > 20) throw new Error('Enter a vibration limit greater than 0 and at most 20 g.');
  return request;
}

function hitsZone([ax, ay], [bx, by], { x, y, radius }) {
  const dx = bx - ax, dy = by - ay, ox = x - ax, oy = y - ay;
  const along = dx * ox + dy * oy;
  const lengthSquared = dx * dx + dy * dy;
  const radiusSquared = radius * radius;
  if (along <= 0) return ox * ox + oy * oy <= radiusSquared;
  if (along >= lengthSquared) return (x - bx) ** 2 + (y - by) ** 2 <= radiusSquared;
  return (dx * oy - dy * ox) ** 2 <= radiusSquared * lengthSquared;
}

export function routeLength(points) {
  let units = 0;
  for (let i = 1; i < points.length; i++) {
    if (ZONES.some((zone) => hitsZone(points[i - 1], points[i], zone))) return Infinity;
    units += distance(points[i - 1], points[i]);
  }
  return units;
}

// Illustrative estimates for the fictional demo; not aircraft performance data.
export const LAUNCH_ENERGY_WH = 14;
export const remainingFlightEnergyWh = (distanceKm, weightKg) => distanceKm * (8 + 2.5 * weightKg);
export const flightEnergyWh = (distanceKm, weightKg) => LAUNCH_ENERGY_WH + remainingFlightEnergyWh(distanceKm, weightKg);
export const batteryEnergyWh = (batteryPct) => DRONE.capacityWh * batteryPct / 100;
export const RESERVE_WH = batteryEnergyWh(DRONE.reservePct);
export const payloadFits = (weightKg) => weightKg <= DRONE.maxPayloadKg;
export const routeDurationMin = (distanceKm) => distanceKm * 60 / 48;
export const inExclusionZone = (p) => ZONES.some(zone => hitsZone(p, p, zone));

export function routeOptions(request) {
  return routeOptionsBetween(...requestEndpoints(request));
}

export function routeOptionsBetween(origin, destination) {
  if (inExclusionZone(origin) || inExclusionZone(destination)) return { directBlocked: true, candidates: [] };
  const direct = [origin, destination];
  const length = routeLength(direct);
  const directBlocked = !Number.isFinite(length);
  const candidates = (directBlocked ? DETOURS.map(detour => [origin, ...detour, destination]) : [direct])
    .map(points => ({ points: points.map(p => [...p]), distanceKm: routeLength(points) * MAP_KM_PER_UNIT }))
    .filter(candidate => Number.isFinite(candidate.distanceKm))
    .sort((a, b) => a.distanceKm - b.distanceKm);
  return { directBlocked, candidates };
}

export function makePlan(request, drone = DRONE) {
  const { initialBatteryPct, reservePct } = drone;
  const { directBlocked, candidates } = routeOptions(request);
  const { points, distanceKm } = candidates[0] ?? { points: [], distanceKm: 0 };
  const route = candidates.length > 0;
  const flightWh = route ? flightEnergyWh(distanceKm, request.weightKg) : 0;
  const reserveWh = batteryEnergyWh(reservePct);
  const availableWh = batteryEnergyWh(initialBatteryPct);
  const payload = payloadFits(request.weightKg);
  const battery = flightWh + reserveWh <= availableWh;
  return {
    route: { points: route ? points.map(([x, y]) => [x, y]) : [], distanceKm, durationMin: routeDurationMin(distanceKm), directBlocked },
    energy: { flightWh, reserveWh, availableWh,
      landingPct: Math.max(drone !== DRONE && battery ? reservePct : 0, (availableWh - flightWh) / DRONE.capacityWh * 100) },
    checks: { route, payload, battery },
    feasible: route && payload && battery,
  };
}
