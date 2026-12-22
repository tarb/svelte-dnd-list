<!--
	This is a simple example that shows programmatically moving draggable items within and between lists.
	The buttons are also what makes the lists usable without a mouse.
 -->
<script lang="ts">
	import { tick } from 'svelte';
	import DragDropList, { HorizontalDropZone, type DropEvent } from '#lib';
	import ProgramaticCard from './ProgramaticCard.svelte';

	let alist = $state<DragDropList>();
	let blist = $state<DragDropList>();

	let colors = $state<Record<string, string[]>>({
		a: ['cyan', 'blue', 'green', 'lime'],
		b: ['yellow', 'orange', 'red', 'pink']
	});

	/** Move a card to the same place in the other list, or to the end of it */
	async function across(
		from: DragDropList | undefined,
		to: DragDropList | undefined,
		index: number
	) {
		if (!from || !to) {
			return;
		}

		const id = to.dropzone.id;
		const at = Math.min(index, colors[id].length);
		if (!(await from.move(index, at, to.dropzone))) {
			return;
		}

		// In its new list the card is a new element, and the button that was pressed went with
		// the old one. Hand the focus on to the button that takes the card back.
		await tick();
		if (document.activeElement === document.body) {
			document
				.querySelector<HTMLElement>(
					`[data-dnd-zone="${id}"] > [data-dnd-item]:nth-child(${at + 1}) :is(.up, .down)`
				)
				?.focus();
		}
	}

	// items that were moved with move() end up here too, just like the ones that were dragged
	function onDrop({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		const [moving] = colors[from.dropZoneID].splice(from.index, 1);
		colors[to.dropZoneID].splice(to.index, 0, moving);
	}
</script>

<h1>Svelte Dnd List - Programmatic Example</h1>

<DragDropList
	bind:this={alist}
	id="a"
	zoneClass="zone"
	type={HorizontalDropZone}
	itemSize={80}
	itemCount={colors.a.length}
	keyFn={(i) => colors.a[i]}
	ondrop={onDrop}
>
	{#snippet children({ index })}
		<ProgramaticCard
			color={colors.a[index]}
			onleft={index > 0 ? () => alist?.move(index, index - 1, alist.dropzone) : undefined}
			onright={index < colors.a.length - 1
				? () => alist?.move(index, index + 1, alist.dropzone)
				: undefined}
			ondown={() => across(alist, blist, index)}
		/>
	{/snippet}
</DragDropList>

<DragDropList
	bind:this={blist}
	id="b"
	zoneClass="zone"
	type={HorizontalDropZone}
	itemSize={80}
	itemCount={colors.b.length}
	keyFn={(i) => colors.b[i]}
	ondrop={onDrop}
>
	{#snippet children({ index })}
		<ProgramaticCard
			color={colors.b[index]}
			onleft={index > 0 ? () => blist?.move(index, index - 1, blist.dropzone) : undefined}
			onright={index < colors.b.length - 1
				? () => blist?.move(index, index + 1, blist.dropzone)
				: undefined}
			onup={() => across(blist, alist, index)}
		/>
	{/snippet}
</DragDropList>

<style>
	/* for the zone to hold its height when empty */
	:global(.zone) {
		min-height: 80px;
	}
</style>
