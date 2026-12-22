import { expect, test, type Page } from '@playwright/test';
import { dragOnto, expectSettled, items, open, zone } from './helpers';

/** The colours of the cards in a list */
function colors(page: Page, id: string): Promise<string[]> {
	return items(zone(page, id))
		.locator('.card')
		.evaluateAll((cards) =>
			cards.map(
				(card) =>
					[...card.classList].find((name) => name !== 'card' && !name.startsWith('s-')) ?? ''
			)
		);
}

function button(page: Page, id: string, index: number, name: string) {
	return items(zone(page, id)).nth(index).getByRole('button', { name });
}

test.beforeEach(async ({ page }) => {
	await open(page, 'programatic');
});

test('moves an item within its list', async ({ page }) => {
	expect(await colors(page, 'a')).toEqual(['cyan', 'blue', 'green', 'lime']);

	await button(page, 'a', 0, 'Move right').click();
	await expect.poll(() => colors(page, 'a')).toEqual(['blue', 'cyan', 'green', 'lime']);
	await expectSettled(page);

	await button(page, 'a', 3, 'Move left').click();
	await expect.poll(() => colors(page, 'a')).toEqual(['blue', 'cyan', 'lime', 'green']);
	await expectSettled(page);
});

test('moves an item to another list', async ({ page }) => {
	await button(page, 'a', 1, 'Move down').click();

	await expect.poll(() => colors(page, 'a')).toEqual(['cyan', 'green', 'lime']);
	expect(await colors(page, 'b')).toEqual(['yellow', 'blue', 'orange', 'red', 'pink']);
	await expectSettled(page);

	await button(page, 'b', 4, 'Move up').click();
	await expect.poll(() => colors(page, 'a')).toEqual(['cyan', 'green', 'lime', 'pink']);
	await expectSettled(page);
});

test('ignores a move while another one is under way', async ({ page }) => {
	await button(page, 'a', 0, 'Move right').click();
	await button(page, 'b', 0, 'Move right').click({ force: true });

	await expect.poll(() => colors(page, 'a')).toEqual(['blue', 'cyan', 'green', 'lime']);
	await expectSettled(page);
	expect(await colors(page, 'b')).toEqual(['yellow', 'orange', 'red', 'pink']);
});

test('can empty a list and fill it again', async ({ page }) => {
	for (let i = 0; i < 4; ++i) {
		await button(page, 'a', 0, 'Move down').click();
		await expect.poll(() => colors(page, 'a')).toHaveLength(3 - i);
		await expectSettled(page);
	}
	expect(await colors(page, 'b')).toEqual([
		'lime',
		'green',
		'blue',
		'cyan',
		'yellow',
		'orange',
		'red',
		'pink'
	]);

	await button(page, 'b', 7, 'Move up').click();
	await expect.poll(() => colors(page, 'a')).toEqual(['pink']);
	await expectSettled(page);
});

test('items can still be dragged', async ({ page }) => {
	const a = items(zone(page, 'a'));
	const b = items(zone(page, 'b'));

	await dragOnto(page, a.nth(0), b.nth(2));
	await expect.poll(() => colors(page, 'b')).toEqual(['yellow', 'orange', 'cyan', 'red', 'pink']);
	expect(await colors(page, 'a')).toEqual(['blue', 'green', 'lime']);
	await expectSettled(page);
});

test('a button that moves its item keeps the focus, so that it can be pressed again', async ({
	page
}) => {
	await button(page, 'a', 0, 'Move right').focus();

	await page.keyboard.press('Enter');
	await expect.poll(() => colors(page, 'a')).toEqual(['blue', 'cyan', 'green', 'lime']);
	await expectSettled(page);
	await expect(button(page, 'a', 1, 'Move right')).toBeFocused();

	await page.keyboard.press('Enter');
	await expect.poll(() => colors(page, 'a')).toEqual(['blue', 'green', 'cyan', 'lime']);
	await expectSettled(page);
	await expect(button(page, 'a', 2, 'Move right')).toBeFocused();
});

test('a card that moves to the other list hands the focus on to where it went', async ({
	page
}) => {
	await button(page, 'a', 1, 'Move down').focus();

	await page.keyboard.press('Enter');
	await expect.poll(() => colors(page, 'b')).toEqual(['yellow', 'blue', 'orange', 'red', 'pink']);
	await expectSettled(page);
	await expect(button(page, 'b', 1, 'Move up')).toBeFocused();

	// and back again
	await page.keyboard.press('Enter');
	await expect.poll(() => colors(page, 'a')).toEqual(['cyan', 'blue', 'green', 'lime']);
	await expectSettled(page);
	await expect(button(page, 'a', 1, 'Move down')).toBeFocused();
});

test('a card only has the buttons that take it somewhere', async ({ page }) => {
	// there is no list above the first one, or below the second
	await expect(items(zone(page, 'a')).getByRole('button', { name: 'Move up' })).toHaveCount(0);
	await expect(items(zone(page, 'b')).getByRole('button', { name: 'Move down' })).toHaveCount(0);

	// a card at the end of its list keeps its button, which says that it does nothing
	await expect(button(page, 'a', 0, 'Move left')).toBeDisabled();
	await expect(button(page, 'a', 0, 'Move right')).toBeEnabled();
	await expect(button(page, 'a', 3, 'Move right')).toBeDisabled();

	await button(page, 'a', 2, 'Move right').focus();
	await page.keyboard.press('Enter');
	await expect.poll(() => colors(page, 'a')).toEqual(['cyan', 'blue', 'lime', 'green']);
	await expectSettled(page);
	await expect(button(page, 'a', 3, 'Move right')).toBeFocused();
	await expect(button(page, 'a', 3, 'Move right')).toBeDisabled();

	await page.keyboard.press('Enter');
	await page.waitForTimeout(300);
	expect(await colors(page, 'a')).toEqual(['cyan', 'blue', 'lime', 'green']);
});
