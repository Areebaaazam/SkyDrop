import { createApi, DEFAULT_REQUEST, DEMO_SECONDS } from '../src/api.js';
import { extractHistoricalMissions, evaluatePayloadModel } from '../src/mission-intelligence.js';

// QA-generated operator-role fixtures, never written to browser storage or used in the live learner.
const fixtures = [[.64,'cedar'],[.82,'haven'],[.91,'cedar'],[.72,'cedar'],[.86,'haven']];
const data = new Map();
let now = Date.UTC(2026, 0, 1);
const api = createApi({ getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) }, () => now);
for (const [weightKg, originId] of fixtures) {
  const {id} = api.register({ ...DEFAULT_REQUEST, weightKg, originId });
  api.evaluate(id);
  api.dispatch(id);
  now += DEMO_SECONDS * 1000;
  api.list();
  api.handover(id, 'QA fixture lab');
  now += 60000;
}
console.log(JSON.stringify({ dataset: 'Five QA-generated simulated receipts, not user history or benchmark data',
  fixtures, ...evaluatePayloadModel(extractHistoricalMissions(api.list())) }, null, 2));
