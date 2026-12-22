<!--
	A `copy` list hands out copies of its items and keeps the originals. The bin is a list
	as well, one that takes items and never has any: what is dropped there is deleted.
 -->
<script lang="ts">
	import DragDropList, { VerticalDropZone, reorder, type DropEvent } from '#lib';

	const blocks = ['Heading', 'Paragraph', 'Image', 'Button'];

	let page = $state<{ id: number; block: string }[]>([]);
	let nextId = 1;

	function onDrop({ from, to }: DropEvent) {
		// dropped where it was, or on nothing: an item is back in its place, a copy is gone
		if (!to || to === from) {
			return;
		}

		if (from.dropZoneID === 'blocks') {
			// a copy of a block was dropped on the page, which is the only list that takes them
			page.splice(to.index, 0, { id: nextId++, block: blocks[from.index] });
		} else if (to.dropZoneID === 'bin') {
			page.splice(from.index, 1);
		} else {
			page = reorder(page, from.index, to.index);
		}
	}
</script>

<h1>Svelte Dnd List - Copy Example</h1>
<p>Drag blocks onto the page. Drag them from the page to the bin to get rid of them.</p>

<div class="lists">
	<section>
		<h2>Blocks</h2>

		<!-- nothing can be dropped on the blocks themselves -->
		<DragDropList
			id="blocks"
			copy
			allowDrop={() => false}
			type={VerticalDropZone}
			itemSize={44}
			itemCount={blocks.length}
			ondrop={onDrop}
		>
			{#snippet children({ index })}
				<div class="block">{blocks[index]}</div>
			{/snippet}
		</DragDropList>
	</section>

	<section>
		<h2>Page</h2>

		<DragDropList
			id="page"
			type={VerticalDropZone}
			itemSize={44}
			itemCount={page.length}
			keyFn={(i) => page[i].id}
			ondrop={onDrop}
		>
			{#snippet children({ index })}
				<div class="block placed">{page[index].block}</div>
			{/snippet}
		</DragDropList>
	</section>

	<section class="bin">
		<h2>Bin</h2>

		<!-- takes what is on the page, and not the blocks that were never put on it -->
		<DragDropList
			id="bin"
			zoneClass="bin-list"
			allowDrop={(from) => from.dropZoneID === 'page'}
			type={VerticalDropZone}
			itemSize={44}
			itemCount={0}
			ondrop={onDrop}
		/>
	</section>
</div>

<style>
	.lists {
		display: flex;
		gap: 15px;
	}
	section {
		display: flex;
		flex-direction: column;
		width: 220px;
		height: 400px;
		background: white;
		box-shadow:
			0 1px 3px rgba(0, 0, 0, 0.12),
			0 1px 2px rgba(0, 0, 0, 0.24);
	}
	section.bin {
		height: 140px;
	}
	h2 {
		margin: 0;
		padding: 12px;
		font-size: 16px;
	}

	/* the list is told when something that it takes is held over it */
	:global(.bin-list) {
		transition: background-color 200ms;
	}
	:global(.bin-list[data-dnd-over]) {
		background-color: #f8d7da;
	}

	.block {
		display: flex;
		align-items: center;
		box-sizing: border-box;
		height: 40px;
		margin: 0 8px;
		padding: 0 12px;
		border: 1px dashed #323842;
		border-radius: 4px;
		background: white;
		cursor: grab;
	}
	.block.placed {
		border-style: solid;
	}
</style>
