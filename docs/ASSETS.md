# junxel.js — Asset Guide

This is the contract between the art and the engine. If art follows these rules, the engine loads it with no code changes. Section numbers (§) refer to [SPEC.md](SPEC.md).

Values marked _default_ can be changed in the game manifest.

---

## 1. Resolution and scale

| Setting                          | Default                                                                |
| -------------------------------- | ---------------------------------------------------------------------- |
| Game resolution (low-res target) | **384 × 216** pixels (16:9). Scales ×5 to 1920×1080, ×10 to 3840×2160. |
| Tile size                        | **16 × 16** pixels                                                     |
| Hero size                        | about 16 × 24 pixels (fits through a 2-tile-high gap)                  |
| World units                      | 1 unit = 1 game pixel                                                  |

Draw everything at 1× size. The engine scales it up. Do not export art at 2× or larger.

## 2. File formats

| Kind                   | Format                                                                  | Tool                                             |
| ---------------------- | ----------------------------------------------------------------------- | ------------------------------------------------ |
| Sprites and animations | PNG sheet + JSON, **Aseprite "Array" export**                           | Aseprite (or anything that writes the same JSON) |
| Tilesets               | PNG + `.tsj` (Tiled JSON tileset)                                       | Tiled                                            |
| Levels                 | `.tmj` (Tiled JSON map)                                                 | Tiled 1.10 or newer                              |
| Parallax layers        | PNG                                                                     | any                                              |
| Glow (emissive) masks  | PNG, same size as the image it belongs to, name ends in `_emissive.png` | any                                              |
| Palettes               | PNG strip, 1 pixel per colour                                           | any                                              |
| Fonts                  | BMFont (`.fnt` + PNG) or a grid font image + JSON                       | any                                              |
| Sound                  | `.ogg` (with `.m4a` copy for Safari)                                    | any                                              |

PNG files must be 8-bit RGBA or indexed with transparency. No colour profile needed. Transparent pixels must be fully transparent (alpha 0); avoid half-transparent edges on sprites.

## 3. Sprites and animation (Aseprite)

- One `.aseprite` file per character or object. Export with **File → Export Sprite Sheet**, layout "Packed", JSON data "Array", with **Tags** and **Slices** turned on, trim off.
- **Tags become animation clips.** Name them `idle`, `run`, `jump`, `fall`, `hurt`, `die`, `climb`, `swing`, `swim`, `shoot`. The animation state machine refers to these names.
- Frame durations from Aseprite are used as they are (rounded to whole ticks at 60 Hz, so use multiples of ~16.7 ms, for example 50, 67, 83, 100 ms).
- **Frame events:** put the event name in a frame's **user data** (for example `footstep`, `muzzle`). Several events are separated by commas.
- **Attachment points:** make a slice named `hand`, `muzzle`, `head` or `feet`. Its pivot (or centre) is the point. Slices may have per-frame keys.
- **Origin:** a slice named `origin` sets the sprite's anchor. Without it, the anchor is bottom-centre.
- Face **right**. The engine flips the sprite for left.
- The collision box is set in the prefab, not in the art. Keep the drawn body about the same size in every frame.

## 4. Tilesets (Tiled)

- One PNG per tileset, a grid of 16×16 tiles, no spacing and no margin. Up to 1024×1024 pixels per sheet.
- **Collision shapes:** open the tileset in Tiled, pick a tile, and draw its shape in the **Tile Collision Editor**. Use **polygons** for irregular shapes (slopes, rocks, roots, broken edges). The shape may be concave and may go outside the tile slightly (up to half a tile) for overhangs.
- Tile properties (in Tiled, custom properties on the tile or on the shape):

| Property    | Type   | Meaning                                                                                 |
| ----------- | ------ | --------------------------------------------------------------------------------------- |
| `solid`     | bool   | Whole tile is solid when there is no shape                                              |
| `material`  | string | Material id (§14): `soil`, `rock`, `wood`, `foliage`, `glass`, `steel`, `concrete`, ... |
| `oneWay`    | bool   | Solid only from above                                                                   |
| `climbable` | bool   | Ladder or vine wall                                                                     |
| `hazard`    | string | Damage type, for example `spikes`, `acid`                                               |
| `emissive`  | bool   | Use the tileset's `_emissive.png` for this tile                                         |

- **Tile animations** made in Tiled's animation editor are played by the engine.
- Make tiles that meet seamlessly at edges. The level compiler joins collision shapes, so seams in the art do not matter for physics.

## 5. Levels (Tiled)

- Orientation **orthogonal**, tile size 16×16, map format JSON, "infinite" turned off. Large levels are fine; the engine streams them in 32×32-tile chunks.
- **Layer names and properties:**

| Layer      | Kind         | Properties                                                                                                  |
| ---------- | ------------ | ----------------------------------------------------------------------------------------------------------- |
| `bg_*`     | tile layer   | `render: bgTiles`, no collision                                                                             |
| `solid`    | tile layer   | `collide: true`, `render: bgTiles` or `fgTiles`                                                             |
| `fg_*`     | tile layer   | `render: fgTiles` (drawn in front of the player)                                                            |
| `terrain`  | object layer | Free polygons with `material`. They are collision and are drawn filled with `fill` (an image name)          |
| `entities` | object layer | Spawns. Object **class** = prefab id (for example `enemy.drone`). Custom properties become prefab overrides |
| `zones`    | object layer | Triggers, water, wind/force fields, camera zones, indoor regions, rope anchors, paths                       |
| `parallax` | image layers | `scroll` (e.g. `0.2,0.1`), `repeat` (`x`, `y`, `xy`), `autoScroll`, `fog`                                   |

- One object with class `spawn.player` marks the start. Objects with class `checkpoint` are checkpoints.

## 6. Parallax backgrounds

- **Height:** the game height (216 px) or taller if the camera moves vertically. Make it 216 + the vertical camera travel × the layer's scroll factor.
- **Width:** for repeating layers, any width that tiles seamlessly left-to-right (384 or 512 px work well). For non-repeating layers, level width × scroll factor + 384.
- Recommended stack for the jungle (back to front, scroll factor in brackets):
  1. sky gradient (0)
  2. far mountains or ruined towers (0.1)
  3. distant canopy silhouette (0.25)
  4. mid jungle with trunks and vines (0.45)
  5. near foliage behind the play area (0.7)
  6. _play area_ (1.0)
  7. foreground leaves and branches in front of the player (1.3), sparse, so they do not hide the action
- Far layers should use fewer and lighter, bluer colours. The engine's `fog` can add to this, but art that already has depth looks best.
- The lab uses the same structure: pipes and machines in the back, glass walls with depth behind them.

## 7. Colour and palette

- Pick one palette for the whole game, 32–64 colours. Save it as `palettes/<name>.png` (a strip of pixels).
- The palette file is used for palette-swap effects and colour grading. Art does not have to be indexed, but staying inside the palette keeps the look consistent.
- Fire and glow colour ramps (for heat, sparks, smoke) are also palette strips: `ramps/<name>.png`, left = cold, right = hot.

## 8. Glow (emissive) masks

For lab lights, screens, glowing plants, hot metal: make a second PNG with the same size, `<name>_emissive.png`. Black = no glow, colour = glow colour and strength. On WebGL it feeds bloom and lighting. On Canvas it is drawn additively.

## 9. Folder layout

```
public/assets/
├─ sprites/      hero.png hero.json  drone.png drone.json  ...
├─ tilesets/     jungle.png jungle.tsj  jungle_emissive.png  lab.png lab.tsj
├─ levels/       01_jungle_floor.tmj  02_canopy.tmj  03_lab_perimeter.tmj  04_secret_lab.tmj
├─ parallax/     jungle/sky.png jungle/far.png ...  lab/...
├─ fx/           particles.png particles.json  decals.png decals.json
├─ palettes/     verdant.png
├─ ramps/        fire.png  hot_metal.png  coolant.png
├─ fonts/        hud.fnt hud.png
└─ audio/        sfx/  music/  ambience/
```

**Names:** lower case, words joined with `_`, no spaces. Clip names, tile property values and prefab ids are also lower case.

## 10. When art is missing

The engine never fails because an image is missing. It logs a warning once and draws a **placeholder**:

- Sprites: a box the size of the collision shape in a colour picked from the prefab id, with the current clip name written on it in debug mode.
- Tiles: the collision polygon filled with the material's debug colour and outlined.
- Parallax layers: a flat band in a colour that gets lighter with distance.

So the levels and code can be built and tested before the art exists, and art can be added at any time by putting files with the right names in the right folders.
