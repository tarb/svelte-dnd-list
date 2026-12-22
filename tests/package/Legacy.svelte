<!--
	What an app has that was written for 0.1 and went through `npx sv migrate svelte-5`, or that
	only had its `let:index` replaced: drops are still listened for with `on:drop`. Checked
	against the types of the built package, like Consumer.svelte.
-->
<script lang="ts">
	import DragDropList, { VerticalDropZone, reorder, type DropEvent } from 'svelte-dnd-list';

	let items = $state([1, 2, 3, 4, 5]);
	let list = $state<DragDropList>();

	function onDrop({ detail: { from, to } }: CustomEvent<DropEvent>) {
		if (!to || from === to) {
			return;
		}

		items = reorder(items, from.index, to.index);
	}
</script>

<DragDropList
	bind:this={list}
	id="example"
	type={VerticalDropZone}
	itemSize={50}
	itemCount={items.length}
	on:drop={onDrop}
>
	{#snippet children({ index })}
		<div>{items[index]}</div>
	{/snippet}
</DragDropList>

<button onclick={() => list?.move(1, 0, list.dropzone)}>First</button>
