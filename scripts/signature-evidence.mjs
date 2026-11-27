import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { runBenchmark } from '../src/benchmark.js';

const test = spawnSync(process.execPath, ['--test', '--test-reporter=tap'], { encoding: 'utf8' });
if (test.status !== 0 || !test.stdout) {
  process.stderr.write(test.stdout ?? test.stderr ?? 'Could not verify tests.\n');
  process.exit(1);
}
const verifiedTests = Number(test.stdout.match(/^# pass (\d+)$/m)?.[1]);
if (!Number.isSafeInteger(verifiedTests) || verifiedTests < 57) throw new Error('Expected at least the 57 existing passing tests.');
const { totalScenarios, metrics } = runBenchmark();
const baseline = metrics.static, adaptive = metrics.adaptive;
const evidence = {
  paired: totalScenarios,
  initiallyFeasible: adaptive.initiallyFeasible,
  relativeGainPct: (adaptive.deliveryRate / baseline.deliveryRate - 1) * 100,
  staticDeliveries: baseline.deliveries,
  adaptiveDeliveries: adaptive.deliveries,
  additionalDeliveries: adaptive.deliveries - baseline.deliveries,
  verifiedTests,
};
writeFileSync(new URL('../src/signature-evidence.json', import.meta.url), `${JSON.stringify(evidence, null, 2)}\n`);
console.log(`Refreshed homepage evidence from ${verifiedTests} passing tests and ${totalScenarios} benchmark pairs.`);
