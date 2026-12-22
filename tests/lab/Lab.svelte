<!--
	A page of lists for the browser tests to try things on, see vite.config.ts next to it.
	What a test needs to get at is on `window.lab`.
-->
<script lang="ts">
	import { mount, unmount } from 'svelte';
	import DragDropList, {
		EventType,
		HorizontalDropZone,
		VerticalDropZone,
		type Destination,
		type DragDropListProps,
		type Dragging,
		type DropEvent,
		type DropZone
	} from '#lib';
	import type { Lab } from './api';
	import Legacy from './Legacy.svelte';

	interface Row {
		id: number;
		text: string;
	}

	let nextId = 1;
	const rows = (prefix: string, count: number): Row[] =>
		Array.from({ length: count }, (_, i) => ({ id: nextId++, text: `${prefix}${i + 1}` }));

	let data = $state<Record<string, Row[]>>({
		a: rows('A', 5),
		b: rows('B', 3),
		copy: rows('C', 3),
		picky: rows('P', 3),
		form: rows('F', 3),
		walled: rows('W', 3),
		long: rows('L', 40),
		outer: rows('O', 2),
		'inner-O1': rows('I', 3),
		'inner-O2': rows('J', 3),
		plain: rows('U', 3),
		look: rows('K', 4)
	});
	let shown = $state<Record<string, boolean>>({ a: true, b: true });
	let settings = $state<{
		outerPriority: number;
		scrollSpeed: number;
		lookSize: number | undefined;
		plainSize: number;
	}>({ outerPriority: 1, scrollSpeed: 15, lookSize: 34, plainSize: 34 });
	let lists = $state<Record<string, DragDropList | undefined>>({});

	const picture =
		"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='30'%3E" +
		"%3Crect width='30' height='30' fill='%23e06c75'/%3E%3C/svg%3E";

	const lab: Lab = {
		events: [],
		clicks: [],
		throwOnDrop: false,
		allow: 'yes',
		asked: [],
		apply: true,
		given: [],
		beyond: [],
		kept: undefined,

		texts: (id) => data[id].map((row) => row.text),
		add(id) {
			data[id].unshift({ id: nextId, text: `N${nextId++}` });
		},
		removeLast(id) {
			data[id].pop();
		},
		removeAt(id, index) {
			data[id].splice(index, 1);
		},
		empty(id) {
			data[id].splice(0);
		},
		show(id, value) {
			shown[id] = value;
		},
		set(name, value) {
			if (name === 'lookSize') {
				settings.lookSize = value;
			} else if (value !== undefined) {
				settings[name] = value;
			}
		},
		move(id, index, destIndex, dest = id) {
			// a list that is not on the page has no `dropzone` to pass on
			const zone = lists[dest]?.dropzone as DropZone;
			return lists[id]!.move(index, destIndex, zone, 200);
		},
		async remove(id, index) {
			const removed = await lists[id]!.remove(index, 200);
			if (removed) {
				data[id].splice(index, 1);
			}
			return removed;
		},
		mountWithoutChildren() {
			// what a list gets from a component that renders it without anything inside
			const props: DragDropListProps = { id: 'none', type: VerticalDropZone, itemCount: 1 };
			try {
				void unmount(
					mount(DragDropList, {
						target: document.createElement('div'),
						props
					})
				);
				return '';
			} catch (error) {
				return error instanceof Error ? error.message : String(error);
			}
		}
	};
	window.lab = lab;

	function onDrop(list: string, event: DropEvent, legacy = false) {
		const { type, from, to } = event;
		lab.events.push({
			list,
			type,
			from: { ...from },
			to: to && { ...to },
			same: to === from,
			legacy
		});

		if (lab.throwOnDrop) {
			lab.throwOnDrop = false;
			throw new Error('lab: the drop handler throws');
		}
		// the component from before runes looks after its own items, and a list of lists has no
		// use for what is in those lists
		if (legacy || !lab.apply || !to || to === from) {
			return;
		}
		if (to.dropZoneID === 'outer' && list !== 'outer') {
			return;
		}

		if (type === EventType.UserCopy) {
			const { text } = data[from.dropZoneID][from.index];
			data[to.dropZoneID].splice(to.index, 0, { id: nextId++, text });
		} else {
			const [moving] = data[from.dropZoneID].splice(from.index, 1);
			data[to.dropZoneID].splice(to.index, 0, moving);
		}
	}

	function allow(from: Destination): boolean {
		// what a list is free to do with what it is asked about: look the item up
		lab.asked.push(data[from.dropZoneID]?.[from.index]?.text ?? '?');

		if (lab.allow === 'throw') {
			throw new Error('lab: allowDrop throws');
		}
		return lab.allow === 'yes';
	}

	/** Write down what an item of the list "look" was given, see `given`, `beyond` and `kept` */
	function told(
		text: string,
		dragging: boolean,
		held: string | undefined,
		drag: Dragging | undefined
	): string {
		lab.given.push(`${text}${dragging ? '*' : ''}:${held ?? '-'}`);

		if (drag) {
			lab.kept ??= drag;

			const room = drag.destZone && data[drag.destZone.id]?.length;
			const hover = drag.hoverIndex;
			if (room !== undefined && hover !== undefined && hover > room) {
				lab.beyond.push(`${hover}>${room}`);
			}
		}
		return text;
	}

	/** What some widgets do to everything inside of them: keep presses to themselves */
	function wall(node: HTMLElement) {
		const stop = (event: Event) => event.stopPropagation();
		node.addEventListener('pointerdown', stop);

		return { destroy: () => node.removeEventListener('pointerdown', stop) };
	}
</script>

{#snippet cell(id: string, index: number)}
	{@const text = data[id][index].text}
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="cell" onclick={() => lab.clicks.push(`row:${text}`)}>
		<span>{text}</span>
		<button onclick={() => lab.clicks.push(`button:${text}`)}>go</button>
	</div>
{/snippet}

<div class="lists">
	{#each ['a', 'b'] as id (id)}
		{#if shown[id]}
			<section>
				<h2>{id}</h2>
				<DragDropList
					bind:this={lists[id]}
					{id}
					type={VerticalDropZone}
					itemSize={44}
					itemCount={data[id].length}
					keyFn={(i) => data[id][i].id}
					allowDrop={id === 'b' ? allow : undefined}
					ondrop={(event) => onDrop(id, event)}
				>
					{#snippet children({ index })}
						{@render cell(id, index)}
					{/snippet}
				</DragDropList>
			</section>
		{/if}
	{/each}

	<section>
		<h2>copy</h2>
		<DragDropList
			id="copy"
			copy
			type={VerticalDropZone}
			itemSize={44}
			itemCount={data.copy.length}
			keyFn={(i) => data.copy[i].id}
			ondrop={(event) => onDrop('copy', event)}
		>
			{#snippet children({ index })}
				{@render cell('copy', index)}
			{/snippet}
		</DragDropList>
	</section>

	<section>
		<h2>picky</h2>
		<DragDropList
			id="picky"
			group="picky"
			itemClass="picky-item"
			allowDrag={(index) => index !== 0}
			type={VerticalDropZone}
			itemSize={44}
			itemCount={data.picky.length}
			keyFn={(i) => data.picky[i].id}
			ondrop={(event) => onDrop('picky', event)}
		>
			{#snippet children({ index })}
				{@render cell('picky', index)}
			{/snippet}
		</DragDropList>
	</section>

	<section>
		<h2>form</h2>
		<DragDropList
			id="form"
			group="form"
			type={VerticalDropZone}
			itemCount={data.form.length}
			keyFn={(i) => data.form[i].id}
			ondrop={(event) => onDrop('form', event)}
		>
			{#snippet children({ index })}
				{@const text = data.form[index].text}
				<div class="cell tall">
					<span>{text}</span>
					{#if text === 'F1'}
						<input aria-label="Name" value="type here" />
					{:else if text === 'F2'}
						<div class="slider" data-dnd-ignore>a slider</div>
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div class="stopper" onpointerdown={(event) => event.stopPropagation()}>||</div>
					{:else}
						<img alt="A red square" src={picture} />
					{/if}
				</div>
			{/snippet}
		</DragDropList>
	</section>

	<section>
		<h2>look</h2>
		<!--
			Its items look the item that is on the move up in the data, with the index they are
			given for it: something an app is free to do whenever it is given a drag.
		-->
		<DragDropList
			id="look"
			type={VerticalDropZone}
			itemSize={settings.lookSize}
			itemCount={data.look.length}
			keyFn={(i) => data.look[i].id}
			ondrop={(event) => onDrop('look', event)}
		>
			{#snippet children({ index, dragging, drag })}
				{@const held = drag && data[drag.sourceZone.id][drag.sourceIndex].text}
				<div class="cell small" data-held={held}>
					{told(data.look[index].text, dragging, held, drag)}
				</div>
			{/snippet}
		</DragDropList>
	</section>
</div>

<div class="lists">
	<section class="wide">
		<h2>nested</h2>
		<DragDropList
			id="outer"
			group="nested"
			priority={settings.outerPriority}
			type={HorizontalDropZone}
			itemCount={data.outer.length}
			keyFn={(i) => data.outer[i].id}
			ondrop={(event) => onDrop('outer', event)}
		>
			{#snippet children({ index })}
				{@const id = `inner-${data.outer[index].text}`}
				<div class="column">
					<h3>{data.outer[index].text}</h3>
					<div class="inner">
						<DragDropList
							{id}
							group="nested"
							allowDrop={(from) => from.dropZoneID !== 'outer'}
							type={VerticalDropZone}
							itemSize={34}
							itemCount={data[id].length}
							keyFn={(i) => data[id][i].id}
							ondrop={(event) => onDrop(id, event)}
						>
							{#snippet children({ index: i })}
								<div class="cell small">{data[id][i].text}</div>
							{/snippet}
						</DragDropList>
					</div>
				</div>
			{/snippet}
		</DragDropList>
	</section>

	<section class="short">
		<h2>long</h2>
		<DragDropList
			id="long"
			group="long"
			scrollSpeed={settings.scrollSpeed}
			type={VerticalDropZone}
			itemSize={34}
			itemCount={data.long.length}
			keyFn={(i) => data.long[i].id}
			ondrop={(event) => onDrop('long', event)}
		>
			{#snippet children({ index })}
				<div class="cell small">{data.long[index].text}</div>
			{/snippet}
		</DragDropList>
	</section>

	<section class="short">
		<h2>legacy</h2>
		<Legacy log={(event) => onDrop('legacy', event.detail, true)} />
	</section>

	<section class="short">
		<h2>plain</h2>
		<!-- without a `keyFn`: a list that only knows its items by where they are -->
		<DragDropList
			id="plain"
			type={VerticalDropZone}
			itemSize={settings.plainSize}
			itemCount={data.plain.length}
			ondrop={(event) => onDrop('plain', event)}
		>
			{#snippet children({ index })}
				<div class="cell small">{data.plain[index].text}</div>
			{/snippet}
		</DragDropList>
	</section>

	<section class="short" use:wall>
		<h2>walled</h2>
		<DragDropList
			id="walled"
			group="walled"
			type={VerticalDropZone}
			itemSize={34}
			itemCount={data.walled.length}
			keyFn={(i) => data.walled[i].id}
			ondrop={(event) => onDrop('walled', event)}
		>
			{#snippet children({ index })}
				<div class="cell small">{data.walled[index].text}</div>
			{/snippet}
		</DragDropList>
	</section>
</div>

<style>
	.lists {
		display: flex;
		gap: 16px;
		margin-bottom: 16px;
	}
	section {
		display: flex;
		flex-direction: column;
		width: 170px;
		height: 290px;
		outline: 1px solid #999;
		background: white;
	}
	section.wide {
		width: 340px;
	}
	section.wide,
	section.short {
		height: 230px;
	}
	h2,
	h3 {
		margin: 0;
		padding: 8px;
		font-size: 14px;
	}

	.cell {
		display: flex;
		align-items: center;
		justify-content: space-between;
		box-sizing: border-box;
		height: 40px;
		margin: 0 8px 4px;
		padding: 0 8px;
		background: #90baee;
	}
	.cell.small {
		height: 30px;
	}
	.cell.tall {
		height: 60px;
	}
	input {
		width: 80px;
	}
	.slider {
		padding: 4px;
		background: #f5b969;
	}

	.column {
		box-sizing: border-box;
		width: 150px;
		height: 100%;
		margin-right: 8px;
		background: #e8e8e8;
	}
	.inner {
		height: 150px;
	}
</style>
