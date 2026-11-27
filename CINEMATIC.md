# SkyDrop — Beyond Delivery

Experimental branch `experiment/cinematic`, based on the accepted `b1c56f2` release. The default route is the introduction; `#overview` and `#judge-demo` skip it. The accepted site at `https://techrookies.nextlevel.ae/skydrop-final/` is not changed by this branch.

## Reference study

- [Eszter Bial](https://eszterbial.com/): explored the live page, scrolled its hero into the next section, and tried the theme control. Oversized lettering sets the hierarchy; the sparse grid makes shifts in scale and section boundaries clear. SkyDrop borrows the contrast between display text and a measured grid, not the reference's type, illustrations, arrangement, or cursor.
- [Active Theory](https://activetheory.net/work): the live work route redirected this Chromium environment to `Not Supported`, even with working software WebGL. Reviewed work-scroll footage and navigation notes in [Richard Zhou's V6 case study](https://www.richardczhou.com/posts/atv6) instead. The footage uses depth, restrained chrome, and changing focal subjects as the work moves through the scene. SkyDrop keeps the depth in one intro plate and does not recreate the spatial navigation or WebGL effects. Interactive timing on the live page could not be verified.

## Design and motion

The introduction uses a Space Grotesk headline, an original diagonal mark, a technical grid, and a locally bundled 1280px WebP drone concept. The art is labeled conceptual; SkyDrop does not have a physical aircraft. Inter serves the console and JetBrains Mono labels values. Local font subsets are distributed with their OFL licenses. No remote runtime services or new dependencies are needed.

The wordmark animates for 780 ms on first view in a browser session. Both links work immediately; `#judge-demo` opens the existing demo choices without registering or dispatching a mission. The benchmark bundle is loaded only when that screen is opened. One short motion vocabulary links the snapshots, map states, and comparative bars. Colors remain scoped to actual states: a dashed amber proposal is never drawn as the approved teal route. The marker interpolates only through validated route geometry between two received simulator samples. It snaps to the latest exact point on pause, stop, route changes, or delayed polls. Reduced motion disables authored reveals and smoothing without hiding results or controls.

## Review

Run `npm test` and `npm run build` locally. The engine code, tests, and accepted benchmark JSON are unchanged. Use `node scripts/benchmark.mjs --json` to recreate the Phase 5 results, and [RELEASE.md](RELEASE.md) for the judge walkthrough. Keep only one operator tab active while flying; the accepted and experimental paths share a browser origin and local mission store.
