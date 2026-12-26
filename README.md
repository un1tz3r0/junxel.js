# junxel.js

A light, fast and easy-to-extend engine and project template for **side-scrolling pixel-art platformers** in the browser.

> **Status: pre-alpha.** Milestones M0 (toolchain) and M1 (core and data model) are done: math, polygon booleans, the ECS, prefabs, the asset loader and the plugin host exist. The demo page loads its manifest and draws placeholder entities; the main loop (M2) is next. See the [roadmap](docs/ROADMAP.md).

## What it will be

- **Single-page web app.** TypeScript, Vite, and three.js as the only runtime dependency.
- **Two renderers, one API.** A WebGL renderer (three.js, orthographic camera, batched textured quads, post effects) and a Canvas 2D software fallback. A null renderer runs headless tests.
- **Pixel-perfect output.** The game draws to a low-resolution target, which is then scaled up by a whole number.
- **Polygon worlds.** Tile maps whose tiles have irregular polygon shapes. They compile into solid geometry with hollow regions, for collision and hit testing.
- **Platformer feel built in.** A kinematic character controller with slopes, coyote time, jump buffering, ladders, vines and moving platforms.
- **Physics.** Simple 2D rigid bodies, joints, and Verlet ropes.
- **Particles and effects.** Fluids, fire, smoke, shockwaves, force fields, and weather (rain, snow, falling leaves).
- **Projectiles.** Bullets and beams that ricochet according to the surface material, and surfaces that glow when they heat up.
- **Input.** Keyboard, mouse and gamepad, mapped to rebindable actions, with recording and replay.
- **A scheduler** for deferred, delayed, recurring and coroutine tasks, tied to simulation time.
- **Data-driven.** A JSON game manifest, prefabs, a materials table and a plugin API. The aim is that you can re-skin and reconfigure it into a different platformer with very little code.

The engine is developed together with an original demo game, **Verdant Protocol**: a run from an overgrown futuristic jungle into a hidden research lab, with multi-layer parallax backgrounds and irregular polygon terrain. The automated tests run the demo's levels.

## Documents

- [docs/SPEC.md](docs/SPEC.md): how the engine is laid out inside, and its extension points.
- [docs/ROADMAP.md](docs/ROADMAP.md): the milestones from the first code to v1.0.
- [docs/ASSETS.md](docs/ASSETS.md): the art contract (formats, sizes, naming) for sprites, tiles and parallax layers.

## Quick start

Needs Node.js 22 or newer. Run `npx playwright install chromium` once before the browser tests.

The repo includes [geo](https://github.com/un1tz3r0/geo) as a git submodule in `vendor/geo`. It is reference code and a test oracle only, never part of the build, but the tests need it. Clone with submodules, and let git keep them in step on pull and checkout:

```sh
git clone --recurse-submodules https://github.com/un1tz3r0/junxel.js.git
cd junxel.js
git config submodule.recurse true    # once per clone
```

If you already cloned without submodules, run `git submodule update --init`.

```sh
npm install
npm run dev        # demo on the Vite dev server
npm test           # unit + headless simulation tests (Vitest)
npm run test:e2e   # browser tests (Playwright)
npm run build      # static production build in dist/
```

## Versioning

The version lives only in `package.json`; the engine reads it from there (`VERSION` in `junxel`).

- **Minor = milestone.** Work on milestone M_n ships as `0.n.x`. M13 completes as `1.0.0` ([ROADMAP](docs/ROADMAP.md)).
- **Patch = rebuild.** Every PR that changes what a rebuild or reinstall would produce (`src/`, `public/`, `index.html`, `vite.config.ts`, `package-lock.json`) bumps the patch: `npm version patch --no-git-tag-version`. The first PR of a new milestone uses `minor` instead.
- CI fails a PR that touches those files without a bump. Run `npm run check:version` to check locally. A PR that changes them without changing behavior (a pure refactor, comments) can carry the `no-version-bump` label.

## License

[MIT](LICENSE)
