import { VERSION, createEngine, defineComponent } from 'junxel';
import manifest from './manifest.json';

/** Bottom-centre of the entity, in game pixels. */
const Position = defineComponent('Position', () => ({ x: 0, y: 0 }));
/** A flat box, until the renderer and art exist (M4). */
const Placeholder = defineComponent('Placeholder', () => ({
  w: 16,
  h: 16,
  fill: '#ffffff',
  outline: '#000000',
}));

const canvas = document.querySelector<HTMLCanvasElement>('#game');
if (!canvas) throw new Error('Missing <canvas id="game">');
const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('Canvas 2D is not available');

const engine = await createEngine(manifest, {
  query: location.search,
  files: import.meta.glob<string>('./prefabs/*.json', {
    query: '?url',
    import: 'default',
    eager: true,
  }),
});
await engine.start();

const { world, config } = engine;
const [width, height] = config.resolution;
canvas.width = width;
canvas.height = height;

/** Scale the canvas up by the largest whole number that fits the window. */
function fitToWindow(): void {
  const scale = Math.max(1, Math.floor(Math.min(innerWidth / width, innerHeight / height)));
  canvas!.style.width = `${width * scale}px`;
  canvas!.style.height = `${height * scale}px`;
}
fitToWindow();
addEventListener('resize', fitToWindow);

const ground = height - 32;
for (const [prefab, x, y] of [
  ['terrain.ground', width / 2, height],
  ['player', 64, ground],
  ['prop.crate', 200, ground],
  ['prop.crate', 217, ground],
  ['prop.crate', 208, ground - 16],
  ['enemy.drone', 300, 110],
] as const) {
  world.spawn(prefab, { Position: { x, y } });
}

ctx.fillStyle = String(config.settings['background']);
ctx.fillRect(0, 0, width, height);
world.query(Position, Placeholder).forEach((_e, { x, y }, { w, h, fill, outline }) => {
  const left = Math.round(x - w / 2);
  const top = Math.round(y - h);
  ctx.fillStyle = outline;
  ctx.fillRect(left, top, w, h);
  ctx.fillStyle = fill;
  ctx.fillRect(left + 1, top + 1, w - 2, h - 2);
});

document.title = `${config.title} — junxel.js ${VERSION}`;
canvas.dataset.ready = 'true';
