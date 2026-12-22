import { expect, test, type Page } from '@playwright/test';
import { center, expectSettled, items, open, zone, type Point } from './helpers';

test.use({ hasTouch: true });

/** Drag a finger across the screen, the way the browser itself reports it */
async function swipe(page: Page, from: Point, to: Point): Promise<void> {
	const client = await page.context().newCDPSession(page);
	const touch = (type: string, points: Point[]) =>
		client.send('Input.dispatchTouchEvent', {
			type: type as 'touchStart',
			touchPoints: points.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }))
		});

	await touch('touchStart', [from]);
	for (let step = 1; step <= 12; ++step) {
		await touch('touchMove', [
			{
				x: from.x + ((to.x - from.x) * step) / 12,
				y: from.y + ((to.y - from.y) * step) / 12
			}
		]);
	}
	await touch('touchEnd', []);
}

test('items can be dragged by touch', async ({ page }) => {
	await open(page, 'simple');
	const list = items(zone(page, 'example'));

	const from = await center(list.nth(0));
	await swipe(page, from, { x: from.x, y: from.y + 100 });

	await expect(list).toHaveText(['2', '3', '1', '4', '5']);
	await expectSettled(page);
});

test('with handles, touching the rest of an item is left to the browser', async ({ page }) => {
	await open(page, '');
	const elmo = items(zone(page, 'tierC')).nth(0);

	// only the handle keeps the browser from scrolling or zooming when it is touched
	expect(await elmo.evaluate((element) => getComputedStyle(element).touchAction)).toBe('auto');
	expect(
		await elmo
			.locator('[data-dnd-handle]')
			.evaluate((element) => getComputedStyle(element).touchAction)
	).toBe('none');

	const from = await center(elmo.locator('[data-dnd-handle]'));
	const to = await center(items(zone(page, 'tierB')).nth(0));
	await swipe(page, from, to);

	await expect(items(zone(page, 'tierB'))).toHaveCount(2);
	await expectSettled(page);
});
