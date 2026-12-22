<svelte:options runes={true} />

<script lang="ts" module>
	const HANDLE_SELECTOR = '[data-dnd-handle]';
	/**
	 * Pressing these is not about dragging the item they are in: what is there to edit, and
	 * whatever the app says has a use of its own for the pointer.
	 */
	const IGNORE_SELECTOR =
		'[data-dnd-ignore], input, textarea, select, [contenteditable]:not([contenteditable="false"])';
</script>

<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { drag as active } from './drag.svelte.js';
	import * as engine from './engine.js';
	import { legacyDrop } from './legacy.js';
	import { tracker } from './track.js';
	import { Direction, EventType, type DragDropListProps, type DropZone } from './types.js';

	let {
		id,
		type,
		itemCount,
		itemSize,
		children,
		ondrop,
		keyFn,
		group,
		priority = 1,
		useHandle = false,
		copy = false,
		lockAxis,
		allowDrag = () => true,
		allowDrop,
		scrollSpeed = 15,
		itemClass = '',
		zoneClass = ''
	}: DragDropListProps = $props();

	/** A list that only ever takes items can do without `children`, one that has items cannot */
	function missing(): never {
		throw new Error(
			'svelte-dnd-list: a list needs to be told how to render its items, with ' +
				'{#snippet children({ index })}...{/snippet} inside of <DragDropList>'
		);
	}

	// keeps `on:drop` working for those who have not switched to `ondrop` yet
	const dispatch = legacyDrop();

	/** How many items that is, whatever was passed in: an attribute is a string */
	const whole = (value: unknown) => Math.max(0, Math.floor(Number(value)) || 0);

	// What the list goes by are numbers. Being derived, they also only change when there really
	// is another number of items or size.
	const count = $derived(whole(itemCount));
	const size = $derived(itemSize == null ? undefined : Number(itemSize));

	/** What the item at `index` is known by: its key, or where it is when the list has no keys */
	const key = (index: number) => (keyFn ? keyFn(index) : index);

	/** The layout of this list. Pass it to `move()` of another list to move an item here. */
	export const dropzone: DropZone = untrack(() => new type(id, count, Number(priority), size));

	const vertical = dropzone.direction === Direction.Vertical;
	const list: engine.List = {
		zone: dropzone,
		get keyed() {
			return !!keyFn;
		},
		key,
		index(known) {
			let found: number;
			try {
				found = untrack(() => {
					const total = whole(itemCount);
					// without keys all there is to say is that the list is still that long
					if (!keyFn) return known < total ? known : -1;

					const held = active.key;
					// where it was last is where it mostly still is: no need to go through them all
					for (const guess of [known, seen]) {
						if (guess >= 0 && guess < total && keyFn(guess) === held) return guess;
					}
					for (let index = 0; index < total; ++index) {
						if (keyFn(index) === held) return index;
					}
					return -1;
				});
			} catch {
				// Not something that can be said right now, see below. The engine is told once: a
				// list that can never say, with a `keyFn` that throws, is not asked over and over.
				if (!lost) engine.refresh();
				lost = true;
				return -1;
			}

			lost = false;
			if (found >= 0) seen = found;
			return found;
		},
		length() {
			try {
				return untrack(() => whole(itemCount));
			} catch {
				return -1;
			}
		},
		get copy() {
			return copy;
		},
		get scrollSpeed() {
			return scrollSpeed;
		},
		get lockAxis() {
			return lockAxis;
		},
		ondrop(event) {
			ondrop?.(event);
			dispatch(event);
		}
	};

	/*
	 * What the list says of itself to whoever looks at a move, see `index` and `length` above:
	 * where the item that is on the move is in it, and how long it is. That is asked while
	 * items are rendered, and holds for the list as the app has it right then. The engine only
	 * hears that a list has changed when the page is done with it.
	 *
	 * The ones who ask are the items of any list that looks at the move, and those can come
	 * before this list on the page. They are then rendered before the page has got to this
	 * list, which may be about to leave it, along with the data it is about: what it is given
	 * can no longer be worked out then. So the answer is worked out when it is asked for, and
	 * no track is kept of what it goes by. The page would look into that on its own, with
	 * nobody there to catch what comes of it. An answer that cannot be given is "not here",
	 * and the engine has the lists ask again once the page is done.
	 */

	/** where the item that is on the move was last found, which is the first place to look */
	let seen = -1;
	/** the list could not say where its item is, and the engine knows */
	let lost = false;

	// the drag in progress, as long as it has something to do with this list
	const drag = $derived.by(() => {
		const current = active.current;
		return current && (current.sourceZone === dropzone || current.destZone === dropzone)
			? current
			: undefined;
	});
	// The index of the item of this list that is on the move, if there is one: found by its key
	// in the list as the app has it right now. When a copy is dragged the item itself stays
	// where it is. This is for the items of this list alone to read. They are rendered when
	// the page has got to this list, so it can keep track of what the list is given.
	const dragged = $derived.by(() => {
		const move = active.published;
		if (move?.sourceZone !== dropzone || move.type === EventType.UserCopy) return -1;

		if (!keyFn) {
			// without keys all there is to say is that the list is still that long
			const known = move.sourceIndex;
			return known < count ? known : -1;
		}

		const held = active.key;
		for (let index = 0; index < count; ++index) {
			if (keyFn(index) === held) return index;
		}
		return -1;
	});

	$effect.pre(() => {
		dropzone.id = id;
		dropzone.group = group;
		dropzone.priority = Number(priority);
		dropzone.count = count;
		dropzone.itemSize = size;
		dropzone.itemClass = itemClass;
		dropzone.allowDrop = allowDrop;
	});

	$effect(() => {
		// whatever was measured for a drag in progress is void once the items change
		void count;
		void size;
		untrack(() => engine.invalidate(dropzone));
	});

	let el = $state<HTMLElement>();

	onMount(() => {
		dropzone.el = el;
		return engine.register(list);
	});

	// keeps track of which element is the item at which index, and of presses on them
	const track = tracker(dropzone, (event, index) => {
		const item = event.currentTarget as HTMLElement;
		const target = event.target as Element;

		if (useHandle) {
			const handle = target.closest(HANDLE_SELECTOR);
			if (!handle || !item.contains(handle)) return;
		}
		const ignored = target.closest(useHandle ? '[data-dnd-ignore]' : IGNORE_SELECTOR);
		if (ignored && item.contains(ignored)) return;

		if (allowDrag(index)) engine.pointerDown(list, index, event);
	});

	/**
	 * Animate the item at `srcIndex` to `destIndex` of the list `destZone` belongs to, which
	 * can be this list. `srcIndex` is the index the item has once the page is up to date with
	 * your data. Resolves when the item has arrived and the drop event was fired.
	 *
	 * Resolves to false when nothing moved. Either there was nothing to do, and no drop event:
	 * no such item, no such list on the page, or another item on the move already. Or the item
	 * did not go anywhere, which comes with a drop event where `to === from`: it was moved to
	 * where it already was, the list of the item changed while it was on its way, or the list
	 * it was going to left the page.
	 */
	export function move(
		srcIndex: number,
		destIndex: number,
		destZone: DropZone,
		transitionDur = 500
	): Promise<boolean> {
		return engine.move(list, srcIndex, destIndex, destZone, transitionDur);
	}

	/**
	 * Fade the item at `index` out. `index` is the index the item has once the page is up to
	 * date with your data. Resolves when it is gone and the drop event, which has no `to`, was
	 * fired: to true, and it is now up to you to take the item out of your data.
	 *
	 * Resolves to false when nothing is to be taken out. Either there was nothing to do, and no
	 * drop event: no such item, or another item on the move already. Or the list changed while
	 * the item was fading, and the removal was called off with a drop event where `to === from`.
	 */
	export function remove(index: number, transitionDur = 500): Promise<boolean> {
		return engine.remove(list, index, transitionDur);
	}
</script>

<div
	bind:this={el}
	role="list"
	data-dnd-zone={id ?? ''}
	class="{zoneClass} {dropzone.containerClass}"
>
	{#each { length: count } as _, index (key(index))}
		<div
			use:track={index}
			role="listitem"
			data-dnd-item
			data-dnd-grip={!useHandle && allowDrag(index) ? '' : undefined}
			class={itemClass}
			style:height={vertical && size !== undefined ? `${size}px` : undefined}
			style:width={!vertical && size !== undefined ? `${size}px` : undefined}
		>
			<!--
				The block keeps transitions on what is rendered from playing every time an item is
				added to or taken out of the list, which is what happens when one is dropped
				elsewhere: it would come back to fade out, long after it was seen to leave.
				The getters leave an item that does not look at the drag alone while there is one.
			-->
			{#if true}
				{@render (children ?? missing())({
					index,
					get dragging() {
						return dragged === index;
					},
					get drag() {
						// An item that is gone from its list is no longer on the move, also in the
						// moment before the engine has heard of it: looked at whenever this is read.
						return drag && drag.sourceIndex >= 0 ? drag : undefined;
					}
				})}
			{/if}
		</div>
	{/each}
</div>

<style>
	div[data-dnd-zone] {
		display: flex;
		position: relative;
		height: 100%;
		width: 100%;
		overflow: auto;
		overflow-anchor: none;
	}

	div[data-dnd-zone].horizontal {
		flex-direction: row;
	}

	div[data-dnd-zone].vertical {
		flex-direction: column;
	}

	/*
	 * Centre the items for as long as they fit. Unlike `justify-content: center` this keeps
	 * all of them within reach of the scrollbar once they no longer do. The item that is being
	 * dragged is still the first child, but no longer takes up room: unless it is back in the
	 * list for a moment, for the list to be measured.
	 */
	div[data-dnd-zone].center > :global(:first-child),
	div[data-dnd-zone].center
		> :global([data-dnd-dragging]:not([data-dnd-grounded]):first-child + *) {
		margin-left: auto;
	}

	div[data-dnd-zone].center > :global(:last-child) {
		margin-right: auto;
	}

	div[data-dnd-zone] > :global([data-dnd-placeholder]) {
		flex: 0 0 auto;
	}

	div[data-dnd-item] {
		position: relative;
		flex: 0 0 auto;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
	}

	/* an item that is dragged by all of it has to keep a touch from scrolling the page instead */
	div[data-dnd-item][data-dnd-grip],
	div[data-dnd-item] :global([data-dnd-handle]) {
		touch-action: none;
	}

	div[data-dnd-item] :global([data-dnd-handle]) {
		cursor: grab !important;
	}
</style>
