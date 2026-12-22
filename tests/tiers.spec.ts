import { expect, test, type Locator, type Page } from '@playwright/test';
import { center, dragBy, dragOnto, expectSettled, items, open, pickUp, zone } from './helpers';

/** The names of the cards in a list */
function names(page: Page, id: string): Promise<string[]> {
	return items(zone(page, id))
		.locator('img')
		.evaluateAll((images) => images.map((image) => image.getAttribute('alt') ?? ''));
}

function card(page: Page, id: string, name: string): Locator {
	return items(zone(page, id)).filter({ has: page.getByAltText(name) });
}

test.beforeEach(async ({ page }) => {
	await open(page, '');
});

test('starts with a card in every tier and the rest in the pool', async ({ page }) => {
	expect(await names(page, 'pool')).toEqual([
		'Gonzo',
		'Scooter',
		'Rizzo',
		'Count von Count',
		'Oscar the Grouch',
		'Grover'
	]);
	expect(await names(page, 'tierS')).toEqual(['Kermit the Frog']);
	expect(await names(page, 'tierC')).toEqual(['Elmo']);
});

test('moves a card from the pool to the top of a tier', async ({ page }) => {
	await dragOnto(page, card(page, 'pool', 'Rizzo'), card(page, 'tierC', 'Elmo'));

	await expect.poll(() => names(page, 'tierC')).toEqual(['Rizzo', 'Elmo']);
	expect(await names(page, 'pool')).toEqual([
		'Gonzo',
		'Scooter',
		'Count von Count',
		'Oscar the Grouch',
		'Grover'
	]);
	await expectSettled(page);
});

test('moves a card from the pool to the end of a tier', async ({ page }) => {
	const from = await center(card(page, 'pool', 'Gonzo'));
	const elmo = await center(card(page, 'tierC', 'Elmo'));

	await dragBy(page, card(page, 'pool', 'Gonzo'), elmo.x - from.x, elmo.y + 150 - from.y);

	await expect.poll(() => names(page, 'tierC')).toEqual(['Elmo', 'Gonzo']);
	await expectSettled(page);
});

test('a card takes the shape of the list it is over', async ({ page }) => {
	const gonzo = card(page, 'pool', 'Gonzo');
	const from = await center(gonzo);
	const elmo = await center(card(page, 'tierC', 'Elmo'));

	await pickUp(page, gonzo, elmo.x - from.x, elmo.y - from.y);
	// as wide as the tier, and showing the details that the round cards of the pool leave out
	await expect.poll(async () => (await gonzo.boundingBox())?.width).toBeCloseTo(300);
	await expect(gonzo.getByText('@GonzotheGreat')).toBeVisible();

	await page.mouse.up();
	await expect.poll(() => names(page, 'tierC')).toEqual(['Gonzo', 'Elmo']);
});

test('moves a card between tiers and back to the pool', async ({ page }) => {
	const handle = (id: string, name: string) => card(page, id, name).locator('img');

	await dragOnto(page, handle('tierC', 'Elmo'), handle('tierB', 'Fozzie Bear'));
	await expect.poll(() => names(page, 'tierB')).toEqual(['Elmo', 'Fozzie Bear']);
	expect(await names(page, 'tierC')).toEqual([]);
	await expectSettled(page);

	await dragOnto(page, handle('tierB', 'Fozzie Bear'), card(page, 'pool', 'Gonzo'));
	await expect.poll(() => names(page, 'tierB')).toEqual(['Elmo']);
	expect(await names(page, 'pool')).toContain('Fozzie Bear');
	await expectSettled(page);
});

test('cards in a tier are only dragged by their picture', async ({ page }) => {
	const elmo = card(page, 'tierC', 'Elmo');
	const fozzie = await center(card(page, 'tierB', 'Fozzie Bear'));

	// by the name: nothing happens
	const name = await center(elmo.getByText('Elmo', { exact: true }));
	await page.mouse.move(name.x, name.y);
	await page.mouse.down();
	await page.mouse.move(fozzie.x, fozzie.y, { steps: 10 });
	await page.mouse.up();
	await expectSettled(page);
	expect(await names(page, 'tierC')).toEqual(['Elmo']);

	// by the picture: off it goes
	await dragOnto(page, elmo.locator('img'), card(page, 'tierB', 'Fozzie Bear').locator('img'));
	await expect.poll(() => names(page, 'tierB')).toEqual(['Elmo', 'Fozzie Bear']);
});

test('the button on a card sends it back to the pool', async ({ page }) => {
	await card(page, 'tierA', 'Miss Piggy').getByRole('button').click();

	await expect.poll(() => names(page, 'tierA')).toEqual([]);
	expect((await names(page, 'pool'))[0]).toBe('Miss Piggy');
	await expectSettled(page);
});

test('reset sends every card back to the pool, one after the other', async ({ page }) => {
	await page.getByRole('button', { name: 'Reset' }).click();

	await expect.poll(() => names(page, 'pool')).toHaveLength(10);
	for (const id of ['tierS', 'tierA', 'tierB', 'tierC']) {
		expect(await names(page, id)).toEqual([]);
	}
	await expectSettled(page);
});

test('the pool stays centred around the gap of a card that is dragged away', async ({ page }) => {
	const pool = items(zone(page, 'pool'));
	const first = (await pool.nth(0).boundingBox())!;
	const elmo = await center(card(page, 'tierC', 'Elmo'));
	const rizzo = card(page, 'pool', 'Rizzo');
	const from = await center(rizzo);

	await pickUp(page, rizzo, elmo.x - from.x, elmo.y - from.y);
	// five cards are left, so each side of the pool gets half a card of room back
	await expect.poll(async () => (await pool.nth(0).boundingBox())?.x).toBeCloseTo(first.x + 50);
	await expect.poll(async () => (await pool.nth(5).boundingBox())?.x).toBeCloseTo(first.x + 450);

	await page.mouse.up();
	await expect.poll(() => names(page, 'pool')).toHaveLength(5);
	await expect.poll(async () => (await pool.nth(0).boundingBox())?.x).toBeCloseTo(first.x + 50);
});

/** Where the cards of the pool are on the page, by name */
function poolPositions(page: Page): Promise<Record<string, number>> {
	return items(zone(page, 'pool')).evaluateAll((elements) =>
		Object.fromEntries(
			elements.map((element) => [
				element.querySelector('img')?.getAttribute('alt') ?? '',
				Math.round(element.getBoundingClientRect().x)
			])
		)
	);
}

for (const { width, what } of [
	{ width: 960, what: 'fits its cards but not one more' },
	{ width: 800, what: 'is too small for its cards' }
]) {
	test(`nothing jumps when a card is dropped into a pool that ${what}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		const pool = zone(page, 'pool');
		const piggy = () => card(page, 'tierB', 'Miss Piggy');

		// all ten cards of 100px in the pool, then one of them back into a tier
		await page.getByRole('button', { name: 'Reset' }).click();
		await expect.poll(() => names(page, 'pool')).toHaveLength(10);
		await expectSettled(page);
		await pool.evaluate((element) => (element.scrollLeft = 0));

		// kept to the middle of the window, where the page has no reason to scroll
		const tier = (await zone(page, 'tierB').boundingBox())!;
		const from = await center(card(page, 'pool', 'Miss Piggy'));
		await dragBy(
			page,
			card(page, 'pool', 'Miss Piggy'),
			tier.x + 60 - from.x,
			tier.y + 60 - from.y
		);
		await expect.poll(() => names(page, 'tierB')).toEqual(['Miss Piggy']);
		await expectSettled(page);
		expect(await page.evaluate(() => window.scrollX + window.scrollY)).toBe(0);

		// and from there back into the pool, held over its fourth card
		const grip = await center(piggy().locator('img'));
		const to = await center(items(pool).nth(3));
		await pickUp(page, piggy().locator('img'), to.x - grip.x, to.y - grip.y);
		await page.waitForTimeout(450);
		const held = await poolPositions(page);
		const gap = (await piggy().boundingBox())!;

		await page.mouse.up();
		await expect.poll(() => names(page, 'pool')).toHaveLength(10);
		await expectSettled(page);

		// every card is where it was shown to be going, the one that was dropped included
		const dropped = await poolPositions(page);
		const order = await names(page, 'pool');
		const index = order.indexOf('Miss Piggy');
		expect(index).toBeGreaterThan(0);
		for (const [name, x] of Object.entries(held)) {
			expect(Math.abs(dropped[name] - x), name).toBeLessThanOrEqual(1);
		}
		expect(dropped['Miss Piggy']).toBe(dropped[order[index - 1]] + 100);
		expect(Math.abs(dropped['Miss Piggy'] - gap.x)).toBeLessThanOrEqual(50);
	});
}
