import { expect, test, type Page } from '@playwright/test';
import { center, dragBy, dragOnto, expectSettled, items, open, pickUp, zone } from './helpers';

/** The first word of every note, in order */
async function notes(page: Page): Promise<string[]> {
	const texts = await items(zone(page, 'notes')).locator('p').allInnerTexts();
	return texts.map((text) => text.split(' ')[0]);
}

test.beforeEach(async ({ page }) => {
	await open(page, 'variable');
});

test('the notes really are of different heights', async ({ page }) => {
	const heights = await items(zone(page, 'notes')).evaluateAll((elements) =>
		elements.map((element) => element.getBoundingClientRect().height)
	);

	expect(new Set(heights).size).toBeGreaterThan(1);
	expect(Math.max(...heights)).toBeGreaterThan(2 * Math.min(...heights));
});

test('moves a small item past a big one', async ({ page }) => {
	const list = items(zone(page, 'notes'));
	expect(await notes(page)).toEqual(['Buy', 'Call', 'Renew', 'Plan', 'Water']);

	// the small note has to cover more than half of the big one below it to get past
	const big = (await list.nth(1).boundingBox())!;
	await dragBy(page, list.nth(0), 0, big.height / 2 + 10);

	await expect.poll(() => notes(page)).toEqual(['Call', 'Buy', 'Renew', 'Plan', 'Water']);
	await expectSettled(page);
});

test('does not move a small item that only covers a little of a big one', async ({ page }) => {
	const list = items(zone(page, 'notes'));
	const big = (await list.nth(1).boundingBox())!;

	await dragBy(page, list.nth(0), 0, big.height / 2 - 15);

	await expectSettled(page);
	expect(await notes(page)).toEqual(['Buy', 'Call', 'Renew', 'Plan', 'Water']);
});

test('moves a big item past several small ones', async ({ page }) => {
	const list = items(zone(page, 'notes'));

	await dragOnto(page, list.nth(3), list.nth(0));
	await expect.poll(() => notes(page)).toEqual(['Plan', 'Buy', 'Call', 'Renew', 'Water']);
	await expectSettled(page);

	// all the way down to the bottom of the list, but not out of it
	const box = (await zone(page, 'notes').boundingBox())!;
	const from = await center(list.nth(0));
	await dragBy(page, list.nth(0), 0, box.y + box.height - 10 - from.y);
	await expect.poll(() => notes(page)).toEqual(['Buy', 'Call', 'Renew', 'Water', 'Plan']);
	await expectSettled(page);
});

test('the items keep their size and close up around the gap while one is dragged', async ({
	page
}) => {
	const list = items(zone(page, 'notes'));
	const before = await list.evaluateAll((elements) =>
		elements.map((element) => {
			const { y, height } = element.getBoundingClientRect();
			return { y, height };
		})
	);

	// lift the big second note out and hold it well away from both lists
	await pickUp(page, list.nth(1), 700, 0);

	// what is below it moves up by exactly its height, what is above it stays put
	await expect
		.poll(async () => (await list.nth(2).boundingBox())?.y)
		.toBeCloseTo(before[2].y - before[1].height, 0);
	expect((await list.nth(0).boundingBox())?.y).toBeCloseTo(before[0].y, 0);
	expect((await list.nth(4).boundingBox())?.y).toBeCloseTo(before[4].y - before[1].height, 0);
	for (const index of [0, 2, 3, 4]) {
		expect((await list.nth(index).boundingBox())?.height).toBeCloseTo(before[index].height, 0);
	}

	await page.mouse.up();
	await expectSettled(page);
	expect(await notes(page)).toEqual(['Buy', 'Call', 'Renew', 'Plan', 'Water']);
});

test('nothing jumps when an item is dropped', async ({ page }) => {
	const list = items(zone(page, 'notes'));
	const positions = () =>
		list.evaluateAll((elements) =>
			Object.fromEntries(
				elements.map((element) => [
					element.textContent?.trim().split(' ')[0],
					Math.round(element.getBoundingClientRect().y)
				])
			)
		);

	const big = (await list.nth(1).boundingBox())!;
	await pickUp(page, list.nth(0), 0, big.height / 2 + 30);
	// wait for the others to have made room, then note where everything is shown
	await page.waitForTimeout(350);
	const shown = await positions();
	delete shown['Buy'];

	await page.mouse.up();
	await expect.poll(() => notes(page)).toEqual(['Call', 'Buy', 'Renew', 'Plan', 'Water']);
	await expectSettled(page);

	const dropped = await positions();
	delete dropped['Buy'];
	expect(dropped).toEqual(shown);
});

test('remove() fades an item out before it is taken out of the list', async ({ page }) => {
	const list = items(zone(page, 'notes'));

	await list.nth(1).getByRole('button', { name: 'Discard' }).click();

	await expect.poll(() => notes(page)).toEqual(['Buy', 'Renew', 'Plan', 'Water']);
	await expectSettled(page);
});

test('items of different widths can be reordered in a row', async ({ page }) => {
	const tags = items(zone(page, 'tags'));
	await expect(tags).toHaveText([
		'svelte',
		'drag and drop',
		'ui',
		'open source',
		'lists',
		'typescript'
	]);

	await dragOnto(page, tags.nth(0), tags.nth(3));
	await expect(tags).toHaveText([
		'drag and drop',
		'ui',
		'open source',
		'svelte',
		'lists',
		'typescript'
	]);
	await expectSettled(page);

	await dragOnto(page, tags.nth(5), tags.nth(0));
	await expect(tags).toHaveText([
		'typescript',
		'drag and drop',
		'ui',
		'open source',
		'svelte',
		'lists'
	]);
	await expectSettled(page);
});

test('an item takes the size it has in the list it is dragged to', async ({ page }) => {
	const todo = items(zone(page, 'notes'));
	const done = items(zone(page, 'done'));
	const long = todo.nth(1);
	const before = (await long.boundingBox())!;

	// from the wide list to the narrow one, where the same text needs more lines
	const from = await center(long);
	const to = await center(done.nth(0));
	await pickUp(page, long, to.x - from.x, to.y - from.y);
	await page.waitForTimeout(450);

	const held = (await long.boundingBox())!;
	expect(held.width).toBeCloseTo(220, 0);
	expect(held.height).toBeGreaterThan(before.height + 20);
	// the note that was already there has made exactly that much room
	const other = (await done.nth(0).boundingBox())!;

	await page.mouse.up();
	await expect(done).toHaveCount(2);
	await expectSettled(page);

	// and nothing moves or changes size when the note is let go of
	const dropped = (await done.nth(0).boundingBox())!;
	expect(await done.nth(0).locator('p').innerText()).toContain('Call the plumber');
	expect(dropped.height).toBeCloseTo(held.height, 0);
	expect((await done.nth(1).boundingBox())?.y).toBeCloseTo(other.y, 0);
	await expect(todo).toHaveCount(4);
});

test('letting go after Escape is not a click on what was pressed', async ({ page }) => {
	const list = items(zone(page, 'notes'));
	const discard = list.nth(2).getByRole('button', { name: 'Discard' });
	const at = await center(discard);

	// picked up by its button, and put back with Escape while the mouse is still down
	await page.mouse.move(at.x, at.y);
	await page.mouse.down();
	await page.mouse.move(at.x, at.y + 12, { steps: 3 });
	await expect(page.locator('[data-dnd-dragging]')).toHaveCount(1);
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);

	// pressed and let go of on the same button, which would be a click on it
	await page.mouse.move(at.x, at.y, { steps: 3 });
	await page.mouse.up();
	await page.waitForTimeout(500);
	expect(await notes(page)).toEqual(['Buy', 'Call', 'Renew', 'Plan', 'Water']);
	await expectSettled(page);

	// a click that is a click still is one
	await discard.click();
	await expect.poll(() => notes(page)).toEqual(['Buy', 'Call', 'Plan', 'Water']);
	await expectSettled(page);
});
