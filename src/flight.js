import { distance, DRONE, LAUNCH_ENERGY_WH, MAP_KM_PER_UNIT, MISSION_EXPERIMENT } from './constraints.js';

export const DEMO_SECONDS = 45;
export const DEMO_MS = DEMO_SECONDS * 1000;
export const flightRoute = mission => mission.recovery?.leg?.route ?? mission.plan.route;
export const flightMs = mission => mission.recovery?.leg?.durationMs ?? DEMO_MS;
export const flightStart = mission => Date.parse(mission.recovery?.leg?.startedAt ?? mission.dispatchedAt);
export const flightTime = mission => flightStart(mission) + Math.round(mission.progress * flightMs(mission));
export const flightDestination = mission => mission.recovery?.leg?.destinationId ?? mission.request.destinationId;

export function positionAt(route, progress) {
  if (progress === 0) return [...route.points[0]];
  if (progress === 1) return [...route.points.at(-1)];
  let remaining = progress * route.distanceKm / MAP_KM_PER_UNIT;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i-1], b = route.points[i];
    const length = distance(a, b);
    if (length && remaining <= length) return a.map((n, axis) => n + (b[axis] - n) * remaining / length);
    remaining -= length;
  }
  return [...route.points.at(-1)];
}

export function splitRoute(route, progress, position) {
  const points = route.points;
  let remaining = progress * route.distanceKm / MAP_KM_PER_UNIT;
  const completed = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const leg = distance(points[i-1], points[i]);
    if (remaining <= leg + 1e-9) {
      if (distance(completed.at(-1), position) > 1e-9) completed.push(position);
      const rest = distance(position, points[i]) > 1e-9 ? points.slice(i) : points.slice(i+1);
      return { completed, remaining: [position, ...rest] };
    }
    remaining -= leg;
    completed.push(points[i]);
  }
  return { completed, remaining: [position] };
}

export function completedFlightPoints(mission) {
  const { completed } = splitRoute(flightRoute(mission), mission.progress, mission.position);
  return [...(mission.recovery?.leg?.completedPoints.slice(0, -1) ?? []), ...completed];
}

export function modeledBattery(mission, progress) {
  const leg = mission.recovery?.leg;
  const initialBatteryPct = mission[MISSION_EXPERIMENT]?.initialBatteryPct ?? DRONE.initialBatteryPct;
  const start = leg?.startBatteryPct ?? initialBatteryPct - (mission.launchOverheadPaid ? LAUNCH_ENERGY_WH / DRONE.capacityWh * 100 : 0);
  const landing = leg?.landingBatteryPct ?? mission.plan.energy.landingPct;
  return progress === 1 ? landing : start + (landing - start) * progress;
}
