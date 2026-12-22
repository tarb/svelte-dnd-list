<!--
	This is a very simple example that shows basic dragging and dropping in a vertical list.
 -->
<script lang="ts">
	import DragDropList, { VerticalDropZone, reorder, type DropEvent } from '#lib';

	let items = $state([1, 2, 3, 4, 5]);

	function onDrop({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		items = reorder(items, from.index, to.index);
	}
</script>

<h1>Svelte Dnd List - Simple Example</h1>

<DragDropList
	id="example"
	type={VerticalDropZone}
	itemSize={50}
	itemCount={items.length}
	ondrop={onDrop}
>
	{#snippet children({ index })}
		<div>{items[index]}</div>
	{/snippet}
</DragDropList>

<style>
	div {
		display: flex;
		justify-content: center;
		align-items: center;
		width: 50px;
		height: 50px;
		border: 1px solid black;
		box-sizing: border-box;
	}
</style>
