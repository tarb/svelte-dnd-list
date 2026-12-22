<!--
	Items do not have to be the same size. Leave out `itemSize` and every item is as big as
	its content, also when it moves to a list that is narrower or wider. This example shows
	remove() as well, which animates an item out of a list.
 -->
<script lang="ts">
	import DragDropList, {
		HorizontalDropZone,
		VerticalDropZone,
		reorder,
		type DropEvent
	} from '#lib';

	interface Note {
		id: number;
		text: string;
	}

	const lists = [
		{ id: 'notes', title: 'To do' },
		{ id: 'done', title: 'Done' }
	];

	let notes = $state<Record<string, Note[]>>({
		notes: [
			{ id: 1, text: 'Buy milk' },
			{
				id: 2,
				text: 'Call the plumber about the kitchen tap. It has been dripping since the weekend, and the cupboard underneath is starting to smell.'
			},
			{ id: 3, text: 'Renew passport' },
			{
				id: 4,
				text: 'Plan the trip: book the ferry, find somewhere to stay for the first two nights, and work out whether the bikes fit on the car.'
			},
			{ id: 5, text: 'Water the plants' }
		],
		done: [{ id: 6, text: 'Post the letters' }]
	});

	let tags = $state(['svelte', 'drag and drop', 'ui', 'open source', 'lists', 'typescript']);

	let elements = $state<Record<string, DragDropList | undefined>>({});

	function onDropNote({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		const [moving] = notes[from.dropZoneID].splice(from.index, 1);
		notes[to.dropZoneID].splice(to.index, 0, moving);
	}

	function onDropTag({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		tags = reorder(tags, from.index, to.index);
	}

	async function discard(id: string, index: number) {
		// fades the note out and closes the gap, after which it is ours to take out of the data
		if (await elements[id]?.remove(index, 300)) {
			notes[id].splice(index, 1);
		}
	}
</script>

<h1>Svelte Dnd List - Variable Size Example</h1>

<div class="lists">
	{#each lists as { id, title } (id)}
		<section class={id}>
			<h2>{title}</h2>

			<DragDropList
				bind:this={elements[id]}
				{id}
				group="notes"
				type={VerticalDropZone}
				itemCount={notes[id].length}
				keyFn={(i) => notes[id][i].id}
				ondrop={onDropNote}
			>
				{#snippet children({ index, dragging })}
					<article class:dragging>
						<p>{notes[id][index].text}</p>
						<button aria-label="Discard" onclick={() => discard(id, index)}>✕</button>
					</article>
				{/snippet}
			</DragDropList>
		</section>
	{/each}
</div>

<div class="tags">
	<DragDropList
		id="tags"
		group="tags"
		type={HorizontalDropZone}
		itemCount={tags.length}
		keyFn={(i) => tags[i]}
		ondrop={onDropTag}
	>
		{#snippet children({ index })}
			<span class="tag">{tags[index]}</span>
		{/snippet}
	</DragDropList>
</div>

<style>
	/* the lists are as high as the highest of them, so that there is room to drop in the other */
	.lists {
		display: flex;
		gap: 24px;
	}
	section {
		display: flex;
		flex-direction: column;
		min-height: 200px;
	}
	section.notes {
		width: 320px;
	}
	section.done {
		width: 220px;
	}
	h2 {
		margin: 0 0 8px;
		font-size: 16px;
	}

	/* the space between two notes is part of the note, so that it moves along with it */
	article {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		margin-bottom: 8px;
		padding: 12px;
		border-radius: 4px;
		background: white;
		box-shadow:
			0 1px 3px rgba(0, 0, 0, 0.12),
			0 1px 2px rgba(0, 0, 0, 0.24);
		cursor: grab;
	}
	article.dragging {
		box-shadow:
			0 3px 6px rgba(0, 0, 0, 0.16),
			0 3px 6px rgba(0, 0, 0, 0.23);
	}
	article p {
		flex: 1;
		margin: 0;
		line-height: 1.4;
	}
	article button {
		border: none;
		background: none;
		opacity: 0.5;
		cursor: pointer;
	}
	article button:hover {
		opacity: 1;
	}

	.tags {
		height: 44px;
		margin-top: 24px;
	}
	.tag {
		display: block;
		margin: 6px 8px 6px 0;
		padding: 6px 12px;
		border-radius: 16px;
		background: #323842;
		color: white;
		white-space: nowrap;
		cursor: grab;
	}
</style>
