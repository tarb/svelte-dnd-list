import { expect, test, type Page } from '@playwright/test';
import { center, dragBy, dragOnto, expectSettled, items, open, zone } from './helpers';

const columns = (page: Page) => items(zone(page, 'board')).locator('h2');
const cards = (page: Page, id: string) => items(zone(page, id));

test.beforeEach(async ({ page }) => {
	await open(page, 'board');
});

test('moves a card within its column', async ({ page }) => {
	const todo = cards(page, 'todo');
	await expect(todo).toHaveText([
		'Write the docs',
		'Reply to the open issues',
		'Plan the next release'
	]);

	await dragOnto(page, todo.nth(0), todo.nth(2));
	await expect(todo).toHaveText([
		'Reply to the open issues',
		'Plan the next release',
		'Write the docs'
	]);
	await expectSettled(page);
	await expect(columns(page)).toHaveText(['To do', 'Doing', 'Done']);
});

test('moves a card to another column', async ({ page }) => {
	await dragOnto(page, cards(page, 'todo').nth(1), cards(page, 'done').nth(0));

	await expect(cards(page, 'done')).toHaveText([
		'Reply to the open issues',
		'Items of any size',
		'Dragging along one axis only'
	]);
	await expect(cards(page, 'todo')).toHaveText(['Write the docs', 'Plan the next release']);
	await expectSettled(page);
});

test('moves a card into a column that is empty', async ({ page }) => {
	await dragOnto(page, cards(page, 'doing').nth(0), cards(page, 'done').nth(0));
	await expect(cards(page, 'doing')).toHaveCount(0);
	await expectSettled(page);

	// anywhere below the heading of the empty column will do
	await dragOnto(page, cards(page, 'todo').nth(0), zone(page, 'doing'));
	await expect(cards(page, 'doing')).toHaveText(['Write the docs']);
	await expectSettled(page);
});

test('reorders the columns by their heading', async ({ page }) => {
	await dragBy(page, columns(page).nth(0), 300, 0);

	await expect(columns(page)).toHaveText(['Doing', 'To do', 'Done']);
	await expectSettled(page);
	// the cards went along with their column
	await expect(cards(page, 'todo')).toHaveCount(3);
	await expect(cards(page, 'doing')).toHaveText(['Try it out on a phone']);
});

test('a column that is dropped over the cards of another one is still a column', async ({
	page
}) => {
	const from = await center(columns(page).nth(2));
	const to = await center(cards(page, 'todo').nth(1));

	await dragBy(page, columns(page).nth(2), to.x - from.x, to.y - from.y);

	await expect(columns(page)).toHaveText(['Done', 'To do', 'Doing']);
	await expect(cards(page, 'todo')).toHaveCount(3);
	await expect(cards(page, 'done')).toHaveCount(2);
	await expectSettled(page);
});

test('dragging a card leaves the columns alone', async ({ page }) => {
	// over the heading of another column, where cards have no business
	await dragOnto(page, cards(page, 'todo').nth(0), columns(page).nth(2));

	await expectSettled(page);
	await expect(columns(page)).toHaveText(['To do', 'Doing', 'Done']);
	await expect(cards(page, 'todo')).toHaveCount(3);
	await expect(cards(page, 'done')).toHaveCount(2);
});
