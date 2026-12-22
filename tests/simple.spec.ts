import { expect, test } from '@playwright/test';
import { dragBy, expectSettled, items, open, pickUp, zone } from './helpers';

test.beforeEach(async ({ page }) => {
	await open(page, 'simple');
});

test('renders the items on the server', async ({ request }) => {
	const html = await (await request.get('simple')).text();

	expect(html.match(/data-dnd-item=""/g)).toHaveLength(5);
});

test('reorders an item that is dragged down', async ({ page }) => {
	const list = items(zone(page, 'example'));
	await expect(list).toHaveText(['1', '2', '3', '4', '5']);

	await dragBy(page, list.nth(0), 0, 100);
	await expect(list).toHaveText(['2', '3', '1', '4', '5']);
	await expectSettled(page);
});

test('reorders an item that is dragged up', async ({ page }) => {
	const list = items(zone(page, 'example'));

	await dragBy(page, list.nth(4), 0, -150);
	await expect(list).toHaveText(['1', '5', '2', '3', '4']);
	await expectSettled(page);
});

test('an item only swaps with its neighbour once it covers more than half of it', async ({
	page
}) => {
	const list = items(zone(page, 'example'));

	await dragBy(page, list.nth(0), 0, 20);
	await expectSettled(page);
	await expect(list).toHaveText(['1', '2', '3', '4', '5']);

	await dragBy(page, list.nth(0), 0, 30);
	await expect(list).toHaveText(['2', '1', '3', '4', '5']);
});

test('the other items make room while an item is dragged', async ({ page }) => {
	const list = items(zone(page, 'example'));
	const before = await list.nth(1).boundingBox();

	await pickUp(page, list.nth(0), 0, 60);
	// the second item moves up into the space the first one left behind
	await expect.poll(async () => (await list.nth(1).boundingBox())?.y).toBeCloseTo(before!.y - 50);
	await expect(list.nth(0)).toHaveAttribute('data-dnd-dragging', '');

	await page.mouse.up();
	await expect(list).toHaveText(['2', '1', '3', '4', '5']);
	await expectSettled(page);
});

test('an item that is dropped outside of the list goes back', async ({ page }) => {
	const list = items(zone(page, 'example'));

	// the list is as wide as the page, so the only way out is down
	await dragBy(page, list.nth(1), 60, 400);
	await expectSettled(page);
	await expect(list).toHaveText(['1', '2', '3', '4', '5']);
});

test('escape cancels a drag', async ({ page }) => {
	const list = items(zone(page, 'example'));

	await pickUp(page, list.nth(0), 0, 120);
	await page.keyboard.press('Escape');
	await expectSettled(page);
	await expect(list).toHaveText(['1', '2', '3', '4', '5']);

	// letting go of the mouse afterwards does nothing, and the next drag works as usual
	await page.mouse.up();
	await dragBy(page, list.nth(0), 0, 100);
	await expect(list).toHaveText(['2', '3', '1', '4', '5']);
});

test('pressing an item without moving does not drag it', async ({ page }) => {
	const list = items(zone(page, 'example'));

	await list.nth(2).click();
	await expectSettled(page);
	await expect(list).toHaveText(['1', '2', '3', '4', '5']);
});

test('the right mouse button does not drag', async ({ page }) => {
	const list = items(zone(page, 'example'));
	const box = (await list.nth(0).boundingBox())!;

	await page.mouse.move(box.x + 25, box.y + 25);
	await page.mouse.down({ button: 'right' });
	await page.mouse.move(box.x + 25, box.y + 125, { steps: 5 });
	await page.mouse.up({ button: 'right' });

	await expectSettled(page);
	await expect(list).toHaveText(['1', '2', '3', '4', '5']);
});

test('a mouse button that was let go of out of sight ends the drag', async ({ page }) => {
	const list = items(zone(page, 'example'));

	const at = await pickUp(page, list.nth(0), 0, 100);
	// what the page gets to see when the button came up over another window
	await page.evaluate(
		({ x, y }) =>
			window.dispatchEvent(
				new PointerEvent('pointermove', {
					pointerId: 1,
					pointerType: 'mouse',
					isPrimary: true,
					buttons: 0,
					clientX: x,
					clientY: y,
					bubbles: true
				})
			),
		at
	);

	await expect(list).toHaveText(['2', '3', '1', '4', '5']);
	await expectSettled(page);
	await page.mouse.up();
});

test('a drag does not end in a click', async ({ page }) => {
	const list = items(zone(page, 'example'));
	await page.evaluate(() => {
		const counter = window as unknown as { clicks: number };
		counter.clicks = 0;
		document.addEventListener('click', () => ++counter.clicks);
	});
	const clicks = () => page.evaluate(() => (window as unknown as { clicks: number }).clicks);

	await dragBy(page, list.nth(0), 0, 100);
	await expect(list).toHaveText(['2', '3', '1', '4', '5']);
	await expectSettled(page);
	expect(await clicks()).toBe(0);

	// a click that is a click still is one
	await list.nth(3).click();
	expect(await clicks()).toBe(1);
});

test('a list inside of something that is transformed still drags where the pointer is', async ({
	page
}) => {
	const list = items(zone(page, 'example'));
	// what a dialog or a drawer that slid into place tends to leave behind
	await page.evaluate(() => {
		const wrapper = document.createElement('div');
		wrapper.style.cssText = 'transform: translate(60px, 40px); width: 300px;';
		const zone = document.querySelector('[data-dnd-zone="example"]')!;
		zone.replaceWith(wrapper);
		wrapper.append(zone);
	});
	const before = (await list.nth(0).boundingBox())!;

	await pickUp(page, list.nth(0), 30, 100);
	const held = (await list.nth(0).boundingBox())!;
	expect(held.x).toBeCloseTo(before.x + 30, 0);
	expect(held.y).toBeCloseTo(before.y + 100, 0);

	await page.mouse.up();
	await expect(list).toHaveText(['2', '3', '1', '4', '5']);
	await expectSettled(page);
});
