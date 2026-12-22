import { expect, type Locator, type Page } from '@playwright/test';

export interface Point {
	x: number;
	y: number;
}

/**
 * Open a page of the demo site and wait until its lists can be dragged: the page is there
 * before the code that makes it work is, and what is done to it until then is lost.
 *
 * Paths have no leading slash, as they are relative to the base path of the site.
 */
export async function open(page: Page, path: string): Promise<void> {
	const errors: string[] = [];
	failures.set(page, errors);
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text());
	});

	await page.goto(path || './');
	await page.locator('body[data-ready]').waitFor();
}

/** Everything a page complained about since it was opened */
const failures = new WeakMap<Page, string[]>();

/**
 * What a page complained about since it was opened or since this was last asked, for the tests
 * that make it complain on purpose. What is left counts as a failure in `expectSettled`.
 */
export function complaints(page: Page): string[] {
	return failures.get(page)?.splice(0) ?? [];
}

/** The element of the list with the given `id` */
export function zone(page: Page, id: string): Locator {
	return page.locator(`[data-dnd-zone="${id}"]`);
}

/** The items of a list, in the order they are in the page */
export function items(list: Locator): Locator {
	return list.locator(':scope > [data-dnd-item]');
}

export async function center(target: Locator): Promise<Point> {
	const box = await target.boundingBox();
	if (!box) throw new Error('element is not visible');

	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Press the mouse on the middle of `target` and move it by `dx`, `dy`, without letting go */
export async function pickUp(page: Page, target: Locator, dx: number, dy: number): Promise<Point> {
	const start = await center(target);
	const end = { x: start.x + dx, y: start.y + dy };

	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	// the first few pixels only tell the list that this is a drag and not a click
	await page.mouse.move(start.x + Math.sign(dx) * 8, start.y + Math.sign(dy) * 8, { steps: 2 });
	await page.mouse.move(end.x, end.y, { steps: 12 });

	return end;
}

/** Drag `target` by `dx`, `dy` with the mouse and drop it */
export async function dragBy(page: Page, target: Locator, dx: number, dy: number): Promise<void> {
	await pickUp(page, target, dx, dy);
	await page.mouse.up();
}

/** Drag `target` so that its middle ends up over the middle of `onto`, and drop it */
export async function dragOnto(page: Page, target: Locator, onto: Locator): Promise<void> {
	const from = await center(target);
	const to = await center(onto);
	await dragBy(page, target, to.x - from.x, to.y - from.y);
}

/** Wait for a drag to be over and done with, and check that it cleaned up after itself */
export async function expectSettled(page: Page): Promise<void> {
	await expect(
		page.locator('[data-dnd-dragging], [data-dnd-copy], [data-dnd-placeholder]')
	).toHaveCount(0);

	const leftovers = await page.locator('[data-dnd-item]').evaluateAll((elements) =>
		elements
			.map((element) => (element as HTMLElement).style)
			.filter((style) => style.transform || style.translate || style.transition || style.position)
			.map((style) => style.cssText)
	);
	expect(leftovers).toEqual([]);
	expect(await page.evaluate(() => document.body.style.cursor)).toBe('');
	expect(failures.get(page) ?? []).toEqual([]);
}

/**
 * Click an element without touching the mouse, for things that happen on the page while the
 * mouse is busy dragging.
 */
export async function clickWithoutMouse(target: Locator): Promise<void> {
	await target.evaluate((element) => (element as HTMLElement).click());
}
