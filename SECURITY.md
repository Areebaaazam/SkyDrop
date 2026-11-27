# Security and privacy

SkyDrop is a browser-only research prototype. Use fictional specimens and recipient labels. The app requires no patient-identifying information, account, backend or private AI API credentials. It provides no production authentication, authorization or clinical data security guarantees.

## Report a concern

Use GitHub's private vulnerability reporting if the repository has it enabled. Otherwise, ask the maintainers for a private channel before sharing details. Include the affected checkpoint, browser, observed behavior and impact, with any screenshots or records redacted. Do not post credentials, patient data or sensitive technical details in a public issue.

## Defensive controls

- The simulator validates request fields, allowed values and numeric bounds. A shared schema checks browser-local mission records before load, write and replay. Invalid mission stores are rejected without overwriting stored data.
- Use one writable SkyDrop tab. Preview paths on the same origin share browser storage; the app warns about multiple tabs but does not lock or synchronize writes. Local custody records are not authenticated, encrypted by the app or tamper-proof.
- The [frozen preview](https://techrookies.nextlevel.ae/skydrop-freeze/) uses HTTPS with host-provided redirection. The build adds an HTML Content Security Policy (CSP), and the page declares `no-referrer` in HTML. The publisher did not deploy custom HTTP security headers.
- [`npm audit` reported zero known advisories](MASTER-RELEASE.md#defensive-security-review) at the release audit. That result covers the installed dependency graph at the time, not future advisories or application security.

See the [freeze record](FREEZE.md#storage-and-deployment) for deployment and archive checks.
