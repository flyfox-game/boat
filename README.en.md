# 逐浪 · TIDEBREAKER

[简体中文](./README.md) | English

A **3D jetski racing game** built with pure HTML, CSS and vanilla JavaScript. Ten jetskis launch side by side from the same start line and battle nine AI rivals across six hand-built water circuits, every one a non-circular course with both left and right bends. Hold accelerate longer to build speed up to **200 km/h**; each tap of Left / Right only turns the bow a small step (~2.6°), while holding turns slowly. Hitting the course edge or an obstacle spins your boat in place for **2 seconds**, hitting another jetski spins both boats for **4 seconds**; in every case the boat is first thrown **two boat lengths (7.8 m)** clear of what it hit so it cannot re-collide when the spin ends, and then the bow automatically realigns with the course direction. The hulls are slender (half the usual width) and each boat carries its own logo badge with a distinct vector emblem, shown in 3D labels, on the navigation mini-map and in result standings. The race ends the instant any boat crosses the finish line.

- **Play online**: <https://boat.lucumt.info> (GitHub Pages custom domain; fallback <https://flyfox-game.github.io/boat/>). Works in desktop and mobile browsers.
- **Open locally and play**: double-click `index.html` in any modern browser. No Node.js, npm, third-party packages, network access or build step is required to play.
- **Repository**: <https://github.com/flyfox-game/boat> (the GitHub button at the top-right of the page links straight to it).
- **Zero dependencies, fully offline**: no libraries, no CDN, no external images or audio files. The 3D scenes are drawn in real time by a custom Canvas 2D software-3D pipeline, and the soundtrack, engine and sound effects are synthesised with the Web Audio API. The only bundled assets are two open-source typefaces (Smiley Sans and Barlow Condensed, OFL 1.1) embedded as base64 in `styles.css`.
- See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full architecture design ([中文](./ARCHITECTURE.zh-CN.md)).

![逐浪 · TIDEBREAKER main menu](./tidebreaker-game-page.png)

| Ten boats on one start line | Night mode |
| --- | --- |
| ![Starting countdown](assets/screenshots/countdown.png) | ![Night race](assets/screenshots/race-night.png) |

| Volcano Gauntlet (Hard · Night) | Results and sharing |
| --- | --- |
| ![Volcano Gauntlet](assets/screenshots/race-volcano-night.png) | ![Result screen](assets/screenshots/result.png) |

## Table of Contents

- [Quick Start](#quick-start)
- [Controls](#controls)
- [Requirements Traceability](#requirements-traceability)
- [Gameplay Rules](#gameplay-rules)
- [Dynamic Acceleration and the 200 km/h Top Speed](#dynamic-acceleration-and-the-200-kmh-top-speed)
- [Three Difficulties, Six Courses and the Navigation View](#three-difficulties-six-courses-and-the-navigation-view)
- [Day / Night Modes and Visual Design](#day--night-modes-and-visual-design)
- [3D Rendering and AI Behaviour](#3d-rendering-and-ai-behaviour)
- [Audio Design](#audio-design)
- [History, Statistics and Sharing](#history-statistics-and-sharing)
- [File Structure and Architecture](#file-structure-and-architecture)
- [Automated Tests](#automated-tests)
- [Local Data and How to Clear It](#local-data-and-how-to-clear-it)
- [Fonts and Licenses](#fonts-and-licenses)

## Quick Start

> **Two ways to play**: double-click `index.html` to open and play locally, or visit <https://boat.lucumt.info> for the online version.

1. Double-click **`index.html`** (or drag it into a browser window). Keep `styles.css` and `game.js` beside it. Desktop Edge / Chrome are recommended; you can also go straight to the online version at <https://boat.lucumt.info>, or use any static file server (`npx serve .`, `python -m http.server 8000`).
2. On the main menu, choose a difficulty, one of its two circuits and the race time limit (default **5 minutes**, adjustable from 1 to 15 minutes) in the Race Control panel.
3. Click **鸣笛出发** (Start Race) or press `Enter`. During the 3-2-1 countdown the camera pulls back to show all ten boats lined up on the start line; at GO it smoothly pushes in to the chase view.
4. Because of browser autoplay policies, audio starts after your first click or key press. The sound button changes from “点击开声” to “音乐 开”; background music then plays continuously through the menu, race, pause and result screens.

> Portrait phones are supported: the setup panel stacks vertically, the HUD reflows into a compact layout, and the on-screen Control Lights keys double as touch steering buttons. See `assets/screenshots/mobile-menu.png` and `mobile-race.png`.

## Controls

| Key / Action | Effect |
| --- | --- |
| `↑` (or `W`, or hold the on-screen Accelerate key) | Accelerate. The longer you hold, the deeper the throttle and the faster you go, up to **200 km/h**. Lights up the green accelerate indicator, the bow lamp / exhaust glow in 3D and the HUD drive state |
| `↓` (or `S`, or hold Brake) | Brake. Braking force is computed dynamically from the current speed; lights up the red brake light, stern lamps and HUD state. Brake wins if both `↑` and `↓` are held |
| `←` `→` (or `A` `D`, or hold Left / Right) | Steer. **Each fresh press only turns a small step** (`steerTap = 0.045 rad ≈ 2.6°`); holding adds a slow continuous yaw rate (about 25–32°/s, slightly faster at speed) and releasing lets the rudder ease back to zero. Lights up the amber turn lamps in the HUD and the matching 3D side signal lamp flashes on the boat |
| `N` or Day / Night switch | Toggle day and night mode — 3D world, UI palette and music mood change together with a 1.1 s transition |
| `P` / `Esc` or the top-bar Pause button | Pause / resume. Timing, rivals, collisions and camera freeze; music ducks but keeps playing |
| `M` or the sound button | Mute / unmute everything. Shows “已静音” and a crossed-out speaker while muted |
| `H` or the Archive button | Open the local race archive and statistics (pauses the race first if playing) |
| `Enter` on the main menu | Start the race (activates the focused button when focus is on another button) |
| `1` `2` `3` or `←` `→` on the menu | Select Easy / Medium / Hard difficulty; `[` `]` cycles the two circuits of the current difficulty |
| `Enter` on pause / result | Resume / race again when focus is not on a button |
| Top-right GitHub button | Opens <https://github.com/flyfox-game/boat> in a new tab |
| Share panel | Preview the 1080×1440 poster, save it as PNG, copy the share text, or invoke the system share sheet where `navigator.share` exists |

## Requirements Traceability

| # | Requirement | Implementation |
| --- | --- | --- |
| 1 | Day mode and night mode | Top-bar segmented switch and `N` key; sky, sun / crescent moon, stars, clouds, sea, shoreline biomes, prop lights, HUD palette and music mood all change with a ~1.1 s `themeMix` transition; preference is persisted |
| 2 | No extra dependencies, runs directly in a browser | Classic scripts only (no ES modules, no npm packages, no CDN, no external requests). Double-click `index.html` over `file://`. Fonts are base64-embedded; Node.js is only used for development builds and tests |
| 3 | Player vs. 9 other jetskis within a time limit; first to the finish wins | Ten boats (player + nine AI) race one lap. When any boat reaches `raceDist ≥ course length` the race ends immediately; a player crossing first is champion, otherwise final rank comes from current progress |
| 4 | Default 5-minute race time, adjustable | `durationSec = 300` by default; `−` / `+` adjust in 1-minute steps within 1–15 minutes; quick presets 2′ / 3′ / 5′ / 8′; persisted |
| 5 | Easy, medium and hard (complex) difficulties with different turns and complexity | Two circuits per difficulty, all multi-lobed non-circular layouts with clear left and right bends: Easy sweeping left/right bends (half-width 22 / 21.5 m, minimum radius 112 / 91 m); Medium linked left/right bends (18.5 / 18 m, 68 / 53 m); Hard tight switchbacks and the narrowest channels (15.5 / 15 m, 44 / 50 m, 30 / 32 obstacles, faster AI) |
| 6 | Edge or obstacle hit → spin in place for 2 s; boat hit → spin in place for 4 s | `SPIN.EDGE = SPIN.OBSTACLE = 2.0`, `SPIN.BOAT = 4.0`. On impact the boat is thrown **two boat lengths (7.8 m)** clear along the course before spinning. While waiting, the boat is frozen in place, spins, has zero speed and ignores input; **after the wait the bow auto-realigns to the course forward direction** with a short grace period. A player–AI collision separates both boats fore and aft and spins both for 4 s |
| 7 | The race ends as soon as either side finishes | Every frame checks all boats. The first finisher (player or AI) ends the race in `finished` and opens the result overlay with champion and final standings. If time expires with nobody finished, boats are ranked by current progress |
| 9 | Background music throughout | A single `AudioEngine` continuously schedules original synth music for day and night through the menu, countdown, race, ducked pause and result screens, layered with ocean ambience and a speed-reactive engine |
| 10 | GitHub link to `https://github.com/flyfox-game/boat` | Visible top-bar `#githubLink` (`target="_blank"`, `rel="noopener noreferrer"`, `aria-label`) on desktop and mobile; share text and poster footers instead carry the online play address `boat.lucumt.info` (`SITE_URL`) |
| 11 | Statistics and sharing of history | Up to 60 races persisted in `localStorage`. The Race Archive shows total races, wins, win rate, best win, a rank-distribution bar chart, recent form, per-difficulty records and a full table; supports sharing archive / single-race posters, copying text, saving PNG and system sharing |
| 12 | 3D scene presentation | Custom Canvas 2D software-3D pipeline: perspective camera, near-plane clipping, painter's sorting, double-sided lighting, distance fog, procedural jetski / prop / obstacle / gate meshes, spray particles, soft foam wakes, glow sprites and 3D labels carrying each boat's own logo badge and staggered in two rows |
| 13 | Bilingual design and readme docs modelled on `shooting` | This file, `README.md`, `ARCHITECTURE.md` and `ARCHITECTURE.zh-CN.md`, plus `docs/superpowers/` design notes and plan; same directory layout, build script, CDP test harness and screenshot workflow as `shooting` |
| 14 | Never commit or push proactively | No git operations were run during development; commits and pushes happen only when the user explicitly asks — after that request the code was pushed to <https://github.com/flyfox-game/boat> (`main`, live at <https://boat.lucumt.info>) |
| 15 | Multiple circuits and a navigation view showing current location and time to finish | Six circuits across three difficulties. The top-right mini-map draws the whole ribbon, obstacles, four gates and each boat's own logo badge (the player with a pulsing ring and heading pointer), with progress %, remaining metres, ETA (`约 mm:ss`) and a progress bar |
| 16 | Up accelerates, down decelerates, left/right steers, with matching light cues | Keyboard `↑↓←→` (plus `WASD`) and on-screen buttons. The four Control Lights keys glow green / red / amber while held, matching the 3D bow / exhaust glow, stern brake lamps and left / right amber signal lamps; the HUD hint describes the active light state |
| Added | All jetskis share the same start line | All ten boats line up laterally at `s = 0` with spacing larger than the collision distance; the countdown camera pulls back to show the full grid |
| Added | Bow auto-realigns after a wait | When the spin timer reaches zero, player and AI bows snap to the local course tangent, the player camera realigns too, and the boat can accelerate immediately |
| Added | The other 9 jetskis must not collide with each other | AI–AI contact never triggers a spin penalty; it only applies a penalty-free soft separation (`AI_SEPARATE_DIST = 1.55 m`), backed by candidate-lane planning. AI `boatHits` stays 0 for an entire race with no `boat` spin events; after an obstacle knock-back an AI also steers around the same obstacle instead of looping on it |
| Added | Hold accelerate longer to go faster; acceleration and braking computed dynamically from current speed; top speed 200 km/h | Dynamic model: throttle ramps from 0.72 to 1.0 while accelerating, acceleration falls as speed rises, ~5.8 s from rest to 200 km/h which is then clamped; releasing coasts with speed-dependent drag; braking deceleration also grows with speed |
| Added | No continuous screen shake while moving | Fixed non-decaying collision shake: shake now decays quickly every frame and is zero during normal forward motion (verified by tests) |
| Added | Circuits must not be rings; they need left and right turns, and each Left / Right press should only turn a small portion | All six circuits are 4–5-lobed non-circular shapes (min / max radius from the centroid 0.50–0.62); each has more than 360° of cumulative left bend, more than 80° of right bend and 6–11 alternating bend sections. A fresh press adds just 0.045 rad (~2.6°) of yaw; holding adds only `0.56 × (0.78 + 0.22·v/vMax)` rad/s, and the rudder eases back to zero on release |
| Added | Halve every jetski's width; after a hit separate by two boat lengths from the object / obstacle to avoid re-colliding on restart | `BOAT_WIDTH_SCALE = 0.5` scales hull mesh, lamp anchors and wake lateral offsets: width drops from 1.6 m to 0.8 m (mesh half-width 0.40 m, length stays ~4.0 m). Edge hits bounce the boat 7.8 m inside the boundary; obstacle hits knock it back along the course and offset it toward the centre line so the body clears the obstacle by ≥ 7.8 m; boat collisions place the two boats fore and aft at 12.3 m centre distance (≥ 8.4 m body gap) |
| Added | Every jetski needs a different logo, not a simple dot | `LOGOS` defines ten distinct vector emblems (surge arrow / whale spout / dragon / shark fin / petrel / orca / flyfish / gale / flame / thunder). `logoSvgMarkup` renders SVG badges for result standings and `drawBoatLogo` (Path2D) draws them in 3D labels and on the navigation mini-map, replacing the old coloured dots |

> Requirement numbers follow the original request, which skips 8.

## Gameplay Rules

- **Common start line**: ten boats line up side by side at the start line, player slightly left of centre. All boats are locked during the 3-2-1 countdown and launch together at GO.
- **Ranking**: sorted by unwrapped `raceDist` descending. At the start all values are 0, so the player is provisionally ranked first until real progress separates the fleet.
- **Steering**: each fresh press of `←` / `→` immediately turns the bow a small step (`steerTap = 0.045 rad ≈ 2.6°`); only holding the key adds a slow continuous yaw rate of `0.56 × (0.78 + 0.22·v/vMax)` rad/s (about 25–32°/s), and the rudder eases back to zero on release. Steering authority grows only slightly with speed, so corners require lifting off or braking early.
- **Collision penalties and knock-back**:
  - Hitting the course edge: the hull is pushed back inside to **two boat lengths (7.8 m)** from the boundary, then spins in place for **2 s**;
  - Hitting an obstacle (rock / red-white pylon / floating crate): the hull is knocked back along the course and offset toward the centre line so its body clears the obstacle surface by ≥ **two boat lengths (7.8 m)**, then spins in place for **2 s**;
  - Hitting another jetski: **both player and AI** spin in place for **4 s**, placed fore and aft at `3 × boat length + 0.6 m = 12.3 m` centre distance (≈ 8.4 m body gap, ≥ two boat lengths) and never beyond the finish line;
  - While spinning, speed is 0, position is fixed and input is ignored. When the timer expires the bow snaps to the course tangent and a short grace period begins (1.2 s player, 1.9 s AI), so the boat can restart without immediately hitting the same obstacle or rival again.
- **AI behaviour**: nine AI boats use the same candidate-lane + pure-pursuit controller. They avoid obstacles, follow or pass other boats and brake early for corners under a dual limit of lateral acceleration and the maximum yaw rate available at the current speed. **AI never triggers boat-collision spins against other AI**; pairs closer than `AI_SEPARATE_DIST = 1.55 m` are softly separated without penalty. AI rarely hits an obstacle or edge (0 spins across a full idle race); if it does, it spins for 2 s, auto-realigns and continues.
- **Wrong way**: if the player's heading is more than ~105° away from the course tangent while moving backwards for 0.75 s, a “逆行！请调头” warning and beeps appear.
- **Finish**: the first boat to cross the line ends the race and opens the result overlay with rank, champion, time, six stat tiles and the full ten-boat standings. If the time limit expires first, standings are decided by progress and marked “时间到” (Time up).
- **Pause**: `P` / `Esc` / top-bar button; switching tabs auto-pauses. All simulation and timing freeze; music keeps playing at a lower level.

## Dynamic Acceleration and the 200 km/h Top Speed

All boats share one physics model (`PLAYER_PHYS` and the pure functions `calcAccel`, `calcBrakeDecel`, `calcCoastDrag`, `calcTurnFactor` in `src/00-config.js`):

```text
vN        = clamp(v / vMax, 0, 1)                         vMax = 200 / 3.6 ≈ 55.56 m/s
throttle  = 0.72 + 0.28 × clamp(accelHold / 2.6, 0, 1)   // the longer ↑ is held, the deeper the throttle
accel     a(v) = 17.5 × (1 − 0.78 × vN^1.5) × throttle    // falls with speed; positive at 200 km/h
coast     d(v) = 2.6 + 9.5 × vN^1.6                       // natural drag when no key is held
brake     b(v) = 12.5 + 21 × vN^0.85 + 2.6 × 0.55         // stronger at higher speed
steer fac tf(v) = 0.78 + 0.22 × clamp(v / vMax, 0, 1)
tap step  Δψ_tap = 0.045 rad ≈ 2.6°                       // added immediately on each fresh ← / → press
hold yaw  ω = steer × 0.56 × tf(v)                        // ≈ 0.44–0.56 rad/s (25–32°/s); rudder eases to zero on release
corner limit v_steer(k) = (0.56 × 0.78) / (k − 0.56 × 0.22 / vMax)   // fastest speed at which full rudder holds curve k
```

Holding `↑` from rest integrates to roughly **100 km/h in 2.1 s**, **150 km/h in 3.4 s**, **180 km/h in 4.5 s** and the **200 km/h cap in ~5.8 s** (about 190 m). Braking from 200 to 100 km/h takes ~0.93 s; stopping from 200 km/h takes ~2.3 s and ~55 m. Steering authority: at 200 km/h full rudder gives a ~99 m turning radius, and by `v_steer` the limit speeds for radius 112 / 91 / 68 / 53 / 44 / 50 m bends are about 191 / 157 / 118 / 92 / 77 / 87 km/h — so you must lift or brake before a bend. AI top-speed factors are 0.79–0.85 (Easy), 0.87–0.93 (Medium) and 0.94–0.995 (Hard), i.e. about 158–199 km/h, with a gentle rubber-band term and corner speeds derived from both lateral acceleration and steering capability.

> An external autopilot (driving only through arrow-key input — tapping / holding to steer, accelerate and brake — never editing game state) wins all six circuits with zero collisions: Sunrise Cove 61.3 s, Coral Lagoon 63.6 s, Emerald Fjord 92.1 s, Mangrove Maze 89.6 s, Volcano Gauntlet 112.8 s and Storm Strait 106.2 s, topping out at 199 km/h. With an idle player, Hard AI finishes in ~109–116 s, so winning Hard requires using the 200 km/h straights and braking well.

## Three Difficulties, Six Courses and the Navigation View

| Circuit | Difficulty | Half-width | Length | Min curve radius | Tight-bend share | Left / right bend angle | Bend sections | Obstacles | Shape | AI finish time (idle player) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Sunrise Cove 晨湾环线 | Easy | 22.0 m | 3,255 m | 112 m | 0% | 456.6° / 96.6° | 6 | 12 | Three-bay loop | ~76.5 s |
| Coral Lagoon 珊瑚潟湖 | Easy | 21.5 m | 3,300 m | 91 m | 0% | 502.3° / 142.3° | 8 | 14 | Four-lobe lagoon | ~79.6 s |
| Emerald Fjord 翡翠峡湾 | Medium | 18.5 m | 4,478 m | 68 m | 0.2% | 669.0° / 309.0° | 8 | 20 | Linked left–right bends | ~100.2 s |
| Mangrove Maze 红树林迷宫 | Medium | 18.0 m | 4,082 m | 53 m | 1.9% | 685.3° / 325.3° | 11 | 22 | Five-lobe loop | ~95.6 s |
| Volcano Gauntlet 熔岩回廊 | Hard | 15.5 m | 4,834 m | 44 m | 5.4% | 793.9° / 433.9° | 11 | 30 | Tight switchbacks | ~115.6 s |
| Storm Strait 风暴海峡 | Hard | 15.0 m | 4,817 m | 50 m | 2.1% | 760.0° / 400.0° | 10 | 32 | Narrow storm strait | ~109.5 s |

> “Tight-bend share” is the fraction of centreline samples whose radius of curvature is below 70 m. “Left / right bend angle” is the cumulative turning angle around the lap (`Σ|κ|·ds`, summed separately by sign) and “bend sections” counts alternating left / right bend segments. All six circuits are 4–5-lobed non-circular shapes (min / max radius from the centroid only 0.50–0.62) — **none is a ring or an oval** — and every one has long left-hand sweepers plus clear right-hand bends. Centrelines come from polar control points (20 radial factors, 4–5 lobes) through a closed Catmull-Rom spline resampled to 4 m arc-length steps. AI idle-run figures come from full `debugSimulate` runs: AI boat-collision count is always 0, AI edge + obstacle spins total 0, and the closest AI spacing is 1.56–1.73 m (above the spin threshold).

**Navigation view** (top-right HUD) redraws a Canvas mini-map every frame: water ribbon, dashed centreline, checkered start / finish, three split-gate ticks, all obstacles, each of the nine AI boats as its own logo badge, and the player as an orange logo badge with a pulsing ring and a heading pointer. Under it, **progress %, distance to finish, ETA (`约 mm:ss`)** and a progress bar update live; at ≤ 0.5 m remaining it shows “即将冲线”. Data comes from `game.getNavigationInfo()`; ETA uses current speed, falling back to recent pace or 22 m/s while slow or spinning.

**Difficulty differences**: selectable circuits, channel width, bend tightness, obstacle density, AI top-speed factors (0.79–0.85 / 0.87–0.93 / 0.94–0.995) and AI cornering lateral-acceleration limits (16.5 / 21.5 / 27 m/s²). Converted through the speed factors, AI ceilings are 158–170 / 174–186 / 188–199 km/h (plus a −0.032…+0.038 rubber-band term); measured peaks on these circuits are 150–161 / 166–177 / 180–190 km/h.

## Day / Night Modes and Visual Design

- **Day**: deep-teal UI base + coral `#ff5a36` + lagoon cyan `#25d3d6` + foam white; bright sky, sun halo, white clouds, turquoise sea and warm shorelines.
- **Night**: abyss-blue UI base + bioluminescent mint `#5ff0d0` + signal coral `#ff6a48` + warm gold `#ffd66b`; deep-blue sky, stars, moon with crescent mask, moonlit water glints, glowing channel buoys, lighthouses, braziers and boat navigation lights.
- `themeMix` (0 → 1 over ~1.1 s) interpolates the full day/night palettes for sky, fog, water, shore, foliage and glow alpha; CSS variables follow. Music mood switches with the theme (Day: bright 112 BPM major progression; Night: 96 BPM darker synthwave).
- The interface uses a “marine broadcast / racing bib” language: slanted coral blocks, a checkered start/finish motif, Barlow Condensed numerals, glass panels with a tri-colour top stripe, and the immediate-feedback Control Lights pad.

## 3D Rendering and AI Behaviour

- **Renderer** (`src/20-render.js`): `Camera3D` handles perspective projection, direction projection for sky bodies and horizon height. `Renderer3D` transforms polygons to camera space, clips against the near plane (single-plane Sutherland–Hodgman), culls off-screen faces, sorts by average depth and fills with Canvas 2D. `flush()` draws polygons, depth-sorted glow / particle sprites and 3D labels; each label carries that boat's logo badge (`drawBoatLogo` renders ten cached vector emblems through `Path2D`) instead of a plain coloured dot.
- **World** (`src/40-world.js`): each circuit is split into 16 m chunks (204–303 in total, 22,000–29,500 static faces per circuit), each containing bank slope / top / outer cliff / waterline foam, four water columns, obstacle meshes, edge markers, start checkers and gates. Only chunks within 160 m ahead are submitted (the far 20% fades out); a typical view draws ~1,100–1,900 faces.
- **Sky and water**: 2D gradient sky with direction-projected stars, merged clouds, sun / moon, distant sea gradient and reflection strips; water colours follow smooth swell bands along track arc-length with night moon glints.
- **Models and effects** (`src/30-models.js`, `src/50-effects.js`): ten liveried jetskis (lofted hull, rider, helmet, arms, handlebars, jet nozzle, 79 faces each; **all lateral coordinates are multiplied by `BOAT_WIDTH_SCALE = 0.5`** — 0.8 m wide, mesh half-width 0.40 m, ~4.0 m long — with lamp anchors and wake offsets halved to match); biome-specific procedural props (palms, pines, rocks, huts, umbrellas, lighthouses, braziers, dead trees, flags, driftwood, pillars); three obstacle types; start and split gates; pooled spray, splash rings, confetti and soft foam wake sprites.
- **3D labels**: only the five nearest AI boats within 90 m carry a label (`number · name` plus logo badge); labels are staggered 23 px in two rows by lateral order so ten boats on the same start line never overlap each other.
- **AI controller** (`computeAI` in `src/60-game.js`): each frame it gathers obstacles within 88 m and boats within 44 m, generates candidate lateral positions (preferred lane, current lateral and ±1.65 m offsets, a 25-point uniform grid, obstacle pass lines `o.lat ± (r + 2.25 / 2.65)`, free slots beside neighbours `o.lat ± (1.7 / 3.4)`), scores them by lane attachment, obstacle clearance (`r + 2.2`) and boat spacing (2.0 m for slow boats, 1.55 m otherwise), and slews the chosen lane at up to 6 m/s (2.8 m/s while recovering) for hysteresis. Steering is not written directly: pure pursuit plus lateral error gives a desired yaw rate `wantYawRate = 2v·sin(diff)/max(4, look) + clamp(eLat·0.35, ±0.16)`, normalised by the maximum yaw rate at the current speed (`0.56 × calcTurnFactor(v, vMax)`) into `steer`, matching the tap-steering model exactly. Corner speed obeys both lateral acceleration (`sqrt(0.92·latAccel / κ)`) and steering capability (`v_steer(κ)`); speed caps follow slower / spinning boats, and the obstacle speed cap is decided from the planner's committed lane `bestLat` (not the in-transition `chosenLat`) so a lane change is not slowed into losing its steering authority. AI–AI contact is handled by penalty-free soft separation in `resolveCollisions` and never spins.

## Audio Design

- **Unlock and buses**: the first click or key creates / resumes the `AudioContext`. `master → DynamicsCompressor → Analyser → destination` splits into `musicBus`, `sfxBus` and `engineBus`. Muting only pulls `master` near zero; scheduling continues.
- **Adaptive music**: 16-step bars, four-bar loop, look-ahead scheduler (`setInterval 36 ms`, 0.16 s look-ahead). Day at 112 BPM: Fmaj7–G6–Am7–Cmaj7, four-on-the-floor kick, snare on 2 / 4, off-beat open hats, filtered square plucks, pad and sparkle bells. Night at 96 BPM: Am7–Fmaj7–Cmaj7–G7, broken kick pattern, sine bell lead and darker pads. Music bus gain is 0.34 normally, 0.11 when paused (still scheduling) and 0.36 on the result screen.
- **Ambience and engine**: three LFO-modulated filtered-noise layers for waves; the player engine mixes saw, triangle and band-passed noise driven by speed, throttle and spin state.
- **SFX** (inspectable via `audio.sfxLog`): countdown beeps and a three-note GO, edge crash (long splash + sand + low thud), obstacle crash (wood / rock thump + high debris), boat collision (splash + inharmonic metal partials + mist), spin-end rising chirp, overtake chirps, wrong-way warning, finish fanfare / descending sting, and UI clicks.

## History, Statistics and Sharing

- Every finished race (win, loss or time-up) is stored in `localStorage` (up to 60 entries, newest first): timestamp, circuit, difficulty, time limit, outcome (finish / timeout), result, rank, race time, progress, top / average speed, distance, edge / obstacle / boat hits, total spins, champion info, theme and flags for new best win / first win.
- **Race Archive panel**: four KPI tiles (races, wins, win rate, best win), a rank-distribution bar chart (P1 gold, podium teal, others pale teal, with tooltips and ARIA labels), recent form (last 10, newest first), per-difficulty wins and totals, cumulative distance, top speed, collisions and a scrollable 60-row table where each row can be shared. Buttons: “分享我的档案” and “清空记录” (two-step confirmation).
- **Posters (1080×1440 PNG)** are drawn locally with Canvas 2D and adopt the race's day / night palette. The race poster embeds the 3D finish snapshot (or a procedural ocean / jetski fallback for older records), circuit and difficulty, a huge rank headline, finish / winning time, badges (new best, first win, champion), six stat tiles, a history strip, date and the online address `boat.lucumt.info`. The archive poster shows the four KPIs, rank chart, recent chips and four latest races. Both single-race and archive share texts end with `https://boat.lucumt.info`.
- **Sharing options**: save PNG (`<a download>` with a `canvas.toBlob` PNG), copy text (Clipboard API → `execCommand('copy')` fallback → manual-copy notice) and system share (`navigator.share`; prefers sending a PNG `File`, stays silent on `AbortError`, falls back to text-only share and then to copying). Everything is rendered locally; no data is uploaded.

| Share poster | Race archive | Share panel |
| --- | --- | --- |
| ![Race poster](assets/screenshots/share-poster.png) | ![Race archive](assets/screenshots/history.png) | ![Share panel](assets/screenshots/share.png) |

## File Structure and Architecture

```text
boat/
├── index.html                     # Playable page (semantic markup + inline icons)
├── styles.css                     # Built stylesheet with embedded fonts
├── game.js                        # Built classic script (single IIFE, no modules, no dependencies)
├── README.md / README.en.md       # Chinese / English readme
├── ARCHITECTURE.zh-CN.md / ARCHITECTURE.md  # Chinese / English architecture design
├── tidebreaker-game-page.png      # Hero screenshot used above
├── CNAME                          # GitHub Pages custom domain (boat.lucumt.info)
├── .nojekyll                      # Skip Jekyll processing and publish files as-is
├── docs/superpowers/
│   ├── specs/2026-12-27-tidebreaker-design.md  # Requirements and design decisions
│   └── plans/2026-12-27-tidebreaker.md         # Implementation and verification plan
├── assets/
│   ├── fonts/                     # Smiley Sans (full OFL font), Barlow Condensed 500–800, LICENSE.txt
│   └── screenshots/               # Menu, countdown, races, result, share, archive and mobile captures
├── src/                           # Development sources (numeric order is concatenation order)
│   ├── 00-config.js               # Constants, difficulties, circuits, physics / steering pure functions, themes, liveries and the ten LOGOS
│   ├── 10-audio.js                # Web Audio engine: adaptive music, ambience, engine, SFX
│   ├── 20-render.js               # Camera3D, Renderer3D (clipping, sorting, sprites, logo labels, speed lines), drawBoatLogo
│   ├── 30-models.js               # Half-width jetski mesh (× BOAT_WIDTH_SCALE), props / obstacles / markers / gates, face sink
│   ├── 40-world.js                # Spline centreline, resampling, chunks, projection, sky & water rendering
│   ├── 50-effects.js              # Particle pool, crash splash, confetti, soft foam wakes
│   ├── 60-game.js                 # State machine, physics & tap steering, knock-back / realign, AI planner, race flow, camera, storage
│   ├── 65-share.js                # History statistics, share text, 1080×1440 race / archive posters
│   ├── 70-ui.js                   # Menu, HUD, control lights, logo mini-map, pause, result (logo standings), archive, share
│   ├── 80-main.js                 # Bootstrap, resize, adaptive quality, main loop, window.__TIDE__
│   └── styles.css                 # Style source (font placeholders replaced by build script)
├── tools/
│   ├── build.mjs                  # Zero-dependency build: src → game.js / styles.css
│   └── screenshots.mjs            # Zero-dependency screenshot generator for the docs
└── tests/
    ├── cdp-harness.mjs            # Chrome DevTools Protocol driver (Node built-ins only)
    └── game.test.mjs              # 13 end-to-end test groups
```

- **State machine**: `menu → countdown → playing ⇄ paused`, `playing → finished → countdown / menu`.
- **Main loop**: `requestAnimationFrame` → `game.frame(dt)` (theme transition, simulation, camera, engine audio) → `game.render()` (sky, world, boats, effects, glows, labels, speed lines) → `ui.syncHUD()` (rank, timer, speed, lights, spin banner, navigation map).
- **Source concatenation**: `node tools/build.mjs` uses only Node built-ins to wrap `src/00-…` through `80-…` in one IIFE as `game.js`, and replaces the five `__FONT_*__` tokens in `src/styles.css` with base64 woff2 data URIs from `assets/fonts/`. Playing never needs this script.
- **Online hosting and deployment**: the site is published by GitHub Pages' branch deployment straight from the root of `main`, with no custom GitHub Actions workflow; the root `CNAME` file sets the custom domain `boat.lucumt.info` and `.nojekyll` serves files as plain static assets. Live at <https://boat.lucumt.info> (fallback <https://flyfox-game.github.io/boat/>); pushing to `main` makes GitHub rebuild and republish automatically.
- **Debug interface**: `window.__TIDE__` exposes `game / audio / ui / renderer / effects / config / share`, plus `getState()`, `getGeo(id)`, `getNavigationInfo()`, `startRaceNow(opts)`, `teleportBoat(id, s, lateral, yawOffset, speed)`, `forceSpin(id, cause)`, `setBoatSpeed(id, speed)`, `getBoatMesh(id)`, `logoSvgMarkup(id)`, `drawBoatLogo(...)`, `debugSimulate(seconds, input)`, `addTestRecord(rec)` and `getEventLog()`; `config.physics` exposes the four dynamic physics pure functions, and `config` also exposes constants such as `LOGOS / BOAT_LENGTH / BOAT_HALF_LENGTH / BOAT_WIDTH_SCALE / AI_SEPARATE_DIST`.

For the layered view, numeric formulas, module contracts, rendering and audio pipelines, AI planner details and test design, see [ARCHITECTURE.md](./ARCHITECTURE.md).

## Automated Tests

Playing does not require Node.js. Running tests, rebuilding or regenerating screenshots needs **Node.js 22+** (built-in `node:test`, global `fetch` and `WebSocket`) and a local Edge or Chrome (`BROWSER_PATH` overrides the browser path). No Playwright or npm packages are used.

```bash
node --test tests/game.test.mjs     # 13 end-to-end test groups, ~100 seconds
node tools/screenshots.mjs          # optional: regenerate documentation screenshots (~27 s)
```

The tests launch headless Chromium through the DevTools protocol, open `file://…/index.html` directly and cover:

1. **Offline load & zero dependencies**: title, menu, embedded fonts available, only `game.js` / `styles.css` referenced, no http(s) requests, GitHub link href / target / rel / visibility, default 5 minutes, default difficulty and cards, three difficulties, six unique circuits, 200 km/h config.
2. **Day / night**: button and `N` toggle, `data-theme`, `aria-pressed`, music mood, `themeMix` reaching 1, rendered image and face-count changes, preference persistence across reload.
3. **Difficulty / circuit / duration**: card, number-key and bracket switching; thumbnails actually drawn; six-circuit geometry differences (width, length, min radius, tight-bend share, obstacles, bank non-folding); each circuit is checked to be **not a ring** — clear left and right bends (left > 360°, right > 80°), six or more alternating bend sections and a centroid radius ratio ≤ 0.65; default 300 s; plus / minus / presets; clamping 1–15 minutes; settings restored after reload.
4. **Common start line & controls**: click start unlocks audio; all ten boats at `raceDist = 0` with lateral spacing above collision distance; countdown 3→2→1→GO; pulled-back countdown camera; HUD initial values; `↑` light and speed / navigation / timer updates; longer hold gives higher speed; `↓` light and dynamic braking; `←→` lights and yaw changes (including dedicated checks that **one tap ≈ 0.045 rad, holding only adds a slow yaw rate and five taps ≈ five steps**); `WASD` aliases; wrong-way warning; shake decay to zero; mini-map changes with position; progress / remaining / ETA; music scheduler advancing.
5. **Dynamic physics & 200 km/h**: integration shows ~5.8 s from rest to 200 km/h, throttle grows with hold time, acceleration falls with speed, brake and coast deceleration grow with speed, in-game speed is clamped at 200 km/h with HUD showing 200 and a full bar, and the actual boat passes 100 km/h in ~2.1 s.
6. **Collision penalties, knock-back and hull**: edge / obstacle spin 2.0 s, boat collision spins both for 4.0 s; position frozen, continuous rotation, zero speed, no double counting; **edge hits leave ≥ 7.8 m to the boundary, obstacle hits leave ≥ 7.8 m body clearance and move `raceDist` backwards, boat collisions separate the pair fore and aft by ~12.3 m (≥ 7.8 m body gap)**; after the wait player and AI bows realign, camera realigns, grace period applies and driving resumes without an immediate re-collision; banners, toasts and SFX logs; camera stays steady when moving; the boat mesh is half as wide (0.40 m half-width) with unchanged length; 3D labels carry the right boat's logo index.
7. **AI never hits AI**: overlapping AI boats only soft-separate to at least 1.55 m with no spins or hit counts; a regression check confirms an AI knocked back by an obstacle steers around it instead of crashing into it repeatedly; in full idle races on Volcano Gauntlet and Storm Strait, AI boat-hit counters stay 0, no AI `boat` spin events exist, AI spacing stays above 1.5 m, AI edge + obstacle spins total ≤ 8 (0 observed), and finish times / top speeds fall in the expected range.
8. **Finish conditions and logos**: player crossing first ends immediately with result text, badges, six stats, ten standings rows, saved record and captured snapshot, and all ten rows carry SVG logo badges with ten pairwise-distinct emblems; an AI crossing first ends immediately and ranks the player 2nd by progress; a 60 s time limit with nobody finished declares the player (98% progress) leader with `outcome = timeout` and `finishTime = null`.
9. **History & statistics**: six seeded records verify stats (races, win rate, podiums, best win, rank counts, recent form, per difficulty), menu archive summary, archive modal KPIs / ten bars / form chips / table, `H` and `Esc`, row-share returning to the archive, archive share and text, two-step clear, reload persistence, bad JSON and invalid-record tolerance, 60-record cap.
10. **Sharing**: 1080×1440 race poster (colour variety, brand colours, text, blob size, embedded snapshot), Clipboard copy plus `execCommand` fallback and total-failure notice, PNG save (validates downloaded PNG signature and IHDR 1080×1440), system share with PNG / cancel silence / failure fallback to copy, backdrop and `Esc` closing, fallback poster for snapshot-less old records.
11. **Pause / mute / throughout music**: `Enter` starts, audio level during play, `P` freezes timing and ducks the music bus while scheduling continues, simulation is ignored while paused, `P` and buttons resume, restart from pause, `M` and the sound button mute / unmute (master gain, preference, scheduling continues), music continues on the result screen, `Enter` starts another race, music continues after returning to the menu.
12. **Portrait mobile**: 390×844 layout without horizontal overflow, GitHub link and setup panel inside the viewport, HUD modules inside the viewport with speedometer / light pad and timer / navigation not overlapping, holding the touch Accelerate key works and syncs lights, release stops input; writes `mobile-menu.png`, `mobile.png`, `mobile-race.png`.
13. **No uncaught errors**: `pageErrors` and `consoleErrors` are empty for the entire suite.

## Local Data and How to Clear It

The game only stores three pieces of non-sensitive data in `localStorage` (if unavailable under `file://`, it degrades gracefully):

| Key | Contents |
| --- | --- |
| `tidebreaker-prefs-v1` | Preferences: `{"theme":"day","difficulty":"easy","trackId":"sunrise-cove","durationSec":300,"muted":false,"lastTrackByDiff":{"easy":"sunrise-cove","medium":"emerald-fjord","hard":"volcano-gauntlet"}}` |
| `tidebreaker-history-v1` | Up to 60 race records, newest first, each with `id / date / trackId / difficulty / durationSec / outcome / result / rank / total / raceTime / finishTime / progress / topSpeed / avgSpeed / distance / edgeHits / obstacleHits / boatHits / spins / winnerId / winnerName / winnerIsPlayer / theme` |

To clear: click “清空记录” twice in the Race Archive, run `localStorage.clear()` in DevTools and reload, or clear site data in browser settings. History and share posters stay in this browser only and are never uploaded.

## Fonts and Licenses

- Chinese display typeface: [Smiley Sans 得意黑](https://github.com/atelier-anchor/smiley-sans) (Atelier Anchor), SIL Open Font License 1.1; the full `SmileySans-Oblique.ttf.woff2` is embedded as base64 into `styles.css` by the build script.
- Numerals and Latin display typeface: [Barlow Condensed](https://github.com/jpt/barlow) (Jeremy Tribby), SIL Open Font License 1.1; weights 500 / 600 / 700 / 800 are embedded into `styles.css`.
- The license text is in `assets/fonts/LICENSE.txt`. All other code, 3D models, visuals, music and sound effects are original to this project and generated at runtime; there are no third-party runtime dependencies. `tests/cdp-harness.mjs` uses only Node.js built-ins to drive the local browser and installs no npm packages.
