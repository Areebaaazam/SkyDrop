# SkyDrop release freeze

Production build for acceptance: https://techrookies.nextlevel.ae/skydrop-freeze/. The previous candidate at `/skydrop-master/` (847f409) and earlier accepted previews remain unchanged. See `checkpoint.txt` in the deployment for the exact Git commit. No further work is planned pending acceptance.

## Assessment freshness

After an approved diversion, a new sensor incident records a fresh specialist assessment for the approved leg. It uses the remaining distance on that leg and the existing battery reserve rule. The console shows the latest incident decision with its UTC timestamp and revision. Resolved proposals and earlier dispatch checks are marked historical. A later critical battery reading supersedes the medical decision with a stop; the earlier lab review flag remains. Existing records are kept; missing historical assessments are not reconstructed.

## Payload evidence

The dataset, model and evaluation are unchanged. On the same three synthetic holdouts, the median baseline achieved lower mean absolute error: **0.1233 kg**, compared with **0.1367 kg** for KNN. These results show no KNN advantage and do not measure accuracy on real or operator data. No automatic median fallback was introduced based on three examples. With fewer than two eligible matches, the operator enters the payload manually. Configured or explicitly approved profiles still provide limits; they are not learned from telemetry.

## Storage and deployment

Use one writable browser tab. Same-origin previews share local records, so simultaneous writes can overwrite one another. The console warns about this; it does not enforce a lock or attempt synchronization. Existing records are not changed by the warning.

The static publisher exposes no project-level HTTP header configuration. HTTPS redirection is provided by the host. The app retains its HTML content security policy (CSP) and no-referrer policy; these are not custom HTTP headers. The CSP blocks the host-injected optional analytics beacon. No custom HSTS, framing, MIME-sniffing, or permissions headers were deployed. The public build and source ZIP were checked for secrets, private credentials, patient-identifying data, runtime browser records, and local-only configuration. The ZIP is built from tracked files and omits internal design-tool configuration, local archives, and generated browser evidence. The release still uses fictional specimen and recipient labels. Do not enter real patient data.

## Acceptance check

1. Close other SkyDrop tabs. Open Judge Demo, prepare the adaptive diversion, evaluate and manually dispatch. Approve the Summit route at the pause.
2. Inject a temperature excursion. Check the timestamped latest decision and lab review flag; the earlier recovery proposal should read **Historical recovery assessment**.
3. Inject **Low battery**. Verify **Simulation aborted** is the latest decision and survives refresh. Keep the previous hosted releases as rollback points.

The automated suite passed 90 Node tests, 228 critical Chromium checks at desktop and mobile widths, and 100 checks against the production build. The production build succeeded. Comparison still shows 99 static and 129 adaptive deliveries across 336 synthetic pairs. The benchmark, extended Stress Lab fixture and payload evaluation JSONs match the previous candidate byte for byte. This remains a simulated prototype. Physical-device and non-Chromium checks were not rerun. The optional 3D bundle still triggers the Vite size warning.
