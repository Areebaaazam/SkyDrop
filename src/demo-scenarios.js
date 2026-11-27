export const DEMO_SCENARIOS = Object.freeze({
  diversion: Object.freeze({ title: 'Adaptive diversion', detail: 'A 14.1-point battery drop at 5 simulated seconds. Review the recovery plan before approving it.', delayMs: 5000, kind: 'moderate_drain', drainPct: 14.1 }),
  medical: Object.freeze({ title: 'Medical integrity', detail: 'A temperature excursion at 8 simulated seconds. Deliver and confirm receipt without clearing lab review.', delayMs: 8000, kind: 'temperature' }),
  critical: Object.freeze({ title: 'Critical battery', detail: 'Battery falls below reserve at 8 simulated seconds. The simulation stops without recording a landing.', delayMs: 8000, kind: 'battery' }),
});
