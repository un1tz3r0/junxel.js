# junxel.js — Engine Specification

Version 0.1 (draft). This document describes the engine's internal layout, its data model, and its extension points. [ROADMAP.md](ROADMAP.md) says in which order the parts are built. [ASSETS.md](ASSETS.md) defines the art formats.

Code in this document is a sketch of the intended API, not a frozen contract. The API freezes at milestone M13 (v1.0).

---

## 1. Goals and non-goals

**Goals**

1. **Light.** three.js is the only runtime dependency. The engine core (without effects) should stay under ~60 kB min+gzip, not counting three.js.
2. **Fast.** 60 fps on integrated GPUs. Hot loops make no per-frame allocations.
3. **Deterministic simulation.** The same seed and the same input recording give the same result, tick for tick. Tests depend on this.
4. **Easy to extend.** Every subsystem is reached through a registry or an interface that a plugin can replace or add to.
5. **Re-skinnable with minimal code.** A new platformer should mostly be a new manifest, prefabs, art and levels, with only small scripts.
6. **Graceful degradation.** Every feature works on the Canvas 2D fallback, possibly with reduced visual quality (no post effects, fewer particles).

**Non-goals for v1**

- 3D or perspective rendering.
- Networked multiplayer. Determinism makes it possible later, but it is not built.
- A visual level editor. Levels are made in [Tiled](https://www.mapeditor.org/).
- Mobile touch controls beyond simple virtual buttons (a later plugin).

---

## 2. Repository layout

```
junxel.js/
├─ src/
│  ├─ engine/                 # the engine; never imports from src/demo
│  │  ├─ core/                # math, pools, events, rng, config, log
│  │  ├─ ecs/                 # world, entities, component stores, systems, prefabs
│  │  ├─ time/                # clock, fixed-step loop, scheduler, coroutines
│  │  ├─ input/               # devices, action map, snapshots, record/replay
│  │  ├─ assets/              # loader, cache, importers (atlas, aseprite, tiled, audio)
│  │  ├─ render/              # Renderer interface, draw list, layers
│  │  │  ├─ webgl/            # three.js backend, batcher, post-processing
│  │  │  ├─ canvas/           # Canvas 2D fallback backend
│  │  │  └─ null/             # headless backend for tests
│  │  ├─ camera/
│  │  ├─ anim/                # clips, animation state machines
│  │  ├─ world/               # tilemaps, level compiler, chunks, parallax
│  │  ├─ collision/           # shapes, broadphase, narrowphase, queries
│  │  ├─ physics/             # character controller, rigid bodies, joints, ropes, materials
│  │  ├─ particles/           # particle stores, emitters, affectors
│  │  ├─ fx/                  # fluids, fire/smoke, shockwaves, weather, heat, lighting
│  │  ├─ projectiles/         # bullets, beams, ricochet, impacts
│  │  ├─ audio/
│  │  ├─ scene/               # scene stack, transitions
│  │  ├─ ui/                  # HUD, bitmap fonts, menus
│  │  ├─ debug/               # overlay, inspector, collision draw, profiler
│  │  ├─ plugins/             # plugin host, registries
│  │  └─ index.ts             # public API
│  └─ demo/                   # Verdant Protocol, the example game
│     ├─ manifest.json
│     ├─ prefabs/  levels/  materials/  scripts/
│     └─ main.ts
├─ vendor/geo/                # git submodule: un1tz3r0/geo, reference code + test oracle (dev only)
├─ public/assets/             # art and audio (see ASSETS.md)
├─ tests/
│  ├─ unit/                   # Vitest, per engine module
│  ├─ support/                # test helpers, incl. the geo oracle (tests/support/geo.ts)
│  ├─ sim/                    # Vitest, headless runs of demo levels
│  └─ e2e/                    # Playwright, real browser
└─ docs/
```

- The import alias `junxel` points at `src/engine/index.ts`. Deep imports use `junxel/<module>`.
- An ESLint rule makes it an error for `src/engine/**` to import from `src/demo/**`.
- `vendor/geo` is never part of the build. Code under `src/` may not import it (ESLint), and the Vite build fails if anything resolves to it. Only `tests/` and `tools/` may import it, as `@geo/paths`. See §3.
- Later the engine is published as the npm package `junxel`, and the demo becomes the `create-junxel` starter (M13).

---

## 3. Core (`core/`)

| Part                    | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Vec2`, `AABB`, `Mat2D` | Small classes, plus functions that write to an `out` argument so hot code allocates nothing (`add(out, a, b)`).                                                                                                                                                                                                                                                                                                                                               |
| `Poly`                  | Convex and concave polygons stored as `Float32Array` vertex lists, for runtime use. Area, winding, centroid, point-in-polygon, convex decomposition (Bayazit), ear-clipping triangulation. Booleans with holes, ported from geo (below): `unionAll`, `union`, `intersect`, `difference`, `xor`, `simplify`, under nonzero or even-odd fill. They output rings with fill on the left (holes negative), each visiting a vertex once, collinear vertices merged. |
| `Pool<T>`               | Free-list object pool with `acquire()`, `release()`, `prewarm()` and an optional `maxFree` cap. Development builds throw on a double release or on an object from another pool.                                                                                                                                                                                                                                                                               |
| `EventBus<Events>`      | Typed publish/subscribe. `on`, `once`, `off`, `emit`. Listeners can be scoped to an owner and removed together (`offOwner`). Changes made during delivery apply from the next `emit`. Events emitted during a tick may be queued and delivered at a fixed pipeline point (`emitDeferred`, then `flush`).                                                                                                                                                      |
| `Rng`                   | Seeded PRNG (sfc32, seeded from a number or a string). Each subsystem gets its own stream (`rng.fork('particles')`); a fork depends only on the parent's seed and the name, so adding particles does not change gameplay randomness. `state()`/`restore()` for saves and replays.                                                                                                                                                                             |
| `Config`                | Typed default settings, deep-merged with the manifest, then with URL query overrides (`?renderer=canvas&debug=1&settings.lives=9`). Query keys must exist in the defaults and are converted to their type; anything else is ignored and reported.                                                                                                                                                                                                             |
| `log`                   | Levelled logger with per-module tags and pluggable sinks. `debug` and `info` are empty functions in production builds, where the default level is `warn`.                                                                                                                                                                                                                                                                                                     |

### geo: reference implementations, ported and optimized

[geo](https://github.com/un1tz3r0/geo) is an exact, well-tested 2D path library by the same author. It shows how the advanced path operations can be done: line, Bézier and elliptical-arc segments, boolean operations with holes, exact winding, offset and stroke, clean-up, arc-length sampling, nearest point, convex hull, affine transforms, SVG path parsing. It is written for clarity and exactness (immutable `{x, y}` values, allocation on every call), not as a library for junxel to call.

**geo is a development-time dependency only.** It is a git submodule at `vendor/geo`, pinned to one commit. junxel uses it in two ways, and never in the build:

1. **Reference code.** When junxel needs an operation that geo has, we copy geo's code into `src/` as the baseline implementation, then optimize it until it meets the budgets in §21.
2. **Test oracle.** Tests run the same inputs through geo and through junxel's port and compare the results. geo's `tests/corpus/*.json` files (inputs as SVG path data, expectations as observable results) can be used directly as test cases. Helpers for this are in `tests/support/geo.ts`.

**Rules for a port**

- The file (or the ported function) starts with a provenance header:

  ```ts
  // Ported from geo: src/core/boolean.js @ 0c04dff (https://github.com/un1tz3r0/geo)
  // Changes: polygon-only (no curves); Float32Array rings; writes into caller buffers.
  ```

- Port only what junxel needs. Narrow the input where we can (for example, polygons only when curves never reach that code).
- Optimize for junxel's data: flat typed arrays, results written into caller-owned buffers, no allocation in per-tick paths, `Float32Array` where the precision is enough.
- Every port has a differential test against geo, plus geo's corpus cases where they apply. Optimizations must keep these tests passing (with a stated tolerance where float precision changes results).
- Keep geo's algorithm notes (from its `DESIGN.md`) as comments where they explain a non-obvious step.

**Updating.** The submodule is bumped by hand (`git submodule update --remote vendor/geo`), usually when we are about to port something new. After a bump, compare the provenance headers with geo's history to see if a ported function has fixes worth bringing over. (A script, `npm run geo:changed`, that lists such ports can be added when the first ports exist.)

**Enforcement.** ESLint forbids importing `@geo/paths` or `vendor/geo` anywhere under `src/`. As a second guard, a Vite plugin (`junxel:forbid-geo` in `vite.config.ts`) fails the dev server and the production build if anything resolves to geo. Only Vitest resolves it.

---

## 4. Data model (`ecs/`)

The engine uses a **light ECS** (entity–component–system).

### Entities and components

- An entity is a 32-bit integer: 20 bits of index and 12 bits of generation. A stale handle can never point at a new entity.
- A **component type** is registered once with a name, a default value factory and an optional serializer:

```ts
export const Transform = defineComponent('Transform', () => ({
  x: 0,
  y: 0,
  rot: 0,
  sx: 1,
  sy: 1,
  px: 0,
  py: 0,
  prot: 0, // previous values, for render interpolation
}));
```

- Each component type is stored in a **sparse set** (dense array + sparse index). Adding, removing and getting are O(1). Iteration is over a packed array.
- `world.query(Transform, Velocity).without(Sleeping)` returns a cached query. It is built on first use from the smallest store, then keeps its own packed list of matching entities, which the world updates when a watched component is added or removed. `query.forEach((e, t, v) => ...)` passes the component values; `for (const e of query)` gives entities.
- Structural changes (create, destroy, add, remove) apply at once, also inside systems. While a query is being iterated, its membership changes are held until the iteration ends: an entity that stops matching is skipped for the rest of the pass, and one that starts matching is first seen by the next pass.
- Tags are components with no data (`defineTag('Sleeping')`).
- `world.events` reports `created` (with the prefab id, if any) and `destroying` (before the entity loses its components, so listeners can still read them).

### Systems and the pipeline

A system is an object with an `update(ctx)` method that belongs to one **phase**. The phases run in this fixed order every simulation tick:

```
input → preUpdate → update → physics → postPhysics → animate → lateUpdate
```

Once per rendered frame, after the ticks:

```
preRender → render → postRender
```

Within a phase, systems are sorted so that every `before`/`after` constraint holds; among systems free to run in either order, the lower `order` (default 0) runs first, then the one added first. Constraints naming a system that is not in the same phase are ignored, so a plugin can refer to an optional system; a cycle is an error when the system is added. A plugin can insert a system at any point without editing engine code.

```ts
world.addSystem({
  name: 'demo.vineGrab',
  phase: 'update',
  after: ['engine.characterController'],
  update(ctx) {
    /* ... */
  },
});
```

### Struct-of-arrays stores for hot paths

Particles, bullets and fluid particles are **not** ECS entities. They are kept in typed arrays (`Float32Array` for x, y, vx, vy, life, ...) inside their own systems. This keeps cache-friendly loops and avoids thousands of entity handles. An ECS entity can _own_ an emitter or a gun; the emitter owns its particles.

### Prefabs

A prefab is a JSON bundle of components. It can extend another prefab, and the child's values deep-merge over the parent's:

```json
{
  "id": "enemy.drone",
  "extends": "base.actor",
  "components": {
    "Sprite": { "atlas": "enemies", "clip": "drone_idle" },
    "Body": { "shape": { "circle": 6 }, "layer": "enemy", "mask": ["world", "player", "bullet"] },
    "Health": { "max": 3 },
    "Brain": { "type": "patrol", "speed": 40 }
  }
}
```

In a prefab's `components`, `null` removes a component the parent has, and `true` adds a tag or a component with its default values. Component names are looked up when an entity is spawned, so prefabs can be loaded before the plugins that define their components. A component with a serializer receives prefab data through `deserialize`, so prefab data and save data use the same format.

`world.prefabs.load(json, source)` takes one definition or an array and reports shape errors with the source name; `world.spawn('enemy.drone', { Transform: { x, y }, Health: { max: 5 } })` merges overrides, keyed by component name, over the resolved prefab. Tiled object layers spawn prefabs by the object's `type` or `class` field, and the object's position and custom properties become overrides.

### Serialization

Components may declare `serialize` and `deserialize`. Save games and the debug "snapshot and restore" use them. Components that do not declare them are skipped.

---

## 5. Time and the main loop (`time/`)

- **Fixed simulation step.** Default 60 Hz (`dt = 1/60`). Configurable.
- **Accumulator loop.** Every `requestAnimationFrame`: `acc += min(frameTime, maxFrameTime)`; `while (acc >= dt) { tick(); acc -= dt; }`. The clamp (default 0.25 s) prevents a "spiral of death" after a stall. At most `maxTicksPerFrame` (default 5) ticks run per frame.
- **Interpolation.** `alpha = acc / dt` is passed to rendering. Renderable systems draw at `lerp(previous, current, alpha)`. This gives smooth motion on 120/144 Hz screens without changing the simulation.
- **Clock interface.** `Clock` is injectable. `RafClock` drives the browser; `ManualClock` lets tests call `engine.step(n)` with no browser.
- **Time controls.** `timeScale` (slow motion, hit-stop), `pause()` / `resume()`, `stepOnce()` for the debugger.
- **Time values in `ctx`.** `ctx.tick` (integer tick count), `ctx.dt`, `ctx.time` (sim seconds), `ctx.realTime`.

Physics and gameplay use only `ctx.tick` and `ctx.dt`. They never read wall-clock time. This is what makes runs deterministic.

---

## 6. Scheduler (`time/scheduler.ts`)

The scheduler runs code later, repeatedly, or as a sequence over time. All tasks are tied to a **time base**:

- `sim`: simulation ticks/seconds. Stops when the game is paused or time-scaled. Deterministic. The default.
- `real`: wall-clock time. For UI animation and tasks that must run while paused.

### API

```ts
const s = engine.scheduler;

s.defer(fn); // at the end of the current tick
s.nextTick(fn); // at the start of the next tick
s.delay(0.5, fn); // after 0.5 sim-seconds
s.delayTicks(30, fn);
s.every(2, fn, { times: 5, jitter: 0.1 }); // recurring; jitter uses the scheduler's Rng stream
s.until(() => door.open, fn, { timeout: 10, onTimeout });
s.at(1800, fn); // at an absolute sim tick

// coroutines: a generator that yields wait conditions
s.run(function* (ctx) {
  yield wait(1); // seconds
  yield waitTicks(10);
  yield waitUntil(() => player.grounded);
  yield waitEvent(bus, 'checkpoint');
  yield all(fadeOut(1), moveCamera(2)); // parallel
  yield race(waitEvent(bus, 'hit'), wait(3));
});
```

Every call returns a `TaskHandle` with `cancel()`, `pause()`, `resume()` and a `done` promise.

### Ownership and groups

- `{ owner: entity }` or `{ owner: scene }` cancels the task automatically when the owner is destroyed. This prevents callbacks into dead entities.
- `{ group: 'game' | 'ui' | 'always' | <custom> }`. Groups can be paused together. Pausing the game pauses the `game` group only.

### Implementation

- Timed tasks sit in a binary min-heap ordered by `(dueTick, sequenceNumber)`. The sequence number makes ties run in insertion order, which keeps runs deterministic.
- Due tasks run in the `preUpdate` phase. `defer` tasks run at the end of the tick.
- Coroutines are ordinary generator objects. One task can wait on another task's `done`.
- Tasks are pooled, so recurring tasks do not allocate.

---

## 7. Input (`input/`)

There are three layers.

**1. Devices.** Each device turns browser events into raw state, polled once per tick:

- `Keyboard`: `KeyboardEvent.code` (physical key position, so layouts do not matter).
- `Pointer`: mouse/pen/touch through Pointer Events. Position is in screen pixels and is also converted to low-res game pixels and to world coordinates through the active camera. Buttons and wheel.
- `Gamepad`: polls `navigator.getGamepads()` each tick. Uses the "standard" mapping, with radial dead zones and a hot-plug event.

Devices implement an `InputDevice` interface, so plugins can add more (virtual touch buttons, MIDI, a network peer).

**2. Action map.** Game code never reads keys. It reads **actions**, defined in JSON:

```json
{
  "actions": {
    "move": {
      "type": "axis2",
      "bindings": [
        "keys:ArrowLeft/ArrowRight/ArrowUp/ArrowDown",
        "keys:KeyA/KeyD/KeyW/KeyS",
        "pad:leftStick",
        "pad:dpad"
      ]
    },
    "jump": { "type": "button", "bindings": ["key:Space", "key:KeyZ", "pad:south"] },
    "fire": { "type": "button", "bindings": ["mouse:left", "key:KeyX", "pad:rightTrigger>0.5"] },
    "aim": { "type": "axis2", "bindings": ["pointer:worldFromPlayer", "pad:rightStick"] },
    "pause": { "type": "button", "bindings": ["key:Escape", "pad:start"] }
  },
  "contexts": {
    "gameplay": ["move", "jump", "fire", "aim", "pause"],
    "menu": ["move", "jump", "pause"]
  }
}
```

Bindings can be changed at run time and saved (`input.rebind('jump', 'key:KeyC')`). Contexts turn groups of actions on and off, for example while a menu is open.

**3. Snapshot.** At the start of each tick the action map builds an immutable `InputSnapshot`: for buttons `held`, `pressed` (went down this tick) and `released`; for axes a value; for each action the tick it last changed. Gameplay reads only the snapshot, so a key event arriving mid-tick cannot cause different behaviour in different systems.

**Record and replay.** `InputRecorder` stores the snapshot changes per tick as compact JSON (`.jxinput`). `ReplayDevice` plays a file back in place of the real devices. The simulation tests (§22) use this. It can also make attract-mode demos.

---

## 8. Rendering (`render/`)

### Draw list

Game systems do not call the renderer. Each frame, the `preRender` phase builds a backend-independent **draw list**: an array of commands such as `quad`, `polygon`, `line`, `text`, `particles` and `custom`. Each command carries a layer, a z value, a material, a blend mode, a tint and optional emissive data. The draw list is pooled and rebuilt every frame.

### The `Renderer` interface

```ts
interface Renderer {
  readonly caps: RendererCaps; // { postFx, maxParticles, shaders, instancing, ... }
  init(canvas: HTMLCanvasElement, cfg: RenderConfig): Promise<void>;
  resize(screenW: number, screenH: number): void;
  uploadTexture(tex: TextureSource): TextureHandle;
  render(list: DrawList, camera: CameraState, alpha: number): void;
  dispose(): void;
}
```

### Backends

**WebGL (three.js), the default.**

- One `OrthographicCamera`, with 1 world unit = 1 game pixel.
- **Batcher.** Quads go into a small number of dynamic `InstancedBufferGeometry` meshes, one per (texture atlas, blend mode, layer) combination. Per-instance attributes: position, size, rotation, UV rect, tint, flip. A level typically needs fewer than 20 draw calls.
- Tile layers and compiled level polygons are static meshes built once per chunk.
- Particles are drawn as instanced quads from the particle typed arrays, copied with one `bufferSubData` per frame.
- **Emissive channel.** Materials can output emissive colour to a second render target. Bloom, heat glow and lights use it.
- **Post-processing chain** (`PostEffect` registry): bloom, shockwave distortion, colour grading through a palette lookup texture, CRT/scanlines (optional), fade. Each effect is a full-screen pass on the low-res target.

**Canvas 2D, the fallback.**

- Selected when WebGL is not available, when context creation fails, when the context is lost and cannot be restored, or when the config says `renderer: 'canvas'`.
- Draws the same draw list with `drawImage` from atlases, `fill` for polygons, and pre-tinted sprite caches for tints.
- Reports `caps.postFx = false` and a lower particle budget. Effects check `caps` and pick a simpler version (for example a ring sprite in place of a distortion shockwave, a glow sprite in place of bloom).

**Null.** Does nothing except count commands. Used in tests and on servers.

### Pixel-perfect scaling

- The game renders to a **low-resolution target** (default 384×216, set in the manifest).
- The target is scaled to the screen by the largest whole number that fits, with nearest-neighbour filtering. The rest of the screen is letterboxed. A `scaleMode: 'fit'` option allows fractional scaling.
- Sprites are drawn at whole-pixel positions. Optional **sub-pixel camera smoothing** renders the target 1 pixel larger and moves it by the camera's fractional offset when it is scaled up. This gives smooth scrolling without shimmering sprites.

### Layers

Named, ordered layers come from the manifest. Default:

```
bgParallax < bgTiles < decorBack < actors < projectiles < particles < fgTiles < decorFront < fgParallax < hud < debug
```

`hud` and `debug` are drawn in screen space; the other layers use the camera.

---

## 9. Camera (`camera/`)

- `Camera` is a component, so there can be more than one (picture-in-picture or split screen later).
- Behaviours are small composable modules, each with settings in the manifest:
  - `follow` with a dead zone, separate X and Y damping, and look-ahead in the direction of movement or aim.
  - `platformSnap`: vertical movement follows only when the player lands, to avoid bobbing during jumps.
  - `bounds`: clamp to the level or to the current room. A room change can trigger a transition.
  - `shake`: trauma-based (trauma² × Perlin noise), which decays over time.
  - `zoom`: whole-number or fractional zoom levels.
  - `cinematic`: scripted moves through the scheduler.
- The camera writes a `CameraState` (position, zoom, rotation, view rect) that the renderer, parallax, weather, pointer mapping and audio panning all read.

---

## 10. Parallax (`world/parallax.ts`)

- Any number of layers, each defined in the level or the manifest:

```json
{
  "image": "jungle/far_mountains",
  "scroll": [0.1, 0.05],
  "repeat": "x",
  "offset": [0, -40],
  "autoScroll": [0, 0],
  "tint": "#9fc",
  "fog": 0.4,
  "layer": "bgParallax",
  "z": 1
}
```

- `scroll` is the parallax factor: 0 = fixed to the screen, 1 = moves with the world, > 1 = foreground layer in front of the action.
- `repeat`: `none`, `x`, `y` or `xy`, drawn as one quad with wrapped UVs on WebGL.
- `autoScroll` moves clouds and mist without camera movement.
- `fog` blends the layer toward a fog colour to give depth.
- Layer groups can cross-fade, for example jungle → lab when entering the facility.
- Foreground layers (`fgParallax`) can be made semi-transparent when they cover the player.

---

## 11. Animation (`anim/`)

- **Clips** come from Aseprite JSON exports. Each Aseprite tag becomes a clip, with per-frame durations, loop mode (`loop`, `once`, `pingpong`) and direction.
- **Frame events.** Aseprite user data or slice names on frames mark events (`footstep`, `muzzle`, `hitbox:on`). Playing such a frame emits the event on the entity, so audio and particles stay in sync with the art.
- **Animation state machine** per entity, defined in JSON:

```json
{
  "params": { "speed": "float", "grounded": "bool", "vy": "float", "hurt": "trigger" },
  "states": {
    "idle": { "clip": "hero_idle" },
    "run": { "clip": "hero_run", "speedFrom": "speed", "speedScale": 0.02 },
    "jump": { "clip": "hero_jump" },
    "fall": { "clip": "hero_fall" },
    "hurt": { "clip": "hero_hurt", "exitOnEnd": true }
  },
  "transitions": [
    { "from": "*", "to": "hurt", "when": "hurt" },
    { "from": "idle", "to": "run", "when": "speed > 5 && grounded" },
    { "from": "run", "to": "idle", "when": "speed <= 5" },
    { "from": "*", "to": "fall", "when": "!grounded && vy > 0" }
  ]
}
```

`when` expressions are compiled once by a tiny safe expression parser (comparisons, `&&`, `||`, `!`, parameter names). It never uses `eval`.

- **Attachment points.** Aseprite slices give per-frame points (hand, muzzle, head), so a gun or a held torch follows the animation.
- **Effects.** Hit flash (white tint for N ticks), palette swap by lookup texture (WebGL) or pre-baked atlas variants (Canvas), blink while invulnerable, squash and stretch.

---

## 12. World and levels (`world/`)

### Source format

Levels are Tiled maps in JSON format (`.tmj`), with tilesets in `.tsj`.

- **Tile layers** with any number of layers. The layer property `render` chooses the draw layer. The property `collide: true` makes the layer part of the solid geometry.
- **Tile collision shapes.** In Tiled's tile collision editor every tile can carry **polygons** (any shape, convex or concave), rectangles and ellipses. Tiles without shapes and with `solid: true` count as full squares. Custom properties on the shape give the `material` (§14) and flags such as `oneWay`, `climbable` or `hazard`.
- **Object layers** for spawns (prefab by `class`), triggers, camera zones, rope anchors, paths for moving platforms, water volumes, and wind or force-field zones.
- **Free polygon objects** (and ellipses, or SVG path data in a `path` property for true curves, flattened at load time) can add terrain that does not follow the tile grid. Irregular rocks, roots and broken lab walls are drawn as polygons, with a textured fill (WebGL) or a pattern fill (Canvas).

### Level compiler

On load (and cached by content hash), the compiler turns the tiles into collision geometry. Steps 3 and 4 use code ported from geo (§3):

1. For every collidable tile, place its polygons in world space. Flipped and rotated tiles are handled.
2. Group polygons by material and flags.
3. **Union** each group into a small number of large polygons **with holes**. A hole in solid mass is a **hollow region**: a cave, a tunnel, the inside of a lab room. Hollow regions can be tagged (`region: "cave_1"`) for triggers, ambient effects, and the "is this point inside open space?" query.
4. Clean up (merge collinear vertices, ported from geo's `cleanPath`) and remove internal edges. This prevents the "catching on seams" bug, where a sliding body snags on the edge between two flat tiles.
5. Split the result into **convex pieces** (for SAT) and also keep an **edge list** with outward normals. The character controller and raycasts use the edges; rigid bodies use the convex pieces.
6. Put everything into **chunks** (default 32×32 tiles) for the broadphase and for streaming.

Chunks far from the camera can be unloaded, and their sleeping entities frozen.

---

## 13. Collision (`collision/`)

### Shapes

`circle`, `aabb`, `box` (oriented), `convexPoly`, `capsule`, `segment`, `chain` (open polyline edges). Concave shapes are always stored as several convex pieces.

### Collision filtering

- Up to 32 named **layers**, from the manifest (`world`, `player`, `enemy`, `bullet`, `particle`, `trigger`, ...).
- Each body has one `layer` and a `mask` (layers it collides with). Two bodies collide if each one's mask includes the other's layer.
- **Sensors** report overlap but do not push.

### Broadphase

- **Static geometry**: a spatial hash per chunk with cells of e.g. 64 px, holding indices of static convex pieces and edges. Built once by the level compiler.
- **Dynamic bodies**: a uniform grid rebuilt every tick (cheap for hundreds of bodies). Each body is inserted by its swept AABB.
- `BroadPhase` is an interface. A plugin can provide a dynamic AABB tree or sweep-and-prune if a game needs it.

### Narrowphase

- SAT for convex–convex, with special fast paths for circle–circle, circle–poly, and AABB–AABB.
- The result is a **manifold**: normal, depth, and up to 2 contact points, plus the material of each side.
- **Contact cache** keyed by (body A, body B, feature). Warm starting for the solver and stable `enter`/`stay`/`exit` events.

### Queries

```ts
collision.raycast(origin, dir, maxDist, { mask, ignore })     // first hit: point, normal, distance, material, body
collision.raycastAll(...)
collision.shapeCast(shape, from, to, opts)                    // swept test, time of impact
collision.overlapPoint(p, opts)  collision.overlapShape(shape, opts)
collision.regionAt(p)                                         // which hollow region / water volume / zone contains p
```

Queries use the same broadphase and never allocate (results go into reusable buffers).

### Events

`collision.on('enter' | 'stay' | 'exit', layerA, layerB, handler)`. Triggers also send events on their entity (`onEnter`, `onExit`).

---

## 14. Physics (`physics/`)

Physics comes in tiers. A game only uses what it needs.

### Tier 1: kinematic character controller

The player and most enemies are **not** rigid bodies. Platformer controls must feel exact, and rigid-body physics feels floaty. The controller:

- Moves by "move and slide" against the edge list: several sub-steps of a shape cast, slide along the hit surface, repeat.
- **Slopes:** walks up to `maxSlopeAngle` (default 50°), sticks to the ground when walking downhill (`snapDistance`), and slides down steeper slopes.
- **One-way platforms:** solid from above only. Pressing down + jump drops through.
- **Feel helpers:** coyote time (can still jump a few ticks after leaving an edge), jump buffering (a jump pressed just before landing still counts), variable jump height (releasing jump early cuts upward speed), apex hang (lower gravity near the top of the jump), corner correction (nudges the head past a ledge corner).
- **Moving platforms:** a standing character inherits the platform's movement.
- **Ladders and climbing:** inside `climbable` zones gravity is off and vertical input moves the character.
- **Ropes and vines:** grab a rope point and become a swinging pendulum. Input pumps the swing. Jump releases with the current momentum.
- **Water:** buoyancy, drag, swimming controls inside water volumes.
- All values (speeds, acceleration, gravity, jump height _in pixels_, times in ticks) come from the prefab, so tuning the feel needs no code.

### Tier 2: rigid bodies

- Impulse-based solver with **sequential impulses**, warm starting, and Baumgarte or split-impulse position correction. The classic Box2D-Lite design, kept small.
- Shapes: circle, box, convex polygon, compound (several convex pieces).
- Body types: `static`, `kinematic` (moved by code, pushes others), `dynamic`.
- Friction, restitution, density from the **material**.
- **Sleeping**: bodies at rest stop simulating until touched.
- **Joints**: distance (rope with fixed length), revolute (hinge with limits and motor), weld, and prismatic (slider).
- **Continuous collision** for fast dynamic bodies (swept shape cast, clamp to time of impact).
- Rigid bodies and characters interact: characters push light bodies, stand on them, and can be pushed by kinematic bodies.

### Ropes and soft chains

Verlet point chains with distance constraints. Used for vines, cables and rope bridges. Points can collide with level edges. Bodies or characters can attach to any point.

### Materials

One shared table (`materials/*.json`), used by physics, projectiles, particles, audio and heat:

```json
{
  "id": "steel",
  "friction": 0.4,
  "restitution": 0.1,
  "density": 7.8,
  "ricochet": { "maxAngle": 35, "chance": 0.8, "energyLoss": 0.3 },
  "heat": {
    "capacity": 0.5,
    "conductivity": 0.2,
    "cooling": 0.6,
    "glowAt": 0.4,
    "glowRamp": "hot_metal"
  },
  "impact": { "particles": "sparks", "decal": "dent", "sound": "ricochet_metal" },
  "footstep": "step_metal"
}
```

The demo's materials include `soil`, `rock`, `wood`, `foliage`, `water`, `glass`, `steel`, `concrete` and `energyShield`.

---

## 15. Particles and effects (`particles/`, `fx/`)

### Particle core

- A `ParticleStore` keeps struct-of-arrays typed arrays with a fixed capacity: position, previous position, velocity, life, max life, size, rotation, colour (from a ramp), temperature, flags. Dead particles are swap-removed, so live particles stay packed.
- **Emitters** are components or free objects. Shapes: point, line, circle, box, polygon, edge (along the surface of a shape). Modes: burst, rate per second, rate per distance travelled. Values can be ranges and curves.
- **Affectors** apply in order per store: gravity, drag, wind (from the wind field), turbulence (curl noise), vortex, attractor/repulsor, **force-field volumes** from the level, buoyancy (from temperature), and size/colour/alpha over life.
- **Collision** with the level is optional per emitter. It uses a cheap test against the static spatial hash: bounce, stick, or die, and can spawn sub-emitters (rain → splash).
- Emitters and affectors are defined in JSON (`emitters/*.json`), so a designer can make new effects without code.

### Smoke and fire

Particles carry **temperature**. Hot particles rise (buoyancy), cool down over time, and take their colour from a ramp (white → yellow → orange → red → dark smoke). Fire emitters spawn hot particles. Smoke is cool, large, slow and alpha-fading. On WebGL hot particles also write to the emissive target, so fire glows through bloom.

### Fluids

- **Position-based fluids** (PBF), a stable and simple variant of SPH. Neighbours are found with a uniform grid. A few solver iterations per tick.
- Fluids collide with the level edges and push or float rigid bodies.
- Rendering: WebGL draws particles as soft blobs to an offscreen target, then thresholds it (**metaballs**) to give a liquid surface with a highlight edge. Canvas draws merged circles.
- Fluid kinds (water, acid, coolant, lava) are materials with a colour, viscosity and effects (acid damages, lava heats).
- Budget: about 1–2k fluid particles on WebGL. This is for effects such as a burst pipe or a waterfall splash, not for flooding a whole level. Large static water uses **water volumes** (a surface spring simulation plus the swimming physics of §14).

### Shockwaves

A shockwave is an expanding ring. It applies a radial impulse to particles, rigid bodies and characters in its range (falling off with distance; blocked by solid geometry if `occlude: true`). On WebGL a post pass bends the screen along the ring; on Canvas a ring sprite and a camera shake are used instead.

### Force fields

Zones (from Tiled or spawned at run time) with a type: directional (wind, fans, conveyor air), radial (repulsor, gravity well), vortex, or damping (slow-motion field). They affect particles, rigid bodies and, if flagged, characters.

### Weather and environment

Weather emitters move with the camera and fill only the visible area plus a margin, so their cost does not depend on level size.

- **Rain:** streak particles, wind slant, collision with the level spawns splashes, can fill water volumes. Can be stopped by `indoor` regions.
- **Snow:** drifting flakes with sideways wobble, optional ground accumulation decals.
- **Falling leaves:** leaf sprites with "flutter" (rotation linked to sideways movement) and tumbling. Spawned from tree canopy areas rather than the sky.
- Also: fireflies, dust motes, spores, steam vents, dripping water.
- A **weather controller** blends presets over time (`clear → drizzle → storm`), including wind strength, lightning flashes, and parallax tint.

### 2D lighting (from M11)

Optional. A light accumulation buffer at low resolution: point and cone lights, ambient colour per region, emissive sprites. Simple shadow casting from the level edges. WebGL only; on Canvas the ambient tint is used without lights.

---

## 16. Projectiles (`projectiles/`)

### Bullets

- Kept in a struct-of-arrays store, not as entities.
- Each tick a bullet **sweeps** from its old to its new position (raycast for point bullets, shape cast for larger ones). Fast bullets can never pass through thin walls.
- On a hit, the target's material decides what happens:
  - **Ricochet** if the angle between the bullet and the surface is below `ricochet.maxAngle`, the random roll is below `ricochet.chance` (uses the projectile Rng stream), and the bullet has energy left. The direction is reflected around the normal, with some random spread, and the speed is reduced by `energyLoss`.
  - Otherwise the bullet stops. It deals damage to `Health` components, applies an impulse to rigid bodies, spawns the material's impact particles and decal, and plays its sound.
- Options per weapon: speed, gravity, drag, max bounces, pierce count, damage, trail emitter.

### Beams (lasers)

- A beam is a **continuous raycast** each tick from the emitter in the aim direction.
- Reflective materials (`mirror`, `energyShield`) reflect it, up to `maxBounces`. Glass can let it pass with reduced power.
- Drawn as textured quads along each segment, with a glow on WebGL. Sparks at each contact point.
- Damage and heat are applied per tick at the end point.

### Heat and glow

- Surfaces that can heat up (by material) are divided into **heat cells** along their edges (e.g. one cell per 4 px).
- Hits, beams and fire add heat to cells. Heat spreads to neighbouring cells (`conductivity`) and is lost over time (`cooling`).
- Above `glowAt`, a cell draws an emissive overlay with a colour from the material's `glowRamp` (dark red → orange → yellow-white). On WebGL it feeds bloom; on Canvas it uses additive glow sprites.
- Hot cells can set off effects: smoke, ignition of flammable materials (foliage), or melting tags read by game scripts.
- Heat data lives in a `Float32Array` per chunk and is only updated for "active" cells (above a threshold), so cold levels cost nothing.

### Decals

Bullet holes, scorch marks and splashes are pooled quads clipped to the surface they hit, in a fixed-size ring buffer (oldest replaced first).

---

## 17. Audio (`audio/`)

- WebAudio graph with buses: `master → music, sfx, ui, ambience`, each with a volume setting.
- Sound definitions in JSON: files, random variants, pitch and volume ranges, max simultaneous instances, cooldown.
- **Positional audio**: stereo pan and volume from the sound's position relative to the camera.
- Sounds are triggered from animation frame events, collision events, material impact data and scripts.
- Music: crossfading tracks and layered stems that can be turned on and off (e.g. add drums when an alarm starts).
- Audio starts after the first user input, because browsers block audio before it.

---

## 18. Scenes and UI (`scene/`, `ui/`)

- **Scene stack.** `boot → title → play`, with `pause` and `dialog` pushed on top. A scene owns its entities, systems and scheduler tasks, which are cleaned up when it ends.
- **Transitions:** fade, iris wipe, pixel dissolve. WebGL uses shaders; Canvas uses simple fades.
- **HUD** in screen space with **bitmap fonts** (BMFont or a grid font image), icons, bars and counters bound to component values (`"bind": "player.Health.current"`).
- **Menus** are data-defined lists that work with keyboard, gamepad and mouse, including the key-rebinding screen.
- **Save data** in `localStorage` with versioned save slots (checkpoints, settings, unlocks).

---

## 19. Extension points (catalogue)

| Extension point        | How                                                                                            | Example                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Plugins                | `engine.use(plugin)` with hooks `install`, `beforeStart`, `sceneEnter`, `sceneExit`, `dispose` | A plugin that adds a minimap                  |
| Components             | `defineComponent(name, factory, serializer?)`                                                  | `Grappling`, `Inventory`                      |
| Systems                | `world.addSystem({ phase, order, before, after })`                                             | Custom AI                                     |
| Prefabs                | JSON files, `extends` inheritance                                                              | New enemy type                                |
| Materials              | JSON files                                                                                     | `ice` with low friction                       |
| Emitters and affectors | JSON files; `registerAffector(name, fn)`                                                       | Magnetic field particles                      |
| Map object types       | `registerMapObject(class, handler)`                                                            | A Tiled object that spawns a cutscene trigger |
| Renderers              | `registerRenderer(name, factory)`                                                              | WebGPU backend                                |
| Post effects           | `registerPostEffect(name, shader, uniforms)`                                                   | Night-vision filter                           |
| Input devices          | `registerInputDevice(device)`                                                                  | On-screen touch pad                           |
| Broadphase             | `BroadPhase` interface                                                                         | AABB tree                                     |
| Camera behaviours      | `registerCameraBehaviour(name, fn)`                                                            | Boss-fight framing                            |
| Brains (AI)            | `registerBrain(name, factory)`                                                                 | `patrol`, `chase`, `turret`                   |
| Scripts                | `registerScript(name, coroutineFn)`, referenced from Tiled triggers                            | Door opening sequence                         |
| Asset importers        | `registerImporter(ext, fn)`                                                                    | LDtk maps                                     |
| Debug panels           | `debug.addPanel(name, draw)`                                                                   | Fluid particle stats                          |

Named extension points live in `engine.registries` (`renderers`, `postEffects`, `cameraBehaviours`, `inputDevices`, `mapObjects`, `materials`, `emitters`, `affectors`, `brains`, `scripts`, `importers`). In the table, `registerBrain(name, factory)` is short for `engine.registries.brains.register(name, factory)`. `register` returns a function that removes the entry, and a taken name is an error unless `{ replace: true }` is passed. `engine.registerImporter(ext, fn)` exists as a method, because it also accepts a plain function.

### Plugins

```ts
export default definePlugin({
  name: 'demo.minimap',
  install(engine) {}, // synchronous: register systems, importers, ...
  async beforeStart(engine) {}, // after the prefabs have loaded; may load files
  dispose(engine) {}, // last plugin first
});
```

Plugins are installed in order with `engine.use`, before `engine.start()`. `sceneEnter` and `sceneExit` arrive with the scene stack (M7).

### Starting the engine

```ts
const engine = await createEngine(manifest, {
  query: location.search,
  plugins: import.meta.glob('./scripts/*.ts'), // code for the names in the manifest's "plugins"
  files: import.meta.glob('./prefabs/*.json', { query: '?url', import: 'default', eager: true }),
});
await engine.start(); // loads prefabs, runs beforeStart hooks
```

`files` maps manifest paths to the URLs a bundler gave them; other paths are fetched from the `assets` folder.

### Asset loader

`engine.assets.load(path)` fetches a file, runs the importer for its extension (the longest match, so `anim.json` wins over `json`) and caches the result; `get(path)` reads the cache. `loadAll` waits for every file and reports all failures together. `loadOptional` warns once and gives `undefined`, for missing art. `unload` frees the value or cancels the load. An importer can load other files relative to its own through the same cache, and cycles are an error. `assets.events` has `progress`, `loaded`, `failed` and `idle`.

### The game manifest

The **manifest** (`manifest.json`) is the main way to reconfigure the engine into a different game:

```json
{
  "title": "Verdant Protocol",
  "resolution": [384, 216],
  "pixelScale": "integer",
  "renderer": "auto",
  "tickRate": 60,
  "palette": "palettes/verdant.png",
  "layers": ["bgParallax", "bgTiles", "actors", "projectiles", "particles", "fgTiles", "hud"],
  "collisionLayers": ["world", "player", "enemy", "bullet", "pickup", "trigger"],
  "input": "input.json",
  "materials": ["materials/jungle.json"],
  "prefabs": ["prefabs/actors.json", "prefabs/props.json"],
  "emitters": ["emitters/weather.json"],
  "levels": ["levels/01_jungle_floor.tmj", "levels/02_canopy.tmj"],
  "scenes": { "entry": "title" },
  "plugins": ["junxel/plugins/weather", "./scripts/demo-plugin.ts"]
}
```

Prefabs, materials and emitters are lists of files, because a browser cannot list a folder. `assets` (default `assets/`) is the folder paths are relative to, `seed` seeds `engine.rng`, and `settings` holds the game's and its plugins' own values.

The manifest is checked when the engine is created: one error lists everything that is wrong, and unknown keys give a warning. Query overrides reach only `renderer`, `pixelScale`, `tickRate`, `seed`, `debug`, `scenes` and `settings`, so a link cannot redirect where files are loaded from. A JSON Schema (`manifest.schema.json`) for editor autocompletion follows in M13.

---

## 20. Debug tooling (`debug/`)

Turned on with `?debug=1` or the backtick key. Removed from production builds unless configured.

- Overlay: fps, frame time, ticks per frame, time per pipeline phase, entity/particle/draw-call counts.
- Collision view: shapes, edges with normals, contacts, broadphase cells, raycasts, hollow regions.
- Physics: velocities, sleeping bodies, joints.
- Time: pause, step one tick, time scale slider.
- Entity inspector: click an entity to see and edit its components live.
- Input view: current snapshot and active bindings.
- Snapshot and restore of world state for quick retries.

---

## 21. Performance budgets

| Item                            | Target (WebGL)    | Target (Canvas) |
| ------------------------------- | ----------------- | --------------- |
| Frame time on an integrated GPU | ≤ 8 ms at 384×216 | ≤ 12 ms         |
| Draw calls for a typical level  | < 30              | n/a             |
| Particles                       | 10,000            | 2,000           |
| Fluid particles                 | 1,500             | 400             |
| Dynamic rigid bodies            | 300               | 300             |
| Bullets in flight               | 1,000             | 500             |
| Allocations in hot loops        | 0 per frame       | 0 per frame     |

Perf tests (§22) measure these in headless Chromium and fail if a target is missed by more than an agreed margin.

---

## 22. Testing strategy

1. **Unit tests (Vitest, Node).** For every module: math, polygon operations, the scheduler's order and cancellation, input action mapping, the level compiler (unions and holes), SAT, solver stability (a stack of boxes comes to rest), ricochet decisions.
2. **Simulation tests (Vitest, Node).** Run demo levels headless: `ManualClock`, Null renderer, fixed seed, and a recorded input file. They assert on game results:
   - "with `01_jungle_floor_run.jxinput`, the player reaches checkpoint 2 before tick 1800 and does not die";
   - "a crate dropped on the slope comes to rest within 300 ticks";
   - "a bullet fired at 20° onto steel ricochets; at 70° it stops";
   - "the same seed and inputs give the same world hash after 3600 ticks" (determinism).
     Input recordings are made by playing the demo with the recorder on, and are committed next to the tests.
3. **End-to-end tests (Playwright, Chromium).** Start the built demo with `?renderer=webgl` and `?renderer=canvas`. Check that there are no console errors, that a scripted input sequence works, and compare screenshots of fixed frames (with a seed and a paused clock) against stored images, with a small tolerance.
4. **Perf tests (Playwright).** Stress scenes (many particles, bodies, bullets) measure frame times against §21.
5. **CI (GitHub Actions).** Lint, type check, unit and sim tests on every push; e2e and perf tests on pull requests and on `main`.

---

## 23. The demo: Verdant Protocol

An original game used to drive and test the engine. It is inspired by the genre (jungle runs, swinging vines, pits and hazards), not by any existing game's characters, levels or art.

**Premise.** A scout crosses an overgrown jungle that has swallowed an old research site, and finds a hidden lab still running underneath.

| Slice | Level          | Shows                                                                                            |
| ----- | -------------- | ------------------------------------------------------------------------------------------------ |
| 1     | Jungle Floor   | Polygon terrain, slopes, pits, multi-layer parallax, running and jumping, falling leaves         |
| 2     | Canopy & Ruins | Vines and ropes, ladders, moving platforms, water, hazards, checkpoints, simple enemies, rain    |
| 3     | Lab Perimeter  | Rigid-body crates and debris, turrets, bullets that ricochet off steel, lasers, heat glow, smoke |
| 4     | Secret Lab     | Fluids (coolant leaks), force fields, shockwaves, lighting, the escape sequence                  |

The art is provided by the project owner, following [ASSETS.md](ASSETS.md). Until it exists, the demo uses engine placeholders.
