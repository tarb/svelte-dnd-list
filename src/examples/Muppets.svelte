<!--
	Several lists that exchange items. The cards change shape depending on the list they are
	over, are dragged by a handle, and can be moved from code as well.
 -->
<script lang="ts">
	import DragDropList, {
		HorizontalCenterDropZone,
		VerticalDropZone,
		type DropEvent,
		type Dragging
	} from '#lib';
	import data, { type Muppet } from './data';
	import MuppetCard from './MuppetCard.svelte';

	const tiers = [
		{ id: 'tierC', title: 'C Tier' },
		{ id: 'tierB', title: 'B Tier' },
		{ id: 'tierA', title: 'A Tier' },
		{ id: 'tierS', title: 'S Tier' }
	];

	const [kermit, piggy, fozzie, elmo, ...rest] = data;

	// the cards of every list, by the id of the list
	let cards = $state<Record<string, Muppet[]>>({
		pool: rest,
		tierS: [kermit],
		tierA: [piggy],
		tierB: [fozzie],
		tierC: [elmo]
	});

	let lists = $state<Record<string, DragDropList | undefined>>({});

	// cards are round in the pool, and when they are not over a list at all
	const isCompact = (drag: Dragging) => drag.destZone === undefined || drag.destZone.id === 'pool';

	function onDrop({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		const [moving] = cards[from.dropZoneID].splice(from.index, 1);
		cards[to.dropZoneID].splice(to.index, 0, moving);
	}

	function toPool(id: string, index: number, transitionDur?: number) {
		const pool = lists.pool;
		return pool && lists[id]?.move(index, 0, pool.dropzone, transitionDur);
	}

	async function clear() {
		for (const { id } of tiers) {
			const count = cards[id].length;
			for (let i = 0; i < count; ++i) await toPool(id, 0, 100);
		}
	}
</script>

<div class="root">
	<div class="description">
		<h1>Svelte Dnd List - Muppet Tier Example</h1>
		<button onclick={clear}> Reset </button>
	</div>

	<div class="pool">
		<DragDropList
			bind:this={lists.pool}
			id="pool"
			type={HorizontalCenterDropZone}
			itemSize={100}
			itemCount={cards.pool.length}
			keyFn={(i) => cards.pool[i].name}
			ondrop={onDrop}
		>
			{#snippet children({ index, dragging, drag })}
				<MuppetCard
					data={cards.pool[index]}
					{dragging}
					compact={dragging && drag ? isCompact(drag) : true}
				/>
			{/snippet}
		</DragDropList>
	</div>

	<div class="tier-lists">
		{#each tiers as { id, title } (id)}
			<div class="tier-list">
				<p>{title}</p>

				<DragDropList
					bind:this={lists[id]}
					{id}
					useHandle
					type={VerticalDropZone}
					itemSize={100}
					itemCount={cards[id].length}
					keyFn={(i) => cards[id][i].name}
					ondrop={onDrop}
				>
					{#snippet children({ index, dragging, drag })}
						<MuppetCard
							data={cards[id][index]}
							{dragging}
							compact={dragging && drag ? isCompact(drag) : false}
							onRemove={() => toPool(id, index)}
						/>
					{/snippet}
				</DragDropList>
			</div>
		{/each}
	</div>
</div>

<style>
	.root {
		margin: 0 auto;
	}

	.pool {
		height: 120px;
		margin-bottom: 20px;
	}
	.tier-lists {
		display: flex;
		flex-direction: row;
		height: 700px;
		gap: 15px;
	}
	/* in the middle of the page, and within reach when the page is too narrow for all four */
	.tier-list:first-child {
		margin-left: auto;
	}
	.tier-list:last-child {
		margin-right: auto;
	}

	.tier-list {
		display: flex;
		flex-direction: column;
		min-width: 300px;
		box-shadow:
			0 1px 3px rgba(0, 0, 0, 0.12),
			0 1px 2px rgba(0, 0, 0, 0.24);
		background-color: white;
	}
	.tier-list p {
		text-align: center;
		font-size: 18px;
		font-weight: 600;
	}
</style>
