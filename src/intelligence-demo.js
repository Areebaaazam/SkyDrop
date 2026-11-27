import { createApi, DEFAULT_REQUEST, DEMO_SECONDS } from './api.js';

// Illustrative inputs, simulated locally and never persisted. Not benchmark fixtures or operator history.
export function makeIntelligenceDemoMissions() {
  const trials = [
    ['Blood sample', 'cedar', 'meridian', .64], ['Blood sample', 'cedar', 'meridian', .81], ['Blood sample', 'haven', 'meridian', .96],
    ['Blood sample', 'cedar', 'summit', .74], ['Blood sample', 'haven', 'summit', 1.04],
    ['Swab sample', 'cedar', 'meridian', .27], ['Swab sample', 'haven', 'meridian', .43],
    ['Other sample', 'cedar', 'meridian', .5], ['Other sample', 'cedar', 'summit', .62],
  ];
  const storage = new Map();
  let now = Date.UTC(2025, 7, 1, 9);
  const simulation = createApi({ getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }, () => now);
  for (const [sampleType, originId, destinationId, weightKg] of trials) {
    const mission = simulation.register({ ...DEFAULT_REQUEST, sampleType, originId, destinationId, weightKg });
    simulation.evaluate(mission.id);
    simulation.dispatch(mission.id);
    now += DEMO_SECONDS * 1000;
    simulation.list();
    simulation.handover(mission.id, 'Synthetic demonstration lab');
    now += 60000;
  }
  return simulation.list();
}