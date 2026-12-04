import { describe, expect, it } from 'vitest';
import { DEFAULT_RESOLUTION, VERSION } from 'junxel';

describe('junxel public API', () => {
  it('exports a semver version', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('defaults to a 384x216 render target', () => {
    expect(DEFAULT_RESOLUTION).toEqual({ width: 384, height: 216 });
  });
});
