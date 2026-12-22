<!--
	`lockAxis` only lets a dragged item move up and down, or left and right.
 -->
<script lang="ts">
	import DragDropList, {
		HorizontalDropZone,
		VerticalDropZone,
		reorder,
		type DropEvent
	} from '#lib';

	let rows = $state(['One', 'Two', 'Three', 'Four', 'Five']);
	let columns = $state(['A', 'B', 'C', 'D', 'E']);

	function onDropRow({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		rows = reorder(rows, from.index, to.index);
	}

	function onDropColumn({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		columns = reorder(columns, from.index, to.index);
	}
</script>

<h1>Svelte Dnd List - Lock Axis Example</h1>

<div class="rows">
	<DragDropList
		id="rows"
		group="rows"
		lockAxis="y"
		type={VerticalDropZone}
		itemSize={44}
		itemCount={rows.length}
		keyFn={(i) => rows[i]}
		ondrop={onDropRow}
	>
		{#snippet children({ index })}
			<div class="cell">{rows[index]}</div>
		{/snippet}
	</DragDropList>
</div>

<div class="columns">
	<DragDropList
		id="columns"
		group="columns"
		lockAxis="x"
		type={HorizontalDropZone}
		itemSize={80}
		itemCount={columns.length}
		keyFn={(i) => columns[i]}
		ondrop={onDropColumn}
	>
		{#snippet children({ index })}
			<div class="cell">{columns[index]}</div>
		{/snippet}
	</DragDropList>
</div>

<style>
	.rows {
		width: 240px;
		margin-bottom: 24px;
	}
	.columns {
		height: 44px;
	}

	.cell {
		display: flex;
		justify-content: center;
		align-items: center;
		box-sizing: border-box;
		width: 100%;
		height: 100%;
		border: 1px solid #323842;
		background: white;
		cursor: grab;
	}
</style>
