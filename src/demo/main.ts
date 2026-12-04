import { DEFAULT_RESOLUTION, VERSION } from 'junxel';

/** M0 placeholder: open the game canvas and fill it with one colour. */
const BACKGROUND = '#1f4d3a';

const canvas = document.querySelector<HTMLCanvasElement>('#game');
if (!canvas) throw new Error('Missing <canvas id="game">');

const { width, height } = DEFAULT_RESOLUTION;
canvas.width = width;
canvas.height = height;

const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('Canvas 2D is not available');

ctx.fillStyle = BACKGROUND;
ctx.fillRect(0, 0, width, height);

/** Scale the canvas up by the largest whole number that fits the window. */
function fitToWindow(): void {
  const scale = Math.max(1, Math.floor(Math.min(innerWidth / width, innerHeight / height)));
  canvas!.style.width = `${width * scale}px`;
  canvas!.style.height = `${height * scale}px`;
}
fitToWindow();
addEventListener('resize', fitToWindow);

document.title = `Verdant Protocol — junxel.js ${VERSION}`;
canvas.dataset.ready = 'true';
