import { expect, test } from '@playwright/test';
import { center, dragBy, dragOnto, expectSettled, items, open, pickUp, zone } from './helpers';

test.beforeEach(async ({ page }) => {
	await open(page, 'copy');
});

test('dragging from a copy list leaves the original where it is', async ({ page }) => {
	const blocks = items(zone(page, 'blocks'));
	const target = zone(page, 'page');

	await pickUp(page, blocks.nth(2), 200, 0);
	// a copy follows the mouse, the list it came from is left alone
	await expect(page.locator('body > [data-dnd-copy]')).toHaveText('Image');
	await expect(blocks).toHaveText(['Heading', 'Paragraph', 'Image', 'Button']);
	await expect(zone(page, 'blocks').locator('[data-dnd-dragging]')).toHaveCount(0);

	await page.mouse.up();
	await expect(items(target)).toHaveText(['Image']);
	await expect(blocks).toHaveText(['Heading', 'Paragraph', 'Image', 'Button']);
	await expectSettled(page);
});

test('copies can be dropped between the items that are already there', async ({ page }) => {
	const blocks = items(zone(page, 'blocks'));
	const target = zone(page, 'page');

	await dragOnto(page, blocks.nth(0), target);
	await expect(items(target)).toHaveText(['Heading']);
	await expectSettled(page);

	await dragOnto(page, blocks.nth(3), target);
	await expect(items(target)).toHaveText(['Heading', 'Button']);
	await expectSettled(page);

	await dragOnto(page, blocks.nth(1), items(target).nth(1));
	await expect(items(target)).toHaveText(['Heading', 'Paragraph', 'Button']);
	await expectSettled(page);
});

test('a copy that is dropped on its own list or on nothing comes to nothing', async ({ page }) => {
	const blocks = items(zone(page, 'blocks'));

	await dragBy(page, blocks.nth(0), 0, 90);
	await expectSettled(page);
	await dragBy(page, blocks.nth(0), 600, 300);
	await expectSettled(page);

	await expect(blocks).toHaveText(['Heading', 'Paragraph', 'Image', 'Button']);
	await expect(items(zone(page, 'page'))).toHaveCount(0);
});

test('allowDrop keeps other items out of the copy list', async ({ page }) => {
	const blocks = items(zone(page, 'blocks'));
	const target = items(zone(page, 'page'));

	await dragOnto(page, blocks.nth(0), zone(page, 'page'));
	await expect(target).toHaveText(['Heading']);
	await expectSettled(page);
	await dragOnto(page, blocks.nth(1), zone(page, 'page'));
	await expect(target).toHaveText(['Heading', 'Paragraph']);
	await expectSettled(page);

	// dropping on the blocks is dropping on nothing: the item goes back to where it was
	await dragOnto(page, target.nth(0), blocks.nth(2));
	await expectSettled(page);
	await expect(target).toHaveText(['Heading', 'Paragraph']);
	await expect(blocks).toHaveText(['Heading', 'Paragraph', 'Image', 'Button']);
});

test('what is dropped in the bin is gone, and the page has closed up by then', async ({ page }) => {
	const blocks = items(zone(page, 'blocks'));
	const target = items(zone(page, 'page'));
	const bin = zone(page, 'bin');

	for (const block of [0, 1, 2]) {
		await dragOnto(page, blocks.nth(block), zone(page, 'page'));
		await expectSettled(page);
	}
	await expect(target).toHaveText(['Heading', 'Paragraph', 'Image']);
	const tops = () =>
		target
			.filter({ hasNotText: 'Heading' })
			.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().y));

	const from = await center(target.nth(0));
	const to = await center(bin);
	await pickUp(page, target.nth(0), to.x - from.x, to.y - from.y);
	await expect(bin).toHaveAttribute('data-dnd-over', '');
	await page.waitForTimeout(300);
	const held = await tops();

	await page.mouse.up();
	await expectSettled(page);
	await expect(target).toHaveText(['Paragraph', 'Image']);
	// nothing moves when the item is deleted, the others had made up for it already
	expect(await tops()).toEqual(held);
	await expect(items(bin)).toHaveCount(0);
});

test('the bin does not take blocks that were never on the page', async ({ page }) => {
	const blocks = items(zone(page, 'blocks'));
	const bin = zone(page, 'bin');
	const from = await center(blocks.nth(0));
	const to = await center(bin);

	await pickUp(page, blocks.nth(0), to.x - from.x, to.y - from.y);
	await expect(bin).not.toHaveAttribute('data-dnd-over');
	await page.mouse.up();

	await expectSettled(page);
	await expect(items(zone(page, 'page'))).toHaveCount(0);
});

test('a drag that is cancelled is not taken for an item that was dropped', async ({ page }) => {
	const blocks = items(zone(page, 'blocks'));
	const target = items(zone(page, 'page'));

	await dragOnto(page, blocks.nth(0), zone(page, 'page'));
	await expect(target).toHaveText(['Heading']);
	await expectSettled(page);

	// held over the bin, where letting go would delete it, and then thought better of
	const from = await center(target.nth(0));
	const to = await center(zone(page, 'bin'));
	await pickUp(page, target.nth(0), to.x - from.x, to.y - from.y);
	await page.keyboard.press('Escape');
	await expectSettled(page);
	await page.mouse.up();

	await expect(target).toHaveText(['Heading']);
});
