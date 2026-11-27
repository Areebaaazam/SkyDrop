import assert from 'node:assert/strict';
import { createApi, DEFAULT_REQUEST } from '../src/api.js';

const data = new Map();
let elapsed = 0;
const epoch = Date.UTC(2026, 10, 27, 9);
const api = createApi({ getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) }, () => epoch + elapsed);
const { id } = api.register(DEFAULT_REQUEST);
const original = api.evaluate(id);
assert.equal(original.status, 'approved');
api.dispatch(id);
elapsed = 5000;
const incident = api.inject(id, 'moderate_drain');
const proposal = api.proposeRecovery(id);
const selected = proposal.candidates.find(c => c.id === proposal.recommendedCandidateId);
assert.equal(selected.destinationId, 'summit');
assert.equal(proposal.candidates.find(c => c.action === 'CONTINUE_ORIGINAL').feasible, false);
console.log('Original plan:', original.plan.energy);
console.log('Frozen at', incident.position.map(n => n.toFixed(2)).join(', '), '| Battery:', incident.readings.at(-1).batteryPct.toFixed(2) + '%');
console.table(proposal.candidates.map(c => ({ destination: c.destinationId ?? 'Stop simulation', km: c.distanceKm?.toFixed(3),
  minutes: c.durationMin?.toFixed(3), requiredWh: c.requiredWh?.toFixed(2), landingPct: c.landingPct?.toFixed(2),
  decision: c.feasible ? c.id === selected.id ? 'Recommended' : 'Feasible' : c.rejectionReasons.join(', ') })));
const resumed = api.applyRecovery(id, selected.id, proposal.snapshotRevision);
assert.deepEqual(resumed.position, incident.position);
elapsed += resumed.recovery.leg.durationMs;
const [arrived] = api.list();
assert.equal(arrived.status, 'arrived');
console.log('Recovery clock:', resumed.recovery.leg.durationMs / 1000, 's');
console.log('Receipt:', api.handover(id, 'Lab Demo').handover);
