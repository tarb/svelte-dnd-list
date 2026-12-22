import { expect, test, type Page } from '@playwright/test';
import { EventType } from '../../src/lib/types';
import {
	center,
	complaints,
	dragBy,
	dragOnto,
	expectSettled,
	items,
	open,
	pickUp,
	zone,
	type Point
} from '../helpers';
import type { Logged } from './api';

const events = (page: Page): Promise<Logged[]> => page.evaluate(() => window.lab.events);
const texts = (page: Page, id: string): Promise<string[]> =>
	page.evaluate((list) => window.lab.texts(list), id);
const cells = (page: Page, id: string) => items(zone(page, id));

test.beforeEach(async ({ page }) => {
	await open(page, '');
});

test.describe('drop events', () => {
	test('a drag is reported to the list the item came from, as a drag', async ({ page }) => {
		await dragBy(page, cells(page, 'a').nth(0), 0, 88);
		await expectSettled(page);

		expect(await events(page)).toEqual([
			{
				list: 'a',
				type: EventType.UserDrag,
				from: { dropZoneID: 'a', index: 0 },
				to: { dropZoneID: 'a', index: 2 },
				same: false,
				legacy: false
			}
		]);
		expect(await texts(page, 'a')).toEqual(['A2', 'A3', 'A1', 'A4', 'A5']);
	});

	test('a copy is reported as a copy, and only when it went somewhere', async ({ page }) => {
		await dragOnto(page, cells(page, 'copy').nth(0), cells(page, 'a').nth(1));
		await expectSettled(page);
		await dragBy(page, cells(page, 'copy').nth(1), 0, 44);
		await expectSettled(page);

		expect(await events(page)).toMatchObject([
			{ list: 'copy', type: EventType.UserCopy, to: { dropZoneID: 'a', index: 1 }, same: false },
			{ list: 'copy', type: EventType.UserCopy, from: { dropZoneID: 'copy', index: 1 }, same: true }
		]);
		expect(await texts(page, 'a')).toEqual(['A1', 'C1', 'A2', 'A3', 'A4', 'A5']);
		expect(await texts(page, 'copy')).toEqual(['C1', 'C2', 'C3']);
	});

	test('move() and remove() are reported as moves from code, and say whether they did anything', async ({
		page
	}) => {
		expect(await page.evaluate(() => window.lab.move('a', 0, 2))).toBe(true);
		expect(await page.evaluate(() => window.lab.move('a', 1, 0, 'b'))).toBe(true);
		expect(await page.evaluate(() => window.lab.remove('a', 0))).toBe(true);
		await expectSettled(page);

		expect(await events(page)).toMatchObject([
			{ list: 'a', type: EventType.Programmatic, to: { dropZoneID: 'a', index: 2 } },
			{ list: 'a', type: EventType.Programmatic, to: { dropZoneID: 'b', index: 0 } },
			{
				list: 'a',
				type: EventType.Programmatic,
				from: { dropZoneID: 'a', index: 0 },
				to: undefined
			}
		]);
		expect(await texts(page, 'a')).toEqual(['A1', 'A4', 'A5']);
		expect(await texts(page, 'b')).toEqual(['A3', 'B1', 'B2', 'B3']);
	});

	test('move() and remove() resolve to false when there is nothing to do', async ({ page }) => {
		// no such item, an index that is not one, and a list that is not on the page
		expect(await page.evaluate(() => window.lab.move('a', 99, 0))).toBe(false);
		expect(await page.evaluate(() => window.lab.move('a', -1, 0))).toBe(false);
		expect(await page.evaluate(() => window.lab.move('a', 0, 0, 'nowhere'))).toBe(false);
		expect(await page.evaluate(() => window.lab.remove('a', 5))).toBe(false);

		// only one item can be on the move
		expect(
			await page.evaluate(() =>
				Promise.all([window.lab.move('a', 0, 3), window.lab.move('b', 0, 1)])
			)
		).toEqual([true, false]);

		await expectSettled(page);
		expect(await events(page)).toHaveLength(1);
		expect(await texts(page, 'b')).toEqual(['B1', 'B2', 'B3']);
	});

	test('a component from before runes still hears about drops through on:drop', async ({
		page
	}) => {
		await dragBy(page, cells(page, 'legacy').nth(0), 0, 34);
		await expectSettled(page);

		await expect(cells(page, 'legacy')).toHaveText(['y', 'x', 'z']);
		expect(await events(page)).toEqual([
			{
				list: 'legacy',
				type: EventType.UserDrag,
				from: { dropZoneID: 'legacy', index: 0 },
				to: { dropZoneID: 'legacy', index: 1 },
				same: false,
				legacy: true
			}
		]);
	});
});

test.describe('what can be dragged, and by what', () => {
	test('allowDrag keeps an item where it is', async ({ page }) => {
		const list = cells(page, 'picky');
		// the class for the items is on every one of them
		await expect(list.locator(':scope.picky-item')).toHaveCount(3);

		await pickUp(page, list.nth(0), 0, 60);
		await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
		await page.mouse.up();
		expect(await events(page)).toEqual([]);

		await dragBy(page, list.nth(1), 0, 44);
		await expectSettled(page);
		expect(await texts(page, 'picky')).toEqual(['P1', 'P3', 'P2']);
	});

	test('a press that moves no further than a click does is a click', async ({ page }) => {
		const at = await center(cells(page, 'a').nth(0).getByRole('button'));

		await page.mouse.move(at.x, at.y);
		await page.mouse.down();
		await page.mouse.move(at.x + 3, at.y + 3, { steps: 2 });
		await page.mouse.up();
		expect(await page.evaluate(() => window.lab.clicks)).toEqual(['button:A1', 'row:A1']);
		expect(await events(page)).toEqual([]);

		// any further and it is a drag, which is not followed by a click
		await page.mouse.move(at.x, at.y);
		await page.mouse.down();
		await page.mouse.move(at.x + 7, at.y + 7, { steps: 3 });
		await page.mouse.up();
		await expectSettled(page);
		expect(await page.evaluate(() => window.lab.clicks)).toHaveLength(2);
		expect(await events(page)).toMatchObject([{ list: 'a', same: true }]);
	});

	test('form fields and what is marked to be ignored do not start a drag', async ({ page }) => {
		const list = cells(page, 'form');

		for (const part of [list.nth(0).getByLabel('Name'), list.nth(1).locator('[data-dnd-ignore]')]) {
			const at = await center(part);
			await page.mouse.move(at.x, at.y);
			await page.mouse.down();
			await page.mouse.move(at.x, at.y + 70, { steps: 5 });
			await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
			await page.mouse.up();
		}
		expect(await events(page)).toEqual([]);

		// the rest of those items does
		const text = await center(list.nth(0).locator('span'));
		await page.mouse.move(text.x, text.y);
		await page.mouse.down();
		await page.mouse.move(text.x, text.y + 70, { steps: 5 });
		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'form')).toEqual(['F2', 'F1', 'F3']);
	});

	test('an item can be dragged by a picture inside of it', async ({ page }) => {
		// which the browser would otherwise drag off by itself, taking the pointer with it
		const list = cells(page, 'form');
		const at = await center(list.nth(2).getByRole('img'));

		await page.mouse.move(at.x, at.y);
		await page.mouse.down();
		// a pixel at a time to begin with, as a hand does: that is when the browser starts
		for (let dy = 1; dy <= 10; ++dy) await page.mouse.move(at.x, at.y - dy);
		await page.mouse.move(at.x, at.y - 70, { steps: 6 });
		await expect(page.locator('[data-dnd-dragging]')).toHaveCount(1);
		await page.mouse.up();

		await expectSettled(page);
		expect(await texts(page, 'form')).toEqual(['F1', 'F3', 'F2']);
	});

	test('something inside of an item that keeps presses to itself does not drag the item', async ({
		page
	}) => {
		// whichever way it listens for them: with Svelte, or by itself
		const list = cells(page, 'form');
		const text = list.nth(2).locator('span');
		await text.evaluate((element) =>
			element.addEventListener('pointerdown', (event) => event.stopPropagation())
		);

		for (const part of [list.nth(1).locator('.stopper'), text]) {
			const at = await center(part);
			await page.mouse.move(at.x, at.y);
			await page.mouse.down();
			await page.mouse.move(at.x, at.y - 40, { steps: 5 });
			await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
			await page.mouse.up();
		}
		expect(await events(page)).toEqual([]);
	});

	test('an item that was pressed can still be picked up after another item was moved from code', async ({
		page
	}) => {
		const start = await center(cells(page, 'a').nth(1));
		await page.mouse.move(start.x, start.y);
		await page.mouse.down();
		// in another list, and over before the pointer moves
		expect(await page.evaluate(() => window.lab.move('b', 0, 1))).toBe(true);
		await expectSettled(page);

		await page.mouse.move(start.x, start.y + 8, { steps: 2 });
		await page.mouse.move(start.x, start.y + 50, { steps: 4 });
		await expect(page.locator('[data-dnd-dragging]')).toHaveText(/^A2/);
		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'a')).toEqual(['A1', 'A3', 'A2', 'A4', 'A5']);
	});

	test('a list still drags inside of something that keeps presses to itself', async ({ page }) => {
		await dragBy(page, cells(page, 'walled').nth(0), 0, 68);
		await expectSettled(page);

		expect(await texts(page, 'walled')).toEqual(['W2', 'W3', 'W1']);
	});
});

test.describe('lists inside of lists', () => {
	test('pressing an item of the inner list drags that item, and not the one around it', async ({
		page
	}) => {
		await dragBy(page, cells(page, 'inner-O1').nth(0), 0, 34);
		await expectSettled(page);

		expect(await events(page)).toMatchObject([
			{ list: 'inner-O1', to: { dropZoneID: 'inner-O1', index: 1 } }
		]);
		expect(await texts(page, 'inner-O1')).toEqual(['I2', 'I1', 'I3']);
		expect(await texts(page, 'outer')).toEqual(['O1', 'O2']);
	});

	test('pressing the item around it drags that one', async ({ page }) => {
		const columns = cells(page, 'outer');
		const from = await center(columns.nth(0).getByRole('heading'));
		const to = await center(columns.nth(1).getByRole('heading'));

		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(from.x + 8, from.y, { steps: 2 });
		await page.mouse.move(to.x + 20, to.y, { steps: 10 });
		await page.mouse.up();
		await expectSettled(page);

		expect(await events(page)).toMatchObject([
			{ list: 'outer', to: { dropZoneID: 'outer', index: 1 } }
		]);
		expect(await texts(page, 'outer')).toEqual(['O2', 'O1']);
		// what is in the columns went along with them
		await expect(cells(page, 'outer').nth(0).locator('[data-dnd-zone]')).toHaveAttribute(
			'data-dnd-zone',
			'inner-O2'
		);
	});

	test('the innermost list gets the item, unless another one has a higher priority', async ({
		page
	}) => {
		await page.evaluate(() => (window.lab.apply = false));
		const target = cells(page, 'inner-O2').nth(1);

		await dragOnto(page, cells(page, 'inner-O1').nth(0), target);
		await expectSettled(page);
		await page.evaluate(() => window.lab.set('outerPriority', 5));
		await dragOnto(page, cells(page, 'inner-O1').nth(0), target);
		await expectSettled(page);

		expect(await events(page)).toMatchObject([
			{ list: 'inner-O1', to: { dropZoneID: 'inner-O2' } },
			{ list: 'inner-O1', to: { dropZoneID: 'outer' } }
		]);
	});
});

test.describe('an app that misbehaves', () => {
	test('a drop handler that throws does not take the next drag down with it', async ({ page }) => {
		await page.evaluate(() => (window.lab.throwOnDrop = true));
		await dragBy(page, cells(page, 'a').nth(0), 0, 88);
		await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
		expect(complaints(page)).toEqual(['lab: the drop handler throws']);
		await expectSettled(page);

		// the handler threw before it got to move anything
		expect(await texts(page, 'a')).toEqual(['A1', 'A2', 'A3', 'A4', 'A5']);
		await dragBy(page, cells(page, 'a').nth(0), 0, 88);
		await expectSettled(page);
		expect(await texts(page, 'a')).toEqual(['A2', 'A3', 'A1', 'A4', 'A5']);

		// the promise of a move is settled all the same
		await page.evaluate(() => (window.lab.throwOnDrop = true));
		expect(await page.evaluate(() => window.lab.move('a', 0, 1))).toBe(true);
		expect(complaints(page)).toEqual(['lab: the drop handler throws']);
		await expectSettled(page);
	});

	test('a drop handler that throws when its item is taken away leaves the page standing', async ({
		page
	}) => {
		await pickUp(page, cells(page, 'a').nth(4), 0, -60);
		await page.evaluate(() => {
			window.lab.throwOnDrop = true;
			window.lab.removeLast('a');
		});

		// the drag is called off, and the list is told once the page is up to date
		await expect(cells(page, 'a')).toHaveCount(4);
		await expect.poll(() => events(page)).toMatchObject([{ list: 'a', same: true }]);
		expect(complaints(page)).toEqual(['lab: the drop handler throws']);
		await page.mouse.up();
		await expectSettled(page);

		await expect(page.locator('[data-dnd-zone]')).toHaveCount(13);
		await dragBy(page, cells(page, 'b').nth(0), 0, 44);
		await expectSettled(page);
		expect(await texts(page, 'b')).toEqual(['B2', 'B1', 'B3']);
	});

	test('allowDrop that throws is a list that does not take the item', async ({ page }) => {
		await page.evaluate(() => (window.lab.allow = 'throw'));

		await dragOnto(page, cells(page, 'a').nth(0), cells(page, 'b').nth(1));
		await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
		expect(complaints(page)).toEqual(['lab: allowDrop throws']);
		await expectSettled(page);

		expect(await events(page)).toMatchObject([{ list: 'a', to: undefined, same: false }]);
		expect(await texts(page, 'b')).toEqual(['B1', 'B2', 'B3']);
	});

	test('a list that refuses an item is not there as far as the drag goes', async ({ page }) => {
		await page.evaluate(() => (window.lab.allow = 'no'));
		const from = await center(cells(page, 'a').nth(0));
		const to = await center(cells(page, 'b').nth(1));

		await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
		await expect(zone(page, 'b')).not.toHaveAttribute('data-dnd-over');
		await page.mouse.up();
		await expectSettled(page);

		expect(await events(page)).toMatchObject([{ list: 'a', to: undefined, same: false }]);
	});

	test('a list without anything to render its items with says so', async ({ page }) => {
		expect(await page.evaluate(() => window.lab.mountWithoutChildren())).toContain(
			'{#snippet children({ index })}'
		);
	});
});

test.describe('lists that come and go', () => {
	test('a list that is taken off the page in the middle of a drag is not told about it', async ({
		page
	}) => {
		await pickUp(page, cells(page, 'a').nth(0), 0, 60);
		await page.evaluate(() => window.lab.show('a', false));
		await expect(zone(page, 'a')).toHaveCount(0);
		await page.mouse.up();
		await expectSettled(page);
		expect(await events(page)).toEqual([]);

		await page.evaluate(() => window.lab.show('a', true));
		await dragBy(page, cells(page, 'a').nth(0), 0, 88);
		await expectSettled(page);
		expect(await texts(page, 'a')).toEqual(['A2', 'A3', 'A1', 'A4', 'A5']);
	});

	test('an item on its way to a list that goes away stays where it came from', async ({ page }) => {
		const from = await center(cells(page, 'a').nth(0));
		const to = await center(cells(page, 'b').nth(1));

		await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
		await page.mouse.up();
		await page.evaluate(() => window.lab.show('b', false));
		await expectSettled(page);

		expect(await events(page)).toMatchObject([{ list: 'a', same: true }]);
		expect(await texts(page, 'a')).toEqual(['A1', 'A2', 'A3', 'A4', 'A5']);
	});

	test('move() to a list that goes away on the way there comes to nothing', async ({ page }) => {
		const moved = page.evaluate(() => window.lab.move('a', 0, 0, 'b'));
		await page.waitForTimeout(50);
		await page.evaluate(() => window.lab.show('b', false));

		expect(await moved).toBe(false);
		await expectSettled(page);
		expect(await events(page)).toMatchObject([{ list: 'a', same: true }]);
	});
});

test.describe('lists that change in the middle of a drag', () => {
	const dragging = (page: Page) => page.locator('[data-dnd-dragging]');
	/** How far down its list every item is, the one that is being dragged included */
	const tops = (page: Page, id: string) =>
		cells(page, id).evaluateAll((elements) => {
			const list = elements[0]?.parentElement;
			const top = (list?.getBoundingClientRect().y ?? 0) - (list?.scrollTop ?? 0);
			return elements.map((element) => Math.round(element.getBoundingClientRect().y - top));
		});

	test('a drop says where the item is by then, not where it was picked up', async ({ page }) => {
		const from = await center(cells(page, 'a').nth(1));
		const to = await center(cells(page, 'b').nth(1));

		await pickUp(page, cells(page, 'a').nth(1), to.x - from.x, to.y - from.y);
		await page.evaluate(() => window.lab.add('a'));
		await expect(cells(page, 'a')).toHaveCount(6);
		await expect(dragging(page)).toHaveText(/^A2/);
		await page.mouse.up();
		await expectSettled(page);

		expect(await events(page)).toEqual([
			{
				list: 'a',
				type: EventType.UserDrag,
				from: { dropZoneID: 'a', index: 2 },
				to: { dropZoneID: 'b', index: 1 },
				same: false,
				legacy: false
			}
		]);
		expect(await texts(page, 'a')).toEqual([expect.stringMatching(/^N/), 'A1', 'A3', 'A4', 'A5']);
		expect(await texts(page, 'b')).toEqual(['B1', 'A2', 'B2', 'B3']);
	});

	test('a copy is of the item that was pressed, wherever that is in its list by then', async ({
		page
	}) => {
		const from = await center(cells(page, 'copy').nth(1));
		const to = await center(cells(page, 'a').nth(1));

		await pickUp(page, cells(page, 'copy').nth(1), to.x - from.x, to.y - from.y);
		await page.evaluate(() => window.lab.add('copy'));
		await expect(cells(page, 'copy')).toHaveCount(4);
		await page.mouse.up();
		await expectSettled(page);

		expect(await events(page)).toMatchObject([
			{
				list: 'copy',
				type: EventType.UserCopy,
				from: { dropZoneID: 'copy', index: 2 },
				to: { dropZoneID: 'a', index: 1 }
			}
		]);
		expect(await texts(page, 'a')).toEqual(['A1', 'C2', 'A2', 'A3', 'A4', 'A5']);
	});

	test('a copy whose item is taken away goes with it', async ({ page }) => {
		const from = await center(cells(page, 'copy').nth(2));
		const to = await center(cells(page, 'a').nth(1));

		await pickUp(page, cells(page, 'copy').nth(2), to.x - from.x, to.y - from.y);
		await expect(page.locator('[data-dnd-copy]')).toHaveCount(1);
		await page.evaluate(() => window.lab.removeLast('copy'));

		await expect(page.locator('[data-dnd-copy]')).toHaveCount(0);
		await expect.poll(() => events(page)).toMatchObject([{ list: 'copy', same: true }]);
		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'a')).toEqual(['A1', 'A2', 'A3', 'A4', 'A5']);
	});

	test('a list without keys calls the drag off, as it cannot tell which item is held', async ({
		page
	}) => {
		await pickUp(page, cells(page, 'plain').nth(1), 0, 40);
		await expect(dragging(page)).toHaveCount(1);
		await page.evaluate(() => window.lab.add('plain'));

		await expect(cells(page, 'plain')).toHaveCount(4);
		await expect(dragging(page)).toHaveCount(0);
		await expect.poll(() => events(page)).toMatchObject([{ list: 'plain', same: true }]);
		await page.mouse.up();
		await expectSettled(page);

		// and the next drag is like any other
		await dragBy(page, cells(page, 'plain').nth(0), 0, 34);
		await expectSettled(page);
		expect(await texts(page, 'plain')).toEqual(['U1', expect.stringMatching(/^N/), 'U2', 'U3']);
	});

	test('a list that changes under an item from another list makes room where the item is held', async ({
		page
	}) => {
		const from = await center(cells(page, 'a').nth(0));
		const to = await center(cells(page, 'b').nth(1));

		await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
		await page.evaluate(() => window.lab.add('b'));
		await expect(cells(page, 'b')).toHaveCount(4);
		await expect(dragging(page)).toHaveText(/^A1/);
		// the pointer has not moved, the items under it have: one further down
		expect(await tops(page, 'b')).toEqual([0, 88, 132, 176]);

		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'b')).toEqual([expect.stringMatching(/^N/), 'A1', 'B1', 'B2', 'B3']);
	});

	test('a list without keys still takes an item from another list while it changes', async ({
		page
	}) => {
		// what is held over a list is not one of its items: there is nothing for it to mix up
		const from = await center(cells(page, 'a').nth(0));
		const to = await center(cells(page, 'plain').nth(1));

		await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
		await expect(zone(page, 'plain')).toHaveAttribute('data-dnd-over');
		await page.evaluate(() => window.lab.add('plain'));
		await expect(cells(page, 'plain')).toHaveCount(4);
		await expect(dragging(page)).toHaveText(/^A1/);

		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'plain')).toEqual([
			expect.stringMatching(/^N/),
			'A1',
			'U1',
			'U2',
			'U3'
		]);
	});

	test('a move from code is called off when its list changes on the way', async ({ page }) => {
		const moved = page.evaluate(() => window.lab.move('a', 0, 2));
		await page.waitForTimeout(50);
		await page.evaluate(() => window.lab.add('a'));

		// the index it was asked to move may no longer be the item that was meant
		expect(await moved).toBe(false);
		await expectSettled(page);
		expect(await events(page)).toMatchObject([{ list: 'a', same: true }]);
		expect(await texts(page, 'a')).toEqual([
			expect.stringMatching(/^N/),
			'A1',
			'A2',
			'A3',
			'A4',
			'A5'
		]);

		const removed = page.evaluate(() => window.lab.remove('a', 1));
		await page.waitForTimeout(50);
		await page.evaluate(() => window.lab.add('a'));
		expect(await removed).toBe(false);
		await expectSettled(page);
		expect(await texts(page, 'a')).toHaveLength(7);
	});

	test('a move from code still gets to a list that changes on the way', async ({ page }) => {
		// to between B1 and B2, which get a new item above them
		const moved = page.evaluate(() => window.lab.move('a', 0, 1, 'b'));
		await page.waitForTimeout(50);
		await page.evaluate(() => window.lab.add('b'));

		expect(await moved).toBe(true);
		await expectSettled(page);
		expect(await events(page)).toMatchObject([
			{ list: 'a', from: { dropZoneID: 'a', index: 0 }, to: { dropZoneID: 'b', index: 2 } }
		]);
		expect(await texts(page, 'b')).toEqual([expect.stringMatching(/^N/), 'B1', 'A1', 'B2', 'B3']);
	});

	test('items of any size are where they belong when their list changes under a drag', async ({
		page
	}) => {
		// the last of three, held where the second one was
		const held = await pickUp(page, cells(page, 'form').nth(2), 0, -70);
		await page.evaluate(() => window.lab.add('form'));
		await expect(cells(page, 'form')).toHaveCount(4);
		await expect(dragging(page)).toHaveText(/^F3/);
		expect(await tops(page, 'form')).toEqual([0, 128, 192, 58]);

		await page.mouse.move(held.x, held.y + 64, { steps: 4 });
		await page.waitForTimeout(300);
		expect(await tops(page, 'form')).toEqual([0, 64, 192, 122]);

		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'form')).toEqual([expect.stringMatching(/^N/), 'F1', 'F3', 'F2']);
		expect(await tops(page, 'form')).toEqual([0, 64, 128, 192]);
	});

	test('a list that is scrolled to its end stays there when it changes under a drag', async ({
		page
	}) => {
		await page.evaluate(() => window.lab.set('scrollSpeed', 0));
		const list = zone(page, 'long');
		await list.evaluate((element) => (element.scrollTop = element.scrollHeight));
		const scrolled = await list.evaluate((element) => element.scrollTop);
		expect(scrolled).toBeGreaterThan(0);

		// the last item, held two places up
		await pickUp(page, cells(page, 'long').nth(39), 0, -60);
		await page.evaluate(() => window.lab.add('long'));
		await expect(cells(page, 'long')).toHaveCount(41);
		await expect(dragging(page)).toHaveText('L40');
		expect(await list.evaluate((element) => element.scrollTop)).toBe(scrolled);

		// The new item is out of sight, at the top. What is in sight has moved down by one, so
		// the item is now held three places up from where it belongs.
		await page.mouse.up();
		await expectSettled(page);
		expect((await texts(page, 'long')).slice(36)).toEqual(['L36', 'L40', 'L37', 'L38', 'L39']);
	});

	for (const id of ['b', 'plain']) {
		test(`the list "${id}" can lose all of its items while an item from another list is held over it`, async ({
			page
		}) => {
			const from = await center(cells(page, 'a').nth(0));
			const to = await center(cells(page, id).nth(1));

			await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
			await expect(zone(page, id)).toHaveAttribute('data-dnd-over');
			await page.evaluate((list) => window.lab.empty(list), id);
			await expect(cells(page, id)).toHaveCount(0);
			await page.waitForTimeout(250);

			// still in the hand, over a list that has room for it and nothing else
			await expect(dragging(page)).toHaveText(/^A1/);
			await expect(zone(page, id).locator('[data-dnd-placeholder]')).toHaveCount(1);

			await page.mouse.up();
			await expectSettled(page);
			expect(await events(page)).toMatchObject([
				{ list: 'a', to: { dropZoneID: id, index: 0 }, same: false }
			]);
			expect(await texts(page, id)).toEqual(['A1']);
		});
	}

	test('a list that is emptied does not keep the other lists from being looked at', async ({
		page
	}) => {
		const from = await center(cells(page, 'b').nth(1));
		const to = await center(cells(page, 'a').nth(1));

		// held over a list that loses its items in the same go that its own list gets one
		await pickUp(page, cells(page, 'b').nth(1), to.x - from.x, to.y - from.y);
		await page.evaluate(() => {
			window.lab.empty('a');
			window.lab.add('b');
		});
		await expect(cells(page, 'b')).toHaveCount(4);
		await page.waitForTimeout(250);

		// the others of its own list are one after the other, around the new one
		await expect(dragging(page)).toHaveText(/^B2/);
		expect((await tops(page, 'b')).filter((_, index) => index !== 2)).toEqual([0, 44, 88]);

		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'a')).toEqual(['B2']);
		expect(await texts(page, 'b')).toEqual([expect.stringMatching(/^N/), 'B1', 'B3']);
	});

	test('the items of a list are told where the dragged item is in the list as it is by then', async ({
		page
	}) => {
		// the last of four, held where the second one is
		await pickUp(page, cells(page, 'look').nth(3), 0, -60);
		await page.evaluate(() => {
			window.lab.given.length = 0;
			window.lab.removeAt('look', 0);
		});
		await expect(cells(page, 'look')).toHaveCount(3);
		await expect(dragging(page)).toHaveText('K4');

		// Every time one of them was rendered since, the index it was given was that of K4. The
		// index from before the change is one that the list no longer has: looking that up in
		// the data, as these items do, would have been the end of the page.
		const given = await page.evaluate(() => window.lab.given);
		expect(given.length).toBeGreaterThan(0);
		expect(given.filter((line) => !/^(K4\*|K[23]):K4$/.test(line))).toEqual([]);

		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'look')).toEqual(['K2', 'K4', 'K3']);
	});

	test('the items of the list an item is held over are told where it is in its own list by then', async ({
		page
	}) => {
		const from = await center(cells(page, 'a').nth(4));
		const to = await center(cells(page, 'look').nth(1));

		await pickUp(page, cells(page, 'a').nth(4), to.x - from.x, to.y - from.y);
		await expect(zone(page, 'look')).toHaveAttribute('data-dnd-over');
		await page.evaluate(() => {
			window.lab.given.length = 0;
			window.lab.removeAt('a', 0);
		});
		await expect(cells(page, 'a')).toHaveCount(4);
		await expect(dragging(page)).toHaveText(/^A5/);

		// it is still A5 that they find with the index they are given, now one less than it was
		expect(
			await cells(page, 'look').evaluateAll((elements) =>
				elements.map((element) => element.querySelector('.cell')?.getAttribute('data-held'))
			)
		).toEqual(['A5', 'A5', 'A5', 'A5']);
		const given = await page.evaluate(() => window.lab.given);
		expect(given.filter((line) => !/^K\d:A5$/.test(line))).toEqual([]);

		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'look')).toContain('A5');
		expect(await texts(page, 'a')).toEqual(['A2', 'A3', 'A4']);
	});

	test('a list whose itemSize changes keeps room of the new size for the item that is held', async ({
		page
	}) => {
		// the second of four, held a little below its place
		await pickUp(page, cells(page, 'look').nth(1), 0, 6);
		await page.evaluate(() => window.lab.set('lookSize', 50));
		await page.waitForTimeout(300);

		// every item is 50px high now, and so is the room that is kept for the one in the hand
		expect((await tops(page, 'look')).filter((_, index) => index !== 1)).toEqual([0, 100, 150]);
		expect((await dragging(page).boundingBox())?.height).toBeCloseTo(50);

		await page.mouse.up();
		await expectSettled(page);
		expect(await tops(page, 'look')).toEqual([0, 50, 100, 150]);
	});

	test('an item whose list is given another itemSize while it is over another list is as big as the items there', async ({
		page
	}) => {
		// the second item of "look", held between the first two of "a", where items are 44px
		const from = await center(cells(page, 'look').nth(1));
		const to = await center(cells(page, 'a').nth(1));
		await pickUp(page, cells(page, 'look').nth(1), to.x - from.x, to.y - from.y - 22);
		await expect(zone(page, 'a')).toHaveAttribute('data-dnd-over');
		await page.evaluate(() => window.lab.set('lookSize', 60));
		await page.waitForTimeout(350);

		// its own list writes the new size on its items, the one in the hand included
		expect((await cells(page, 'look').nth(0).boundingBox())?.height).toBeCloseTo(60);
		expect((await dragging(page).boundingBox())?.height).toBeCloseTo(44);
		const held = await tops(page, 'a');

		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'a')).toEqual(['A1', 'K2', 'A2', 'A3', 'A4', 'A5']);
		// the others are where they were while it was held: the room was that of the item
		expect((await tops(page, 'a')).filter((_, index) => index !== 1)).toEqual(held);
	});

	test('a list that stops saying how long its items are, and says so again, keeps the right room', async ({
		page
	}) => {
		// the second of four, held a little below its place
		await pickUp(page, cells(page, 'look').nth(1), 0, 6);
		await page.evaluate(() => window.lab.set('lookSize', 60));
		await page.waitForTimeout(300);
		expect((await tops(page, 'look')).filter((_, index) => index !== 1)).toEqual([0, 120, 180]);

		// without an itemSize an item is as high as what is in it: 34px here
		await page.evaluate(() => window.lab.set('lookSize'));
		await page.waitForTimeout(300);
		expect((await tops(page, 'look')).filter((_, index) => index !== 1)).toEqual([0, 68, 102]);
		expect((await dragging(page).boundingBox())?.height).toBeCloseTo(34);

		await page.evaluate(() => window.lab.set('lookSize', 50));
		await page.waitForTimeout(300);
		expect((await tops(page, 'look')).filter((_, index) => index !== 1)).toEqual([0, 100, 150]);
		expect((await dragging(page).boundingBox())?.height).toBeCloseTo(50);

		await page.mouse.up();
		await expectSettled(page);
		expect(await tops(page, 'look')).toEqual([0, 50, 100, 150]);
	});

	test('the item that is held keeps the look of a dragged item while its list is measured again', async ({
		page
	}) => {
		// a page that shows what is dragged a little bigger, which is not the size of the item
		await page.addStyleTag({ content: '[data-dnd-dragging] { scale: 1.2; }' });
		await pickUp(page, cells(page, 'a').nth(1), 0, 6);
		await page.evaluate(() => {
			const held = document.querySelector('[data-dnd-dragging]')!;
			const seen = window as unknown as { flips: number };
			seen.flips = 0;
			new MutationObserver((records) => (seen.flips += records.length)).observe(held, {
				attributes: true,
				attributeFilter: ['data-dnd-dragging']
			});
			window.lab.add('a');
		});
		await expect(cells(page, 'a')).toHaveCount(6);
		await page.waitForTimeout(250);

		// never without the attribute: an animation that goes by it would start all over
		expect(await page.evaluate(() => (window as unknown as { flips: number }).flips)).toBe(0);
		// and the room in the list is that of the item, not of what it looks like in the hand
		expect((await tops(page, 'a')).filter((_, index) => index !== 2)).toEqual([
			0, 88, 132, 176, 220
		]);
		expect(
			await zone(page, 'a')
				.locator('[data-dnd-placeholder]')
				.evaluate((filler) => filler.getBoundingClientRect().height)
		).toBe(44);

		await page.mouse.up();
		await expectSettled(page);
	});

	test('a list without keys does not notice a change that leaves it as long as it was', async ({
		page
	}) => {
		// which is what a keyFn is for: the item in the hand is another one all of a sudden
		await pickUp(page, cells(page, 'plain').nth(0), 0, 40);
		await expect(dragging(page)).toHaveText('U1');
		await page.evaluate(() => {
			window.lab.add('plain');
			window.lab.removeLast('plain');
		});
		await expect(dragging(page)).toHaveText(/^N/);

		await page.mouse.up();
		await expectSettled(page);
		expect(await events(page)).toMatchObject([
			{ list: 'plain', from: { index: 0 }, to: { index: 1 }, same: false }
		]);
	});

	test('a press on an item of a list without keys comes to nothing when that list changes', async ({
		page
	}) => {
		const start = await center(cells(page, 'plain').nth(1));
		await page.mouse.move(start.x, start.y);
		await page.mouse.down();
		await page.evaluate(() => window.lab.add('plain'));
		await expect(cells(page, 'plain')).toHaveCount(4);

		// what is under the pointer now is not the item that was pressed
		await page.mouse.move(start.x, start.y + 8, { steps: 2 });
		await page.mouse.move(start.x, start.y + 40, { steps: 4 });
		await expect(dragging(page)).toHaveCount(0);
		await page.mouse.up();
		await expectSettled(page);
		expect(await events(page)).toEqual([]);

		// and the next press is like any other
		await dragBy(page, cells(page, 'plain').nth(0), 0, 34);
		await expectSettled(page);
		expect(await texts(page, 'plain')).toEqual(['U1', expect.stringMatching(/^N/), 'U2', 'U3']);
	});

	/**
	 * Have a list change while an item that was let go of is still on its way: a moment after
	 * the button comes up, `times` items are added to the front of the list, each one right
	 * after the one before and before the page has caught up. Returns what tells, once that is
	 * done, whether the item was still on its way then.
	 */
	async function addOnTheWay(page: Page, id: string, times = 1): Promise<() => Promise<boolean>> {
		await page.evaluate(
			([list, count]) => {
				const seen = window as unknown as { onTheWay: Promise<boolean> };
				seen.onTheWay = new Promise((resolve) => {
					const add = (left: number) => {
						window.lab.add(list);
						if (left > 1) void Promise.resolve().then(() => add(left - 1));
					};
					const go = () =>
						setTimeout(() => {
							resolve(document.querySelectorAll('[data-dnd-dragging]').length > 0);
							add(count);
						}, 40);
					window.addEventListener('pointerup', go, { capture: true, once: true });
				});
			},
			[id, times] as const
		);

		return () =>
			page.evaluate(() => (window as unknown as { onTheWay: Promise<boolean> }).onTheWay);
	}

	test('an item on its way to a list that changes twice in a row lands where it was dropped', async ({
		page
	}) => {
		const from = await center(cells(page, 'a').nth(0));
		const to = await center(cells(page, 'b').nth(1));

		// let go between B1 and B2, which get two items above them while it is on its way
		await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
		const onTheWay = await addOnTheWay(page, 'b', 2);
		await page.mouse.up();
		expect(await onTheWay()).toBe(true);
		await expectSettled(page);

		expect(await texts(page, 'b')).toEqual([
			expect.stringMatching(/^N/),
			expect.stringMatching(/^N/),
			'B1',
			'A1',
			'B2',
			'B3'
		]);
	});

	test('an item on its way is still the one that moves when its own list changes twice in a row', async ({
		page
	}) => {
		const from = await center(cells(page, 'a').nth(0));
		const to = await center(cells(page, 'b').nth(1));

		await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
		const onTheWay = await addOnTheWay(page, 'a', 2);
		await page.mouse.up();
		expect(await onTheWay()).toBe(true);
		await expectSettled(page);

		expect(await texts(page, 'b')).toEqual(['B1', 'A1', 'B2', 'B3']);
		expect(await texts(page, 'a')).toEqual([
			expect.stringMatching(/^N/),
			expect.stringMatching(/^N/),
			'A2',
			'A3',
			'A4',
			'A5'
		]);
	});

	test('an item on its way to a list without keys lands at the index it was dropped at', async ({
		page
	}) => {
		const from = await center(cells(page, 'a').nth(0));
		const to = await center(cells(page, 'plain').nth(1));

		// let go between U1 and U2, which get an item above them while it is on its way
		await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
		await expect(zone(page, 'plain')).toHaveAttribute('data-dnd-over');
		const onTheWay = await addOnTheWay(page, 'plain');
		await page.mouse.up();
		expect(await onTheWay()).toBe(true);
		await expectSettled(page);

		// a list without keys cannot tell which of its items it was dropped in front of
		expect(await texts(page, 'plain')).toEqual([
			expect.stringMatching(/^N/),
			'A1',
			'U1',
			'U2',
			'U3'
		]);
	});

	test('the lists are looked at again when another list leaves the page', async ({ page }) => {
		const from = await center(cells(page, 'a').nth(0));
		const to = await center(cells(page, 'copy').nth(1));

		// Held over "copy", which moves to where "b" was when that list goes: out from under
		// the item, and with a pointer that does not move.
		await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
		await expect(zone(page, 'copy')).toHaveAttribute('data-dnd-over');
		// with the lists done making room, so that nothing is looking at them any more
		await page.waitForTimeout(300);
		await page.evaluate(() => window.lab.show('b', false));

		// What is under the item now is a list of another group: it is over nothing. That is
		// seen within a frame or two, and not only when the pointer moves again.
		await page.waitForTimeout(150);
		expect(await page.locator('[data-dnd-zone="copy"][data-dnd-over]').count()).toBe(0);
		await page.mouse.up();
		await expectSettled(page);
		expect((await events(page)).map(({ list, to: went }) => ({ list, went }))).toEqual([
			{ list: 'a', went: undefined }
		]);
	});

	test('a list can go, together with the data it is about, while one of its items is held', async ({
		page
	}) => {
		// The second column of the nested lists goes, with the list in it. The lists before it on
		// the page look at the drag, and with that at a list that can no longer say anything.
		await pickUp(page, cells(page, 'inner-O2').nth(1), 0, 6);
		await expect(dragging(page)).toHaveText('J2');
		await page.evaluate(() => window.lab.removeAt('outer', 1));

		await expect(zone(page, 'inner-O2')).toHaveCount(0);
		await expect(dragging(page)).toHaveCount(0);
		await page.mouse.up();
		await expectSettled(page);
		// a list that has left has nobody to tell
		expect(await events(page)).toEqual([]);

		// and the page is as good as it was
		await dragBy(page, cells(page, 'a').nth(0), 0, 88);
		await expectSettled(page);
		expect(await texts(page, 'a')).toEqual(['A2', 'A3', 'A1', 'A4', 'A5']);
	});

	test('an item stays in the hand when the list in front of its own goes with its data', async ({
		page
	}) => {
		// The first column goes: the list of the item is now the first one, and what it is given
		// goes by where its column is. Until the page has got to it, that is nowhere.
		await pickUp(page, cells(page, 'inner-O2').nth(1), 0, 6);
		await page.evaluate(() => window.lab.removeAt('outer', 0));
		await expect(zone(page, 'inner-O1')).toHaveCount(0);
		await page.waitForTimeout(250);
		await expect(dragging(page)).toHaveText('J2');

		// its list is where the other one was: back over it, and let go in front of J1
		const to = await center(cells(page, 'inner-O2').nth(0));
		await page.mouse.move(to.x, to.y - 10, { steps: 6 });
		await expect(zone(page, 'inner-O2')).toHaveAttribute('data-dnd-over');
		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'inner-O2')).toEqual(['J2', 'J1', 'J3']);
	});

	test('the items of another list are told an index that the list an item is held over has room for', async ({
		page
	}) => {
		const from = await center(cells(page, 'look').nth(0));
		const to = await center(cells(page, 'plain').nth(2));

		// held below the last item of "plain", which comes after "look" on the page
		await pickUp(page, cells(page, 'look').nth(0), to.x - from.x, to.y - from.y + 30);
		await expect(zone(page, 'plain')).toHaveAttribute('data-dnd-over');
		await page.evaluate(() => {
			window.lab.given.length = 0;
			window.lab.beyond.length = 0;
			window.lab.removeLast('plain');
			window.lab.removeLast('plain');
		});
		await expect(cells(page, 'plain')).toHaveCount(1);
		await page.waitForTimeout(250);

		// The items of "look" were rendered again, before the engine had heard that "plain" got
		// shorter. What they were given as the place of the item is a place that list has.
		expect((await page.evaluate(() => window.lab.given)).length).toBeGreaterThan(0);
		expect(await page.evaluate(() => window.lab.beyond)).toEqual([]);

		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'plain')).toEqual(['U1', 'K1']);
	});

	test('a list that refused an item is asked again when it has changed', async ({ page }) => {
		const from = await center(cells(page, 'a').nth(0));
		const to = await center(cells(page, 'b').nth(1));

		await page.evaluate(() => (window.lab.allow = 'no'));
		await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
		await page.waitForTimeout(300);
		expect(await page.locator('[data-dnd-zone="b"][data-dnd-over]').count()).toBe(0);

		// it would take the item now, and says so when it is asked: which a change to it calls for
		await page.evaluate(() => {
			window.lab.allow = 'yes';
			window.lab.add('b');
		});
		await expect(zone(page, 'b')).toHaveAttribute('data-dnd-over');

		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'b')).toContain('A1');
	});

	test('a list is asked about the item that is held, also when its list changes twice in a row', async ({
		page
	}) => {
		const from = await center(cells(page, 'a').nth(1));
		const to = await center(cells(page, 'b').nth(1));

		await pickUp(page, cells(page, 'a').nth(1), to.x - from.x, to.y - from.y);
		await expect(zone(page, 'b')).toHaveAttribute('data-dnd-over');
		// the second change is made before the page has caught up with the first
		await page.evaluate(() => {
			window.lab.asked.length = 0;
			window.lab.add('a');
			void Promise.resolve().then(() => window.lab.add('a'));
		});
		await expect(cells(page, 'a')).toHaveCount(7);
		await page.waitForTimeout(250);

		// "b" looks the item up in the data with the index it is asked about: always the held one
		const asked = await page.evaluate(() => window.lab.asked);
		expect(asked.length).toBeGreaterThan(0);
		expect(asked.filter((text) => text !== 'A2')).toEqual([]);

		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'b')).toEqual(['B1', 'A2', 'B2', 'B3']);
	});

	test('a move from code that is called off says where its item is by then', async ({ page }) => {
		const moved = await page.evaluate(async () => {
			const asked = window.lab.move('a', 0, 3);
			await new Promise((resolve) => setTimeout(resolve, 60));
			window.lab.add('a');
			return asked;
		});
		await expectSettled(page);

		// called off, with A1 the second item of its list now
		expect(moved).toBe(false);
		expect(await events(page)).toMatchObject([
			{ list: 'a', type: EventType.Programmatic, from: { dropZoneID: 'a', index: 1 }, same: true }
		]);
		expect((await texts(page, 'a'))[1]).toBe('A1');
	});

	test('move() to where the item already is resolves to false, after a drop that says so', async ({
		page
	}) => {
		expect(await page.evaluate(() => window.lab.move('a', 2, 2))).toBe(false);
		await expectSettled(page);

		expect(await events(page)).toMatchObject([
			{ list: 'a', type: EventType.Programmatic, from: { dropZoneID: 'a', index: 2 }, same: true }
		]);
		expect(await texts(page, 'a')).toEqual(['A1', 'A2', 'A3', 'A4', 'A5']);
	});

	test('a list without keys keeps its item in the hand when only the size of its items changes', async ({
		page
	}) => {
		await pickUp(page, cells(page, 'plain').nth(1), 0, 6);
		await expect(dragging(page)).toHaveText('U2');
		await page.evaluate(() => window.lab.set('plainSize', 44));
		await page.waitForTimeout(250);

		// as long as it was: the item at that index is still taken to be the one in the hand
		await expect(dragging(page)).toHaveText('U2');
		expect((await tops(page, 'plain')).filter((_, index) => index !== 1)).toEqual([0, 88]);

		await page.mouse.up();
		await expectSettled(page);
		expect(await events(page)).toMatchObject([{ list: 'plain', from: { index: 1 }, same: true }]);
	});

	test('a press on an item of a list without keys holds when only the size of its items changes', async ({
		page
	}) => {
		const start = await center(cells(page, 'plain').nth(1));
		await page.mouse.move(start.x, start.y);
		await page.mouse.down();
		await page.evaluate(() => window.lab.set('plainSize', 44));
		await page.waitForTimeout(100);

		await page.mouse.move(start.x, start.y + 8, { steps: 2 });
		await page.mouse.move(start.x, start.y + 20, { steps: 4 });
		await expect(dragging(page)).toHaveText('U2');
		await page.mouse.up();
		await expectSettled(page);
	});

	test('a drag that an item kept speaks of its own move, also when that is over', async ({
		page
	}) => {
		// K2 goes from the second place to the third, and an item of its list keeps what it is given
		await dragBy(page, cells(page, 'look').nth(1), 0, 34);
		await expectSettled(page);
		expect(await events(page)).toMatchObject([
			{ list: 'look', from: { index: 1 }, to: { index: 2 }, same: false }
		]);
		expect(await page.evaluate(() => window.lab.kept?.sourceIndex)).toBe(1);

		// with another item of the list on the move, it is not about that one
		await pickUp(page, cells(page, 'look').nth(3), 0, -6);
		await expect(dragging(page)).toHaveText('K4');
		expect(await page.evaluate(() => window.lab.kept?.sourceIndex)).toBe(1);
		await page.mouse.up();
		await expectSettled(page);
	});
});

test.describe('scrolling', () => {
	const scrollTop = (page: Page) => zone(page, 'long').evaluate((element) => element.scrollTop);

	/** Pick the first item of the long list up and hold it just above the bottom of the list */
	async function holdAtTheBottom(page: Page): Promise<void> {
		const list = (await zone(page, 'long').boundingBox())!;
		await pickUp(page, cells(page, 'long').nth(0), 0, list.height - 30);
	}

	test('scrollSpeed is how fast a list scrolls', async ({ page }) => {
		await holdAtTheBottom(page);
		await expect.poll(() => scrollTop(page)).toBeGreaterThan(200);
		await page.mouse.up();
		await expectSettled(page);
	});

	test('a list with a scrollSpeed of 0 stays where it is', async ({ page }) => {
		await page.evaluate(() => window.lab.set('scrollSpeed', 0));
		await holdAtTheBottom(page);
		await page.waitForTimeout(500);
		expect(await scrollTop(page)).toBe(0);
		await page.mouse.up();
		await expectSettled(page);
	});
});

test.describe('touch', () => {
	test.use({ hasTouch: true });

	interface Finger extends Point {
		id: number;
	}

	async function touches(page: Page) {
		const client = await page.context().newCDPSession(page);

		return (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', fingers: Finger[]) =>
			client.send('Input.dispatchTouchEvent', {
				type,
				touchPoints: fingers.map(({ x, y, id }) => ({ x: Math.round(x), y: Math.round(y), id }))
			});
	}

	test('an item can be dragged while another finger rests on the screen', async ({ page }) => {
		const touch = await touches(page);
		const resting = { x: 600, y: 700, id: 0 };
		const from = await center(cells(page, 'a').nth(0));

		await touch('touchStart', [resting]);
		await touch('touchStart', [resting, { ...from, id: 1 }]);
		for (let step = 1; step <= 8; ++step) {
			await touch('touchMove', [resting, { x: from.x, y: from.y + step * 11, id: 1 }]);
		}
		await touch('touchEnd', [resting]);
		await touch('touchEnd', []);

		await expectSettled(page);
		expect(await texts(page, 'a')).toEqual(['A2', 'A3', 'A1', 'A4', 'A5']);
	});

	test('a touch that the browser takes over puts the item back', async ({ page }) => {
		const touch = await touches(page);
		const from = await center(cells(page, 'a').nth(0));

		await touch('touchStart', [{ ...from, id: 0 }]);
		for (let step = 1; step <= 8; ++step) {
			await touch('touchMove', [{ x: from.x, y: from.y + step * 11, id: 0 }]);
		}
		await expect(page.locator('[data-dnd-dragging]')).toHaveCount(1);
		await touch('touchCancel', []);

		await expectSettled(page);
		expect(await events(page)).toMatchObject([{ list: 'a', same: true }]);
		expect(await texts(page, 'a')).toEqual(['A1', 'A2', 'A3', 'A4', 'A5']);
	});
});

test.describe('inside of a custom element', () => {
	test.beforeEach(async ({ page }) => {
		await open(page, '?shadow');
		// the page itself cannot see the lists
		expect(await page.evaluate(() => document.querySelectorAll('[data-dnd-zone]').length)).toBe(0);
	});

	test('items can be dragged within a list and to another one', async ({ page }) => {
		await dragBy(page, cells(page, 'a').nth(0), 0, 88);
		await expectSettled(page);
		expect(await texts(page, 'a')).toEqual(['A2', 'A3', 'A1', 'A4', 'A5']);

		const from = await center(cells(page, 'a').nth(0));
		const to = await center(cells(page, 'b').nth(1));
		await pickUp(page, cells(page, 'a').nth(0), to.x - from.x, to.y - from.y);
		await expect(zone(page, 'b')).toHaveAttribute('data-dnd-over', '');
		await page.mouse.up();
		await expectSettled(page);
		expect(await texts(page, 'b')).toEqual(['B1', 'A2', 'B2', 'B3']);
	});

	test('the copy of an item looks like the item', async ({ page }) => {
		const original = cells(page, 'copy').nth(0);
		const background = () =>
			page
				.locator('[data-dnd-copy] .cell')
				.evaluate((element) => getComputedStyle(element).backgroundColor);
		const from = await center(original);
		const to = await center(cells(page, 'a').nth(1));

		await pickUp(page, original, to.x - from.x, to.y - from.y);
		expect(await background()).toBe('rgb(144, 186, 238)');
		await page.mouse.up();

		await expectSettled(page);
		expect(await texts(page, 'a')).toEqual(['A1', 'C1', 'A2', 'A3', 'A4', 'A5']);
	});

	test('a button that moves its item keeps the focus', async ({ page }) => {
		const button = cells(page, 'a').nth(0).getByRole('button');
		await button.focus();
		expect(await page.evaluate(() => window.lab.move('a', 0, 2))).toBe(true);

		await expectSettled(page);
		await expect(cells(page, 'a').nth(2).getByRole('button')).toBeFocused();
	});
});
