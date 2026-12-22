<!--
	Lists that are laid out in ways that are easy to get wrong: centred, with margins or padding
	on their items, stacked on top of each other, scrolled to their end. The tests compare where
	things are while an item is held with where they end up.
-->
<script lang="ts">
	import DragDropList, {
		HorizontalCenterDropZone,
		VerticalDropZone,
		type DropEvent,
		type DropZoneConstructable
	} from '#lib';
	import type { Shapes } from './api';

	interface Row {
		id: number;
		text: string;
	}

	interface Spec {
		id: string;
		group: string;
		/** how many items it starts with, named after `prefix` */
		count: number;
		prefix: string;
		type?: DropZoneConstructable;
		itemSize?: number;
		itemClass?: string;
		zoneClass?: string;
		/** class of what is rendered for an item */
		cell?: string;
	}

	const centred = { type: HorizontalCenterDropZone, itemSize: 50, cell: 'square' };
	const rowsOf: Spec[] = [
		{ id: 'centre-one', group: 'centre', count: 1, prefix: 'a', ...centred },
		{ id: 'centre-many', group: 'centre', count: 3, prefix: 'b', ...centred },
		{
			id: 'centre-spaced',
			group: 'spaced',
			count: 4,
			prefix: 'c',
			itemClass: 'spaced',
			...centred
		},
		// room for the four items that it has, and not for a fifth
		{
			id: 'centre-tight',
			group: 'tight',
			count: 4,
			prefix: 'r',
			type: HorizontalCenterDropZone,
			itemSize: 70,
			cell: 'filling'
		},
		{
			id: 'tight-from',
			group: 'tight',
			count: 2,
			prefix: 's',
			type: HorizontalCenterDropZone,
			itemSize: 70,
			cell: 'filling'
		}
	];
	const boxed = { itemSize: 40, itemClass: 'boxed', cell: 'filling' };
	const columns: (Spec & { box?: string })[] = [
		{ id: 'margin-full', group: 'margin', count: 3, prefix: 'd', itemClass: 'apart' },
		{ id: 'margin-empty', group: 'margin', count: 0, prefix: 'e', itemClass: 'apart' },
		{ id: 'boxed-from', group: 'boxed', count: 3, prefix: 'f', ...boxed },
		{ id: 'boxed-to', group: 'boxed', count: 2, prefix: 'g', ...boxed },
		{ id: 'calc-from', group: 'calc', count: 3, prefix: 'h', zoneClass: 'calc' },
		{ id: 'calc-one', group: 'calc', count: 1, prefix: 'i', zoneClass: 'calc' },
		{ id: 'short', group: 'shape', count: 3, prefix: 'j' },
		{ id: 'tall', group: 'shape', count: 2, prefix: 'k' },
		{ id: 'end-from', group: 'end', count: 2, prefix: 'n' },
		{ id: 'end-to', group: 'end', count: 12, prefix: 'o', box: 'low' },
		{ id: 'bar-from', group: 'bar', count: 2, prefix: 'p', cell: 'forty' },
		{ id: 'bar-to', group: 'bar', count: 7, prefix: 'q', cell: 'forty', box: 'exact' },
		// lists that put their items in the middle instead of stretching them
		{
			id: 'middle-from',
			group: 'middle',
			count: 2,
			prefix: 't',
			zoneClass: 'middle',
			cell: 'narrow'
		},
		{
			id: 'middle-empty',
			group: 'middle',
			count: 0,
			prefix: 'u',
			zoneClass: 'middle',
			cell: 'narrow'
		},
		// the item at the index the dragged one is held at is higher, to show where it will go
		{ id: 'mark', group: 'mark', count: 5, prefix: 'v', cell: 'mark' },
		{ id: 'mark-from', group: 'mark', count: 2, prefix: 'w', cell: 'mark' },
		// an item is something else, and smaller, while it is dragged
		{ id: 'ghost', group: 'ghost', count: 3, prefix: 'y', cell: 'card' }
	];
	// as high as their items, one on top of the other
	const stacked: Spec[] = [
		{ id: 'upper', group: 'stacked', count: 3, prefix: 'l' },
		{ id: 'lower', group: 'stacked', count: 3, prefix: 'm' }
	];

	let nextId = 1;
	let data = $state<Record<string, Row[]>>(
		Object.fromEntries(
			[...rowsOf, ...columns, ...stacked].map(({ id, count, prefix }) => [
				id,
				Array.from({ length: count }, (_, i) => ({ id: nextId++, text: `${prefix}${i + 1}` }))
			])
		)
	);
	let lists = $state<Record<string, DragDropList | undefined>>({});

	const shapes: Shapes = {
		readOnDrop: false,
		move: (id, index, destIndex, dest) =>
			lists[id]!.move(index, destIndex, lists[dest]!.dropzone, 300),
		add(id, last = false) {
			const row = { id: nextId, text: `x${nextId++}` };
			if (last) {
				data[id].push(row);
			} else {
				data[id].unshift(row);
			}
		},
		remove(id, last = false) {
			if (last) {
				data[id].pop();
			} else {
				data[id].shift();
			}
		}
	};
	window.shapes = shapes;

	function onDrop({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		if (shapes.readOnDrop) {
			void document.querySelector(`[data-dnd-zone="${to.dropZoneID}"]`)?.getBoundingClientRect();
		}
		const [moving] = data[from.dropZoneID].splice(from.index, 1);
		data[to.dropZoneID].splice(to.index, 0, moving);
	}
</script>

{#snippet list(spec: Spec)}
	<DragDropList
		bind:this={lists[spec.id]}
		id={spec.id}
		group={spec.group}
		type={spec.type ?? VerticalDropZone}
		itemSize={spec.itemSize}
		itemClass={spec.itemClass}
		zoneClass={spec.zoneClass}
		itemCount={data[spec.id].length}
		keyFn={(i) => data[spec.id][i].id}
		ondrop={onDrop}
	>
		{#snippet children({ index, dragging, drag })}
			<!-- in the list "tall", and on its way there, an item is another shape -->
			{@const where = dragging ? drag?.destZone?.id : spec.id}
			{@const marked =
				spec.cell === 'mark' && drag?.destZone?.id === spec.id && drag.hoverIndex === index}
			<div
				class="cell {spec.cell}"
				class:big={where === 'tall'}
				class:marked
				class:slim={spec.cell === 'card' && dragging}
			>
				{data[spec.id][index].text}
			</div>
		{/snippet}
	</DragDropList>
{/snippet}

<div class="page">
	<div class="rows">
		{#each rowsOf as spec (spec.id)}
			<section class="row" aria-label={spec.id}>{@render list(spec)}</section>
		{/each}

		<div class="stacked">
			{#each stacked as spec (spec.id)}
				<section aria-label={spec.id}>{@render list(spec)}</section>
			{/each}
		</div>
	</div>

	<div class="columns">
		{#each columns as spec (spec.id)}
			<section class="column {spec.box}" aria-label={spec.id}>{@render list(spec)}</section>
		{/each}
	</div>
</div>

<style>
	.page {
		display: flex;
		gap: 16px;
	}
	.rows {
		display: flex;
		flex-direction: column;
		gap: 12px;
		width: 300px;
	}
	.columns {
		display: flex;
		flex-wrap: wrap;
		align-content: flex-start;
		gap: 12px;
		width: 900px;
	}
	section {
		outline: 1px solid #999;
		background: white;
	}
	.row {
		height: 50px;
	}
	.column {
		width: 110px;
		height: 230px;
	}
	.column.low {
		height: 150px;
	}
	.column.exact {
		width: 200px;
		height: 300px;
	}
	.stacked {
		width: 110px;
	}
	.stacked section {
		margin-bottom: 8px;
	}

	.cell {
		box-sizing: border-box;
		height: 30px;
		border: 1px solid #323842;
		background: #90baee;
		font-size: 12px;
	}
	.cell.square {
		width: 100%;
		height: 50px;
	}
	.cell.narrow {
		width: 60px;
	}
	.cell.forty {
		height: 40px;
	}
	.cell.filling {
		height: 100%;
	}
	.cell.big {
		height: 80px;
	}
	.cell.marked {
		height: 46px;
	}
	.cell.card {
		height: 40px;
	}
	.cell.card.slim {
		height: 20px;
	}

	:global(.spaced) {
		margin: 0 6px;
	}
	:global(.apart) {
		margin: 8px;
	}
	:global(.boxed) {
		padding: 8px;
		border: 1px solid #323842;
	}
	:global(.calc) {
		gap: calc(2% + 4px);
	}
	:global(.middle) {
		align-items: center;
	}
</style>
