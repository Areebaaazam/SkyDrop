# SkyDrop immersive experiment

`experiment/immersive-3d` starts at the accepted cinematic checkpoint `c81c3ee`. The [cinematic fallback](https://techrookies.nextlevel.ae/skydrop-cinematic/) is still separate. Simulator, custody, planning and benchmark modules are unchanged.

## Scenes

- **Drone concept:** original procedural meshes, directional key and rim lights, bounded pointer tilt, a small bob, and opposing propeller pairs. Inspect payload separates the fictional cassette. Three.js 0.187.0 is the only new application dependency. No Spline scene or export was present; its self-hosted export would also introduce another runtime. The locally bundled still image remains available and is shown first. Desktop users with a fine pointer can get the 3D plate after idle; narrower screens and reduced-motion users opt in. A WebGL 2 check happens before importing the renderer. Context loss restores the image.
- **Performance:** canvas is capped at 220,000 drawing pixels and about 30 draws per second, without multisample antialiasing, shadow maps or post-processing. The frame scheduler cancels outside the viewport or on a hidden tab. Reduced motion renders on demand without idle, rotor animation or pointer tilt. Returning to the still or entering Mission Control disposes geometry/materials and releases the graphics context. The imported JS module can remain cached.
- **Mission atlas:** default is the existing 2D SVG. The optional fixed isometric projection draws fictional block geometry and the same validated flight paths. It is a lazy SVG view, not a second WebGL renderer, and has no render loop; it updates on simulator polls. Paused/stopped positions are the exact current samples. No action is authorized by the map.
- **Decision circuit:** four state indicators are taken from the existing specialist recommendations and link to the current rule-based decision. This diagram does not delay actions or replace the full evidence.

## Review

Choose **Inspect payload** on the entrance, or **Experience the Judge Demo** → **Prepare adaptive diversion**. In Live Monitoring, change **Map view** to isometric or back to 2D at any time. Review and approve a recovery explicitly. A stopped simulation does not represent a real landing. All hardware, sample data and routes remain fictional.

Use `npm test` and `npm run build` to verify locally. The existing deterministic benchmark result remains the regression reference.