import { expect, test, type Locator, type Page } from '@playwright/test';
import { center, expectSettled, items, open, zone } from '../helpers';

interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

const cells = (page: Page, id: string) => items(zone(page, id));
/** The item with the given text, wherever it is */
const cell = (page: Page, text: string) =>
	page.locator('[data-dnd-item]').filter({ hasText: new RegExp(`^${text}$`) });

/** Where the items of a list are, by their text. The one that is on the move is left out. */
function places(page: Page, id: string): Promise<Record<string, Box>> {
	return cells(page, id).evaluateAll((elements) =>
		Object.fromEntries(
			elements
				.filter((element) => !element.hasAttribute('data-dnd-dragging'))
				.map((element) => {
					const { x, y, width, height } = element.getBoundingClientRect();
					return [element.textContent?.trim() ?? '', { x, y, width, height }];
				})
		)
	);
}

/**
 * Where the item that is on its way was when it was last seen on its way, which is where the
 * animation left it. Ask for it before the item arrives.
 */
function landing(page: Page): Promise<Box> {
	return page.evaluate(
		() =>
			new Promise<Box>((resolve) => {
				let last: Box | undefined;

				const look = () => {
					const moving = document.querySelector('[data-dnd-dragging]');
					if (moving) {
						const { x, y, width, height } = moving.getBoundingClientRect();
						last = { x, y, width, height };
					} else if (last) {
						resolve(last);
						return;
					}
					requestAnimationFrame(look);
				};
				look();
			})
	);
}

/** Expect things to be where they were, give or take a pixel */
function expectSame(actual: Box | undefined, expected: Box | undefined, tolerance = 1): void {
	expect(actual).toBeDefined();
	expect(expected).toBeDefined();
	for (const side of ['x', 'y', 'width', 'height'] as const) {
		expect(Math.abs(actual![side] - expected![side]), side).toBeLessThanOrEqual(tolerance);
	}
}

function expectAllSame(actual: Record<string, Box>, expected: Record<string, Box>): void {
	expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
	for (const name of Object.keys(expected)) expectSame(actual[name], expected[name]);
}

/** Press the mouse on an item and take it to where its top left corner is at `x`, `y` */
async function hold(page: Page, item: Locator, x: number, y: number): Promise<void> {
	const box = (await item.boundingBox())!;
	const from = await center(item);

	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 4, from.y + 4);
	await page.mouse.move(from.x + 8, from.y + 8);
	await page.mouse.move(from.x + x - box.x, from.y + y - box.y, { steps: 12 });
	// the lists take a moment to make room
	await page.waitForTimeout(350);
}

/** Let go, and report where the item came down and where everything in the list is afterwards */
async function drop(page: Page, id: string): Promise<{ landed: Box; after: Record<string, Box> }> {
	await page.mouse.up();
	const landed = await landing(page);
	await expectSettled(page);

	return { landed, after: await places(page, id) };
}

test.beforeEach(async ({ page }) => {
	await open(page, '?shapes');
});

test.describe('a centred list', () => {
	test('with one item makes room next to it for a second one', async ({ page }) => {
		const list = (await zone(page, 'centre-one').boundingBox())!;
		const only = (await cell(page, 'a1').boundingBox())!;

		// to the left of the item that is there
		await hold(page, cell(page, 'b1'), only.x - 40, only.y);
		const held = await places(page, 'centre-one');

		// the item moves half an item aside, and stays in its list
		expect(held.a1.x).toBeCloseTo(only.x + 25, 0);
		expect(held.a1.x + held.a1.width).toBeLessThanOrEqual(list.x + list.width);
		expect(
			await zone(page, 'centre-one').evaluate(
				(element) => element.scrollWidth - element.clientWidth
			)
		).toBe(0);

		const { landed, after } = await drop(page, 'centre-one');
		expectSame(after.a1, held.a1);
		expectSame(landed, after.b1);
		await expect(cells(page, 'centre-one')).toHaveText(['b1', 'a1']);
	});

	test('with one item takes a second one from code', async ({ page }) => {
		const only = (await cell(page, 'a1').boundingBox())!;
		const moved = page.evaluate(() => window.shapes.move('centre-many', 0, 1, 'centre-one'));
		const landed = await landing(page);

		expect(await moved).toBe(true);
		await expectSettled(page);
		const after = await places(page, 'centre-one');
		expectSame(landed, after.b1);
		expect(after.a1.x).toBeCloseTo(only.x - 25, 0);
		expect(after.b1.x).toBeCloseTo(only.x + 25, 0);
	});

	test('with margins on its items stays where it is when one is picked up and dropped', async ({
		page
	}) => {
		const before = await places(page, 'centre-spaced');
		const second = (await cell(page, 'c2').boundingBox())!;

		// picked up, and held just about where it was
		await hold(page, cell(page, 'c2'), second.x + 6, second.y);
		for (const name of ['c1', 'c3', 'c4']) {
			expectSame((await places(page, 'centre-spaced'))[name], before[name]);
		}

		// two places on
		await page.mouse.move(second.x + 25 + 130, second.y + 25, { steps: 8 });
		await page.waitForTimeout(350);
		const held = await places(page, 'centre-spaced');
		const { landed, after } = await drop(page, 'centre-spaced');

		await expect(cells(page, 'centre-spaced')).toHaveText(['c1', 'c3', 'c4', 'c2']);
		for (const name of ['c1', 'c3', 'c4']) expectSame(after[name], held[name]);
		expectSame(landed, after.c2);
		expectSame(after.c2, before.c4);
	});
});

test.describe('items with margins, padding or a border of their own', () => {
	test('the first item of an empty list comes down where it will be', async ({ page }) => {
		const list = (await zone(page, 'margin-empty').boundingBox())!;

		await hold(page, cell(page, 'd1'), list.x + 20, list.y + 30);
		const { landed, after } = await drop(page, 'margin-empty');

		expectSame(landed, after.d1);
		// which is its margin away from the edges of the list
		expect(after.d1.x).toBeCloseTo(list.x + 8, 0);
		expect(after.d1.y).toBeCloseTo(list.y + 8, 0);
	});

	test('an item from another list is as big as the items it comes between', async ({ page }) => {
		const before = await places(page, 'boxed-to');
		// 40px of content, with 8px of padding and 1px of border on either side
		expect(before.g1.height).toBe(58);

		await hold(page, cell(page, 'f1'), before.g1.x, before.g1.y - 10);
		const held = await places(page, 'boxed-to');
		expect(held.g1.y).toBeCloseTo(before.g1.y + 58, 0);
		expect((await page.locator('[data-dnd-dragging]').boundingBox())?.height).toBeCloseTo(58, 0);

		const { landed, after } = await drop(page, 'boxed-to');
		expectAllSame({ g1: after.g1, g2: after.g2 }, held);
		expectSame(landed, after.f1);
	});

	test('a gap that is not a simple length is still the gap', async ({ page }) => {
		const only = (await cell(page, 'i1').boundingBox())!;

		// above the one item that is there
		await hold(page, cell(page, 'h1'), only.x, only.y - 10);
		const held = await places(page, 'calc-one');
		// 2% of the 230px that the list is high, and 4px
		expect(held.i1.y).toBeCloseTo(only.y + 30 + 8.6, 0);

		const { landed, after } = await drop(page, 'calc-one');
		expectSame(after.i1, held.i1);
		expectSame(landed, after.h1);
	});
});

test('the first item of an empty list that centres its items comes down in the middle', async ({
	page
}) => {
	const list = (await zone(page, 'middle-empty').boundingBox())!;

	await hold(page, cell(page, 't1'), list.x + 10, list.y + 40);
	const { landed, after } = await drop(page, 'middle-empty');

	expectSame(landed, after.t1);
	expect(after.t1.width).toBe(60);
	expect(after.t1.x).toBeCloseTo(list.x + (list.width - 60) / 2, 0);
});

test('an item that is another shape in the list it is over makes room for that shape', async ({
	page
}) => {
	const before = await places(page, 'tall');
	expect(before.k1.height).toBe(80);

	// between the two items of the other list
	await hold(page, cell(page, 'j1'), before.k2.x, before.k2.y - 10);
	const held = await places(page, 'tall');
	expect((await page.locator('[data-dnd-dragging]').boundingBox())?.height).toBeCloseTo(80, 0);
	expect(held.k2.y).toBeCloseTo(before.k2.y + 80, 0);

	const { landed, after } = await drop(page, 'tall');
	await expect(cells(page, 'tall')).toHaveText(['k1', 'j1', 'k2']);
	expectAllSame({ k1: after.k1, k2: after.k2 }, held);
	expectSame(landed, after.j1);
});

test('the gap follows a list that moves under an item that is held still', async ({ page }) => {
	const first = (await cell(page, 'm1').boundingBox())!;
	const box = (await cell(page, 'l3').boundingBox())!;
	const from = await center(cell(page, 'l3'));

	// In one go to just above the first item of the lower list, and then not another move. The
	// upper list closes the gap that its item left, which takes the lower list up under the
	// item: it is then no longer above the first item, but between the first and the second.
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 });
	await page.mouse.move(from.x + first.x - box.x, from.y + first.y - 8 - box.y);
	await page.waitForTimeout(600);

	const held = await places(page, 'lower');
	expect(held.m1.y).toBeCloseTo(first.y - 30, 0);
	expect(held.m2.y).toBeCloseTo(first.y + 30, 0);

	const { landed, after } = await drop(page, 'lower');
	await expect(cells(page, 'lower')).toHaveText(['m1', 'l3', 'm2', 'm3']);
	expectAllSame({ m1: after.m1, m2: after.m2, m3: after.m3 }, held);
	expectSame(landed, after.l3);
});

test('an item that is let go while the lists are still moving comes down in its place', async ({
	page
}) => {
	const first = (await cell(page, 'm1').boundingBox())!;
	const box = (await cell(page, 'l3').boundingBox())!;
	const from = await center(cell(page, 'l3'));

	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 });
	await page.mouse.move(from.x + first.x - box.x, from.y + first.y - 8 - box.y, { steps: 6 });
	// no waiting for the lists to settle this time
	const { landed, after } = await drop(page, 'lower');

	expectSame(landed, after.l3, 2);
});

test('a list that was scrolled into the room it made stays there when the handler looks at it', async ({
	page
}) => {
	await page.evaluate(() => (window.shapes.readOnDrop = true));
	const list = zone(page, 'end-to');
	await list.evaluate((element) => (element.scrollTop = element.scrollHeight));
	const box = (await list.boundingBox())!;
	const scrollTop = () => list.evaluate((element) => element.scrollTop);
	const before = await scrollTop();

	// to the very end of the list, which scrolls to show the room it has made there
	await hold(page, cell(page, 'n1'), box.x, box.y + box.height - 60);
	await page.mouse.move(box.x + 50, box.y + box.height - 12, { steps: 5 });
	// give or take the pixel that a list keeps from the end it is scrolled to
	await expect.poll(scrollTop).toBeGreaterThanOrEqual(before + 29);
	await page.waitForTimeout(300);
	const scrolled = await scrollTop();
	const held = await places(page, 'end-to');

	const { landed, after } = await drop(page, 'end-to');
	expect(await scrollTop()).toBe(scrolled);
	await expect(cells(page, 'end-to').last()).toHaveText('n1');
	for (const name of Object.keys(held)) expectSame(after[name], held[name]);
	expectSame(landed, after.n1);
});

/**
 * Where the room is that a list has made among its items, which are one below the other: how
 * far down the page it starts
 */
async function room(page: Page, id: string): Promise<number> {
	const top = await zone(page, id).evaluate(
		(element) => element.getBoundingClientRect().y - element.scrollTop
	);
	const boxes = Object.values(await places(page, id)).sort((a, b) => a.y - b.y);

	let at = top;
	for (const box of boxes) {
		if (box.y - at > 1) break;
		at = box.y + box.height;
	}
	return at;
}

const dragged = async (page: Page) => (await page.locator('[data-dnd-dragging]').boundingBox())!;

test.describe('a page with a look of its own for what is dragged', () => {
	test('an item that is shown bigger and turned stays where it is held', async ({ page }) => {
		await page.addStyleTag({ content: '[data-dnd-dragging] { scale: 1.2; rotate: 5deg; }' });
		const box = (await cell(page, 'k1').boundingBox())!;

		// a long way from where it was, over no list, and not where the window would scroll
		await hold(page, cell(page, 'k1'), box.x - 300, box.y + 100);
		const held = await dragged(page);
		// it takes up more room than it is big, around the middle of where it is held
		expect(held.width).toBeGreaterThan(box.width * 1.2);
		expect(Math.abs(held.x + held.width / 2 - (box.x - 300 + box.width / 2))).toBeLessThanOrEqual(
			1
		);
		expect(Math.abs(held.y + held.height / 2 - (box.y + 100 + box.height / 2))).toBeLessThanOrEqual(
			1
		);

		const { landed, after } = await drop(page, 'tall');
		// and comes down around the middle of where it belongs
		expect(Math.abs(landed.x + landed.width / 2 - (after.k1.x + after.k1.width / 2))).toBeLessThan(
			2
		);
		expect(
			Math.abs(landed.y + landed.height / 2 - (after.k1.y + after.k1.height / 2))
		).toBeLessThan(2);
		expectSame(after.k1, box);
	});

	test('an item that is shown bigger gets the room it will take in a list of items of any size', async ({
		page
	}) => {
		await page.addStyleTag({ content: '[data-dnd-dragging] { scale: 1.2; }' });
		const list = (await zone(page, 'short').boundingBox())!;

		// an item of 80px, held over a list where it is 30px like the others
		await hold(page, cell(page, 'k1'), list.x + 3, list.y + 7);
		await expect(zone(page, 'short')).toHaveAttribute('data-dnd-over');
		await page.waitForTimeout(200);
		const held = await places(page, 'short');

		const { after } = await drop(page, 'short');
		await expect(cells(page, 'short')).toHaveCount(4);
		expectAllSame({ j1: after.j1, j2: after.j2, j3: after.j3 }, held);
	});

	test.describe('that makes the items of the list an item is over another size', () => {
		test.beforeEach(async ({ page }) => {
			await page.addStyleTag({ content: '[data-dnd-over] .cell:not(.big) { height: 42px; }' });
		});

		test('the room is where the item is held, right after it was picked up', async ({ page }) => {
			const first = (await cell(page, 'o1').boundingBox())!;
			await hold(page, cell(page, 'o1'), first.x + 3, first.y + 80);

			// among items of 42px, the place nearest to the item is no more than half of that away
			const held = await dragged(page);
			expect(Math.abs((await room(page, 'end-to')) - held.y)).toBeLessThanOrEqual(21);

			await page.mouse.up();
			await expectSettled(page);
		});

		test('the room is where the item is held when it is back from another list', async ({
			page
		}) => {
			const home = await center(cell(page, 'o1'));
			const other = (await zone(page, 'end-from').boundingBox())!;
			await hold(page, cell(page, 'o1'), other.x + 3, other.y + 70);
			await expect(zone(page, 'end-from')).toHaveAttribute('data-dnd-over');

			await page.mouse.move(home.x + 3, home.y + 80, { steps: 10 });
			await page.waitForTimeout(450);
			await expect(zone(page, 'end-to')).toHaveAttribute('data-dnd-over');
			const held = await dragged(page);
			expect(Math.abs((await room(page, 'end-to')) - held.y)).toBeLessThanOrEqual(21);

			await page.mouse.up();
			await expectSettled(page);
		});
	});

	test('an item that is higher where the dragged one is held comes to rest', async ({ page }) => {
		/** Which item of the list is the higher one, frame after frame */
		const marks = () =>
			page.evaluate(
				() =>
					new Promise<number[]>((resolve) => {
						const seen: number[] = [];
						const look = () => {
							const all = [
								...document.querySelectorAll('[data-dnd-zone="mark"] > [data-dnd-item]')
							];
							seen.push(all.findIndex((item) => item.querySelector('.marked')));
							if (seen.length < 20) requestAnimationFrame(look);
							else resolve(seen);
						};
						requestAnimationFrame(look);
					})
			);
		// the list is at the end of the page: with that in sight, the window has nowhere to go
		await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
		const list = (await zone(page, 'mark').boundingBox())!;
		const box = (await cell(page, 'v2').boundingBox())!;
		const from = await center(cell(page, 'v2'));
		const pointer = { x: from.x + list.x + 3 - box.x, y: from.y + list.y - box.y };

		// The second of five, left alone at a few places down its list. Where it is held, an
		// item is 16px higher, which has the list measured again, which can have the item held
		// at another place, where an item is 16px higher.
		await hold(page, cell(page, 'v2'), list.x + 3, list.y + 38);
		for (const down of [38, 49, 60, 79]) {
			await page.mouse.move(pointer.x, pointer.y + down);
			await page.waitForTimeout(300);
			const seen = await marks();
			expect(new Set(seen).size, `held ${down}px down, the mark went ${seen.join(' ')}`).toBe(1);
		}

		await page.mouse.up();
		await expectSettled(page);
	});
});

test.describe('a list that changes while an item is held', () => {
	/** Where the items of a list are once it has been given another item, at its front or end */
	async function grown(page: Page, id: string, last = false): Promise<Record<string, Box>> {
		const count = await cells(page, id).count();
		await page.evaluate(([list, end]) => window.shapes.add(list, end), [id, last] as const);
		await expect(cells(page, id)).toHaveCount(count + 1);

		return places(page, id);
	}

	test('a centred list centres its items afresh around the one that is held', async ({ page }) => {
		const list = (await zone(page, 'centre-many').boundingBox())!;
		const second = (await cell(page, 'b2').boundingBox())!;

		await hold(page, cell(page, 'b2'), second.x + 6, second.y);
		const held = await grown(page, 'centre-many');
		await expect(page.locator('[data-dnd-dragging]')).toHaveText('b2');

		// four items of 50px in the middle of the list, with room for the one that is held
		const [first, b1, b3] = Object.values(held).sort((a, b) => a.x - b.x);
		expect(first.x).toBeCloseTo(list.x + (list.width - 200) / 2, 0);
		expect(b1.x).toBeCloseTo(first.x + 50, 0);
		expect(b3.x).toBeCloseTo(first.x + 150, 0);

		const { landed, after } = await drop(page, 'centre-many');
		for (const name of Object.keys(held)) expectSame(after[name], held[name]);
		expectSame(landed, after.b2);
		expect(after.b2.x).toBeCloseTo(first.x + 100, 0);
	});

	test('a centred list makes room afresh for an item from another list', async ({ page }) => {
		const only = (await cell(page, 'a1').boundingBox())!;

		// to the left of the one item, which is then joined by another at the front
		await hold(page, cell(page, 'b1'), only.x - 40, only.y);
		const held = await grown(page, 'centre-one');
		expect(Object.keys(held)).toHaveLength(2);

		const { landed, after } = await drop(page, 'centre-one');
		for (const name of Object.keys(held)) expectSame(after[name], held[name]);
		expectSame(landed, after.b1);
	});

	test('a centred list that is left by the item that is held closes up around the new one', async ({
		page
	}) => {
		const only = (await cell(page, 'a1').boundingBox())!;

		await hold(page, cell(page, 'b1'), only.x - 40, only.y);
		const held = await grown(page, 'centre-many');
		const { after } = await drop(page, 'centre-many');

		expectAllSame(after, held);
	});

	for (const [id, name] of [
		['margin-full', 'd2'],
		['calc-from', 'h2'],
		['boxed-from', 'f2']
	] as const) {
		test(`the items of "${id}" are where they belong, with one more at the front`, async ({
			page
		}) => {
			const second = (await cell(page, name).boundingBox())!;

			await hold(page, cell(page, name), second.x, second.y + 5);
			const held = await grown(page, id);
			await expect(page.locator('[data-dnd-dragging]')).toHaveText(name);

			const { landed, after } = await drop(page, id);
			for (const other of Object.keys(held)) expectSame(after[other], held[other]);
			expectSame(landed, after[name]);
		});

		test(`the items of "${id}" are where they belong, with one more at the end`, async ({
			page
		}) => {
			const second = (await cell(page, name).boundingBox())!;

			await hold(page, cell(page, name), second.x, second.y + 5);
			const held = await grown(page, id, true);

			const { landed, after } = await drop(page, id);
			for (const other of Object.keys(held)) expectSame(after[other], held[other]);
			expectSame(landed, after[name]);
		});
	}

	test('an item that is another shape where it is held leaves the right room in its own list', async ({
		page
	}) => {
		const before = await places(page, 'tall');

		// over the other list, where it is 80px high instead of 30px
		await hold(page, cell(page, 'j2'), before.k2.x, before.k2.y - 10);
		expect((await page.locator('[data-dnd-dragging]').boundingBox())?.height).toBeCloseTo(80, 0);
		const held = await grown(page, 'short');
		const there = await places(page, 'tall');

		// put back in its own list, between the two that it was between
		const first = held.j1;
		await page.mouse.move(first.x + 20, first.y + first.height + 10, { steps: 8 });
		await page.waitForTimeout(350);
		expect((await page.locator('[data-dnd-dragging]').boundingBox())?.height).toBeCloseTo(30, 0);
		const back = await places(page, 'short');
		expect(back.j3.y - back.j1.y).toBeCloseTo(60, 0);

		const { landed, after } = await drop(page, 'short');
		await expect(cells(page, 'short')).toHaveText([/^x/, 'j1', 'j2', 'j3']);
		for (const name of Object.keys(back)) expectSame(after[name], back[name]);
		expectSame(landed, after.j2);
		expectAllSame(await places(page, 'tall'), { k1: there.k1, k2: before.k2 });
	});

	test('a list that was scrolled into the room it made stays there when it changes', async ({
		page
	}) => {
		const list = zone(page, 'end-to');
		await list.evaluate((element) => (element.scrollTop = element.scrollHeight));
		const box = (await list.boundingBox())!;
		const scrollTop = () => list.evaluate((element) => element.scrollTop);
		const before = await scrollTop();

		await hold(page, cell(page, 'n1'), box.x, box.y + box.height - 60);
		await page.mouse.move(box.x + 50, box.y + box.height - 12, { steps: 5 });
		await expect.poll(scrollTop).toBeGreaterThanOrEqual(before + 29);
		await page.waitForTimeout(300);
		const scrolled = await scrollTop();

		// Another item at the front, out of sight. The list is that much longer, and the item is
		// still held at its end: the list scrolls on to it, which leaves what is in sight in place.
		const seen = await places(page, 'end-to');
		await grown(page, 'end-to');
		await expect.poll(scrollTop).toBeGreaterThanOrEqual(scrolled + 29);
		await page.waitForTimeout(300);
		const end = await scrollTop();
		const held = await places(page, 'end-to');
		for (const name of ['o10', 'o11', 'o12']) expectSame(held[name], seen[name], 2);

		const { landed, after } = await drop(page, 'end-to');
		expect(await scrollTop()).toBe(end);
		for (const name of Object.keys(held)) expectSame(after[name], held[name]);
		expectSame(landed, after.n1);
	});

	test('a centred list that has room after all for the item held over it centres its items around it', async ({
		page
	}) => {
		const list = zone(page, 'centre-tight');
		const third = (await cell(page, 'r3').boundingBox())!;

		// four items of 70px in 300px: a fifth does not fit, and the list starts to scroll
		await hold(page, cell(page, 's1'), third.x - 10, third.y);
		expect(await list.evaluate((element) => element.scrollWidth)).toBeGreaterThan(300);

		// with one item less it does fit
		await page.evaluate(() => window.shapes.remove('centre-tight', true));
		await expect(cells(page, 'centre-tight')).toHaveCount(3);
		await page.waitForTimeout(300);
		expect(await list.evaluate((element) => element.scrollWidth)).toBe(300);
		const held = await places(page, 'centre-tight');

		const { landed, after } = await drop(page, 'centre-tight');
		await expect(cells(page, 'centre-tight')).toHaveCount(4);
		for (const name of Object.keys(held)) expectSame(after[name], held[name]);
		expectSame(landed, after.s1);
	});

	test('a list that is kept scrolled to its end has its items in place while one of them is held elsewhere', async ({
		page
	}) => {
		// the way a chat keeps its newest message in sight: scrolled on as soon as one arrives
		await zone(page, 'end-from').evaluate((list) => {
			new MutationObserver((records) => {
				const arrived = records.some((record) =>
					[...record.addedNodes].some(
						(node) => node instanceof Element && node.matches('[data-dnd-item]')
					)
				);
				if (arrived) list.scrollTop = list.scrollHeight;
			}).observe(list, { childList: true });
		});

		// one of its two items is held over another list, and then it gets more than it can show
		const other = (await zone(page, 'end-to').boundingBox())!;
		await hold(page, cell(page, 'n1'), other.x + 4, other.y + 40);
		for (let i = 0; i < 9; ++i) {
			await page.evaluate(() => window.shapes.add('end-from', true));
			await page.waitForTimeout(60);
		}
		await page.waitForTimeout(300);
		const list = zone(page, 'end-from');
		expect(
			await list.evaluate((element) => element.scrollHeight - element.clientHeight)
		).toBeGreaterThan(0);
		const held = await places(page, 'end-from');

		// where its items are is where they stay when the item is dropped in the other list
		const { after } = await drop(page, 'end-from');
		expectAllSame(after, held);
	});

	test('the room for an item follows its list when another list moves it', async ({ page }) => {
		// the first of the lower list, held between the other two
		const first = (await cell(page, 'm1').boundingBox())!;
		await hold(page, cell(page, 'm1'), first.x, first.y + 30);
		const before = await places(page, 'lower');
		expect(before.m3.y - before.m2.y).toBeCloseTo(60, 0);

		// The list above it gets an item, which the drag has nothing to do with. It pushes this
		// one 30px down, under a pointer that does not move.
		await page.evaluate(() => window.shapes.add('upper'));
		await expect(cells(page, 'upper')).toHaveCount(4);
		await page.waitForTimeout(350);
		const held = await places(page, 'lower');
		// the item is now held where the first place of its list is, and room is made there
		expect(held.m2.y - before.m2.y).toBeCloseTo(60, 0);
		expect(held.m3.y - before.m3.y).toBeCloseTo(30, 0);

		const { landed, after } = await drop(page, 'lower');
		await expect(cells(page, 'lower')).toHaveText(['m1', 'm2', 'm3']);
		for (const name of Object.keys(held)) expectSame(after[name], held[name]);
		expectSame(landed, after.m1);
	});

	test('the room for an item follows its list when something that is not a list moves it', async ({
		page
	}) => {
		// the second of the lower list, held in its place
		const second = (await cell(page, 'm2').boundingBox())!;
		await hold(page, cell(page, 'm2'), second.x + 3, second.y + 3);

		// An item of the list above gets higher, as when a picture in it has loaded. No list has
		// changed, and the lower one is 30px further down under a pointer that does not move.
		await cell(page, 'l1')
			.locator('.cell')
			.evaluate((element) => ((element as HTMLElement).style.height = '60px'));
		await page.waitForTimeout(500);

		// the item is now held where the first place of its list is, and room is made there
		const held = await places(page, 'lower');
		expect(Math.abs((await room(page, 'lower')) - (await dragged(page)).y)).toBeLessThanOrEqual(15);
		expect(held.m1.y).toBeCloseTo(second.y + 30, 0);

		const { landed, after } = await drop(page, 'lower');
		await expect(cells(page, 'lower')).toHaveText(['m2', 'm1', 'm3']);
		for (const name of Object.keys(held)) expectSame(after[name], held[name]);
		expectSame(landed, after.m2);
	});

	test('a list that is scrolled to its end a moment after it got an item has its items in place while one of them is held elsewhere', async ({
		page
	}) => {
		// kept at its end the way a page does that waits for the new item to be there: a frame later
		const list = zone(page, 'end-to');
		await list.evaluate((element) => {
			element.scrollTop = element.scrollHeight;
			new MutationObserver((records) => {
				const arrived = records.some((record) =>
					[...record.addedNodes].some(
						(node) => node instanceof Element && node.matches('[data-dnd-item]')
					)
				);
				if (arrived) requestAnimationFrame(() => (element.scrollTop = element.scrollHeight));
			}).observe(element, { childList: true });
		});

		// its last item is held over another list when one more arrives at its end
		const other = (await zone(page, 'end-from').boundingBox())!;
		await hold(page, cell(page, 'o12'), other.x + 4, other.y + 70);
		await expect(zone(page, 'end-from')).toHaveAttribute('data-dnd-over');
		await page.evaluate(() => window.shapes.add('end-to', true));
		await expect(cells(page, 'end-to')).toHaveCount(13);
		await page.waitForTimeout(400);
		const held = await places(page, 'end-to');

		// where its items are is where they stay when the item is dropped in the other list
		const { after } = await drop(page, 'end-to');
		expectAllSame(after, held);
	});

	test.describe('with items that grow into place', () => {
		test.beforeEach(async ({ page }) => {
			// what `in:slide|global` or an animation in CSS does to a new item: no height at first
			await page.addStyleTag({
				content: `
					@keyframes arrive { from { height: 0; border-width: 0; } }
					[data-dnd-zone="short"] .cell { animation: arrive 300ms; overflow: hidden; }`
			});
			// the items that are there have arrived
			await page.waitForTimeout(450);
		});

		/** Let go, and report where the item came down and where everything is once all is still */
		async function dropAndWait(page: Page, id: string) {
			await page.mouse.up();
			const landed = await landing(page);
			await expectSettled(page);
			// an item that is put somewhere else in the page grows into place once more
			await page.waitForTimeout(450);

			return { landed, after: await places(page, id) };
		}

		test('a list makes room where its item is held once a new item has its size', async ({
			page
		}) => {
			const second = (await cell(page, 'j2').boundingBox())!;
			await hold(page, cell(page, 'j2'), second.x + 3, second.y + 3);
			await page.evaluate(() => window.shapes.add('short'));
			await expect(cells(page, 'short')).toHaveCount(4);
			// long after the new item is as high as it gets
			await page.waitForTimeout(600);
			const held = await places(page, 'short');
			expect(Object.values(held).map((box) => box.height)).toEqual([30, 30, 30]);
			// the room went down the list with the new item, and came back up to where the item is
			expect(Math.abs((await room(page, 'short')) - (await dragged(page)).y)).toBeLessThanOrEqual(
				15
			);

			const { landed, after } = await dropAndWait(page, 'short');
			for (const name of Object.keys(held)) expectSame(after[name], held[name]);
			expectSame(landed, after.j2);
		});

		test('a list makes room where an item from another list is held once a new item has its size', async ({
			page
		}) => {
			const list = (await zone(page, 'short').boundingBox())!;
			// between the first two items, which get a new one above them
			await hold(page, cell(page, 'k1'), list.x + 3, list.y + 2);
			await page.evaluate(() => window.shapes.add('short'));
			await expect(cells(page, 'short')).toHaveCount(4);
			await page.waitForTimeout(600);
			const held = await places(page, 'short');
			expect(Math.abs((await room(page, 'short')) - (await dragged(page)).y)).toBeLessThanOrEqual(
				15
			);

			const { landed, after } = await dropAndWait(page, 'short');
			for (const name of Object.keys(held)) expectSame(after[name], held[name]);
			expectSame(landed, after.k1);
		});
	});
});
