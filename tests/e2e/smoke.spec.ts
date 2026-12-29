import { expect, test } from '@playwright/test';

test('demo boots without console errors and draws its prefabs', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  const canvas = page.locator('canvas#game');
  await expect(canvas).toHaveAttribute('data-ready', 'true');
  await expect(canvas).toHaveJSProperty('width', 384);
  await expect(canvas).toHaveJSProperty('height', 216);

  const pixels = await canvas.evaluate((el: HTMLCanvasElement) => {
    const ctx = el.getContext('2d')!;
    const at = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    return { background: at(10, 10), player: at(64, 172), ground: at(10, 200) };
  });
  expect(pixels).toEqual({
    background: [0x1f, 0x4d, 0x3a, 255],
    player: [0xf2, 0xc1, 0x4e, 255],
    ground: [0x3b, 0x2f, 0x2a, 255],
  });
  expect(errors).toEqual([]);
});
