# 逐浪 · TIDEBREAKER — Architecture Design Document

> Document version: 1.1 (2026-12-27)  
> Code basis: `index.html`, `styles.css` (build output with 5 embedded fonts), `game.js` (build output merged from 10 script modules under `src/`, about 6,289 lines / 272.5 KB); development sources live in `src/`, the build script is `tools/build.mjs`, end-to-end tests are in `tests/game.test.mjs` (13 groups), the browser driver is `tests/cdp-harness.mjs`, and the screenshot script is `tools/screenshots.mjs`.  
> Online: <https://boat.lucumt.info> (GitHub Pages; fallback <https://flyfox-game.github.io/boat/>)  
> Language: English | [简体中文](./ARCHITECTURE.zh-CN.md)

---

## 1. Overview

### 1.1 Project Goals

A **3D jetski racing game** built with pure HTML, CSS and vanilla JavaScript that runs offline by double-clicking `index.html`, with the following experience goals:

- **Ten boats, one start line**: the player and nine AI jetskis race from the same start line on six different circuits — every circuit a **non-circular layout with both left and right bends**. The first boat across the finish wins and ends the race immediately; if nobody finishes within the time limit, standings follow progress.
- **Speed with feel**: holding accelerate longer deepens the throttle and builds speed up to 200 km/h; acceleration, braking and coasting are all computed dynamically from the current speed. **Each fresh tap of Left / Right turns only a small step (0.045 rad ≈ 2.6°)**, while holding turns slowly and continuously.
- **Clear collision penalty, knock-back and recovery**: edge or obstacle hits spin in place for 2 s; boat collisions spin both boats for 4 s. **On impact the boat is thrown two boat lengths (7.8 m) clear** along the course so restarting never re-collides with the same object. While waiting, position is frozen, the boat spins and input is ignored; afterwards the bow auto-realigns with the course tangent. The other nine AI boats never trigger boat-collision spins against each other.
- **Slender hulls and unique logos**: every jetski is half as wide (0.8 m wide, ~4.0 m long) and each of the ten carries its own vector logo badge, shown in 3D labels, on the navigation mini-map and in result standings.
- **Complete day and night worlds**: sky, sun / moon, stars, clouds, sea, shoreline biomes, prop lights, UI palette and music mood all switch together over ~1.1 s and the preference is remembered.
- **Fully procedural 3D, audio and posters**: no 3D engine, audio files or image assets. 3D visuals are rendered in software on Canvas 2D; music, ambience, engine and sound effects are synthesised with Web Audio; race and archive posters are drawn live on Canvas 2D.
- **Statistical, shareable, verifiable**: up to 60 races stored locally, KPI tiles, rank distribution, recent form, history table and 1080×1440 poster sharing; `window.__TIDE__` exposes all key state and deterministic simulation hooks, and 13 zero-dependency end-to-end tests drive a local browser through the DevTools protocol.

### 1.2 Key Constraints and Design Trade-offs

| Constraint | Architectural decision |
| --- | --- |
| Double-click HTML to play, no build tool at runtime | Shipping output is `index.html` + `styles.css` + `game.js`; `game.js` is a classic script wrapped in a single IIFE (no ES modules, which `file://` CORS blocks). `tools/build.mjs` only concatenates `src/` and embeds fonts during development |
| Zero third-party dependencies, offline | No Three.js, no game engine, no CDN, no audio / image files; every visual, model, particle, sky, track, sound and poster is generated live with native APIs. The only external assets are two OFL typefaces embedded as base64 in `styles.css` by the build script |
| Engineering layout modelled on sibling `shooting` | Same layout: numbered `src/` modules merged as classic scripts, zero-dependency Node test driver, four bilingual docs and screenshot assets; the CDP driver lives in `tests/cdp-harness.mjs` for reuse |
| 3D scenes without a 3D library | Custom Canvas 2D software 3D: real camera basis vectors, perspective projection, near-plane clipping, painter's algorithm, double-sided lighting, distance fog, additive glow sprites, 3D labels and directional sky projection |
| Top speed 200 km/h and hold-longer-goes-faster | Speed cap defined as `MAX_SPEED_KMH = 200` (55.56 m/s); `accelHold` throttle ramp, acceleration falling with speed, speed-dependent braking and quadratic drag. Track widths, AI speed factors and camera FOV were recalibrated for 200 km/h |
| All ten boats share one start line | No staggered grid: all boats line up laterally at `s = 0`; slot spacing derives from track half-width (2.88–4.43 m) and exceeds the 1.2 m collision distance. The countdown camera pulls back to 25.5 m / 10.4 m high to frame the row, then pushes in at GO |
| Bow auto-realigns after a spin | When the spin timer expires, `yaw` is set to the local course tangent `atan2(tx, tz)` and steering / `accelHold` are cleared; the player camera realigns too and AI resets its lane and recovery timer |
| Two boat lengths of knock-back | `BOAT_LENGTH = 3.9 m` defines one boat length (`2 × BOAT_LENGTH = 7.8 m`): edge hits clamp 7.8 m inside the boundary; obstacle hits call `knockBackFromObstacle` to step backwards along the course, offset toward the centre line by `r + 2.3 m`, so body clearance is ≥ 7.8 m and the landing spot is never in the obstacle's collision corridor; boat collisions call `separateBoatsAlongTrack` to place the pair `D/2` fore and aft of the collision anchor (`D = 3 × boat length + 0.6 = 12.3 m`, ≈ 8.4 m body gap) |
| The other nine AI must not collide with each other | AI–AI pairs never call `triggerSpin`; pairs closer than `AI_SEPARATE_DIST = 1.55 m` receive penalty-free soft separation and increment `aiPairContacts`; the AI planner keeps lateral margins. Player–AI pairs still separate and spin both for 4 s |
| No continuous screen shake while moving | Root cause: collision `camState.shake` was only reset on race start / end and never decayed. `updateCamera` now decays it every frame by `dt × (2.8 + shake × 3.2)`, so shake is 0 in normal driving |
| Circuits must not be rings, need left and right turns, each key press turns only a small portion | Six 4–5-lobed polar `radial[]` layouts (centroid radius min / max ratio 0.50–0.62); each has > 360° cumulative left bend, > 80° right bend and 6–11 alternating bend sections. A fresh press adds `steerTap = 0.045 rad`; holding only adds `0.56 × calcTurnFactor(v, vMax)` rad/s with `calcTurnFactor = 0.78 + 0.22·v/vMax`; the rudder eases back to zero at 9/s |
| Halve every jetski's width | `BOAT_WIDTH_SCALE = 0.5` multiplies lateral vertex coordinates inside `buildBoatMesh.add()` (width 1.6 → 0.8 m, mesh half-width 0.40 m); `BOAT_ANCHORS`, wake lateral offsets and `BOAT_RADIUS / BOAT_COLLIDE_DIST` shrink to match (1.15 → 0.45 m, 2.25 → 1.2 m) |
| Distinct logos per boat | `LOGOS` defines 10 vector emblems with ink colours; `LIVERIES` binds `logo / ink / logoKey`; `logoSvgMarkup` produces SVG badges for result standings and `drawBoatLogo` (cached `Path2D`) draws 3D labels and mini-map badges, replacing coloured dots |
| Navigation view with location and ETA | Canvas mini-map redrawn every frame (ribbon, centreline, start / finish, gates, obstacles, ten logo badges and the player's heading pointer); `getNavigationInfo()` computes progress, metres remaining and a speed-aware ETA |
| Testable and reproducible | All state and actions exposed through `window.__TIDE__`; `debugSimulate` advances in fixed 1/60 s batches; `teleportBoat`, `forceSpin`, `addTestRecord`, `getBoatMesh` back collision, AI, finish, statistics, width and logo tests; `debugFreeze` only freezes frames for screenshots |

### 1.3 Requirements Traceability Matrix

| # | Requirement | Main implementation | Automated verification (`tests/game.test.mjs`) |
| --- | --- | --- | --- |
| 1 | Day / night modes | `00-config.js` (`THEMES`, `BIOMES`), `40-world.js` (`getEnv`, `drawSky`, `renderWorld`), `60-game.js` (`setTheme`, `updateTheme`), `70-ui.js` (`applyThemeOnly`), `10-audio.js` (`setMood`) | 02: button / `N`, `themeMix`, `data-theme`, music mood, rendered-data difference, persistence |
| 2 | No extra dependencies, runs directly in a browser | `index.html`, `tools/build.mjs`, `game.js` / `styles.css` | 01: local scripts and styles only, no external resources, fonts available, no http(s) requests |
| 3 | Player + 9 boats race within a time limit, first to finish | `60-game.js` (`createBoats`, `checkFinish`, `finishRace`, `computeStandings`) | 04 (same start line), 08 (player / AI finish ends race, timeout) |
| 4 | Default 5 minutes, adjustable limit | `00-config.js` (`DEFAULT_DURATION = 300` etc.), `60-game.js` (`setDuration`, `adjustDuration`), `70-ui.js`, `index.html` | 01 (default 300 / 05:00), 03 (plus / minus / presets / clamp / persistence) |
| 5 | Easy / medium / hard difficulties with different complexity | `00-config.js` (`DIFFICULTIES`, `TRACKS`), `40-world.js` (`TrackGeometry` geometry and obstacle layout) | 03: cards / number keys, six-circuit comparison of length / width / min radius / tight-bend share / obstacles, bank non-folding, non-ring and left / right bend assertions |
| 6 | Edge / obstacle spin 2 s, boat collision spin 4 s | `60-game.js` (edge check in `stepBoatPhysics`, `resolveCollisions`, `knockBackFromObstacle`, `separateBoatsAlongTrack`, `triggerSpin`) | 06: 2.0 / 4.0 s, frozen in place, rotation, no double counting, **two-length knock-back**, auto-realign, grace period, UI / SFX |
| 7 | Any boat reaching the finish ends the race | `60-game.js` (`checkFinish`, `finishRace`) | 08: player champion, AI champion (player 2nd), timeout standings by progress |
| 9 | Background music throughout | `10-audio.js` (`MUSIC_SCORES`, `_scheduler`, `_scheduleStep`, `_applyMusicGain`), `60-game.js` (`_setState`, `pause`, `resume`) | 04 (scheduler advancing, levels), 11 (menu / countdown / race / pause / result scheduling, pause ducking, scheduling while muted) |
| 10 | A link button on the page (originally the GitHub button, now the “在线版” Online button) | `index.html` (`#githubLink`) | 01: button label “在线版”, `href = https://boat.lucumt.info`, target / rel / aria-label / title / visibility |
| Added | Top-bar “在线版” button, share text and posters use the online address | `00-config.js` (`SITE_URL`), `index.html` (`#githubLink`, share note), `65-share.js` (`buildShareText`, `drawPosterFooter`) | 01: button label is “在线版”, and its `href`, `aria-label` and `title` use `boat.lucumt.info`; 09 / 10: single-race and archive share texts contain `https://boat.lucumt.info` and no `github.com` |
| 11 | History statistics and sharing | `60-game.js` (`loadRecords` / `saveRecords` / `finishRace`), `65-share.js` (`computeHistoryStats`, `buildShareText`, `renderShareCard`), `70-ui.js` (`openHistory`, `renderHistory`, `openShare`) | 09 (six seeded records, panel, two-step clear, dirty data, 60 cap), 10 (posters, copy, PNG, system share) |
| 12 | 3D scene presentation | `20-render.js`, `30-models.js`, `40-world.js`, `50-effects.js`, `60-game.js` (`render`, `submitBoat`) | 01 / 02 (face counts and image change), screenshots, 13 (no errors) |
| 13 | Bilingual docs modelled on `shooting` | `README.md`, `README.en.md`, `ARCHITECTURE.zh-CN.md`, `ARCHITECTURE.md`, `docs/superpowers/` | Document review and `tools/screenshots.mjs` |
| 14 | Never commit or push proactively | No git operations during development; only after an explicit user request was the code committed and pushed to <https://github.com/flyfox-game/boat> (`main`, live at <https://boat.lucumt.info>) | — |
| 15 | Multiple circuits + navigation view (position, time to finish) | `00-config.js` (six `TRACKS`), `70-ui.js` (`drawMinimap`, `drawTrackBase`, `syncHUD`), `60-game.js` (`getNavigationInfo`) | 03 (six distinct circuits), 04 (map drawing, progress / remaining / ETA, changes with position) |
| 16 | Arrow keys accelerate / brake / steer with light cues | `70-ui.js` (`KEY_MAP`, `updateLights`, `.keylight` pointer events, `syncHUD`), `60-game.js` (`submitBoatEffects`, `boat.accelLit` etc.) | 04: four arrow keys, `WASD`, light `.is-on` / `aria-pressed`, 3D `accelLit / brakeLit / turnLeftLit / turnRightLit`, HUD hint, touch buttons (12) |
| Added | Ten boats share one start line | `60-game.js` (`createBoats` single row, countdown pull-back in `updateCamera`) | 04: `raceDist = 0`, `s = 0`, spacing > `BOAT_COLLIDE_DIST` (1.2 m), symmetric slots, camera distance > 20 |
| Added | Bow auto-realigns after a wait | `60-game.js` (spin-end branch of `stepBoatPhysics`) | 06: player and AI bows align to the tangent after edge / obstacle / boat hits; camera realigns |
| Added | The other 9 AI boats must not collide | `60-game.js` (AI–AI soft separation in `resolveCollisions`, candidate-lane scoring in `computeAI`) | 07: direct overlap causes no spin; regression check after an obstacle knock-back; full idle races on two hard circuits: `boatHits = 0`, no `boat` events, spacing ≥ 1.5 m, edge + obstacle spins ≤ 8 (0 observed) |
| Added | Hold accelerate longer → faster; dynamic acceleration / braking; top speed 200 km/h | `00-config.js` (`PLAYER_PHYS`, `calcAccel` etc.), `60-game.js` (`stepBoatPhysics`) | 05: formula properties, 0→200 integration time, in-game 200 cap, HUD 200, measured 100 km/h in 2.1 s |
| Added | Eliminate continuous screen shake | `60-game.js` (shake decay in `updateCamera`) | 06: shake reaches zero within 6 s (about 0.3 s), then 30 frames of camera drift < 1e-6 |
| Added | Non-ring circuits with left / right bends; each key press only a small turn | `00-config.js` (`TRACKS.radial`, `PLAYER_PHYS.steerTap / turnRate / turnFactor*`), `stepBoatPhysics`, corner limit in `computeAI` | 03: per-circuit left / right angle, bend sections, radius variation; 04: one tap ≈ 0.045 rad, hold adds only a slow yaw rate, five taps ≈ five steps |
| Added | Half-width boats; two boat lengths of knock-back | `00-config.js` (`BOAT_WIDTH_SCALE`, `BOAT_LENGTH`, `BOAT_RADIUS`, `BOAT_COLLIDE_DIST`), `30-models.js` (`add()` × 0.5 laterally), `50-effects.js` (wake ±0.24), `60-game.js` (edge clamp, `knockBackFromObstacle`, `separateBoatsAlongTrack`) | 06: mesh half-width 0.40 m, unchanged length, halved anchors; edge / obstacle clearance ≥ 7.8 m; boat pair ~12.3 m centre distance with ≥ 7.8 m body gap; `raceDist` moves back; no immediate re-collision |
| Added | Distinct logo per boat | `00-config.js` (`LOGOS`, `logoSvgMarkup`), `20-render.js` (`drawBoatLogo`, logo labels), `60-game.js` (nearest 5 labels, staggered), `70-ui.js` (mini-map badges, standings SVG) | 06: label `logo` index; 08: ten SVG logos in standings, ten pairwise-distinct emblems |

### 1.4 Requirement Evolution Log

Nine user adjustments arrived during development; all are integrated into the final implementation and tests rather than bolted on:

1. **Bow realigns after a spin**: the `spinTimer <= 0` branch of `stepBoatPhysics` sets `yaw` from the tangent at `geo.sample(b.s)`; the player's `camState.yaw` and `wrongWay` state reset, and AI resets `ai.lane / laneGoal / chosenLat / recover`.
2. **The other nine AI boats must not collide**: originally AI–AI contact triggered the same 4 s spin as player collisions; it now applies penalty-free soft separation (`AI_SEPARATE_DIST = 1.55 m` after the width change) and never feeds `triggerSpin`. Player–AI pairs keep the 4 s double penalty after separation.
3. **Same start line**: replaced the 5 × 2 staggered grid with a single row of ten slots at `s = 0`; half-widths were set to 22 / 21.5 / 18.5 / 18 / 15.5 / 15 m, slots spread by `startHalf = hw − 2.05`, and AI holds its start lane for the first 14 s so the fleet spreads before merging into preferred lanes.
4. **Dynamic acceleration to 200 km/h**: began as linear acceleration to 112 km/h in 3 s; now an `accelHold` throttle ramp, speed-decaying acceleration, speed-scaled braking and quadratic drag with a 200 km/h cap.
5. **Eliminate continuous shake**: `camState.shake` never decayed; `updateCamera` now decays it every frame and leaves it untouched while paused. Tests verify zero shake and a steady camera.
6. **Small tap steering and non-ring left / right circuits**: steering moved from `ω = steer × 1.32 × tf(v)` to “tap step + slow hold”: `steerTap = 0.045 rad`, `turnRate = 0.56`, `tf(v) = 0.78 + 0.22·v/vMax` (full-lock radius at 200 km/h widened from ~42 m to ~99 m). AI now derives a desired yaw rate and normalises it by `maxYawRate`, and corner speed adds the steering-limited `v_steer(k)`. All six circuits were redrawn as 4–5-lobed shapes with clear right-hand bends, re-verified so the minimum radius exceeds the outer bank `hw + 7.9 m` and idle AI races have zero boat hits.
7. **Half-width hulls and two-boat-length knock-back**: `BOAT_WIDTH_SCALE = 0.5` scales lateral coordinates in the mesh builder; anchors, wakes and collision radii shrink to match. New `knockBackFromObstacle`, `separateBoatsAlongTrack` and an edge clamp 7.8 m inside the boundary. Debugging exposed two AI issues that the wider margins had hidden: ① landing a knocked-back AI directly behind the obstacle, combined with a nearby obstacle's exclusion zone, sealed both lanes at the Volcano Gauntlet 1218 m obstacle and made the AI crash into it every 4.6 s — fixed by offsetting the landing spot toward the centre line by `r + 2.3 m`; ② the obstacle speed cap now reads the planner's committed lane `bestLat`, so `chosenLat` crossing an obstacle band is no longer braked into a crawl that lacks steering authority.
8. **Ten unique logos**: `LOGOS` vector paths and `ink`; `logoSvgMarkup` / `drawBoatLogo` serve DOM and Canvas, replacing dots in 3D labels, the mini-map and standings.
9. **Non-overlapping 3D labels**: labels stacked at the start line; only the five nearest AI boats are labelled, staggered 23 px in two rows by lateral order.

---

## 2. Overall Architecture

### 2.1 Layered View

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│                              Browser runtime (file://)                             │
│                                                                                   │
│  index.html (canvas #scene / top bar / menu / HUD / countdown / pause / result / archive / share)│
│       │ DOM events (click / pointerdown / keydown / visibilitychange)              │
│       ▼                                                                           │
│  src/70-ui.js — UI controller                                                     │
│       │ state actions (startRace / setTheme / pause / …)   ▲ events (onEvent)      │
│       ▼                                                    │                       │
│  src/60-game.js — Game (state machine / physics / knock-back & realign / AI /      │
│       │             race flow / storage / camera / render submission / audio link) │
│       │            │                │                │                            │
│       ▼            ▼                ▼                ▼                            │
│  40-world.js   50-effects.js    30-models.js     20-render.js                     │
│  TrackGeometry  Effects         Boat/Prop/Gate   Renderer3D + Camera3D            │
│  drawSky        particles        meshes          addPolyFlat / flush / capture    │
│  renderWorld    wakes            submitBoat      sprites / logo labels / speed    │
│       │            │                │                ▲                            │
│       └────────────┴────────────────┴────────────────┘                            │
│                    same-frame polygon / sprite / label queues                     │
│                                                                                   │
│  src/10-audio.js — AudioEngine (independent of rendering: music / ambience / engine / SFX) │
│  src/65-share.js — history stats, share text, 1080×1440 race & archive posters     │
│  src/00-config.js — constants, circuits, difficulty, physics & steering, LOGOS     │
│  src/80-main.js — bootstrap, resize, adaptive quality, rAF loop, window.__TIDE__   │
└───────────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Per-frame Runtime Sequence

```
requestAnimationFrame(now)
  │  dt = clamp((now - last) / 1000, 0, 0.12); game.frame further clamps to 0.05
  ▼
Game.frame(dt)
  ├─ updateTheme(dt)               // themeMix approaches themeTarget at 1/1.1 per second, rebuilds env
  ├─ time += dt                    // water, sky, lamp flicker and camera bob time base
  ├─ debugFreeze ? rebuild env and return (screenshot freezing only)
  ├─ state === 'menu'      → updateShowcase(dt) → effects.update → updateBoatVisualStates(showcase)
  ├─ state === 'countdown' → updateCountdown(dt) (3→2→1, beginPlaying at zero) → effects.update → visual states
  ├─ state === 'playing'   → simulate(dt)
  │      ├─ raceElapsed += dt
  │      ├─ updateBoats(dt): player input / computeAI → stepBoatPhysics (dynamic accel, tap + hold steering, projection, edge knock-back)
  │      ├─ resolveCollisions(): obstacle hits (2-length knock-back + 2 s) → boat pairs (AI–AI soft separation / player–AI 2-length separation + 4 s)
  │      ├─ effects.update(dt)
  │      ├─ updateBoatVisualStates(dt)
  │      ├─ updateRaceEvents(): rank & overtakes, gates, final sprint, last 30 s
  │      └─ checkFinish(): any raceDist ≥ L or raceElapsed ≥ durationSec → finishRace
  ├─ state === 'paused'    → no simulation, particles or camera (only theme blend and time advance)
  ├─ state === 'finished'  → updateAfterFinish(dt): boats coast down, effects continue, orbit camera
  ├─ env = getEnv(trackDef, themeMix)
  ├─ updateCamera(dt)      // shake decay + showcase / countdown pull-back / chase / result orbit
  └─ _updateAudioEngine()  // engine audio only while playing
  ▼
Game.render()
  ├─ renderer.beginFrame(time) (clear queues, reset transform and stats)
  ├─ drawSky(renderer, env, time)
  ├─ renderWorld(renderer, geo, env, time)        // chunk faces, water, static glows
  ├─ menu: submitBoat(showcase) + glows + effects.submit + flush + speed lines
  ├─ race: submitBoat(all visible) → effects.submit → boat lamps / exhaust glows / 3D labels
  │        (nearest 5 AI within 90 m, staggered in two rows, each with its logo badge)
  ├─ renderer.flush()                              // polygons → sprites → labels
  ├─ drawSpeedLines(...)                           // edge speed lines near top speed
  └─ capture 960×600 JPEG snapshot once when finished and finishTimer > 0.32
  ▼
UI.syncHUD() (called every frame by the main loop)
  ├─ rank / time left / elapsed / speed / top speed / drive state / speed vignette
  ├─ updateLights(mergedInput())
  ├─ spin banner (title, cause, seconds left, progress fill while spinning)
  ├─ navigation text (progress / remaining / ETA) + drawMinimap()
  ├─ spotter hint (leading / podium / chasing / recovering / wrong way)
  └─ updatePauseButton()
```

### 2.3 Module Responsibilities and Dependencies

| Module | Main exports | Depends on | Responsibility |
| --- | --- | --- | --- |
| `src/00-config.js` | constants, `DIFFICULTIES`, `TRACKS`, `BIOMES`, `THEMES`, `LIVERIES`, `LOGOS`, `logoSvgMarkup`, `PLAYER_PHYS`, `calcAccel / calcBrakeDecel / calcCoastDrag / calcTurnFactor`, colour / format / RNG utilities | none | Pure data and pure functions; no DOM / Canvas / Audio references; `logoSvgMarkup` returns a string only |
| `src/10-audio.js` | `MUSIC_SCORES`, `AudioEngine`, `midiToFreq` | Web Audio API | Unlock, buses, look-ahead music scheduler, ambience, engine, SFX with `sfxLog`, `debugInfo / getLevel` |
| `src/20-render.js` | vector helpers, `polyNormal`, `Camera3D`, `Renderer3D`, `getLogoPaths`, `drawBoatLogo` | 00 utilities and `LOGOS` | Camera basis and projection, near-plane clipping, depth-sorted polygon fill, glow cache, sprites / logo labels, speed lines, `capture` |
| `src/30-models.js` | `createStaticSink`, `buildProp`, `buildEdgeMarker`, `buildObstacleModel`, `buildGate`, `buildBoatMesh`, `buildAllBoatMeshes`, `BOAT_ANCHORS`, `boatLocalToWorld`, `submitBoat` | 20 helpers | Procedural models; static models carry day / night colour pairs, jetski meshes are dynamic local-space faces scaled laterally by `BOAT_WIDTH_SCALE` |
| `src/40-world.js` | `buildCenterline`, `trackPointAtS`, `projectOnTrack`, `TrackGeometry`, `getEnv`, `drawSky`, `shadeStaticFace`, `renderWorld` | 00, 30 | Spline / projection, chunk generation with obstacles / gates / props, day-night env mixing, sky and far sea, face submission |
| `src/50-effects.js` | `Effects` | 00, 30 (`boatLocalToWorld`) | Particle pool (spray, splash, boost, confetti), foam wake nodes (half-width offsets ±0.24 m), projection submission |
| `src/60-game.js` | `Game` | 00, 20–50, 10 (injected), `computeHistoryStats` at runtime | State machine, physics and tap steering, knock-back / realign, AI, race flow, records, camera, render orchestration (staggered logo labels), `getNavigationInfo`, `getState` |
| `src/65-share.js` | `computeHistoryStats`, `buildShareText`, `renderShareCard`, `createShareCanvas`, `loadShareImage`, `canvasToBlob`, `posterFileName`, `formatRaceTime` | 00 | Statistics, share text, 1080×1440 race / archive posters, fallback scene |
| `src/70-ui.js` | `UI` | 00, 60, 65, 10 (injected) | DOM bindings, keyboard and touch, lights, menu, HUD, logo mini-map, pause / result (logo standings) / archive / share overlays, notices |
| `src/80-main.js` | `bootTidebreaker`, `window.__TIDE__` | all | Instantiates dependencies, resize, adaptive quality, rAF loop, frame error guard, debug API |

Dependencies are one-way: `80 → 70 → 60 → 40/30/20 → 00`; `10` and `65` are called by `Game` / `UI`; all modules share one IIFE scope.

### 2.4 Source Concatenation and Deliverables

- `tools/build.mjs` scans `src/` for `^\d+-.*\.js$`, merges in lexical order (`00 → 10 → 20 → 30 → 40 → 50 → 60 → 65 → 70 → 80`) and wraps the result in `(function () { 'use strict'; … })();` as `game.js` (about 6,289 lines / 272.5 KB).
- It reads `src/styles.css`, replaces the five font placeholders with base64 data from `assets/fonts/*.woff2` and writes `styles.css` (about 1.7 MB).
- Playing needs neither Node.js nor the build script; `index.html` only references `styles.css` and `game.js` beside it.

### 2.5 Coordinates, Units and Time

- World space: X right, Y up, Z forward (right-handed), XZ is the water plane; course heading `yaw` satisfies `forward = (sin yaw, 0, cos yaw)` and `right = (cos yaw, 0, −sin yaw)`. In boat-local space +Z is the bow and +X is starboard.
- Lateral offset `lateral` is positive along the centreline right normal: `x = cx + rx·lateral, z = cz + rz·lateral`, with `rx = tz, rz = −tx`.
- Internal speed is m/s, displayed as `km/h = m/s × 3.6`; lengths in metres, time in seconds; `raceDist` is the unwrapped arc length from the start (0 at the start, finish threshold equals course length `L`).
- Physics step: main loop `dt = min(frame delta, 0.05)`; `debugSimulate` defaults to 1/60 s with an exact final partial step.

---

## 3. Configuration and Numeric Systems (`src/00-config.js`)

### 3.1 Core Constants

| Name | Value | Meaning |
| --- | --- | --- |
| `DEFAULT_DURATION` / `DURATION_MIN` / `DURATION_MAX` / `DURATION_STEP` | 300 / 60 / 900 / 60 s | Default 5 minutes, adjustable 1–15 minutes in 1-minute steps |
| `DURATION_PRESETS` | [120, 180, 300, 480, 600] | 2′ / 3′ / 5′ / 8′ / 10′ presets (the UI shows the first four) |
| `BOAT_COUNT` | 10 | Player + 9 AI |
| `MAX_RECORDS` | 60 | History cap |
| `MAX_SPEED_KMH` | 200 | Top speed |
| `SPIN.EDGE` / `SPIN.OBSTACLE` / `SPIN.BOAT` / `SPIN.IMMUNITY` / `SPIN.RATE` | 2.0 / 2.0 / 4.0 / 1.2 / 10.5 | Spin durations, player grace period, spin angular speed (rad/s) |
| `BOAT_RADIUS` / `BOAT_COLLIDE_DIST` | 0.45 / 1.2 m | Collision radius baseline and player–AI collision distance (shrunk with the half-width hull) |
| `BOAT_LENGTH` / `BOAT_HALF_LENGTH` | 3.9 / 2.0 m | Boat-length baseline; “two boat lengths” knock-back = `2 × BOAT_LENGTH = 7.8 m` |
| `BOAT_WIDTH_SCALE` | 0.5 | Lateral scale applied inside the mesh builder: every jetski is half as wide |
| `AI_SEPARATE_DIST` | 1.55 m | Target spacing for AI–AI soft separation |
| `LOGOS` | 10 × `{ key, ink, paths[] }` | Unique vector logo and ink colour per boat |
| `GITHUB_URL` | `https://github.com/flyfox-game/boat` | Repository address: a constant for docs and the debug API (the page button now points to `SITE_URL`) |
| `SITE_URL` | `https://boat.lucumt.info` | Online address: the `href` of the top-bar “在线版” button (`#githubLink`), the last line of share texts, and the race / archive poster footer (shown as `SITE_URL.replace('https://', '')`) |

### 3.2 Dynamic Physics and Pure Functions

```js
calcAccel(v, vMax, accelHold) = 17.5 × (1 − 0.78 × clamp(v / vMax, 0, 1)^1.5) × (0.72 + 0.28 × clamp(accelHold / 2.6, 0, 1))
calcBrakeDecel(v, vMax)       = 12.5 + 21 × clamp(v / vMax, 0, 1)^0.85 + 2.6 × 0.55
calcCoastDrag(v, vMax)        = 2.6 + 9.5 × clamp(v / vMax, 0, 1)^1.6
calcTurnFactor(v, vMax)       = 0.78 + 0.22 × clamp(v / vMax, 0, 1)
```

- Each frame in `stepBoatPhysics`: while accelerating `accelHold = min(6, accelHold + dt)`, otherwise `accelHold = max(0, accelHold − 2.5·dt)`; `accelHold = 0` when a spin is triggered.
- Cap handling: `maxSpeed = vMaxBase × speedFactor` (player `speedFactor = 1`, AI in 3.4); if the current speed exceeds `maxSpeed` (tightened AI rubber band or test overspeed), it decays at `calcBrakeDecel × 0.35`.
- Integration (dt = 1/60): 0→100 km/h ≈ 2.15 s; 0→150 ≈ 3.48 s; 0→180 ≈ 4.63 s; 0→200 ≈ 5.80 s (≈ 192 m); braking 200→0 ≈ 2.33 s / 55 m; 200→100 ≈ 0.93 s.
- **Steering model (tap + hold)**: `steerTarget = (right ? 1 : 0) − (left ? 1 : 0)`; when `steerTarget ≠ 0` and differs from the previous frame's `prevSteer` (a fresh press), the bow immediately receives `tapSteer = steerTarget × steerTap = ±0.045 rad ≈ ±2.6°`; meanwhile `b.steer` approaches `steerTarget` exponentially via `clamp(dt × 9, 0, 1)` and eases back to zero on release; each frame `yaw += b.steer × turnRate × calcTurnFactor(v, vMaxBase) × dt` with `turnRate = 0.56 rad/s`. Held yaw rate is about 0.44 rad/s (25°/s) at rest and 0.56 rad/s (32°/s) at 200 km/h; full-lock radius at 200 km/h is about 99 m. AI never produces `tapSteer`.
- **Steering-limited corner speed**: holding curve `k` at speed `v` requires `k·v ≤ turnRate·(B + S·v/vMax)`, giving `v_steer(k) = turnRate·B / (k − turnRate·S/vMax) = 0.4368 / (k − 0.002218)`; radius 112 / 91 / 68 / 53 / 44 / 50 m gives about 53.0 / 43.6 / 32.8 / 25.6 / 21.3 / 24.2 m/s (191 / 157 / 118 / 92 / 77 / 87 km/h). AI combines it with the lateral-acceleration limit to choose corner entry speeds.

### 3.3 Three Difficulties and Six Circuits

`DIFFICULTIES`:

| Difficulty | AI top-speed factor `aiTop` | AI cornering lateral accel `aiLatAccel` | AI wobble `aiWobble` | Description |
| --- | --- | --- | --- | --- |
| easy | 0.79 – 0.85 | 16.5 m/s² | 0.85 | Wide channels, sweeping left / right bends |
| medium | 0.87 – 0.93 | 21.5 m/s² | 0.5 | Linked left / right bends, reef markers |
| hard | 0.94 – 0.995 | 27 m/s² | 0.28 | Tight switchbacks, nine boats in close company |

`TRACKS` (polar definition: `baseRadius`, `radial[]` with 20 factors and 4–5 lobes, `scaleX`, `scaleZ`, `rotation`, `halfWidth`, `obstacleCount`, `biome`):

| id | Name | Difficulty | Biome | Half-width | Length | Min radius | Tight share | Left / right angle | Bend sections | Obstacles | Radius ratio | Bank outer need `hw+7.9` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `sunrise-cove` | 晨湾环线 Sunrise Cove | easy | coral | 22.0 | 3,255 m | 112 m | 0% | 456.6° / 96.6° | 6 | 12 | 0.541 | 29.9 < 112 |
| `coral-lagoon` | 珊瑚潟湖 Coral Lagoon | easy | coral | 21.5 | 3,300 m | 91 m | 0% | 502.3° / 142.3° | 8 | 14 | 0.619 | 29.4 < 91 |
| `emerald-fjord` | 翡翠峡湾 Emerald Fjord | medium | fjord | 18.5 | 4,478 m | 68 m | 0.2% | 669.0° / 309.0° | 8 | 20 | 0.508 | 26.4 < 68 |
| `mangrove-maze` | 红树林迷宫 Mangrove Maze | medium | fjord | 18.0 | 4,082 m | 53 m | 1.9% | 685.3° / 325.3° | 11 | 22 | 0.603 | 25.9 < 53 |
| `volcano-gauntlet` | 熔岩回廊 Volcano Gauntlet | hard | volcano | 15.5 | 4,834 m | 44 m | 5.4% | 793.9° / 433.9° | 11 | 30 | 0.531 | 23.4 < 44 |
| `storm-strait` | 风暴海峡 Storm Strait | hard | storm | 15.0 | 4,817 m | 50 m | 2.1% | 760.0° / 400.0° | 10 | 32 | 0.496 | 22.9 < 50 |

> “Left / right angle” accumulates signed curvature: `left = Σ max(0, −κ)·ds`, `right = Σ max(0, κ)·ds` (converted to degrees in tests); “bend sections” counts `|κ| > 1/260` sign changes; “radius ratio” is min / max distance from centreline samples to the centroid (1 for a circle, close to 1 for rings and ovals; 0.50–0.62 here proves every circuit is a non-circular multi-lobed shape with long left sweepers and clear right bends). The last column verifies that inner banks never fold: the outermost bank offset `hw + 7.9` must stay below the minimum radius. Length depends only on `baseRadius` and `radial`; width is independent.

### 3.4 Biome Palettes, Day / Night Themes, Liveries and Logos

- `BIOMES` defines four biomes (`coral`, `fjord`, `volcano`, `storm`), each with day and night values for 20 colour keys (`bankTop / bankSlope / bankLow / cliff / trunk / leaf1–3 / accent1–3 / waterDeep / waterMid / waterHi / foam / rock / rockDark / wood / misc`), a `props[]` list and a `landmark` type.
- `THEMES.day / night` provide sky, sun / moon direction and colour, clouds, fog (`fogStart 50 / fogEnd 178` by day, `44 / 164` by night), `ambient / diffuse`, light direction, far-sea colour, `starAlpha`, `glowAlpha`.
- `initEnvTables()` parses hex colours into RGB arrays and normalises light directions on first use; `getEnv(trackDef, themeMix)` linearly interpolates the two env sets (water colour, fog, lights, sun direction all numeric).
- `LIVERIES`: ten liveries (primary, secondary, accent, suit, helmet plus Chinese name, English name and tag). 0 is the player “你 / YOU”; 1–9 are 蓝鲸 Blue Whale, 蛟龙 Dragon, 白鲨 Great White, 海燕 Petrel, 虎鲸 Orca, 飞鱼 Flyfish, 疾风 Gale, 赤焰 Flame, 雷鸟 Thunderbird. `LIVERIES.forEach` binds `logo = i`, `ink = LOGOS[i].ink`, `logoKey = LOGOS[i].key`.
- `LOGOS`: ten `{ key, ink, paths[] }` entries with 1–3 SVG paths each (drawn in a 24×24 viewbox; `logoSvgMarkup` scales by `translate(3.2 3.2) scale(0.733)` and fills with `ink`):

| id | Boat | key | Emblem | Ink |
| --- | --- | --- | --- | --- |
| 0 | 你 YOU | `surge` | Up arrow over a wave | white |
| 1 | 蓝鲸 | `whale` | Whale tail and spout | white |
| 2 | 蛟龙 | `dragon` | Coiled dragon | dark |
| 3 | 白鲨 | `shark` | Shark fin over a wave | white |
| 4 | 海燕 | `petrel` | Seabird in flight | white |
| 5 | 虎鲸 | `orca` | Orca silhouette and fluke | dark |
| 6 | 飞鱼 | `flyfish` | Flying fish with tail and fin | dark |
| 7 | 疾风 | `gale` | Three wind strokes | dark |
| 8 | 赤焰 | `flame` | Flame | white |
| 9 | 雷鸟 | `thunder` | Lightning bolt with two wings | dark |

  `logoSvgMarkup(id, extraClass)` returns `<svg class="team-logo …"><circle fill=primary/><g fill=ink>paths</g></svg>`; `drawBoatLogo(ctx, id, cx, cy, r, opts)` draws the primary disc plus ink `Path2D` paths on Canvas (cached by `getLogoPaths`), shared by the mini-map and 3D labels.

---

## 4. Track Geometry and World Construction (`src/40-world.js`)

### 4.1 Centreline Generation (`buildCenterline`)

1. Generate `n` polar control points from `radial[]`, `baseRadius`, `scaleX`, `scaleZ` and `rotation`.
2. Sample each segment densely (`sub = 40`) through a closed Catmull-Rom spline.
3. Compute cumulative arc length and resample at equal arc length to `N = round(total / 4)` points (`ds = 4 m`).
4. Compute central-difference tangents `tx, tz`, right normals `rx = tz, rz = −tx`, and signed curvature `kappa[i] = wrapAngle(yaw[i+1] − yaw[i−1]) / (2·ds)`.
5. Smooth `|kappa|` over ±6 samples and rotate the arrays so the flattest point becomes `s = 0` (start / finish), keeping the start straight gentle for the ten-boat row.

### 4.2 Projection and Sampling

- `trackPointAtS(cl, s, lateral)`: interpolates centre and tangent at `f = mod(s, L) / ds`, normalises, and returns centre, tangent, right vector and the `lateral`-offset world position.
- `projectOnTrack(cl, px, pz, hintIdx)`: projects onto the nearest segment, returning `s, lateral, idx, t, qx, qz, tx, tz`; `hintIdx < 0` scans everything (init / teleport), otherwise only `hint ± 6` segments (24 m), enough for 200 km/h (≤ 2.78 m per frame). Point placements such as `_placeBoatAt` pass the target sample's `sm.idx` as the hint, so even long knock-backs reproject correctly.
- `TrackGeometry` also provides `sample(s)`, `pointAt(s, lateral)`, `maxCurvatureAhead(s, dist, step=2)` (AI corner preview) and `stats` (length, half-width, min radius, tight share, bounding box, chunk / face counts).

### 4.3 Obstacle Generation

```text
frac_k   = 0.16 + ((k + 0.5) / obstacleCount) × 0.78 + (rng − 0.5) × 0.014     // 0.16L … 0.94L
side     = (k even ? +1 : −1)
lateral  = side × hw × (0.14 + rng × 0.22)                                     // |lateral| ≤ 0.36·hw
type     = rng < 0.42 ? rock : rng < 0.68 ? pylon : crate
rock: radius 2.0, scale 1.00   pylon: radius 1.6, scale 1.15   crate: radius 1.85, scale 1.20
```

- Nothing is placed before 16% or after 94% of the lap, keeping the start and finish zones clean; obstacles alternate between left and right halves, always leaving passing room. Because the hull is now only 0.8 m wide, the effective corridors are even more generous.
- Each obstacle's 3D model, six-segment warning ring (emissive) and top light are attached to its chunk.

### 4.4 Chunks

- Four segments (16 m) per chunk, 204–303 chunks per circuit (22,000–29,500 static faces per circuit); each chunk stores `faces`, `water`, `glows`, `center`.
- Bank cross-section per side: outer waterline `hw+0.15, y=0.04` → slope top `hw+2.25, y=1.35` → outer top `hw+6.05, y=1.72` → outer cliff base `hw+7.9, y=−1.6`; faces use `bankSlope/bankLow`, `bankTop`, `cliff` and are marked `seam` to hide anti-aliasing cracks.
- Waterline foam strip: `hw−0.62 → hw+0.18`, `y=0.075`, colour `foam`, opacity 0.56, emissive 0.3.
- Water: four lateral columns per segment storing world position, arc length `ms`, lateral `mlat` and an edge flag; colour is computed at render time from a 5.4 swell term.
- Edge buoys: one red / white marker per side every two segments, with a night glow point.
- Shore props: one per side per chunk with a 55% chance of a second; placed on the bank top `hw+3.15 … hw+5.2` (landmarks at `hw+4.15`), skipped within 8.5 m of the start / gates; every 13 chunks a landmark (lighthouse or brazier tower) alternates sides. Props by biome: `coral` palms / umbrellas / huts / rocks / lighthouse; `fjord` pines / rocks / huts / lighthouse; `volcano` braziers / rocks / dead trees / pillars / brazier tower; `storm` flags / rocks / driftwood / pines / lighthouse.
- Start / finish gate (`s = 0`) and three split gates (`0.25L / 0.5L / 0.75L`): two posts (white / coral / white segments with a top light box) and a crossbar; the start gate carries an 8 × 2 checkered banner and a checkered water line (`s ∈ [−1.7, +1.7]`, emissive 0.62); split gates carry cyan banners.
- Determinism: each chunk's RNG is seeded by `hashString(trackId + ':chunk:' + c)`, so looks are identical on every load.

### 4.5 Sky, Far Sea and Water Shading

- `drawSky(renderer, env, time)`: sky and far-sea gradients placed with camera `horizonY = h/2 + focal·(f.y / |f.xz|)`; 150 directional stars (`SKY_STARS`) and 16 directional clouds (`SKY_CLOUDS`, merged ellipses filled once per cloud) projected through `cam.dirToScreen` and drifting slowly with `time`; sun / moon from `sunDir` with radial halo, disc and a crescent mask at night; 14 elliptical reflection strips plus 12 glints on the sea.
- Water shading (`renderWorld`) along `q.ms`:

```text
w1 = sin(ms·0.19 − t·1.85 + 0.9·sin(mlat·0.17 + ms·0.035 + t·0.5))
w2 = sin(ms·0.065 + t·0.75 + mlat·0.2)
wv = clamp(0.5 + 0.34·w1 + 0.16·w2, 0, 1)
base = mix(waterDeep, waterMid, 0.28 + 0.72·wv)
base = mix(base, waterHi, smoothstep(0.66, 0.98, wv) × (0.42 + 0.2·(1−themeMix)))
at night, wv > 0.76 adds white moon glints; edge columns mix foam by 0.16 + 0.16·wv
```

- Static face shading `shadeStaticFace`: day / night colours interpolated by `themeMix`; emissive faces brightened by `e`; other faces flip their normal toward the camera and use `light = ambient + diffuse·max(0, n·lightDir) + (n.y > 0)·0.08`, then linear fog `fogStart → fogEnd` by camera distance.
- Chunk culling: skip chunks more than 160 m away horizontally or more than 30 m behind the camera; chunks past 128 m fade linearly over 32 m; glow colours blend `day → night` and fade with their chunk.

---

## 5. 3D Rendering Pipeline (`src/20-render.js`, `src/30-models.js`, `src/50-effects.js`)

### 5.1 Camera Model (`Camera3D`)

- `setLookAt(pos, target, fovDeg, roll)`: `f = norm(target − pos)`; `r0 = norm(cross(worldUp, f))`; `u0 = cross(f, r0)`; with roll `r = r0·cos + u0·sin`, `u = u0·cos − r0·sin`; `focal = (h/2) / tan(fov/2)`; `horizonY = cy + focal · (f.y / |f.xz|)`.
- `worldToScreen` and `dirToScreen` project entities / glow points / labels and sky directions respectively.
- Views and camera motion (`updateCamera`):
  - Menu showcase: follows the showcase boat at 15.5 m, height 6.4 m, 9 m ahead, FOV 55, slight roll.
  - Countdown: `zoom → 0`, distance blends to 25.5 m, height 10.4 m, 3.2 m ahead, FOV 61, framing the ±19.95 m row of ten boats; at GO `zoom → 1` (1.9/s) pushes in to chase distance `11.4 + 1.1·speedRatio`, height `4.65 + 0.25·speedRatio`, look-ahead `7.2 + 3.2·speedRatio`, FOV `61 + 7·speedRatio·ez + 1.5·throttle·ez`, slight roll `−steer·speedRatio·0.045·ez`.
  - Chase yaw: `3.2/s` during countdown, `4.6/s` while playing, frozen while paused.
  - Finish orbit: 0.42 rad/s, radius 13.5 m, height 5.4 m, FOV 54 around the player.
  - Shake: `cs.shake` decays every frame by `dt·(2.8 + shake·3.2)`; offsets such as `sin(time·61)·shake·0.45` are added only while `shake > 0`, so normal driving has none.

### 5.2 Polygon Submission (`Renderer3D.addPolyFlat`)

1. Transform vertices into camera space (dot products with `right / up / forward`).
2. Discard if everything is behind `near = 0.55`.
3. Clip against the single near plane (Sutherland–Hodgman on `z ≥ near`), at most 4 → 5 vertices.
4. Project to screen pixels (flat array `p`) and cull polygons whose bounding box is off-screen (60 px margin).
5. Compute average camera depth `z` (optional `bias`), alpha `a` and `seam` flag, then enqueue.

`flush()` first sorts polygons by `z` descending and fills them; `seam` polygons are stroked 1.05 px in the same colour to hide anti-aliasing cracks. It then processes the `fx` list (glows and particles): project to screen, clamp to `[min, max]` pixels by world size × projection scale, sort by depth and draw with cached 64×64 radial-gradient sprites; `add: true` uses `lighter`, otherwise `source-over`. Finally 3D labels are drawn: rounded plate + optional logo badge (`drawBoatLogo`) + text; plate width is `textWidth + 14 + (size + 4) + 4` with the badge at the left edge. `Game.render` only adds labels for the five nearest AI boats within 90 m (`{ logo: b.id, dy, alpha }`) and staggers the 1st, 3rd and 5th by lateral order with `dy = −23 px`.

### 5.3 Model Inventory (`30-models.js`)

| Model | Construction | Approx. faces | Notes |
| --- | --- | --- | --- |
| Jetski `buildBoatMesh` | 4 cross-sections × 6 lofted hull strips + bow / stern caps + rub rail + seat / backrest + trapezoid rider torso + back number strip + helmet / visor / top stripe + two oriented-box arms + steering column / bar / grips + jet nozzle | 79 | Ten liveries pre-built; **`add()` multiplies every vertex `x × BOAT_WIDTH_SCALE (0.5)`**: 0.8 m wide, 0.40 m mesh half-width, ~4.02 m long. Each frame the mesh is transformed by position, visual yaw (including spin angle), roll, pitch and bob, then lit double-sided and fogged |
| Obstacle `buildObstacleModel` | `rock`: hexagonal reef pyramid + secondary rock; `pylon`: red / white marker + top light; `crate`: floating crate + warning stripe + top light | 12–20 | Static world faces attached to their chunk |
| Shore props | palm (4-sided trunk + 7 leaves), pine (3 stacked pyramids), rock, hut, umbrella, lighthouse (emissive lantern), brazier / brazier tower, dead tree, pillar, flag, driftwood | 4–22 | Recorded through `sink` as `[dayHex, nightHex]` pairs |
| Start / split gates | Post segments, light boxes, crossbars, checkered / cyan banners, start water checkers | 40–90 | Start checker grid 8×2×2 faces + water line 2×10 |
| Edge buoys | Four-sided pyramid + emissive cap | 5 | One pair every two segments |

**Boat light anchors** (`BOAT_ANCHORS`, lateral coordinates halved with the hull): `boost [0, 0.56, −2.08]`, `bow [0, 1.0, 1.88]`, `brakeL / brakeR (±0.18, 0.82, −1.82)`, `turnL / turnR (±0.43, 0.94, 0.35)`, `headTop [0, 2.55, −0.1]`, `sternL / sternR (±0.26, 0.08, −1.7)`. `submitBoatEffects` draws according to visual state:

- Accelerate: green bow light (world size 0.8–1.15) and exhaust glow (0.95–1.5);
- Brake: two red stern lamps (1.05);
- Turn: amber blinking lamp on the matching side (1.35, 24 rad/s, mostly on);
- Night (`themeMix > 0.25`): red port and green starboard navigation lights;
- Spinning: pulsing warning light above the rider.

### 5.4 Particles and Wakes (`50-effects.js`)

- Pool of 520 particles with `x,y,z,vx,vy,vz,life,maxLife,size,grow,color,alpha,gravity,drag,add`; integrated each frame with gravity and drag, settling on the water (`y < 0.05`) and fading.
- `emitSpray`, `emitSplash`, `emitBoost`, `emitCrashRing` (white water ring + cause accent colour), `emitConfetti` (six colours).
- Wakes: while speed > 4.5 m/s and not spinning, every 0.085–0.13 s a foam node is emitted on each side of the stern (lateral offset ±0.24 m, halved with the hull; life 1.05 s, cap 34), spreading outwards and fading; submitted as `add: false` soft glow sprites (world size grows with age, alpha falls with `k²`), no longer blocky quads.

### 5.5 Performance Budget

- Typical race view: 12–15 chunks, 1,100–1,900 static + water polygons, 4–9 visible boats (79 faces each) and 20–80 sprites / labels.
- The main loop lowers `qualityScale` by 0.16 (floor 0.68) and re-`resize`s when the average frame interval over 90 frames exceeds 34 ms; high-DPI DPR caps at 1.5 and at 1.25 above 1080p.
- Glow sprites are cached by colour string (64×64 off-screen canvases) so no radial gradients are created per frame.

---

## 6. Audio System (`src/10-audio.js`)

### 6.1 Audio Graph

```
osc / noise / buffers ─┬─ musicBus (0.34; paused 0.11; finished 0.36) ─┐
                       ├─ sfxBus (0.62) ───────────────────────────────┼─ master (0.9; muted 0.0001)
                       └─ engineBus (1.0; inner gain follows speed/throttle) ─┘ │
                                                                 DynamicsCompressor (threshold −16 dB, ratio 4)
                                                                          │
                                                                 Analyser (fftSize 1024, for getLevel)
                                                                          │
                                                                      destination
ambience (three LFO-modulated noise layers) ──────────────────────────────────┘
```

### 6.2 Unlock and State Control

- `ensureContext()` creates the `AudioContext`, buses, 2 s white-noise buffer and `Analyser` on the first click / key press.
- `unlock()` resumes a `suspended` context and, once running, starts the music scheduler (`setInterval 36 ms`), ambience and engine nodes; repeated calls return immediately.
- `setMuted(bool)` only changes `master.gain`; `setMood('day' | 'night')` switches score and BPM; `setScene(scene)` records the phase; `setPaused(bool)` ducks via `_applyMusicGain` (time constant 0.09 s).
- Even while muted or paused the scheduler keeps advancing `step` and `scheduledNotes`, so resuming needs no beat re-alignment.

### 6.3 Adaptive Music Scheduling

| Item | Day `day` | Night `night` |
| --- | --- | --- |
| BPM | 112 | 96 |
| Chords (one per bar, 4-bar loop) | Fmaj7 `[53,57,60,64]` → G6 `[55,59,62,66]` → Am7 `[57,60,64,67]` → Cmaj7 `[48,52,55,59]` | Am7 `[45,48,52,55]` → Fmaj7 `[41,45,48,52]` → Cmaj7 `[48,52,55,59]` → G7 `[43,47,50,53]` |
| Pad | Each bar start, detuned saw / triangle through a low-pass, 0.42 s attack, 0.55 s release | Same, lower cutoff and slightly higher gain |
| Bass | 16-step pattern `[1,0,1,0,1,0,2,0,1,0,1,0,1,0,2,0]`, saw + sub sine through a resonant low-pass | `[1,0,0,1,0,1,0,0,1,0,1,0,0,1,2,0]` |
| Arp / pluck | `[0,-1,1,2,3,-1,2,1,0,-1,1,2,4,-1,3,2]`, square through a decaying low-pass | `[0,-1,-1,2,-1,3,-1,1,0,-1,2,-1,4,-1,3,-1]`, sine + high triangle bell |
| Drums | Kick 0/4/8/12, snare 4/12, open hat 2/6/10/14, closed hat on odd steps | Kick 0/7/8/10, snare 8, open hat 6/14, closed hat 2/4/10/12 |
| Sparkle | High bell on step 10 of odd bars | High bell on steps 6 / 14 of even bars |

The `_scheduler` schedules at most 0.16 s ahead and loops at most 8 steps per call; after background throttling, if `nextNoteTime` is more than 0.4 s behind it resets to `now + 0.05` to avoid a burst of late notes.

### 6.4 Ambience and Engine

- Ambience: `lowpass 460 Hz` (gain 0.052, LFO 0.12 Hz), `bandpass 1350 Hz` (0.013, 0.19 Hz) and `lowpass 1900 Hz` (0.008, 0.07 Hz) looping noise layers.
- Engine: `sawtooth` + `triangle` through a low-pass + `bandpass` noise; `setEngine(active, speedRatio, throttle, spinning)` smooths gain and frequency with 0.06–0.08 s time constants (spinning drops to 44 Hz at lower gain). `_updateAudioEngine` runs every frame and is active only while playing.

### 6.5 Sound-effect Recipes (`sfxLog` records names and parameters)

| Name | Trigger | Layers |
| --- | --- | --- |
| `click` | UI buttons | Triangle 760 → 1180 Hz, 0.07 s |
| `count` / `go` | Countdown / GO | Square 620 Hz + sine 310 Hz; GO is 660 / 880 / 1320 Hz triple square + high triangle |
| `crash` `edge` | Edge hit | Low-pass noise 1100 → 320 Hz (0.55 s) + sine 130 → 42 Hz + triangle 240 → 140 Hz + band-pass splash |
| `crash` `obstacle` | Obstacle hit | Band-pass 420 Hz wood / rock knock + square 190 → 110 Hz + high-pass 2200 Hz debris |
| `crash` `boat` | Boat collision | Broadband noise + sine 170 → 42 Hz + triangle 412 → 335 Hz + square 613 → 540 Hz + sine 1040 Hz + band-pass 2600 Hz mist |
| `spinEnd` | Spin finished | Sine 440 → 880 Hz + triangle 880 Hz |
| `overtake` | Rank up / down | Up 880 → 1320 Hz; down 660 → 440 Hz |
| `warn` | Wrong way | Double 520 Hz square beep |
| `finish` | Race result | Win: C-major run `[60,64,67,72,76,79,84]` square + high triangle + C major pad; lose: `[69,67,64,60,57]` triangle + low sine |

---

## 7. Game Loop, State Machine, Physics and AI (`src/60-game.js`)

### 7.1 State Machine

```
            click start / Enter / restart
   ┌──────────────┐  startRace()   ┌───────────┐ countdown reaches 0 ┌──────────┐
   │     menu     │ ─────────────▶ │ countdown │ ──────────────────▶ │ playing  │
   └──────────────┘                └───────────┘                     └────┬─────┘
        ▲   ▲                                                            │ P / Esc / button
        │   │ toMenu()                                        pause()    ▼   resume()
        │   │                                                    ┌──────────┐
        │   │                                                    │  paused  │
        │   │                                                    └────┬─────┘
        │   │                          finishRace()                  │ startRace() (restart)
        │   └──────── menu ◀── toMenu() ── finished ◀───────────────┘
        └──────────────────────────────────┘
```

- `_setState(next)` updates `audio.setScene(next)` and emits `'state'`; `UI.handleGameEvent` toggles `#app[data-state]`, `hidden` attributes, focus and HUD.
- `game.eventLog` keeps at most 260 entries with types `state / countdown / go / spin / spinEnd / aiSpin / overtake / gate / finalSprint / timeLow / wrongWay / theme / mute / pause / resume / finish / menu`.

### 7.2 Input Abstraction

- `game.input = { up, down, left, right }` is the player's only input source; `UI` merges `keyState` (keyboard `Arrow*` / `WASD`) and `pointerState` (pointerdown / up / cancel / lostpointercapture on the on-screen Control Lights keys) and calls `game.setPlayerInput()`.
- Window blur, page hide, pause, finish and every new race release inputs; hiding the tab during a race auto-pauses.
- Keyboard logic (`UI.onKeyDown`): with a modal open only `Escape` is handled; focused inputs are not intercepted; `N` / `M` work in any non-modal state; the menu supports `Enter / 1 2 3 / [ ] / H`; pausing is disabled during the countdown; `P / Esc` pause / resume; `Enter` restarts on the result screen when focus is not on a button.

### 7.3 Boat Creation and Common Start Line

```text
startHalf = hw − 2.05
slotLat(slot) = −startHalf + 2·startHalf·slot / 9          (slot = 0…9)
slotOf = { player 0 → 4, AI 1..9 → 0,1,2,3,5,6,7,8,9 }
s = 0, raceDist = 0, yaw = atan2(sm.tx, sm.tz) (tangent at the start)
```

- Spacing `2·startHalf / 9`: easy 4.43 / 4.32 m, medium 3.66 / 3.54 m, hard 2.99 / 2.88 m — all well above `BOAT_COLLIDE_DIST = 1.2 m` (smallest margin 1.68 m).
- Initial state: speed 0, `accelHold = 0`, `spinTimer = 0`, `immunity = 0`, `rank` from `computeStandings`.
- AI individuality: boat `id` (1–9) gets `baseTop = lerp(aiTop[0], aiTop[1], (id−1)/8) ± 0.006`, `latAccel = aiLatAccel × (0.93 + rng×0.14)`, `wobble = aiWobble × (0.42 + rng×0.5)`; `lane = laneGoal = chosenLat = startLat`, `laneTimer = 14 + rng×6`.

### 7.4 Physics Step (`stepBoatPhysics`)

- **Spin branch** (`spinTimer > 0`): `spinTimer −= dt`; `spinAngle += 10.5 × spinDir × dt`; speed and steering zeroed, input lights off; water sprays in place every 0.16 s. When the timer reaches ≤ 0:
  ```js
  const sm = geo.sample(b.s);
  b.yaw = Math.atan2(sm.tx, sm.tz);      // auto-realign with the course forward direction
  b.steer = 0; b.prevSteer = 0; b.visYaw = b.yaw;
  b.immunity = b.ai ? 1.9 : 1.2; if (b.ai) b.ai.recover = 1.05;
  // AI: lane / laneGoal / chosenLat reset to the current safe lateral position, laneTimer = 4 + rand×4
  // Player: camState.yaw = b.yaw; wrongWay cleared; spinEnd SFX and spinEnd event
  ```
- Normal branch: read input or AI commands → smooth `steer` (player 9/s, AI 8.5/s); on a fresh player press of Left / Right add `tapSteer = ±0.045 rad` → dynamic acceleration (3.2) → rotate (`yaw += tapSteer + steer × turnRate × turnFactor × dt`) → move → `geo.project(x, z, idx)` updates `s / lateral / idx`.
- `raceDist` accumulates the arc-length delta (wrapping ±L across `s = L→0`); `distance` only adds positive deltas; `progress`, `topSpeed`, `etaSpeed` update.
- Wrong-way detection (player): bow-vs-tangent cosine < −0.25, speed > 3.5 and `d < −0.001` accumulate `wrongWayTimer`, triggering after 0.75 s.
- Edge collision: when `|lateral| > hw − BOAT_RADIUS` (`limit = hw − 0.45`), clamp to `±(limit − 2·BOAT_LENGTH)` — **7.8 m inside the boundary** — reproject and sync `raceDist / progress`, then `triggerSpin(b, 2.0, 'edge')` unless spinning or immune. After the realign the boat still has 7.8 m of room, so it cannot re-trigger the edge on restart.

### 7.5 Collision Knock-back and Soft Separation (`resolveCollisions`, `knockBackFromObstacle`, `separateBoatsAlongTrack`)

1. **Obstacles**: for boats not spinning or immune, check obstacles with `|forwardDelta(s, obs.s)| ≤ 12`; when centre distance < `obs.radius + BOAT_RADIUS × 0.9` (= `obs.radius + 0.405`), call `knockBackFromObstacle(b, obs)` and then `triggerSpin(b, 2.0, 'obstacle')`, at most once per boat per step.
   - `knockBackFromObstacle`: target body gap `gap = 2·BOAT_LENGTH = 7.8 m`; minimum arc length backwards `need = obs.radius + gap + BOAT_HALF_LENGTH + 0.45`; landing lateral `latT = clamp(obs.lateral + passSide × (obs.radius + 2.3), ±(hw − 2.2))` with `passSide` toward the centre line — the hull lands on the centre side of the obstacle rather than in its collision corridor. It then searches `baseDist − (need + extra)` (`extra = 0, 1.5, 3, … ≤ 96 m`) for the first unwrapped arc length that satisfies: distance to the hit obstacle's centre ≥ `obs.radius + gap + BOAT_HALF_LENGTH`; distance to any other obstacle within 10 m along the course ≥ `o.radius + gap + BOAT_HALF_LENGTH − 0.6`; distance to every other boat ≥ `2·BOAT_LENGTH + 0.6`. `_placeBoatAt` also moves `raceDist` back to the landing arc length. If nothing qualifies, a fallback pushes the boat radially away to `obs.radius + gap + BOAT_HALF_LENGTH + 0.3` and corrects `raceDist` by the projection difference.
   - Counter-example found while debugging: landing at `obs.lateral × 0.35` (directly behind) put an AI in the Volcano Gauntlet 1218 m obstacle pair whose left and right pass zones were both sealed by the 1308 m pylon; slow recovery was not enough to change lanes, so the AI crashed into the same obstacle every 4.6 s. With the centre-side offset and the speed-cap fix (7.6 item 7), the regression case crashes once, steers around and continues.
2. **Between boats**: for every pair `(a, c)` not spinning:
   - Both AI: safety distance `AI_SEPARATE_DIST = 1.55 m`; if closer, push apart by `(1.55 − d) × 0.55 + 0.03` each, reproject, `aiPairContacts++`, and **never call `triggerSpin`**;
   - One is the player: collision distance `BOAT_COLLIDE_DIST = 1.2 m`; skip if either is immune; otherwise call `separateBoatsAlongTrack(a, c)` and then `triggerSpin(b, 4.0, 'boat')` on both (`boatHits++`, `spin` / `aiSpin` events, player `playCrash('boat')` and `camState.shake = 1.0`).
   - `separateBoatsAlongTrack`: `rel = forwardDelta(a.s, c.s, L)` is `c`'s unwrapped offset from `a`; `anchor = a.raceDist + rel / 2`; centre distance `D = 3·BOAT_LENGTH + 0.6 = 12.3 m` (body gap `D − boat length ≈ 8.4 m ≥ 7.8 m`); `front = anchor + D/2`, `rear = anchor − D/2`, clamped to `front ≤ L − 0.8` and `rear ≥ 0` so nobody is thrown past the finish line; with `rel ≥ 0` `c` is in front and `a` behind, otherwise the reverse; each boat keeps its own lateral position and is placed with `_placeBoatAt`. Since `c` is merely the boat ahead in the collision frame (even by a few centimetres), the player is not guaranteed to be the rear boat; tests assert only that the pair straddles the collision point.
   - Boats already spinning from an obstacle / edge hit in the same step are skipped in the boat-pair pass.

> Spinning boats are skipped by later pairs (treated as yielding) to avoid chained penalties; `_placeBoatAt` uses `trackPointAtS + geo.project` to keep `x, z, idx, s, lateral, raceDist, progress` consistent.

### 7.6 AI Controller (`computeAI`)

Each frame, for every AI boat:

1. **Rubber band**: `rubber = clamp((player.raceDist − b.raceDist) / 520, −0.032, 0.038)`; `speedFactor = clamp(baseTop + rubber, 0.55, 1.02)`.
2. **Lane intent**: `safeMax = hw − 1.65`; for the first 14 s `laneGoal = startLat`; afterwards every 5.5–10.5 s it stays on its side with 66% probability and picks `±hw·(0.12…0.34)`, with `lane` tracking at 0.9/s (first 14 s) or 0.34/s; `baseLat = lane + wobble·sin(raceElapsed·0.52 + phase)` (clamped to ±safeMax; `curLat` while recovering).
3. **Perception**: obstacles ahead 1.6–88 m; boats ahead −2.8–44 m with `slow = spinTimer > 0 || immunity > 0 || recover > 0`.
4. **Lateral candidates**: `baseLat / curLat / chosenLat`, each ±1.65·d (d = 1..4), a 25-point uniform grid (±safeMax), obstacle pass lines `obs.lat ± (r + 2.25 / 2.65)` and boat slots `o.lat ± 1.7 / 3.4`; deduplicated within 0.04 m (about 60–100 candidates).
5. **Scoring**:
   ```text
   score = −0.55·|lat − baseLat| − 0.95·|lat − chosenLat| − 0.20·|lat − curLat|
           − 2.4·smoothstep(safeMax−1.7, safeMax, |lat|)
   obstacles (need req = r + 2.2):
     if gap < req: −950·w·(1 + (req−gap)/req), w = clamp(1.35 − ahead/96, 0.45, 1.25)
   boats (skip ahead < −2.4; req = slow ? 2.0 : 1.55; closing = b.speed − o.speed):
     w = 0 unless slow, closing ≥ 1.5 or ahead ≤ 4.2; if ahead < 0.8 then w = 1.25
     otherwise w = clamp(0.4 + max(0, closing)/11, 0.4, 1.3) · clamp(1.3 − max(0, ahead)/48, 0.4, 1.15)
     if gap < req: −680·w·(1 + (req−gap)/req) − (ahead ∈ (−2.4, 5.5) ? 190·w : 0)
     if lateral overlap with a boat alongside (ahead ∈ (−2.4, 0.8]): another −320
   ```
6. **Hysteresis**: `chosenLat` moves at most `6.0·dt` per frame (`2.8·dt` while recovering); `desiredLat = chosenLat`. The raw winning candidate is remembered as `bestLat`.
7. **Speed caps**: obstacle braking reads the planner's committed lane — if `|bestLat − obs.lat| < r + 1.55` and `ahead < 34`, `speedCap = max(3.2, (ahead − 2.6)·0.7)`. Using the in-transition `desiredLat` instead would brake the boat to 3–4 m/s whenever `chosenLat` crosses an obstacle band, and at crawling speed steering authority is too low to finish the lane change in time. A slow / spinning boat blocks when `|desiredLat − o.lat| < 2.0` and ahead < 25 m → `max(0.2, (ahead − 5.8)·0.8)`; a normal lead boat blocks when closer than 1.5 m laterally: ahead < 11 m and `closing > −0.5` → `max(4, o.speed × (ahead < 6.5 ? 0.8 : 0.92))`; ahead < 18 m and `closing > 2.0` → `max(5, o.speed + closing·(ahead − 8.5)/10)`; recovery caps at `6.5 + (1 − recover)·15`.
8. **Steering (tap-steering model)**: `kNow = maxCurvatureAhead(s + 2, 15 + 0.85·v)`; radius `R = 1/kNow`; `look = clamp(10 + 0.42·v, 11, 25)`, and if `R < 120`, `look = min(look, max(9, 0.5·R))`; recovery keeps `look ≤ 12`. Target point `trackPointAtS(cl, s + look) + right·desiredLat`; `diff = wrapAngle(desiredYaw − yaw)`; `eLat = desiredLat − lateral`. Maximum yaw rate at the current speed `maxYawRate = max(0.2, turnRate·calcTurnFactor(v, maxSpeed))`; desired yaw rate `wantYawRate = 2·v·sin(diff)/max(4, look) + clamp(eLat·0.35, ±0.16)`; `steerTarget = clamp(wantYawRate / maxYawRate, −1, 1)`. `stepBoatPhysics` then slews `b.steer` toward `steerTarget` at 8.5/s, so AI steering authority equals the player's held-key authority exactly.
9. **Corner speed**: if `kNow > 1e-5`, `denom = kNow − turnRate·turnFactorSpeed / maxSpeed`, `vSteer = denom > 1e-4 ? turnRate·turnFactorBase / denom : 999`, `vLat = sqrt(ai.latAccel·0.92 / kNow)`, `vCorner = min(vLat, vSteer·0.96)`; if `|diff| > 0.28` divide by `1 + (|diff| − 0.28)·1.2`; `maxSpeed = PLAYER_PHYS.maxSpeed × speedFactor`; `targetSpeed = max(4.2, min(maxSpeed, vCorner, speedCap))`; accelerate below target − 0.7, brake above target + 0.9, otherwise coast.

### 7.7 Standings, Events and Finish Flow

- `computeStandings()`: `raceDist` descending, ties by `id` ascending. `updateRaceEvents()` tracks `playerRank`; an overtake when moving up after 0.8 s emits `overtake { up: true }` (the UI debounces consecutive overtakes by 460 ms); crossing 25% / 50% / 75% emits `gate`; 86% emits `finalSprint`; the last 30 s emit `timeLow`.
- `checkFinish()`: if any boat has `raceDist ≥ L`, pick the one with the greatest progress; otherwise end with `timeout` when `raceElapsed ≥ durationSec`.
- `finishRace(reason, winnerBoat)`:
  1. Compute standings and every boat's `rank`; the champion (finisher for `'finish'`, progress leader for `timeout`) gets `finishTime = raceTime = round(raceElapsed × 10) / 10`.
  2. Build the record (section 9), merge with older records, call `computeHistoryStats` for `isNewBest` (fastest win) and `isFirstWin`, save to `localStorage` and trim to 60.
  3. Assemble `result`: `record / standings[10] / reason / winnerId / winnerIsPlayer / winnerNameZh / raceTime / playerRank / resultKind('win'|'lose') / circuit and difficulty info / snapshot: null`.
  4. Switch to `finished`, `audio.playFinish(win)`, confetti at the champion, emit `finish`; `UI.showResult` renders the panel.
  5. `render()` captures a 960×600 JPEG snapshot once `finishTimer > 0.32`; `updateAfterFinish` lets boats coast down and orbits the camera around the player.
- **Record fields**: `id, date, trackId, difficulty, durationSec, outcome, result, rank, total, raceTime, finishTime, progress, topSpeed, avgSpeed, distance, edgeHits, obstacleHits, boatHits, spins, winnerId, winnerName, winnerIsPlayer, theme`; `finishTime = null` on timeout. `normalizeRecord` backfills missing fields, clamps ranks and drops invalid entries when loading.

### 7.8 Navigation Info (`getNavigationInfo`)

```text
remaining = max(0, L − player.raceDist)
progress  = clamp(player.raceDist / L, 0, 1)
speedMs   = player.speed > 5 ? player.speed : max(player.etaSpeed, 22)
eta       = remaining / max(6, speedMs)           // seconds, shown as “约 mm:ss”
```

`etaSpeed` is exponential-smoothed at 0.6/s whenever speed > 5 m/s, so the ETA glides smoothly after a spin ends.

---

## 8. UI Layer (`src/70-ui.js`, `index.html`, `src/styles.css`)

### 8.1 DOM Regions

| Region | Key nodes | Notes |
| --- | --- | --- |
| Stage | `#scene`, `.scene-vignette`, `#speedVignette`, `#flashLayer` | Full-screen canvas, menu / race vignettes, high-speed vignette, crash / win flash |
| Top bar `.topbar` | `#brandHome`, `#themeDay/#themeNight`, `#soundBtn`, `#historyBtn`, `#pauseBtn`, `#githubLink` | Fixed top; pause button shown during races; `#githubLink` is now the “在线版” (Online) button (globe icon + “在线版” label, keeping the original id and `.github-link` styling) whose `href` points to the online address <https://boat.lucumt.info>; mobile keeps the button label |
| Menu `#menuScreen` | `.hero` (title, lead, `#menuRecord`), `.setup-panel` (`#diffRow`, `#trackRow`, `#duration*`, `#startBtn`) | Two columns on desktop, stacked and scrollable at ≤ 980 px |
| HUD `#hud` | `.hud-tl` (rank / circuit), `.hud-tc` (timer), `.hud-nav` (`#navCanvas` + three readouts), `.hud-bl` (speedometer), `.hud-bc` (`#lightpad` four keys), `.hud-br` (spotter and key hints), `#wrongWay`, `#spinBanner`, `#raceToasts` | Visible during countdown / race / pause; `aria-hidden` follows state |
| Countdown `#countdownOverlay` | `#countdownTrack`, `#countdownNum`, `#countdownLabel` | 3 → 2 → 1 → GO! (GO stays 0.82 s); the track pill hides on mobile |
| Pause `#pauseOverlay` | Pause card, `#pauseRank/#pauseTime/#pauseLeft`, `#resumeBtn/#pauseRestartBtn/#pauseMenuBtn` | Clicking the backdrop resumes when no modal is open |
| Result `#resultOverlay` | `.result-card` (`is-win / is-lose`), `#resultTitle/#resultSubtitle/#resultBadges/#resultTime*`, `#resultStats` (6 tiles), `#resultStandings` (10 rows with `data-boat-id` and an `<svg class="team-logo team-logo--row">` badge), `#resultRestartBtn/#resultShareBtn/#resultHistoryBtn/#resultMenuBtn` | Gold champion title with stripes; champion row gold, player row highlighted cyan; row grid `22px 22px minmax(0,1fr) auto` (rank / logo / name / result) |
| Archive `#historyOverlay` | `#historyBody` (KPIs, rank chart, recent form, per difficulty, table), `#historyShareBtn`, `#historyClearBtn`, `#historyClose*` | Empty-state guidance; two-step clear |
| Share `#shareOverlay` | `#shareCanvas`, `#shareText`, `#shareSaveBtn/#shareCopyBtn/#shareSystemBtn`, `#sharePosterTag` | Higher z-index than archive; can stack from a single archive row and return to it on close |
| Notice `#notice` | Global toast strip | Copy / save / clear feedback |

### 8.2 Modals and Focus

- `UI.activeModal` is `null / 'history' / 'share'`; while a modal is open the keyboard only handles `Escape`, preventing accidental restart, pause or navigation.
- Opening share increments `share.token`; the async snapshot load (`loadShareImage`) and font readiness (`document.fonts.ready`, 450 ms fallback) are checked against the token before drawing and calling `toBlob`, so closing invalidates old work.
- The result screen moves focus to `#resultRestartBtn` after 60 ms; closing share returns focus to `#historyClose` if the archive is still open.

### 8.3 Control Lights (`lightpad`)

- Four `.keylight` keys in a T: “加速” on top, “左转 / 减速 / 右转” below, each with its arrow-key corner badge.
- Shared `KEY_LIGHTS = ['up','down','left','right']`; `mergedInput()` merges keyboard and pointer holds; `applyInputs()` calls `game.setPlayerInput()` and `updateLights()` together so `.is-on` and `aria-pressed` switch immediately.
- CSS active colours: `--light-up #4cf2b4`, `--light-down #ff5d57`, `--light-turn #ffc542`, with matching glow shadows and a 1 px press offset.
- 3D and HUD counterparts: `b.accelLit / b.brakeLit / b.turnLeftLit / b.turnRightLit` are written by the physics step and mapped by `submitBoatEffects` to the bow glow, exhaust glow, twin stern lamps and left / right amber signal lamps; `syncHUD` derives hints such as “加速灯亮 · 绿色”, “加速灯亮 · 右转灯闪”, “原地打转中…” and wrong-way warnings.

### 8.4 Mini-map (`drawMinimap` / `drawTrackBase`)

- Cache key `${geo.id}:${w}x${h}:${pad}`: fits the circuit bounding box into the canvas (navigation 480×360, padding 30; track-card thumbnail 156×140, padding 18) and precomputes 240 sample points and normals.
- Draw order: dotted background → water ribbon (translucent fill + outline) → dashed centreline → split-gate ticks → checkered start / finish tick and finish flag → obstacle dots → nine AI logo badges (`drawBoatLogo(ctx, b.id, mx, my, 10.5, { lineWidth: 2.1 })`) → the player's logo badge (radius 13, white ring, pulsing halo, heading pointer). AI badges are drawn first and the player badge last so the player is always on top.
- The navigation view recolours with `themeMix` every frame and updates `#navPercent` (`Math.min(100, round(progress×100))%`), `#navRemaining` (`1,234 m`, `0 m` at ≤ 0.5 m), `#navEta` (`约 mm:ss` / “即将冲线”) and `#navProgressFill`.

### 8.5 Visuals and Responsiveness

- Design tokens: `:root / [data-theme="day"]` and `[data-theme="night"]` define two CSS-variable sets (`--panel`, `--line`, `--text`, `--muted`, `--accent`, `--accent-2`, `--gold`, `--scene-shade`, …); `#app[data-theme]` and `<html data-theme>` stay in sync; an inline script restores `data-theme` before first paint.
- Type: `Smiley Sans` (Chinese display, oblique hand-drawn feel) for headings / buttons / boat names; `Barlow Condensed` 500–800 for numerals, Latin text and `kbd`; body text uses the system CJK sans stack.
- Breakpoints 1240 / 980 / 800 / 560 px plus `(max-height: 800px) and (min-width: 981px)` for short desktop windows:
  - ≤ 980 px: menu stacks and scrolls, setup panel max-width 640 px;
  - ≤ 800 px: HUD reflows — timer top-left, navigation top-right, rank / circuit under the timer, speedometer bottom-left, light pad bottom-right, spotter hidden, countdown pill hidden, spin banner moved down;
  - ≤ 560 px: top bar hides brand and button labels (icons, Online button and `aria-label` remain), menu facts become a four-column grid.
- `prefers-reduced-motion` collapses animation durations to 0.001 ms; buttons and links share a 2 px cyan `:focus-visible` outline.

---

## 9. Persistence and Debug Interface

### 9.1 `localStorage`

| Key | Shape | Read / tolerance |
| --- | --- | --- |
| `tidebreaker-prefs-v1` | `{ theme, difficulty, trackId, durationSec, muted, lastTrackByDiff }` | `loadPrefs` validates field by field; invalid difficulty / circuit falls back to the first circuit of that difficulty; duration is rounded to 60 s and clamped to 60–900 |
| `tidebreaker-history-v1` | Array of records (new → old, ≤ 60) | `loadRecords` treats parse failures or non-arrays as empty; keeps only objects whose `rank` is a number 1–10 and whose `raceTime` is numeric, then fills defaults via `normalizeRecord` |

Every read and write is wrapped in `try/catch`; under private mode or restrictive `file://` settings storage simply stops persisting without affecting play.

### 9.2 `window.__TIDE__`

| Member | Meaning |
| --- | --- |
| `game / audio / ui / renderer / effects` | Runtime instances |
| `config` | Constants, `DIFFICULTIES`, `TRACKS`, `LIVERIES`, `LOGOS`, `PLAYER_PHYS`, `MAX_SPEED_KMH`, `BOAT_LENGTH / BOAT_HALF_LENGTH / BOAT_WIDTH_SCALE / AI_SEPARATE_DIST`, `physics.{calcAccel, calcBrakeDecel, calcCoastDrag, calcTurnFactor}` |
| `logoSvgMarkup(id, extraClass)` / `drawBoatLogo(ctx, id, cx, cy, r, opts)` | Build an SVG logo badge string / draw a logo badge on Canvas (for tests and debugging) |
| `getBoatMesh(id)` | Returns the jetski mesh for a livery (`faces` and `anchors`), used by tests to verify the halved hull width |
| `share` | `POSTER_W/H`, `computeHistoryStats`, `buildShareText`, `renderShareCard`, `createShareCanvas`, `loadShareImage`, `posterFileName`, `canvasToBlob`, `formatRaceTime`, `resultLabel`, `trackNameFor` |
| `getState()` | State, theme, theme blend, difficulty / circuit / duration, countdown, elapsed, time left, player rank, detailed player state, ten-boat progress summary and result summary |
| `getGeo(id)` / `getNavigationInfo()` | Circuit geometry / current navigation info |
| `startRaceNow(opts)` | Optional `{ difficulty, trackId, durationSec }`; returns to the menu first when needed, then starts and skips the countdown |
| `teleportBoat(id, s, lateral, yawOffset, speed)` | Places a boat on the course (resets position, heading, `raceDist = s`, speed, spin / immunity state) |
| `setBoatSpeed(id, speed)` / `forceSpin(id, cause)` | Set speed / force a spin (`boat` 4 s, otherwise 2 s) |
| `debugSimulate(seconds, input)` | Advances synchronously in 1/60 s steps; omitted `input` keeps the current input; exits early on finish / pause / menu; refreshes env, camera and engine audio at the end |
| `addTestRecord(rec)` / `getEventLog()` | Injects and normalises a history record (saving and refreshing menu / archive) / returns a copy of the event log |

`game.debugFreeze` freezes frames for the screenshot script: after theme update and `time` advance, `frame` returns early while the main loop still runs `render()` and `syncHUD()`, keeping full-page captures stable.

---

## 10. Build, Assets and Delivery

- `node tools/build.mjs`: zero dependencies (`node:fs`, `node:path`, `node:url`), merges the 10 script modules into `game.js` and replaces the 5 font placeholders in `src/styles.css` to produce `styles.css`.
- Fonts: `assets/fonts/SmileySans-Oblique.ttf.woff2` (~1.1 MB full font, so no Chinese glyph is missing in UI or posters), `BarlowCondensed-500/600/700/800.woff2`, `LICENSE.txt` (OFL 1.1).
- `node tools/screenshots.mjs`: launches a local headless browser and writes 10 desktop captures into `assets/screenshots/` (`menu-day / menu-night / countdown / race-day / race-night / race-volcano-night / result / share / share-poster / history`) plus the root `tidebreaker-game-page.png`. It drives an external autopilot (candidate-lane scoring to avoid obstacles and boats, pure-pursuit tap steering, lifting before corners) in 1/60 s steps using only arrow-key input to run a real Sunrise Cove race (about 61.3 s, 0 spins, 199 km/h top speed, champion) producing `result.png / share.png / share-poster.png / history.png`. Mobile captures (`mobile*.png`) are written by test 12.
- **Online hosting**: the site is published by GitHub Pages' branch deployment straight from the root of `main` — the root `CNAME` file sets the custom domain `boat.lucumt.info` and `.nojekyll` skips Jekyll so files are served as plain static assets; no custom Actions workflow is used. Live at <https://boat.lucumt.info> (fallback <https://flyfox-game.github.io/boat/>); pushing to `main` makes GitHub rebuild and republish automatically.
- `deepseek.svg` in the repository root is only used by the “code and documentation generated by DeepSeek” notice at the top of the README, and `tidebreaker-game-page.png` plus `assets/screenshots/` are only used for documentation; the game page never loads them.
- The delivered folder contains no `node_modules`, `package.json` or build cache; the source is hosted at <https://github.com/flyfox-game/boat> (`main` branch).

---

## 11. Test Strategy and Acceptance

### 11.1 Zero-dependency Driver (`tests/cdp-harness.mjs`)

- Locates a local Edge / Chrome (or `BROWSER_PATH`) and launches it with `--headless=new --disable-gpu --autoplay-policy=no-user-gesture-required --remote-debugging-port=0` and a private user-data directory.
- Reads `DevToolsActivePort` to attach, enables `Page` / `Runtime` / `Network`, and sets `Browser.setDownloadBehavior` to a temp download folder for PNG validation.
- Provides `evaluate` (`returnByValue`, `awaitPromise`, `userGesture`), `waitFor`, `waitApp`, `navigate`, `reload`, `screenshot`, `keyDown / keyUp / press` (real `Input.dispatchKeyEvent`), `click / clickAt` (real mouse events triggering pointerdown / click / focus / user activation) and `setViewport`; collects `pageErrors`, `consoleErrors` and `requests` live.

### 11.2 Test Groups and Coverage

13 groups (`node --test tests/game.test.mjs`, about 100 s); per-item coverage is listed in README “Automated Tests”. Key isolation techniques:

- `isolate(s, lateral, yawOffset, speed)` moves the nine AI boats far away and puts the player at a given spot so handling and collision assertions are not disturbed;
- edge, obstacle and boat collisions each restart the race to reset counters;
- spin-end and realignment are checked by stopping exactly on the realign frame with `while (p.spinTimer > 0) debugSimulate(1/60)`;
- tap steering reads per-frame `yaw` deltas in an isolated scene: first frame between 0.85 and 1.0 step (≈ 0.045 rad), following held-only frames < 0.25 step, a fresh press after release adds ≈ one step, and five separate taps total between 4.5 and 6.2 steps;
- boat knock-back checks the two boats' `raceDist` straddling 900 m, a centre distance of 12.3 m ± 0.05, a body gap ≥ 7.8 m, and spacing > 11 m for 0.5 s after restart;
- hull width walks every vertex of all 10 meshes from `getBoatMesh(id)` to assert `max |x| = 0.40 m`, length ~4.02 m and halved `BOAT_ANCHORS`; 3D labels are captured by temporarily wrapping `renderer.addLabel` and calling `game.render()` to check the `logo` index;
- AI non-collision uses three checks: direct overlap, the obstacle knock-back regression, and full idle races on two hard circuits;
- finish conditions use three scenes (player finishes, AI finishes, 60 s timeout); the ten standings logos are read from each row's `<svg class="team-logo team-logo--row">` (`circle fill`, `g fill`, `path d`) and asserted to be ten pairwise-distinct emblems;
- downloaded PNGs are validated by reading the download folder's PNG signature and IHDR width / height (true 1080×1440);
- audio is verified through `audio.debugInfo()`, `getLevel()`, `sfxLog` and bus gains rather than by ear.

### 11.3 Manual Verification

- Play in a real desktop browser: hold `↑` to 200 km/h, brake before bends, tap `←` / `→` for fine alignment, observe the 2 / 4 s spins, two-length knock-back and auto-realign, switch day / night, hear music duck while paused and start after the first gesture.
- Watch several races: the other nine boats never spin from boat-to-boat contact through the start, merging and overtaking; each boat carries its own logo on labels, the mini-map and result rows.
- Portrait phone: menu scrolling, holding the four touch light keys, HUD modules not overlapping.
- Run `node tools/screenshots.mjs` and visually check all captures and posters.

---

## 12. Known Constraints and Future Directions

### 12.1 Current Constraints

- Single-player front-end only: no backend, no online leaderboards, no multiplayer; history lives in the current browser.
- One lap per race: the first finisher ends the race; remaining boats are ranked by progress at that instant / at the time limit instead of being simulated to the finish.
- 3D uses Canvas 2D painter's-algorithm rendering: water and banks are 4 m faces, so close-ups show the low-poly style; transparent objects have no exact per-pixel depth ordering.
- Music and sound effects are synthesised live by the browser; timbre and loudness vary slightly across browsers and devices, and the first playback needs a user gesture.
- Automated tests target desktop Chromium (Edge / Chrome) over the DevTools protocol and do not cover Firefox / Safari audio differences or touch hardware.

### 12.2 Future Directions

- Multi-lap / checkpoint modes, ghost replays and daily seeded challenges;
- WebGL shader water and more detailed jetski / rider animation (wake normals, reflections, dynamic shadows);
- Online leaderboards behind a configurable backend as progressive enhancement while keeping offline play intact;
- Gamepad, motion and more touch gestures; a circuit editor reusing the polar spline and chunk generator;
- More languages and an in-game language switch.
