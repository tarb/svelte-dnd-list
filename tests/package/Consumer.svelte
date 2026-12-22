<!--
	What an app that has the package installed would write, checked against the types that the
	package ships: `svelte-dnd-list` is the built package here, and not the source next door.
	`npm run package` runs the check, after it has built the package.
-->
<script lang="ts">
	import DragDropList, {
		HorizontalDropZone,
		VerticalDropZone,
		reorder,
		type DropEvent
	} from 'svelte-dnd-list';

	let items = $state([1, 2, 3, 4, 5]);
	let tags = $state(['a', 'b']);
	let list = $state<DragDropList>();

	function onDrop({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		items = reorder(items, from.index, to.index);
	}

	async function first() {
		const moved: boolean | undefined = await list?.move(1, 0, list.dropzone);
		return moved;
	}
</script>

<DragDropList
	bind:this={list}
	id="example"
	type={VerticalDropZone}
	itemSize={50}
	itemCount={items.length}
	ondrop={onDrop}
>
	{#snippet children({ index, dragging, drag })}
		<div class:dragging data-over={drag?.destZone?.id}>{items[index]}</div>
	{/snippet}
</DragDropList>

<DragDropList
	id="tags"
	group="tags"
	lockAxis="x"
	useHandle
	type={HorizontalDropZone}
	itemCount={tags.length}
	keyFn={(index) => tags[index]}
	allowDrag={(index) => index > 0}
	allowDrop={(from) => from.dropZoneID === 'tags'}
	ondrop={({ type }) => void type}
>
	{#snippet children({ index })}
		<span data-dnd-handle>{tags[index]}</span>
	{/snippet}
</DragDropList>

<!-- a list that only ever takes items has nothing to render -->
<DragDropList id="bin" type={VerticalDropZone} itemCount={0} />

<button onclick={first}>First</button>
