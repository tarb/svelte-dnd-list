<!--
	Lists scroll on their own when an item is dragged near their edge, and so does the page.
 -->
<script lang="ts">
	import DragDropList, {
		VerticalDropZone,
		HorizontalDropZone,
		HorizontalCenterDropZone,
		reorder,
		type DropEvent
	} from '#lib';

	const numbers = () => Array.from({ length: 400 }, (_, i) => i + 1);

	let lists = $state({ y: numbers(), x: numbers(), center: numbers() });

	function onDrop({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		// every list is in a group of its own, so an item always stays in its list
		const id = from.dropZoneID as keyof typeof lists;
		lists[id] = reorder(lists[id], from.index, to.index);
	}
</script>

<h1>Svelte Dnd List - Scrollable Containers Example</h1>

<div class="flex root">
	<div class="container y">
		<DragDropList
			id="y"
			group="y"
			type={VerticalDropZone}
			itemSize={50}
			itemCount={lists.y.length}
			ondrop={onDrop}
		>
			{#snippet children({ index })}
				<div class="item">{lists.y[index]}</div>
			{/snippet}
		</DragDropList>
	</div>

	<div class="flex stacked">
		<div class="container x">
			<DragDropList
				id="x"
				group="x"
				type={HorizontalDropZone}
				itemSize={50}
				itemCount={lists.x.length}
				ondrop={onDrop}
			>
				{#snippet children({ index })}
					<div class="item">{lists.x[index]}</div>
				{/snippet}
			</DragDropList>
		</div>

		<div class="container x">
			<DragDropList
				id="center"
				group="center"
				type={HorizontalCenterDropZone}
				itemSize={50}
				itemCount={lists.center.length}
				ondrop={onDrop}
			>
				{#snippet children({ index })}
					<div class="item">{lists.center[index]}</div>
				{/snippet}
			</DragDropList>
		</div>
	</div>
</div>

<style>
	.flex {
		display: flex;
		gap: 20px;
	}
	.root {
		max-width: 100vw;
	}
	.stacked {
		flex-direction: column;
	}
	.container {
		outline: 2px solid black;
		overflow: hidden;
		flex-shrink: 0;
	}
	.container.y {
		height: 1000px;
		width: 70px;
	}
	.container.x {
		width: 1000px;
		height: 70px;
	}
	div.item {
		display: flex;
		justify-content: center;
		align-items: center;
		width: 50px;
		height: 50px;
		border: 1px solid black;
		box-sizing: border-box;
	}
</style>
