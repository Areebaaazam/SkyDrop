import { runBenchmark, runSensitivity } from './benchmark.js'

self.onmessage = () => {
  try { self.postMessage({ result: { ...runBenchmark(), sensitivity: runSensitivity() } }) }
  catch { self.postMessage({ error: 'The simulator did not complete the benchmark.' }) }
}
