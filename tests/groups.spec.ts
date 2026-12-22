import { expect, test } from '@playwright/test';
import { center, dragBy, dragOnto, expectSettled, items, open, pickUp, zone } from './helpers';

test.beforeEach(async ({ page }) => {
	await open(page, 'groups');
});

test('lists of the same group exchange items', async ({ page }) => {
	const fruit = items(zone(page, 'fruit'));
	const basket = zone(page, 'fruit-basket');

	await dragOnto(page, fruit.nth(1), basket);

	await expect(items(basket)).toHaveText(['Banana']);
	await expect(fruit).toHaveText(['Apple', 'Cherry', 'Grapes', 'Lemon']);
	await expectSettled(page);
});

test('a list of another group does not take the item', async ({ page }) => {
	const fruit = items(zone(page, 'fruit'));
	const vegetables = zone(page, 'vegetables');
	const before = await items(vegetables).nth(0).boundingBox();

	const from = await center(fruit.nth(0));
	const to = await center(items(vegetables).nth(1));
	await pickUp(page, fruit.nth(0), to.x - from.x, to.y - from.y);

	// the vegetables do not make room, as far as they are concerned nothing is going on
	await page.waitForTimeout(300);
	expect(await items(vegetables).nth(0).boundingBox()).toEqual(before);
	await expect(vegetables.locator('[data-dnd-placeholder]')).toHaveCount(0);

	await page.mouse.up();
	await expectSettled(page);
	await expect(fruit).toHaveText(['Apple', 'Banana', 'Cherry', 'Grapes', 'Lemon']);
	await expect(items(vegetables)).toHaveText([
		'Carrot',
		'Broccoli',
		'Sweetcorn',
		'Aubergine',
		'Potato'
	]);
});

test('allowDrop turns items away once a list is full', async ({ page }) => {
	const fruit = items(zone(page, 'fruit'));
	const basket = zone(page, 'fruit-basket');

	for (const count of [1, 2, 3]) {
		await dragOnto(page, fruit.nth(0), basket);
		await expect(items(basket)).toHaveCount(count);
		await expectSettled(page);
	}

	await dragOnto(page, fruit.nth(0), basket);
	await expectSettled(page);
	await expect(items(basket)).toHaveCount(3);
	await expect(fruit).toHaveText(['Grapes', 'Lemon']);
});

test('a full list can still be reordered and emptied', async ({ page }) => {
	const fruit = items(zone(page, 'fruit'));
	const basket = zone(page, 'fruit-basket');

	for (const count of [1, 2, 3]) {
		await dragOnto(page, fruit.nth(0), basket);
		await expect(items(basket)).toHaveCount(count);
		await expectSettled(page);
	}
	const order = await items(basket).allInnerTexts();

	await dragBy(page, items(basket).nth(0), 0, 80);
	await expect(items(basket)).toHaveText([order[1], order[2], order[0]]);
	await expectSettled(page);

	await dragOnto(page, items(basket).nth(0), zone(page, 'fruit'));
	await expect(items(basket)).toHaveCount(2);
	await expectSettled(page);
});

test('the list an item is held over is marked, for it to be styled', async ({ page }) => {
	const fruit = items(zone(page, 'fruit'));
	const from = await center(fruit.nth(0));
	const basket = await center(zone(page, 'fruit-basket'));
	const vegetables = await center(zone(page, 'vegetables'));

	await pickUp(page, fruit.nth(0), 0, 60);
	await expect(page.locator('[data-dnd-over]')).toHaveAttribute('data-dnd-zone', 'fruit');

	await page.mouse.move(basket.x, basket.y, { steps: 5 });
	await expect(page.locator('[data-dnd-over]')).toHaveAttribute('data-dnd-zone', 'fruit-basket');

	// a list that does not take the item is not marked
	await page.mouse.move(vegetables.x, vegetables.y, { steps: 5 });
	await expect(page.locator('[data-dnd-over]')).toHaveCount(0);

	await page.mouse.move(from.x, from.y + 60, { steps: 5 });
	await page.mouse.up();
	await expectSettled(page);
	await expect(page.locator('[data-dnd-over]')).toHaveCount(0);
});
