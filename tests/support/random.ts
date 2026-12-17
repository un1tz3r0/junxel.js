/**
 * Seeded random numbers for tests, so failures reproduce. Tests keep this tiny generator
 * rather than the engine's `Rng`, so a change to `Rng` cannot change other modules' tests.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A random star-shaped polygon around (cx, cy), n ≥ 4: jittered, increasing angles with gaps
 * under π, radii in [rMin, rMax]. The centre then sees every edge, so the polygon is simple,
 * which makes it good triangulation and decomposition input. Positive orientation.
 */
export function randomStarPolygon(
  rnd: () => number,
  n: number,
  cx = 0,
  cy = 0,
  rMin = 10,
  rMax = 100,
): number[] {
  const step = (2 * Math.PI) / n;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i + (rnd() - 0.5) * 0.9) * step;
    const r = rMin + rnd() * (rMax - rMin);
    out.push(cx + r * Math.cos(t), cy + r * Math.sin(t));
  }
  return out;
}
