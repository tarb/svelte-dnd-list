import { expect, test } from '@playwright/test';
import { center, expectSettled, items, open, pickUp, zone } from './helpers';

test.beforeEach(async ({ page }) => {
	await open(page, 'axis');
});

test('an item locked to the y axis only moves up and down', async ({ page }) => {
	const rows = items(zone(page, 'rows'));
	const before = (await rows.nth(0).boundingBox())!;

	// the mouse wanders far off to the right, the item stays in its lane
	await pickUp(page, rows.nth(0), 500, 100);
	const during = (await rows.nth(0).boundingBox())!;
	expect(during.x).toBeCloseTo(before.x, 0);
	expect(during.y).toBeCloseTo(before.y + 100, 0);

	await page.mouse.up();
	await expect(rows).toHaveText(['Two', 'Three', 'One', 'Four', 'Five']);
	await expectSettled(page);
});

test('an item locked to the x axis only moves left and right', async ({ page }) => {
	const columns = items(zone(page, 'columns'));
	const before = (await columns.nth(4).boundingBox())!;

	await pickUp(page, columns.nth(4), -160, -300);
	const during = (await columns.nth(4).boundingBox())!;
	expect(during.y).toBeCloseTo(before.y, 0);
	expect(during.x).toBeCloseTo(before.x - 160, 0);

	await page.mouse.up();
	await expect(columns).toHaveText(['A', 'B', 'E', 'C', 'D']);
	await expectSettled(page);
});

test('an item stays in its lane when the page is scrolled', async ({ page }) => {
	// make the page long enough to scroll
	await page.evaluate(() => {
		const tall = document.createElement('div');
		tall.style.height = '2000px';
		document.body.append(tall);
	});
	const list = zone(page, 'columns');
	const columns = items(list);

	await pickUp(page, columns.nth(0), 160, 0);
	await page.mouse.wheel(0, 120);
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(120);
	await page.waitForTimeout(100);

	// the list went up with the page, and the item with the list
	const lane = (await columns.nth(1).boundingBox())!;
	const during = (await columns.nth(0).boundingBox())!;
	expect(during.y).toBeCloseTo(lane.y, 0);
	await expect(list).toHaveAttribute('data-dnd-over', '');

	// that the list moved is not the pointer heading anywhere: the page stays where it is
	const at = await center(columns.nth(0));
	await page.mouse.move(at.x + 10, at.y + 120, { steps: 3 });
	await page.waitForTimeout(400);
	expect(await page.evaluate(() => window.scrollY)).toBe(120);

	await page.mouse.up();
	await expect(columns).toHaveText(['B', 'C', 'A', 'D', 'E']);
	await expectSettled(page);
});
