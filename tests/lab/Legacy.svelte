<!--
	A component from before runes, which still hears about drops through `on:drop`.
-->
<script lang="ts">
	import {
		DragDropList as List,
		VerticalDropZone,
		reorder,
		type DropEvent,
		type ItemContext
	} from '#lib';

	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- `on:drop` still works, but the types of the list no longer know about it
	const DragDropList: any = List;

	export let log: (event: CustomEvent<DropEvent>) => void;

	let items = ['x', 'y', 'z'];

	function onDrop(event: CustomEvent<DropEvent>) {
		log(event);

		const { from, to } = event.detail;
		if (!to || to === from) {
			return;
		}

		items = reorder(items, from.index, to.index);
	}
</script>

<DragDropList
	id="legacy"
	group="legacy"
	type={VerticalDropZone}
	itemSize={34}
	itemCount={items.length}
	on:drop={onDrop}
>
	{#snippet children({ index }: ItemContext)}
		<div class="cell">{items[index]}</div>
	{/snippet}
</DragDropList>

<style>
	.cell {
		display: flex;
		align-items: center;
		box-sizing: border-box;
		height: 30px;
		padding: 0 12px;
		background: #c9d6e8;
	}
</style>
