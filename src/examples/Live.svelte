<!--
	Lists that change while an item is being dragged: new items arrive, others go, and a
	whole list is taken off the page. The lists have a `keyFn`, so the item that is held is
	known by its key and the drag carries on, wherever that item is in its list by then.
	Only when the item itself is deleted is there nothing left to drag.
 -->
<script lang="ts">
	import DragDropList, { VerticalDropZone, type DropEvent } from '#lib';

	interface Message {
		id: number;
		text: string;
	}

	let nextId = 4;
	let messages = $state<Record<string, Message[]>>({
		inbox: [
			{ id: 3, text: 'Message 3' },
			{ id: 2, text: 'Message 2' },
			{ id: 1, text: 'Message 1' }
		],
		later: []
	});
	let showLater = $state(true);
	let receiving = $state(false);

	function receive() {
		messages.inbox.unshift({ id: nextId, text: `Message ${nextId++}` });
	}

	// messages that arrive by themselves, as a hand that is dragging cannot press a button
	$effect(() => {
		if (!receiving) {
			return;
		}

		const timer = setInterval(() => {
			receive();
			if (messages.inbox.length > 8) {
				deleteOldest();
			}
		}, 2000);
		return () => clearInterval(timer);
	});

	function deleteOldest() {
		messages.inbox.pop();
	}

	function reverse() {
		messages.inbox.reverse();
	}

	// the same messages all over again, the way polling a server for them would
	function refresh() {
		messages.inbox = messages.inbox.map((message) => ({ ...message }));
	}

	function onDrop({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		const [moving] = messages[from.dropZoneID].splice(from.index, 1);
		messages[to.dropZoneID].splice(to.index, 0, moving);
	}
</script>

<h1>Svelte Dnd List - Live Data Example</h1>

<p>
	<button onclick={receive}>Receive a message</button>
	<button onclick={deleteOldest}>Delete the oldest</button>
	<button onclick={reverse}>Reverse the inbox</button>
	<button onclick={refresh}>Refresh the inbox</button>
</p>
<p>
	<label>
		<input type="checkbox" bind:checked={receiving} /> Receive a message every 2 seconds
	</label>
	<label><input type="checkbox" bind:checked={showLater} /> Show the Later list</label>
</p>

<div class="lists">
	{#each ['inbox', 'later'] as id (id)}
		{#if id === 'inbox' || showLater}
			<section>
				<h2>{id === 'inbox' ? 'Inbox' : 'Later'}</h2>

				<DragDropList
					{id}
					type={VerticalDropZone}
					itemSize={44}
					itemCount={messages[id].length}
					keyFn={(i) => messages[id][i].id}
					ondrop={onDrop}
				>
					{#snippet children({ index })}
						<div class="message">{messages[id][index].text}</div>
					{/snippet}
				</DragDropList>
			</section>
		{/if}
	{/each}
</div>

<style>
	.lists {
		display: flex;
		gap: 15px;
	}
	section {
		display: flex;
		flex-direction: column;
		width: 220px;
		height: 400px;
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

	.message {
		display: flex;
		align-items: center;
		box-sizing: border-box;
		height: 40px;
		margin: 0 8px;
		padding: 0 12px;
		border-radius: 4px;
		background: #90baee;
		cursor: grab;
	}
</style>
