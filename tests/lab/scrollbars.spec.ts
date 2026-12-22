import { expect, test, type Locator, type Page } from '@playwright/test';
import { center, expectSettled, items, open, zone } from '../helpers';

// Scrollbars that take up room, as they do on Windows and Linux and for a Mac with a mouse.
// The browser is started without them for tests, and is given them back here.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test.beforeEach(async ({ page }) => {
	await open(page, '?shapes');
	await page.addStyleTag({ content: '::-webkit-scrollbar { width: 15px; height: 15px; }' });
});

test('a list that starts to scroll when it makes room only gets the scrollbar it needs', async ({
	page
}) => {
	const list = zone(page, 'bar-to');
	const cells = items(list);
	const size = () =>
		list.evaluate((element) => ({
			width: element.clientWidth,
			height: element.clientHeight,
			across: element.scrollWidth
		}));
	// seven items of 40px in a list of 300px: it fits, and an eighth does not
	expect(await size()).toEqual({ width: 200, height: 300, across: 200 });

	const from = await center(items(zone(page, 'bar-from')).nth(0));
	const to = await center(cells.nth(3));
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 });
	await page.mouse.move(to.x, to.y, { steps: 10 });
	await page.waitForTimeout(400);

	// a scrollbar down the side, and none along the bottom for the room that one takes
	expect(await size()).toEqual({ width: 185, height: 300, across: 185 });
	const tops = () =>
		cells.evaluateAll((elements) =>
			elements
				.filter((element) => element.textContent?.trim() !== 'p1')
				.map((element) => Math.round(element.getBoundingClientRect().y))
		);
	const held = await tops();
	// what is dragged is as wide as the items it is going to be one of
	expect((await page.locator('[data-dnd-dragging]').boundingBox())?.width).toBeCloseTo(185);

	await page.mouse.up();
	await expectSettled(page);
	await expect(cells).toHaveCount(8);
	// the items that were there are where they were, around the new one
	expect(await tops()).toEqual(held);
	expect(await size()).toEqual({ width: 185, height: 300, across: 185 });
});

test('a centred row that starts to scroll when it makes room keeps its items in place', async ({
	page
}) => {
	const list = zone(page, 'centre-tight');
	const cells = items(list);
	const lefts = () =>
		cells.evaluateAll((elements) =>
			elements
				.filter((element) => element.textContent?.trim() !== 's1')
				.map((element) => Math.round(element.getBoundingClientRect().x))
		);
	// four items of 70px, centred in 300px
	const box = (await list.boundingBox())!;
	expect(await lefts()).toEqual([10, 80, 150, 220].map((left) => box.x + left));

	// a fifth, held where the third one is
	const from = await center(items(zone(page, 'tight-from')).nth(0));
	const third = (await cells.nth(2).boundingBox())!;
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 });
	await page.mouse.move(third.x + 35 - 10, third.y + 25, { steps: 10 });
	await page.waitForTimeout(400);

	// the row no longer fits and scrolls, with a scrollbar that takes some of its height
	expect(await list.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(50);
	const held = await lefts();
	expect(held).toEqual([0, 70, 210, 280].map((left) => box.x + left));

	await page.mouse.up();
	const landed = await page.evaluate(
		() =>
			new Promise<number>((resolve) => {
				let last = NaN;
				const look = () => {
					const moving = document.querySelector('[data-dnd-dragging]');
					if (!moving) return resolve(last);
					last = moving.getBoundingClientRect().x;
					requestAnimationFrame(look);
				};
				look();
			})
	);
	await expectSettled(page);

	await expect(cells).toHaveText(['r1', 'r2', 's1', 'r3', 'r4']);
	expect(await lefts()).toEqual(held);
	// the item came down where it is now, between the second and the third
	expect(landed).toBeCloseTo(box.x + 140, 0);
	expect((await cells.nth(2).boundingBox())?.x).toBeCloseTo(box.x + 140, 0);
});

test('an item of a list that gets a scrollbar while it is held is as wide as the items it is among', async ({
	page
}) => {
	// seven items of 40px in a list of 300px: they fit, and an eighth does not
	const list = zone(page, 'bar-to');
	const cells = items(list);
	const third = (await cells.nth(2).boundingBox())!;
	expect(third.width).toBe(200);

	// the third one, held a little below its place
	await page.mouse.move(third.x + 100, third.y + 20);
	await page.mouse.down();
	await page.mouse.move(third.x + 108, third.y + 28, { steps: 2 });
	await page.mouse.move(third.x + 103, third.y + 23, { steps: 2 });
	await expect(page.locator('[data-dnd-dragging]')).toHaveText('q3');
	await page.evaluate(() => window.shapes.add('bar-to', true));
	await expect(cells).toHaveCount(8);
	await page.waitForTimeout(400);

	// its list scrolls now, and has 15px less room across its items: for all of them
	expect(await list.evaluate((element) => element.clientWidth)).toBe(185);
	expect((await cells.nth(3).boundingBox())?.width).toBeCloseTo(185);
	expect((await page.locator('[data-dnd-dragging]').boundingBox())?.width).toBeCloseTo(185);

	await page.mouse.up();
	await expectSettled(page);
	expect((await cells.nth(2).boundingBox())?.width).toBeCloseTo(185);
});

test('a list whose notes get higher when it gets a scrollbar keeps the right room for the one that is held', async ({
	page
}) => {
	// notes that are as high as their text, which takes more lines in less room
	await page.addStyleTag({
		content: `
			[data-dnd-zone="short"] .cell { height: auto !important; }
			[data-dnd-zone="short"] .cell::after {
				content: " is a note about the tap in the kitchen that drips a";
			}`
	});
	const list = zone(page, 'short');
	const cells = items(list);
	const tops = () =>
		cells.evaluateAll((elements) =>
			elements
				.filter((element) => !element.hasAttribute('data-dnd-dragging'))
				.map((element) => Math.round(element.getBoundingClientRect().y))
		);
	const second = (await cells.nth(1).boundingBox())!;
	expect(await list.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);

	// the second of three, held a little below its place, when three more arrive at the end
	await page.mouse.move(second.x + 50, second.y + 20);
	await page.mouse.down();
	await page.mouse.move(second.x + 58, second.y + 28, { steps: 2 });
	await page.mouse.move(second.x + 53, second.y + 23, { steps: 2 });
	await expect(page.locator('[data-dnd-dragging]')).toHaveCount(1);
	await page.evaluate(() => {
		for (let i = 0; i < 3; ++i) window.shapes.add('short', true);
	});
	await expect(cells).toHaveCount(6);
	await page.waitForTimeout(400);

	// the list scrolls now, and its notes are narrower and higher than they were
	expect(await list.evaluate((element) => element.clientWidth)).toBe(95);
	expect((await cells.nth(0).boundingBox())!.height).toBeGreaterThan(second.height);
	const held = await tops();

	// the others are where they will be: the room among them is that of the note as it is now
	await page.mouse.up();
	await expectSettled(page);
	const after = await tops();
	expect(after.filter((_, index) => index !== 1)).toEqual(held);
});

/** How far down the page the items of a list are, by their text: the one on the move left out */
const topsOf = (list: Locator): Promise<Record<string, number>> =>
	items(list).evaluateAll((elements) =>
		Object.fromEntries(
			elements
				.filter((element) => !element.hasAttribute('data-dnd-dragging'))
				.map((element) => [
					element.textContent?.trim() ?? '',
					Math.round(element.getBoundingClientRect().y)
				])
		)
	);

/** Press the mouse on the middle of an item and take it `dx`, `dy` further, without letting go */
async function take(page: Page, item: Locator, dx: number, dy: number): Promise<void> {
	const from = await center(item);
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 });
	await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
}

const NOTES = `
	[data-dnd-zone="short"] .cell { height: auto !important; }
	[data-dnd-zone="short"] .cell::after {
		content: " is a note about the tap in the kitchen that drips a";
	}`;

test('an item that is something smaller while it is dragged leaves the room of what it is at rest', async ({
	page
}) => {
	// the list is at the end of the page: with that in sight, the window has nowhere to go
	await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
	// three cards of 40px, which are 20px high for as long as they are dragged
	const list = zone(page, 'ghost');
	const cells = items(list);
	expect((await cells.nth(1).boundingBox())?.height).toBeCloseTo(40);

	// the second one, held a little below its place, when its list gets more than it can show
	await take(page, cells.nth(1), 3, 3);
	await expect(page.locator('[data-dnd-dragging]')).toHaveText('y2');
	await page.evaluate(() => {
		for (let i = 0; i < 4; ++i) window.shapes.add('ghost', true);
	});
	await expect(cells).toHaveCount(7);
	await page.waitForTimeout(400);
	expect(await list.evaluate((element) => element.clientWidth)).toBe(95);
	const held = await topsOf(list);

	// the others are where they will be: the room among them is that of a card
	await page.mouse.up();
	await expectSettled(page);
	const { y2, ...others } = await topsOf(list);
	expect(others).toEqual(held);
	expect(y2).toBe(held.y1 + 40);
});

test('an item whose list only gets a scrollbar when the item is back in it is as wide as the others', async ({
	page
}) => {
	// seven items of 40px in a list of 300px: they fit, and an eighth does not
	const list = zone(page, 'bar-to');
	const cells = items(list);
	const home = await center(cells.nth(2));
	const other = await center(zone(page, 'bar-from'));

	// the third one is over another list when the eighth arrives: seven are left, which fit
	await take(page, cells.nth(2), other.x - home.x, other.y - home.y);
	await expect(zone(page, 'bar-from')).toHaveAttribute('data-dnd-over');
	await page.evaluate(() => window.shapes.add('bar-to', true));
	await expect(cells).toHaveCount(8);
	await page.waitForTimeout(400);
	expect(await list.evaluate((element) => element.clientWidth)).toBe(200);

	// back where it came from the list scrolls, and has 15px less room across its items
	await page.mouse.move(home.x + 3, home.y + 3, { steps: 10 });
	await page.waitForTimeout(450);
	await expect(list).toHaveAttribute('data-dnd-over');
	expect(await list.evaluate((element) => element.clientWidth)).toBe(185);
	expect((await page.locator('[data-dnd-dragging]').boundingBox())?.width).toBeCloseTo(185);

	await page.mouse.up();
	await expectSettled(page);
	expect((await cells.nth(2).boundingBox())?.width).toBeCloseTo(185);
});

test('a note whose list only gets a scrollbar when the note is back in it is as high as it will be', async ({
	page
}) => {
	await page.addStyleTag({ content: NOTES });
	const list = zone(page, 'short');
	const cells = items(list);
	const home = await center(cells.nth(1));
	const other = await center(zone(page, 'tall'));

	// the second of three notes is over another list when three more arrive: five fit
	await take(page, cells.nth(1), other.x - home.x, other.y - home.y);
	await expect(zone(page, 'tall')).toHaveAttribute('data-dnd-over');
	await page.evaluate(() => {
		for (let i = 0; i < 3; ++i) window.shapes.add('short', true);
	});
	await expect(cells).toHaveCount(6);
	await page.waitForTimeout(400);

	// six do not: with the note back the list scrolls, and its notes are narrower and higher
	await page.mouse.move(home.x + 3, home.y + 3, { steps: 10 });
	await page.waitForTimeout(500);
	await expect(list).toHaveAttribute('data-dnd-over');
	expect(await list.evaluate((element) => element.clientWidth)).toBe(95);
	const first = (await cells.nth(0).boundingBox())!;
	const note = (await page.locator('[data-dnd-dragging]').boundingBox())!;
	expect(note.width).toBeCloseTo(first.width);
	expect(Math.abs(note.height - first.height)).toBeLessThanOrEqual(1);
	const held = await topsOf(list);

	await page.mouse.up();
	await expectSettled(page);
	const { j2, ...others } = await topsOf(list);
	expect(others).toEqual(held);
	expect(j2).toBeGreaterThan(0);
});

test('a note that is let go where no list takes it comes down as high as it is in its list by then', async ({
	page
}) => {
	await page.addStyleTag({ content: NOTES });
	const list = zone(page, 'short');
	const cells = items(list);
	const home = await center(cells.nth(1));
	// a list of another group, which is nothing as far as this note goes
	const other = await center(zone(page, 'calc-one'));

	await take(page, cells.nth(1), other.x - home.x, other.y - home.y);
	await page.evaluate(() => {
		for (let i = 0; i < 4; ++i) window.shapes.add('short', true);
	});
	await expect(cells).toHaveCount(7);
	await page.waitForTimeout(400);
	// the list scrolls without the note as well, and the note has not been seen in it since
	expect(await list.evaluate((element) => element.clientWidth)).toBe(95);

	await page.mouse.up();
	const landed = await page.evaluate(
		() =>
			new Promise<number>((resolve) => {
				let last = NaN;
				const look = () => {
					const moving = document.querySelector('[data-dnd-dragging]');
					if (!moving) return resolve(last);
					last = moving.getBoundingClientRect().height;
					requestAnimationFrame(look);
				};
				look();
			})
	);
	await expectSettled(page);
	expect(Math.abs(landed - (await cells.nth(1).boundingBox())!.height)).toBeLessThanOrEqual(1.5);
});
