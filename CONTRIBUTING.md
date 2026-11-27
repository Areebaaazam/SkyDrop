# Contributing

For a bug report, include the checkpoint, browser, app route, expected result and observed result. Use synthetic data. Send security concerns through the private process in [SECURITY.md](SECURITY.md).

## Local checks

Use Git and Node.js 22 LTS (22.12 or later) with npm. From an authorized checkout:

```sh
npm ci
npm run dev
```

Open <http://localhost:4000/>. The same commands apply on macOS, Linux and Windows; use `npm.cmd` in PowerShell if script execution blocks `npm`.

Before submitting a change, run:

```sh
npm test
npm run build
node scripts/benchmark.mjs
```

Add or update tests in [`test/`](test/) when changing behavior. For changes to simulation or experimental code, compare results with the [frozen benchmark](docs/BENCHMARK.md) and explain any differences. Keep experimental fixtures separate from operator history. Document what was verified and what remains untested.

## Permissions

SkyDrop has no project-wide license. This guide grants no rights to reuse or redistribute SkyDrop code or assets. Ask the repository owner before doing so or submitting third-party material. Bundled font licenses remain in [`public/fonts/`](public/fonts/).
