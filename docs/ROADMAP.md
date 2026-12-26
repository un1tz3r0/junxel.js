# junxel.js — Roadmap

The engine is built in milestones. Each milestone ends in a working, tested state, and most of them add something visible to the demo game, **Verdant Protocol**. Section numbers (§) refer to [SPEC.md](SPEC.md).

Every milestone lists:

- **Features**: what gets built.
- **Extension points**: what becomes configurable or replaceable.
- **Tests**: what is tested automatically.
- **Demo**: what the example game can do afterwards.
- **Done when**: the exit criteria.

Milestones are done in order, because each one builds on the previous ones. Small items can move between milestones if that helps.

---

## M0 — Foundation ✅

**Features**

- Repository, license, spec, roadmap, asset contract. _(Done: this commit.)_
- `package.json` with scripts `dev`, `build`, `preview`, `test`, `test:sim`, `test:e2e`, `lint`, `typecheck`.
- TypeScript in strict mode, the `junxel` path alias, Vite config, Vitest config, Playwright config (Chromium).
- ESLint (including the rule that `src/engine` must not import `src/demo`) and Prettier.
- GitHub Actions CI: install, lint, typecheck, unit tests. A Pages deploy of the demo on `main`.
- Empty `src/engine/index.ts` and `src/demo/main.ts` that opens a canvas and draws a solid colour.

**Extension points** — none yet.

**Tests** — one smoke unit test; one Playwright test that loads the page and checks there are no console errors.

**Demo** — a blank page with the game canvas.

**Done when** — `npm ci && npm run lint && npm run typecheck && npm test && npm run test:e2e` passes locally and in CI.

---

## M1 — Core and data model ✅

**Features** (§3, §4)

- ✅ `Vec2`, `AABB`, `Mat2D`, allocation-free math functions.
- ✅ `Poly`: area, winding, centroid, point-in-polygon, triangulation, convex decomposition.
- ✅ Polygon booleans ported from geo (§3): union of many rings, union/intersect/difference/xor, `simplify`, holes. Tested against geo's corpus and against geo itself.
- ✅ `Pool`, typed `EventBus` with owner scoping and deferred emit, seeded `Rng` with forked streams, `Config` with deep merge and URL overrides, `log`.
- ✅ ECS: entity handles with generations, sparse-set component stores, cached queries, systems with phases and ordering.
- ✅ Prefabs: JSON loading, `extends`, overrides, `world.spawn`.
- ✅ Asset loader with cache and progress events; importer registry (images and JSON at first).
- ✅ Engine object: `createEngine(manifest)`, with plugin host and the registries from §19 created empty. (Scene hooks for plugins come with the scene stack in M7.)

**Extension points** — `defineComponent`, `world.addSystem`, prefabs, `engine.use(plugin)`, `registerImporter`, config overrides.

**Tests** — unit tests for math, polygons (including union with holes on hand-made cases), pool, event bus, RNG repeatability, ECS add/remove/query during iteration, system ordering, prefab inheritance.

**Demo** — still no gameplay. The demo loads its manifest and spawns placeholder entities from prefabs.

**Done when** — all core APIs have tests, and a benchmark shows ECS iteration over 10k entities with 3 components in under 1 ms.

---

## M2 — Time, main loop and scheduler

**Features** (§5, §6)

- `Clock` interface, `RafClock`, `ManualClock`.
- Fixed-step loop with accumulator, frame clamp, max ticks per frame, interpolation `alpha`.
- Time scale, pause, single step. `ctx.tick`, `ctx.dt`, `ctx.time`, `ctx.realTime`.
- Scheduler: heap-based timers, `defer`, `nextTick`, `delay`, `delayTicks`, `every`, `until`, `at`.
- Coroutines with `wait`, `waitTicks`, `waitUntil`, `waitEvent`, `all`, `race`.
- Task handles (`cancel`, `pause`, `resume`, `done`), owner auto-cancel, pause groups, `sim` and `real` time bases.
- `engine.step(n)` for headless runs.

**Extension points** — custom wait conditions; custom pause groups; replaceable `Clock`.

**Tests** — same-tick ordering is stable; tasks cancel when their owner dies; pausing `game` does not stop `ui`; `every` with `times`; coroutines with `race`/`all`; the loop produces the same tick count for different frame-time patterns.

**Demo** — a placeholder square moves on a fixed path with a scheduled colour change; the debug overlay shows fps and tick count.

**Done when** — the loop runs smoothly at 60/120/144 Hz with interpolation, and 1 hour of simulated ticks in `ManualClock` gives an identical end state on every run.

---

## M3 — Input

**Features** (§7)

- `Keyboard`, `Pointer` (screen, game-pixel and world coordinates) and `Gamepad` devices.
- Action map from JSON: buttons, 1D and 2D axes, dead zones, chords, contexts.
- Per-tick `InputSnapshot` with `held`/`pressed`/`released`.
- Run-time rebinding, saved to `localStorage`.
- `InputRecorder` and `ReplayDevice` with the `.jxinput` format.
- Focus handling: release all keys when the window loses focus.

**Extension points** — `registerInputDevice`; binding syntax is open to new device prefixes.

**Tests** — action mapping from synthetic events; pressed/released edges are seen once per tick even with several events in one tick; record then replay gives identical snapshots.

**Demo** — the placeholder square is moved with keyboard or gamepad; the mouse position is shown in world coordinates.

**Done when** — all three device types work in Chromium and Firefox, and a replay reproduces a recorded session exactly.

---

## M4 — Rendering foundation

**Features** (§8, §9)

- Draw list and the `Renderer` interface.
- three.js WebGL backend: orthographic camera, instanced quad batcher, atlases, blend modes, layers, z sorting inside a layer.
- Canvas 2D fallback backend with the same output (no post effects); automatic fallback when WebGL fails or the context is lost.
- Null backend.
- Low-res render target, whole-number scaling, letterboxing, sub-pixel camera smoothing.
- `Sprite` component (atlas frame, flip, tint, origin, layer).
- Camera: follow with dead zone, bounds, shake, zoom, pixel snapping.
- Placeholder art: flat-colour rectangles and polygons with outlines, so the demo works without art (see [ASSETS.md](ASSETS.md)).
- Debug overlay (fps, draw calls, phase timings).

**Extension points** — `registerRenderer`, render layers in the manifest, `registerCameraBehaviour`.

**Tests** — draw list building (unit); Playwright screenshot tests of a fixed test scene on both WebGL and Canvas, compared with stored images; a test that forces WebGL to fail and checks the Canvas fallback starts.

**Demo** — a test room drawn with placeholder sprites; the camera follows the player square.

**Done when** — 5,000 moving sprites render at 60 fps on WebGL with fewer than 10 draw calls; both backends look the same in the screenshot tests (within tolerance).

---

## M5 — Polygon world, collision and the character controller — _first playable_

**Features** (§12, §13, §14 tier 1)

- Tiled `.tmj`/`.tsj` importer: tile layers, tile polygon collision shapes, object layers, custom properties.
- Level compiler: placing shapes, union with holes into hollow regions, simplification, seam removal, convex decomposition, edge lists, chunks. Compiled output cached.
- Rendering of tile layers and free polygon terrain (textured fill on WebGL, pattern fill on Canvas).
- Collision shapes, layers and masks, sensors.
- Static spatial hash and dynamic uniform grid broadphase; SAT narrowphase; manifolds; contact events.
- Queries: `raycast`, `raycastAll`, `shapeCast`, `overlapPoint`, `overlapShape`, `regionAt`.
- Kinematic character controller: move and slide, slopes, ground snap, one-way platforms and drop-through, coyote time, jump buffer, variable jump height, apex hang, corner correction.
- Spawn points, level bounds, death by falling into a pit and respawn.

**Extension points** — `registerMapObject`; `BroadPhase` interface; all controller values in prefabs; tile and shape properties (`material`, `oneWay`, `hazard`, `region`).

**Tests** — unit tests for union with holes on real tilesets, SAT cases, raycasts against concave terrain, no seam catching on a long flat row of tiles. **First sim test:** a recorded run across a test level reaches the end; another recording falls into a pit and respawns.

**Demo** — **the first playable build.** Run and jump across a grey-box version of _Jungle Floor_: irregular slopes, rocks, a cave (hollow region), one-way branches, pits.

**Done when** — the controller feels good in a play-test (tuning values written down in the demo prefab), and the sim tests pass on every run.

---

## M6 — Animation, parallax and the content pipeline — _demo slice 1_

**Features** (§10, §11)

- Aseprite JSON importer: clips from tags, frame durations, frame events, slices as attachment points.
- Animation state machine from JSON, with the safe expression parser.
- Hit flash, blink, squash and stretch, palette swap.
- Parallax layers: scroll factors, repeat, auto-scroll, fog, tint, foreground layers, cross-fades between layer groups.
- Asset hot reload in the dev server (art and levels update without a page reload).
- Falling-leaves effect as a simple first particle use (a small particle store, extended in M9).

**Extension points** — animation state machines and parallax stacks are data; `registerImporter` used for Aseprite.

**Tests** — animation state machine transitions (unit); frame events fire at the right ticks; parallax offsets for given camera positions; screenshot test of the parallax scene on both backends.

**Demo** — **slice 1, "Jungle Floor"**, with the user's art: an animated hero, 5+ parallax layers, foreground foliage.

**Done when** — slice 1 can be played from start to end with final art (or placeholders where art is still missing), on both renderers.

---

## M7 — Platformer gameplay kit — _demo slice 2_

**Features** (§14 tier 1 extras, §18)

- Ropes and vines (Verlet chains) with grab, swing, pump and release.
- Ladders and climbable zones; moving platforms on paths (with carry); crumbling and timed platforms; springs.
- Water volumes: surface waves, swimming, buoyancy, splash.
- Hazards: spikes, pits, damage zones; `Health`, invulnerability frames, knockback, death and respawn.
- Pickups, collectables, checkpoints, doors, keys and switches.
- Triggers that run scripts (coroutines) from Tiled objects.
- Simple AI brains: `patrol`, `chase`, `jumper`, `flyer`.
- Scene stack (boot, title, play, pause), transitions, bitmap-font HUD, data-defined menus with key rebinding.
- Save data: checkpoints and settings.
- Rain weather (first version).

**Extension points** — `registerBrain`, `registerScript`, HUD bindings, menu definitions, prefab-based hazards and pickups.

**Tests** — sim tests: swing across a gap on a vine; ride a moving platform; reach a checkpoint, die, respawn at it; an enemy patrol turns at ledges. Playwright: title → play → pause → quit menu flow.

**Demo** — **slice 2, "Canopy & Ruins"**.

**Done when** — slices 1 and 2 can be played in sequence with menus, saving and a HUD, and all sim recordings pass.

---

## M8 — Rigid bodies and joints

**Features** (§14 tier 2)

- Sequential-impulse solver: circle, box, convex polygon and compound shapes; friction and restitution from materials; warm starting; sleeping.
- Joints: distance, revolute (with limits and motor), weld, prismatic.
- Continuous collision for fast bodies.
- Interaction between characters and bodies: push, stand on, be carried.
- Rope bridges and swinging platforms from Verlet chains attached to bodies.
- Debris spawning (break a body into pieces).

**Extension points** — materials table now used by physics; joints from Tiled objects; `registerMapObject` for physics props.

**Tests** — stacking stability (10 boxes come to rest and stay still); pendulum energy stays within limits; no tunnelling at high speed; determinism hash after 3,600 ticks.

**Demo** — pushable crates, a collapsing bridge, a swinging log in the jungle.

**Done when** — 300 dynamic bodies run in under 4 ms per tick in the perf test.

---

## M9 — Particles, weather, smoke and fire

**Features** (§15)

- Full particle store and emitter system: shapes, modes, ranges and curves, sub-emitters.
- Affectors: gravity, drag, wind, curl-noise turbulence, vortex, attractor, buoyancy, size/colour/alpha over life.
- Collision with the level (bounce, stick, die).
- Instanced particle rendering on WebGL, batched `drawImage` on Canvas, with per-backend budgets.
- Temperature-based smoke and fire with colour ramps and emissive output.
- Weather: rain with splashes, snow, falling leaves with flutter, fireflies, dust, spores; indoor regions; a weather controller that blends presets; lightning.

**Extension points** — emitters and affectors as JSON; `registerAffector`; weather presets.

**Tests** — particle counts stay within budget; dead-particle compaction; emitter determinism with a fixed seed; perf test with 10k particles on WebGL.

**Demo** — a storm crossing the canopy; burning foliage; steam vents at the lab entrance.

**Done when** — the particle budgets in §21 are met.

---

## M10 — Projectiles and materials — _demo slice 3_

**Features** (§16)

- Bullet store with swept collision, gravity and drag, pierce, max bounces, trails.
- Material-driven ricochet (angle, chance, energy loss).
- Beams: continuous raycasts with reflection, glass pass-through, glow rendering.
- Damage, impulses on bodies, impact particles, decals, sounds by material.
- Heat cells: heating, spread, cooling, emissive glow, ignition of flammable materials.
- Weapons and turrets as prefabs; aiming with mouse or right stick.

**Extension points** — materials (ricochet, heat, impact); weapon prefabs; `registerBrain('turret')`.

**Tests** — ricochet decision table (unit); a bullet never passes through a 1-px wall at max speed; beam reflection paths; heat spreads and cools as expected; sim test of a turret corridor.

**Demo** — **slice 3, "Lab Perimeter"**: turrets, laser grids, crates as cover, steel walls that glow after sustained fire.

**Done when** — 1,000 bullets in flight within budget; slice 3 is playable from slice 2's end.

---

## M11 — Advanced effects

**Features** (§15)

- Position-based fluids with metaball rendering (blob fallback on Canvas), fluid materials (water, acid, coolant, lava), fluid–body interaction.
- Shockwaves with impulses, occlusion and a screen distortion pass.
- Force-field zones: directional, radial, vortex, damping.
- Post-processing chain: bloom, colour grading by palette lookup, optional CRT; `registerPostEffect`.
- 2D lighting: light buffer, point and cone lights, region ambient light, emissive sprites, simple shadows.

**Extension points** — `registerPostEffect`; fluid materials; light definitions in Tiled.

**Tests** — fluid stays stable (no explosion) for 10 minutes of sim time; shockwave impulse fall-off; screenshot tests for each post effect with the Canvas fallback version.

**Demo** — coolant leaks, an exploding generator, anti-gravity fields, dark lab corridors lit by emergency lights.

**Done when** — the effects keep the frame-time budget on an integrated GPU, and every effect has a working Canvas fallback.

---

## M12 — Audio, polish and performance

**Features** (§17, §20, §21)

- WebAudio buses, sound definitions, positional audio, music crossfades and stems.
- Full debug tools: entity inspector, collision and physics views, snapshot and restore.
- Settings screen: volume, controls, renderer choice, pixel scale, reduced effects, screen shake on/off.
- Accessibility: remappable controls, reduced motion and flashing options, colour-blind-friendly palette option.
- Performance work against §21, with perf tests in CI.
- Chunk streaming for large levels.

**Extension points** — sound definitions as data; `debug.addPanel`.

**Tests** — perf suite in CI; audio graph unit tests with a mocked `AudioContext`.

**Demo** — complete sound for slices 1–3; settings menu.

**Done when** — all §21 budgets pass in CI.

---

## M13 — Data-driven re-skinning and v1.0 — _demo slice 4_

**Features** (§19)

- Freeze and document the manifest JSON Schema with validation and clear error messages.
- Stable plugin API with semantic versioning.
- Publish the engine as the npm package `junxel`.
- `create-junxel` starter template (`npm create junxel@latest`).
- A **second example**: a short game in a different style (for example a snowy mountain climber) made from the same engine almost only with data and art, to prove the re-skinning goal.
- Full documentation: guides (first game, prefabs, levels in Tiled, effects, writing a plugin) and API reference generated from the TypeScript types.

**Demo** — **slice 4, "Secret Lab"** and an ending: Verdant Protocol is complete.

**Done when** — the second example needs fewer than ~300 lines of game-specific TypeScript; all tests pass; v1.0.0 is tagged.

---

## After v1.0 (ideas, not planned)

WebGPU renderer, LDtk importer, touch controls plugin, level streaming for open worlds, rollback netcode (using the deterministic sim), in-browser level editor overlay.
