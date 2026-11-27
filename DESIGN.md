# SkyDrop design system

Premium aerospace engineering meets medical precision. The approved Precision Emblem and industrial quadrotor remain the identity. The entrance is an exhibit; Mission Control is an instrument. Both use the same materials and typography, but critical screens favor legibility over spectacle.

| Token | Purpose |
|---|---|
| `#08111F` deep navy | App and entrance ground |
| `#1A1F27` graphite | Structural details and evidence track |
| `#F4F7FB` satin white | Primary text and visual reference for drone shell |
| `#3B82F6` electric blue | Main actions |
| `#60A5FA` bright blue | Focus, links and navigation emphasis |
| Green, amber, red | Named operational states; never the only cue |

Space Grotesk for display, Inter for controls and prose, JetBrains Mono for coordinates and measurements. All fonts are served locally with licenses. Use 12px framed work surfaces, 8px controls, a single separator between sections, stronger contrast for buttons and inputs, and tabular numerals for measurements. Native selection controls and range inputs keep keyboard affordances. Use direct labels, explicit empty/error states, and accessible specialist evidence. Forms take priority on small screens; tables scroll within their own frame when needed. The desktop rail becomes two labeled navigation groups on phones.

## Motion and depth

CSS custom properties in `identity-ui.css` extend `--ease-sky: cubic-bezier(.22,1,.36,1)`. Standard feedback uses 150ms; the route heading enters over 420ms from an already legible state; the landing exhibit uses 610ms with a 50ms offset. Animate transform or opacity rather than sizing. Approved path emphasis is cosmetic and starts only when a validated route is applied. The recovery notice, pause marker, controls, and full evidence are not delayed. No page exit blocks routing or adds wait time. Reduced motion keeps all controls and removes nonessential movement.

The approved Three.js drone is an optional conceptual exhibit with a still fallback. Neither this geometry nor the isometric SVG atlas changes a route or represents certified equipment. The atlas uses the same simulated coordinates, sites, exclusions, and routes as the 2D projection. Decorative heights and neighborhoods do not support obstacle avoidance. No photogrammetric data is shipped.

## References

Eszter Bial: scale contrast and measured editorial spacing. Apple: let the product silhouette and a clear primary action lead. Linear: legible, restrained operational UI and visible product evidence. Active Theory's live route redirected to an unsupported page here; the project's prior review of the public V6 case study informed its single focal exhibit, not a recreation of the interaction. No reference assets or source code were copied.
