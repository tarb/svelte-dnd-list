import { expect, test } from '@playwright/test';
import { expectSettled, items, open, zone } from './helpers';

test.beforeEach(async ({ page }) => {
	await open(page, 'scroll');
});

test('a list scrolls when an item is held near its edge', async ({ page }) => {
	const list = zone(page, 'x');
	const box = (await list.boundingBox())!;
	const first = (await items(list).nth(0).boundingBox())!;

	await page.mouse.move(first.x + 25, first.y + 25);
	await page.mouse.down();
	await page.mouse.move(first.x + 40, first.y + 25, { steps: 3 });
	// hold the item still near the right hand edge of the list
	await page.mouse.move(Math.min(box.x + box.width, 1270) - 30, first.y + 25, { steps: 10 });

	await expect.poll(() => list.evaluate((element) => element.scrollLeft)).toBeGreaterThan(600);
	const scrolled = await list.evaluate((element) => element.scrollLeft);

	await page.mouse.up();
	await expectSettled(page);

	// the item was dropped where the list had scrolled to, a long way from where it started
	const index = await items(list).evaluateAll((elements) =>
		elements.findIndex((element) => element.textContent?.trim() === '1')
	);
	expect(index).toBeGreaterThan(scrolled / 50);
	await expect(items(list).nth(0)).toHaveText('2');
});

test('the page scrolls when an item is held near the edge of the window', async ({ page }) => {
	const list = zone(page, 'x');
	const first = (await items(list).nth(0).boundingBox())!;

	// out of the list and down to the bottom of the window, where there is nothing but page
	await page.mouse.move(first.x + 25, first.y + 25);
	await page.mouse.down();
	await page.mouse.move(first.x + 40, first.y + 25, { steps: 3 });
	await page.mouse.move(first.x + 400, 700, { steps: 10 });

	await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);

	await page.mouse.up();
	await expectSettled(page);
	await expect(items(list).nth(0)).toHaveText('1');
});

test('an item can be dropped in a list that is scrolled', async ({ page }) => {
	const list = zone(page, 'center');
	await list.evaluate((element) => (element.scrollLeft = 5000));

	// 5000px in, in the middle of what is on show, where the list has no reason to scroll
	const visible = items(list).nth(109);
	await expect(visible).toHaveText('110');
	const box = (await visible.boundingBox())!;

	await page.mouse.move(box.x + 25, box.y + 25);
	await page.mouse.down();
	await page.mouse.move(box.x + 40, box.y + 25, { steps: 3 });
	await page.mouse.move(box.x + 25 + 100, box.y + 25, { steps: 10 });
	await page.mouse.up();

	await expect(items(list).nth(111)).toHaveText('110');
	await expect(items(list).nth(109)).toHaveText('111');
	await expectSettled(page);
	expect(await list.evaluate((element) => element.scrollLeft)).toBe(5000);
});

test('scrolling a list with the wheel moves the items under the one that is held', async ({
	page
}) => {
	const list = zone(page, 'x');
	const box = (await list.boundingBox())!;
	const first = (await items(list).nth(0).boundingBox())!;

	// held in the middle of the list and of the window, where neither scrolls by itself
	await page.mouse.move(first.x + 25, first.y + 25);
	await page.mouse.down();
	await page.mouse.move(first.x + 40, first.y + 25, { steps: 3 });
	await page.mouse.move(600, first.y + 25, { steps: 10 });
	await page.waitForTimeout(300);
	expect(await list.evaluate((element) => element.scrollLeft)).toBe(0);

	await page.mouse.wheel(500, 0);
	await expect.poll(() => list.evaluate((element) => element.scrollLeft)).toBe(500);

	// the list makes room where the item is held now, without the pointer having moved
	await expect
		.poll(async () => {
			const held = (await page.locator('[data-dnd-dragging]').boundingBox())!;
			const others = await items(list).evaluateAll((elements) =>
				elements
					.filter((element) => !element.hasAttribute('data-dnd-dragging'))
					.map((element) => element.getBoundingClientRect())
					.map(({ left, right }) => [left, right])
			);
			// how much of the held item the item that is most in its way covers
			return Math.max(
				...others.map(
					([left, right]) => Math.min(right, held.x + held.width) - Math.max(left, held.x)
				)
			);
		})
		.toBeLessThan(26);

	await page.mouse.up();
	await expectSettled(page);

	// where the item is held, plus how far the list moved underneath it, in items of 50px
	const index = Math.round((600 - 25 - box.x + 500) / 50);
	expect(index).toBeGreaterThan(18);
	await expect(items(list).nth(index)).toHaveText('1');
	await expect(items(list).nth(0)).toHaveText('2');
});

test('a list only scrolls the way an item is being dragged', async ({ page }) => {
	const list = zone(page, 'x');
	await list.evaluate((element) => (element.scrollLeft = 2000));
	const scrollLeft = () => list.evaluate((element) => element.scrollLeft);

	// picked up close to the left edge, and dragged away from it
	const item = items(list).nth(41);
	await expect(item).toHaveText('42');
	const box = (await item.boundingBox())!;
	await page.mouse.move(box.x + 25, box.y + 25);
	await page.mouse.down();
	await page.mouse.move(box.x + 40, box.y + 25, { steps: 3 });
	await page.mouse.move(box.x + 125, box.y + 25, { steps: 8 });
	await page.waitForTimeout(400);
	expect(await scrollLeft()).toBe(2000);

	// turning back towards the edge is what sets the list off
	await page.mouse.move(box.x + 105, box.y + 25, { steps: 4 });
	await expect.poll(scrollLeft).toBeLessThan(1900);

	// and turning away from it again is what stops it
	await page.mouse.move(box.x + 115, box.y + 25, { steps: 2 });
	await page.waitForTimeout(100);
	const stopped = await scrollLeft();
	await page.waitForTimeout(300);
	expect(await scrollLeft()).toBe(stopped);

	await page.mouse.up();
	await expectSettled(page);
});

test('a list that is scrolled to its end shows how it closes up when its last item leaves', async ({
	page
}) => {
	const list = zone(page, 'y');
	await list.evaluate((element) => (element.scrollTop = element.scrollHeight));
	const last = items(list).nth(399);
	// the list is taller than the window, its end has to be brought into view first
	await last.scrollIntoViewIfNeeded();
	const before = (await items(list).nth(398).boundingBox())!;

	// out of the list, to where it belongs to no list at all
	const box = (await last.boundingBox())!;
	await page.mouse.move(box.x + 25, box.y + 25);
	await page.mouse.down();
	await page.mouse.move(box.x + 40, box.y + 20, { steps: 3 });
	// picking the item up leaves the list as it is
	await page.waitForTimeout(250);
	expect(await list.evaluate((element) => element.scrollHeight - element.scrollTop)).toBe(1000);
	expect((await items(list).nth(398).boundingBox())?.y).toBeCloseTo(before.y, 0);

	await page.mouse.move(box.x + 300, box.y - 100, { steps: 10 });

	// without its last item the list is 50px shorter, and has to scroll back by as much
	await expect
		.poll(async () => (await items(list).nth(398).boundingBox())?.y)
		.toBeCloseTo(before.y + 50, 0);

	await page.mouse.up();
	await expectSettled(page);
	await expect(items(list).nth(399)).toHaveText('400');
	expect((await items(list).nth(398).boundingBox())?.y).toBeCloseTo(before.y, 0);
});

test('a list that carries on below the window scrolls at the edge of the window', async ({
	page
}) => {
	const list = zone(page, 'y');
	const box = (await list.boundingBox())!;
	const height = page.viewportSize()!.height;
	// the list is taller than the window: its own bottom edge is out of reach
	expect(box.y + box.height).toBeGreaterThan(height + 100);

	const first = (await items(list).nth(0).boundingBox())!;
	await page.mouse.move(first.x + 25, first.y + 25);
	await page.mouse.down();
	await page.mouse.move(first.x + 25, first.y + 40, { steps: 3 });
	await page.mouse.move(first.x + 25, height - 5, { steps: 10 });

	await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(600);

	await page.mouse.up();
	await expectSettled(page);
	await expect(items(list).nth(0)).toHaveText('2');
});

test('the page scrolls when `body` is what says how the window overflows', async ({ page }) => {
	// a common reset, which leaves `body` looking like something that scrolls by itself
	await page.addStyleTag({
		content: 'html, body { height: 100%; } body { overflow-x: hidden; }'
	});
	const list = zone(page, 'x');
	const first = (await items(list).nth(0).boundingBox())!;

	await page.mouse.move(first.x + 25, first.y + 25);
	await page.mouse.down();
	await page.mouse.move(first.x + 40, first.y + 25, { steps: 3 });
	await page.mouse.move(first.x + 400, 700, { steps: 10 });

	await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);

	await page.mouse.up();
	await expectSettled(page);
});

test('the page does not scroll where it is told to hide what does not fit', async ({ page }) => {
	// something that sticks out of the page to the right, which the page keeps out of sight
	await page.addStyleTag({ content: 'body { overflow-x: hidden; }' });
	await page.evaluate(() => {
		const wide = document.createElement('div');
		wide.style.cssText = 'width: 3000px; height: 1px;';
		document.body.append(wide);
	});
	const list = zone(page, 'y');
	const first = (await items(list).nth(0).boundingBox())!;
	const width = page.viewportSize()!.width;

	// out of the list, and held at the right hand edge of the window
	await page.mouse.move(first.x + 25, first.y + 25);
	await page.mouse.down();
	await page.mouse.move(first.x + 40, first.y + 25, { steps: 3 });
	await page.mouse.move(width - 10, first.y + 25, { steps: 10 });
	await page.waitForTimeout(500);
	expect(await page.evaluate(() => window.scrollX)).toBe(0);

	await page.mouse.up();
	await expectSettled(page);
});

test('an item stays under the pointer when the page scrolls below something transformed', async ({
	page
}) => {
	// what a page transition or `will-change` tends to leave on a wrapper around everything
	await page.addStyleTag({ content: 'body { transform: translateZ(0); }' });
	const list = zone(page, 'x');
	const first = (await items(list).nth(0).boundingBox())!;

	// held in the middle of the window, where nothing scrolls by itself
	await page.mouse.move(first.x + 25, first.y + 25);
	await page.mouse.down();
	await page.mouse.move(first.x + 40, first.y + 25, { steps: 3 });
	await page.mouse.move(500, 300, { steps: 10 });

	const held = page.locator('[data-dnd-dragging]');
	const before = (await held.boundingBox())!;
	await page.mouse.wheel(0, 150);
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(150);
	await page.waitForTimeout(100);

	const after = (await held.boundingBox())!;
	expect(after.x).toBeCloseTo(before.x, 0);
	expect(after.y).toBeCloseTo(before.y, 0);

	await page.mouse.up();
	await expectSettled(page);
});

test('drifting a little across the way an item is dragged does not set the page off', async ({
	page
}) => {
	const list = zone(page, 'x');
	const box = (await list.boundingBox())!;
	// a window that ends just below the list, which puts the list in the part of the window
	// where an item that is dragged down scrolls the page
	const middle = Math.round(box.y + box.height / 2);
	await page.setViewportSize({ width: 1280, height: middle + 60 });
	expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(
		middle + 200
	);

	const first = (await items(list).nth(0).boundingBox())!;
	await page.mouse.move(first.x + 25, middle);
	await page.mouse.down();
	// along the list, with a hand that is not perfectly steady
	await page.mouse.move(first.x + 40, middle, { steps: 3 });
	await page.mouse.move(first.x + 225, middle + 4, { steps: 20 });
	await page.waitForTimeout(500);
	expect(await page.evaluate(() => window.scrollY)).toBe(0);

	// down on purpose is another matter
	await page.mouse.move(first.x + 225, middle + 30, { steps: 5 });
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);

	await page.mouse.up();
	await expectSettled(page);
});

test('the page stops at its end when an item is held at the edge below something transformed', async ({
	page
}) => {
	// there the item is part of what the page scrolls, and could make room for itself for ever
	await page.addStyleTag({ content: 'body { transform: translateZ(0); }' });
	const end = await page.evaluate(() => {
		const root = document.documentElement;
		return root.scrollHeight - root.clientHeight;
	});
	const list = zone(page, 'x');
	const first = (await items(list).nth(0).boundingBox())!;

	await page.mouse.move(first.x + 25, first.y + 25);
	await page.mouse.down();
	await page.mouse.move(first.x + 40, first.y + 25, { steps: 3 });
	await page.mouse.move(first.x + 400, 700, { steps: 10 });

	// while the page scrolls, the item is where it is held in every frame
	const held = (await page.locator('[data-dnd-dragging]').boundingBox())!;
	const strayed = await page.evaluate(
		(top) =>
			new Promise<number>((resolve) => {
				const from = window.scrollY;
				let most = 0;
				let frames = 0;

				const look = () => {
					const moving = document.querySelector('[data-dnd-dragging]');
					if (moving) most = Math.max(most, Math.abs(moving.getBoundingClientRect().y - top));
					if (++frames < 12) requestAnimationFrame(look);
					// only worth anything if the page did scroll in the meantime
					else resolve(window.scrollY > from ? most : NaN);
				};
				requestAnimationFrame(look);
			}),
		held.y
	);
	expect(strayed).toBeLessThan(2);

	const scrollY = () => page.evaluate(() => window.scrollY);
	await expect.poll(scrollY).toBeGreaterThan(end - 60);
	await page.waitForTimeout(500);
	expect(await scrollY()).toBeLessThanOrEqual(end);

	await page.mouse.up();
	await expectSettled(page);
});
