<!--
	Lists only exchange items with lists of the same `group`, and `allowDrop` lets a list
	decide for itself whether it takes an item from another list.
 -->
<script lang="ts">
	import DragDropList, { VerticalDropZone, type DropEvent } from '#lib';

	const lists = [
		{ id: 'fruit', title: 'Fruit', group: 'fruit', limit: 0 },
		{ id: 'fruit-basket', title: 'Fruit basket', group: 'fruit', limit: 3 },
		{ id: 'vegetables', title: 'Vegetables', group: 'vegetables', limit: 0 },
		{ id: 'vegetable-crate', title: 'Vegetable crate', group: 'vegetables', limit: 3 }
	];

	let produce = $state<Record<string, string[]>>({
		fruit: ['Apple', 'Banana', 'Cherry', 'Grapes', 'Lemon'],
		'fruit-basket': [],
		vegetables: ['Carrot', 'Broccoli', 'Sweetcorn', 'Aubergine', 'Potato'],
		'vegetable-crate': []
	});

	function onDrop({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		const [moving] = produce[from.dropZoneID].splice(from.index, 1);
		produce[to.dropZoneID].splice(to.index, 0, moving);
	}
</script>

<h1>Svelte Dnd List - Restricting Drops Example</h1>
<p>Fruit only goes with fruit, vegetables only with vegetables, and nothing fits a full list.</p>

<div class="lists">
	{#each lists as { id, title, group, limit } (id)}
		<section class={group}>
			<h2>
				{title}
				{#if limit}
					<small>holds {limit} at most</small>
				{/if}
			</h2>

			<DragDropList
				{id}
				{group}
				type={VerticalDropZone}
				itemSize={40}
				itemCount={produce[id].length}
				keyFn={(i) => produce[id][i]}
				allowDrop={limit ? () => produce[id].length < limit : undefined}
				ondrop={onDrop}
			>
				{#snippet children({ index })}
					<div class="produce">{produce[id][index]}</div>
				{/snippet}
			</DragDropList>
		</section>
	{/each}
</div>

<style>
	.lists {
		display: flex;
		flex-wrap: wrap;
		gap: 15px;
	}
	section {
		display: flex;
		flex-direction: column;
		width: 200px;
		height: 300px;
		background: white;
		box-shadow:
			0 1px 3px rgba(0, 0, 0, 0.12),
			0 1px 2px rgba(0, 0, 0, 0.24);
	}
	h2 {
		margin: 0;
		padding: 12px;
		font-size: 16px;
	}
	h2 small {
		display: block;
		font-weight: normal;
		opacity: 0.6;
	}

	.produce {
		display: flex;
		align-items: center;
		box-sizing: border-box;
		height: 36px;
		margin: 0 8px;
		padding: 0 12px;
		border-radius: 4px;
		cursor: grab;
	}
	.fruit .produce {
		background: #fbe66e;
	}
	.vegetables .produce {
		background: #72d5bf;
	}
</style>
