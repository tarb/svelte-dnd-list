<!--
	Lists inside of lists: the columns of the board can be reordered by their heading, and the
	cards can be moved within and between the columns. Groups keep the two apart.
 -->
<script lang="ts">
	import DragDropList, {
		HorizontalDropZone,
		VerticalDropZone,
		reorder,
		type DropEvent
	} from '#lib';

	let columns = $state([
		{
			id: 'todo',
			title: 'To do',
			cards: ['Write the docs', 'Reply to the open issues', 'Plan the next release']
		},
		{ id: 'doing', title: 'Doing', cards: ['Try it out on a phone'] },
		{ id: 'done', title: 'Done', cards: ['Items of any size', 'Dragging along one axis only'] }
	]);

	function onDropColumn({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		columns = reorder(columns, from.index, to.index);
	}

	function onDropCard({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		const source = columns.find((column) => column.id === from.dropZoneID);
		const dest = columns.find((column) => column.id === to.dropZoneID);
		if (!source || !dest) {
			return;
		}

		const [card] = source.cards.splice(from.index, 1);
		dest.cards.splice(to.index, 0, card);
	}
</script>

<h1>Svelte Dnd List - Board Example</h1>

<div class="board">
	<DragDropList
		id="board"
		group="columns"
		useHandle
		type={HorizontalDropZone}
		itemSize={260}
		itemCount={columns.length}
		keyFn={(i) => columns[i].id}
		ondrop={onDropColumn}
	>
		{#snippet children({ index })}
			{@const column = columns[index]}

			<section>
				<!-- the heading is the handle the column is dragged by -->
				<h2 data-dnd-handle>{column.title}</h2>

				<div class="cards">
					<DragDropList
						id={column.id}
						group="cards"
						type={VerticalDropZone}
						itemCount={column.cards.length}
						keyFn={(i) => column.cards[i]}
						ondrop={onDropCard}
					>
						{#snippet children({ index })}
							<div class="card">{column.cards[index]}</div>
						{/snippet}
					</DragDropList>
				</div>
			</section>
		{/snippet}
	</DragDropList>
</div>

<style>
	.board {
		height: 420px;
	}

	section {
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
		height: 100%;
		margin-right: 12px;
		background: #e9ebee;
		border-radius: 6px;
	}
	h2 {
		margin: 0;
		padding: 12px;
		font-size: 16px;
	}

	/* takes up the rest of the column, so that cards can be dropped anywhere below the heading */
	.cards {
		flex: 1;
		min-height: 0;
	}
	.card {
		margin: 0 8px 8px;
		padding: 10px 12px;
		border-radius: 4px;
		background: white;
		box-shadow:
			0 1px 3px rgba(0, 0, 0, 0.12),
			0 1px 2px rgba(0, 0, 0, 0.24);
		line-height: 1.4;
		cursor: grab;
	}
</style>
