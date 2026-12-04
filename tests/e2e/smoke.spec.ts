import { expect, test } from '@playwright/test';

test('demo boots without console errors and draws the canvas', async ({ page }) => {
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

  const pixel = await canvas.evaluate((el: HTMLCanvasElement) =>
    Array.from(el.getContext('2d')!.getImageData(10, 10, 1, 1).data),
  );
  expect(pixel).toEqual([0x1f, 0x4d, 0x3a, 255]);
  expect(errors).toEqual([]);
});
