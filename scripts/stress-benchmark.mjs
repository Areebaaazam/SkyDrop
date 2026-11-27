import { runStressExperiment } from '../src/stress-experiment.js';

const scenarios = [
  ['shared-default', {}], ['no-drain', { drainPct: 0 }], ['severe-drain', { drainPct: 100 }],
  ['late-incident', { incidentSeconds: 36 }], ['excess-payload', { weightKg: 4 }], ['low-launch-battery', { initialBatteryPct: 35 }],
  ['molecular-required', { requiredCapability: 'molecular' }], ['cold-chain-required', { requiredCapability: 'cold-chain' }],
  ['expired-modeled-deadline', { deadlineMin: .1 }], ['alternate-closed', { alternateAvailable: false }],
  ['both-labs-closed', { originalAvailable: false, alternateAvailable: false }],
  ['sample-excursions', { temperatureIncident: true, vibrationIncident: true }],
];
const pairs = scenarios.map(([id, patch]) => {
  const { config, results, frames } = runStressExperiment({ ...patch, mode: 'scripted' });
  const decision = frames.find(frame => frame.phase === 'proposal');
  const candidates = Object.fromEntries(Object.entries(decision?.lanes ?? {}).map(([policy, lane]) => [policy,
    (lane.proposal?.candidates ?? []).map(({ id, destinationId, feasible, rejectionReasons, distanceKm, availableWh, requiredWh, landingPct, evidence }) => (
      { id, destinationId, feasible, rejectionReasons, distanceKm, availableWh, requiredWh, landingPct, evidence }))]));
  return { id, config, results, candidates };
});
console.log(JSON.stringify({ version: 'stress-lab-v1', design: 'Targeted paired fictional fixtures, not a population sample; separate from the unchanged 336-case original benchmark.', operatorMode: 'scripted', pairs }, null, 2));
