import { expect, test, type Locator, type Page } from '@playwright/test';
import {
	center,
	clickWithoutMouse,
	dragBy,
	dragOnto,
	expectSettled,
	items,
	open,
	pickUp,
	zone
} from './helpers';

const inbox = (page: Page) => items(zone(page, 'inbox'));
const later = (page: Page) => items(zone(page, 'later'));
const button = (page: Page, name: string) => page.getByRole('button', { name });
const showLater = (page: Page) => page.getByLabel('Show the Later list');
const dragging = (page: Page) => page.locator('[data-dnd-dragging]');

test.beforeEach(async ({ page }) => {
	await open(page, 'live');
});

/**
 * Have the page press one of its buttons a moment after the mouse button comes up, while the
 * item that was let go of is still on its way. Returns what tells, once that is done, whether
 * the item was indeed still on its way: a test of what happens then is not to pass without it.
 */
async function pressOnTheWay(page: Page, name: string): Promise<() => Promise<boolean>> {
	await page.evaluate((label) => {
		const seen = window as unknown as { onTheWay: Promise<boolean> };
		seen.onTheWay = new Promise((resolve) => {
			const press = () =>
				setTimeout(() => {
					resolve(document.querySelectorAll('[data-dnd-dragging]').length > 0);
					[...document.querySelectorAll('button')]
						.find((candidate) => candidate.textContent?.trim() === label)
						?.click();
				}, 40);
			window.addEventListener('pointerup', press, { capture: true, once: true });
		});
	}, name);

	return () => page.evaluate(() => (window as unknown as { onTheWay: Promise<boolean> }).onTheWay);
}

/** How far down its list every item is, the one that is being dragged included */
const tops = (list: Locator) =>
	list.evaluateAll((elements) => {
		const top = elements[0]?.parentElement?.getBoundingClientRect().y ?? 0;
		return elements.map((element) => Math.round(element.getBoundingClientRect().y - top));
	});

test('a drag carries on when an item is added to its list', async ({ page }) => {
	const held = await pickUp(page, inbox(page).nth(0), 0, 60);
	await clickWithoutMouse(button(page, 'Receive a message'));

	// still in the hand, with the new message above it and room for it among the others
	await expect(inbox(page)).toHaveText(['Message 4', 'Message 3', 'Message 2', 'Message 1']);
	await expect(dragging(page)).toHaveText('Message 3');
	expect(await tops(inbox(page))).toEqual([0, 60, 88, 132]);

	// and the drag is like any other from there
	await page.mouse.move(held.x, held.y + 44, { steps: 4 });
	await page.mouse.up();
	await expect(inbox(page)).toHaveText(['Message 4', 'Message 2', 'Message 3', 'Message 1']);
	await expectSettled(page);
	expect(await tops(inbox(page))).toEqual([0, 44, 88, 132]);
});

test('a drag carries on when its list is put in another order', async ({ page }) => {
	await pickUp(page, inbox(page).nth(0), 0, 60);
	await clickWithoutMouse(button(page, 'Reverse the inbox'));

	// the message that is held was the first and is now the last, where it is held is the middle
	await expect(inbox(page)).toHaveText(['Message 1', 'Message 2', 'Message 3']);
	await expect(dragging(page)).toHaveText('Message 3');
	expect(await tops(inbox(page))).toEqual([0, 88, 60]);

	await page.mouse.up();
	await expect(inbox(page)).toHaveText(['Message 1', 'Message 3', 'Message 2']);
	await expectSettled(page);
});

test('the item that is held is the one that is dropped, wherever it is in its list by then', async ({
	page
}) => {
	const from = await center(inbox(page).nth(1));
	const to = await center(zone(page, 'later'));

	await pickUp(page, inbox(page).nth(1), to.x - from.x, to.y - from.y);
	await clickWithoutMouse(button(page, 'Receive a message'));
	await clickWithoutMouse(button(page, 'Receive a message'));
	await expect(inbox(page)).toHaveCount(5);
	await expect(dragging(page)).toHaveText('Message 2');
	// the others have closed the gap it left, which is two further down than it was
	expect((await tops(inbox(page))).filter((_, index) => index !== 3)).toEqual([0, 44, 88, 132]);

	await page.mouse.up();
	await expect(later(page)).toHaveText(['Message 2']);
	await expect(inbox(page)).toHaveText(['Message 5', 'Message 4', 'Message 3', 'Message 1']);
	await expectSettled(page);
});

test('an item that was pressed is the one that is picked up, also when its list has changed', async ({
	page
}) => {
	const start = await center(inbox(page).nth(0));
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await clickWithoutMouse(button(page, 'Receive a message'));
	await expect(inbox(page)).toHaveCount(4);

	// the new message is under the pointer now, the one that was pressed comes along all the same
	await page.mouse.move(start.x, start.y + 8, { steps: 2 });
	await page.mouse.move(start.x, start.y + 100, { steps: 8 });
	await expect(dragging(page)).toHaveText('Message 3');

	await page.mouse.up();
	await expect(inbox(page)).toHaveText(['Message 4', 'Message 2', 'Message 3', 'Message 1']);
	await expectSettled(page);
});

test('a drag is called off when the item itself is deleted', async ({ page }) => {
	await pickUp(page, inbox(page).nth(2), 0, -60);
	await clickWithoutMouse(button(page, 'Delete the oldest'));

	await expect(inbox(page)).toHaveText(['Message 3', 'Message 2']);
	await expectSettled(page);
	await page.mouse.up();

	await dragBy(page, inbox(page).nth(0), 0, 50);
	await expect(inbox(page)).toHaveText(['Message 2', 'Message 3']);
	await expectSettled(page);
});

test('a list can be taken off the page while an item is held over it', async ({ page }) => {
	const from = await center(inbox(page).nth(1));
	const to = await center(zone(page, 'later'));

	await pickUp(page, inbox(page).nth(1), to.x - from.x, to.y - from.y);
	await clickWithoutMouse(showLater(page));
	await expect(zone(page, 'later')).toHaveCount(0);

	// with the list gone, the item is over nothing and goes back where it came from
	await page.mouse.move(to.x + 5, to.y + 5, { steps: 2 });
	await page.mouse.up();
	await expectSettled(page);
	await expect(inbox(page)).toHaveText(['Message 3', 'Message 2', 'Message 1']);
});

test('a list can be taken off the page while one of its items is dragged', async ({ page }) => {
	await dragOnto(page, inbox(page).nth(0), zone(page, 'later'));
	await expect(later(page)).toHaveText(['Message 3']);
	await expectSettled(page);

	await pickUp(page, later(page).nth(0), 0, 100);
	await clickWithoutMouse(showLater(page));
	await expect(zone(page, 'later')).toHaveCount(0);
	await page.mouse.up();
	await expectSettled(page);

	// nothing was lost, and nothing is stuck
	await clickWithoutMouse(showLater(page));
	await expect(later(page)).toHaveText(['Message 3']);
	await dragBy(page, inbox(page).nth(0), 0, 50);
	await expect(inbox(page)).toHaveText(['Message 1', 'Message 2']);
	await expectSettled(page);
});

test('a list that changes while an item is held over it makes room afresh', async ({ page }) => {
	await dragOnto(page, inbox(page).nth(0), zone(page, 'later'));
	await expect(later(page)).toHaveText(['Message 3']);
	await expectSettled(page);

	const from = await center(later(page).nth(0));
	const to = await center(inbox(page).nth(0));
	await pickUp(page, later(page).nth(0), to.x - from.x, to.y - from.y);
	await clickWithoutMouse(button(page, 'Receive a message'));
	await expect(inbox(page)).toHaveText(['Message 4', 'Message 2', 'Message 1']);

	// one item further down than before, between the new message and the old ones
	await page.mouse.move(to.x, to.y + 44, { steps: 4 });
	await page.mouse.up();
	await expect(inbox(page)).toHaveText(['Message 4', 'Message 3', 'Message 2', 'Message 1']);
	await expect(later(page)).toHaveCount(0);
	await expectSettled(page);
});

test('a drag carries on when the items around the one that is held change places', async ({
	page
}) => {
	// the middle one of three stays the middle one, the other two swap
	await pickUp(page, inbox(page).nth(1), 0, 20);
	await clickWithoutMouse(button(page, 'Reverse the inbox'));

	await expect(inbox(page)).toHaveText(['Message 1', 'Message 2', 'Message 3']);
	await expect(dragging(page)).toHaveText('Message 2');
	expect(await tops(inbox(page))).toEqual([0, 64, 88]);

	// let go where it is, which is still its own place
	await page.mouse.up();
	await expect(inbox(page)).toHaveText(['Message 1', 'Message 2', 'Message 3']);
	await expectSettled(page);
	expect(await tops(inbox(page))).toEqual([0, 44, 88]);
});

test('a list that is put in another order while an item is held over it makes room afresh', async ({
	page
}) => {
	await dragOnto(page, inbox(page).nth(0), zone(page, 'later'));
	await expect(later(page)).toHaveText(['Message 3']);
	await expectSettled(page);

	const from = await center(later(page).nth(0));
	const to = await center(inbox(page).nth(0));
	await pickUp(page, later(page).nth(0), to.x - from.x, to.y - from.y);
	await clickWithoutMouse(button(page, 'Reverse the inbox'));
	await expect(inbox(page)).toHaveText(['Message 1', 'Message 2']);
	await page.mouse.move(to.x, to.y + 44, { steps: 4 });
	await page.waitForTimeout(300);

	// one gap, between the two messages, and nothing on top of anything else
	expect(await tops(inbox(page))).toEqual([0, 88]);

	await page.mouse.up();
	await expect(inbox(page)).toHaveText(['Message 1', 'Message 3', 'Message 2']);
	await expectSettled(page);
});

test('getting the same items again does not disturb a drag', async ({ page }) => {
	await pickUp(page, inbox(page).nth(0), 0, 60);
	await clickWithoutMouse(button(page, 'Refresh the inbox'));
	await page.waitForTimeout(100);

	await expect(page.locator('[data-dnd-dragging]')).toHaveCount(1);
	await page.mouse.up();
	await expect(inbox(page)).toHaveText(['Message 2', 'Message 3', 'Message 1']);
	await expectSettled(page);
});

test('an item that was let go over a list still ends up there when that list changes', async ({
	page
}) => {
	await dragOnto(page, inbox(page).nth(0), zone(page, 'later'));
	await expect(later(page)).toHaveText(['Message 3']);
	await expectSettled(page);

	// let go over the inbox, which gets a new message while the item is still on its way
	const from = await center(later(page).nth(0));
	const to = await center(inbox(page).nth(1));
	await pickUp(page, later(page).nth(0), to.x - from.x, to.y - from.y);
	const onTheWay = await pressOnTheWay(page, 'Receive a message');
	await page.mouse.up();
	expect(await onTheWay()).toBe(true);

	// between the two messages it was let go between, with the new one above them
	await expect(inbox(page)).toHaveText(['Message 4', 'Message 2', 'Message 3', 'Message 1']);
	await expect(later(page)).toHaveCount(0);
	await expectSettled(page);
});

test('an item that was let go of in its own list still ends up there when that list changes', async ({
	page
}) => {
	// let go between the other two, which get a new message above them before it has arrived
	await pickUp(page, inbox(page).nth(0), 0, 60);
	let onTheWay = await pressOnTheWay(page, 'Receive a message');
	await page.mouse.up();
	expect(await onTheWay()).toBe(true);

	await expect(inbox(page)).toHaveText(['Message 4', 'Message 2', 'Message 3', 'Message 1']);
	await expectSettled(page);

	// and as the last one, with nothing that it comes in front of
	await pickUp(page, inbox(page).nth(0), 0, 160);
	onTheWay = await pressOnTheWay(page, 'Receive a message');
	await page.mouse.up();
	expect(await onTheWay()).toBe(true);

	await expect(inbox(page)).toHaveText([
		'Message 5',
		'Message 2',
		'Message 3',
		'Message 1',
		'Message 4'
	]);
	await expectSettled(page);
});

test('an item that was put back is not moved by a list that changes before it has arrived', async ({
	page
}) => {
	await pickUp(page, inbox(page).nth(1), 0, 10);
	const onTheWay = await pressOnTheWay(page, 'Receive a message');
	await page.mouse.up();
	expect(await onTheWay()).toBe(true);

	await expect(inbox(page)).toHaveText(['Message 4', 'Message 3', 'Message 2', 'Message 1']);
	await expectSettled(page);
});

test('a list can lose its last item while an item from another list is held over it', async ({
	page
}) => {
	await dragOnto(page, inbox(page).nth(0), zone(page, 'later'));
	await expect(later(page)).toHaveText(['Message 3']);
	await expectSettled(page);

	const from = await center(later(page).nth(0));
	const to = await center(inbox(page).nth(0));
	await pickUp(page, later(page).nth(0), to.x - from.x, to.y - from.y);
	await expect(zone(page, 'inbox')).toHaveAttribute('data-dnd-over');
	await clickWithoutMouse(button(page, 'Delete the oldest'));
	await clickWithoutMouse(button(page, 'Delete the oldest'));
	await expect(inbox(page)).toHaveCount(0);
	await expect(dragging(page)).toHaveText('Message 3');

	// the inbox takes it as its first message
	await page.mouse.up();
	await expect(inbox(page)).toHaveText(['Message 3']);
	await expect(later(page)).toHaveCount(0);
	await expectSettled(page);
});

test('messages can arrive by themselves, in the middle of a drag', async ({ page }) => {
	await page.getByLabel('Receive a message every 2 seconds').check();
	const held = await pickUp(page, inbox(page).nth(0), 0, 60);

	// the message that arrives leaves the one that is held in the hand
	await expect(inbox(page)).toHaveCount(4, { timeout: 4000 });
	await clickWithoutMouse(page.getByLabel('Receive a message every 2 seconds'));
	await expect(dragging(page)).toHaveText('Message 3');
	expect(await tops(inbox(page))).toEqual([0, 60, 88, 132]);

	await page.mouse.move(held.x, held.y + 44, { steps: 4 });
	await page.mouse.up();
	await expect(inbox(page)).toHaveText(['Message 4', 'Message 2', 'Message 3', 'Message 1']);
	await expectSettled(page);
});

test('a message that is deleted out of the hand takes the drag with it', async ({ page }) => {
	const from = await center(inbox(page).nth(2));
	const to = await center(zone(page, 'later'));

	// held over the other list, which then has no reason to keep room for it
	await pickUp(page, inbox(page).nth(2), to.x - from.x, to.y - from.y);
	await expect(zone(page, 'later')).toHaveAttribute('data-dnd-over');
	await clickWithoutMouse(button(page, 'Delete the oldest'));

	await expect(inbox(page)).toHaveText(['Message 3', 'Message 2']);
	await expect(zone(page, 'later')).not.toHaveAttribute('data-dnd-over');
	await expectSettled(page);
	await page.mouse.up();
	await expect(later(page)).toHaveCount(0);
});
