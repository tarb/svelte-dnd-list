# Svelte Dnd List

A very lightweight, dependency free and simple drag and drop library for Svelte. The library supports multiple types of lists, items of any size, and moving items between lists.

> Version 0.2 is written for Svelte 5. Coming from 0.1? See [Migrating from 0.1](#migrating-from-01). For Svelte 3 and 4, stay on `svelte-dnd-list@0.1`.

## Getting Started

Install through npm with:

```terminal
npm i svelte-dnd-list
```

Below is a very simple example that shows reordering an array of numbers in a vertical list. [You can play with this example here.](https://tarb.github.io/svelte-dnd-list/simple)

```svelte
<script lang="ts">
	import DragDropList, { VerticalDropZone, reorder, type DropEvent } from 'svelte-dnd-list';

	let items = $state([1, 2, 3, 4, 5]);

	function onDrop({ from, to }: DropEvent) {
		if (!to || to === from) {
			return;
		}

		items = reorder(items, from.index, to.index);
	}
</script>

<h1>Svelte Dnd List - Simple Example</h1>

<DragDropList
	id="example"
	type={VerticalDropZone}
	itemSize={50}
	itemCount={items.length}
	ondrop={onDrop}
>
	{#snippet children({ index })}
		<div>{items[index]}</div>
	{/snippet}
</DragDropList>

<style>
	div {
		display: flex;
		justify-content: center;
		align-items: center;
		width: 50px;
		height: 50px;
		border: 1px solid black;
		box-sizing: border-box;
	}
</style>
```

The list does not hold your data. You tell it how many items there are, it asks you to render each of them by index, and it tells you where an item was dropped. Moving the item in your data is up to you.

Lists on the same page take each other's items. Give a list that should keep to itself a `group` of its own, see [Restricting drops](#restricting-drops), or have its handler look at which list an item went to, see [Drop events](#drop-events).

## Examples

Every example is a page of the [demo site](https://tarb.github.io/svelte-dnd-list/) and a file in [src/examples](src/examples), with a card component next to it for the tier list and the programmatic example. They import the library as `#lib`, which in your app is `svelte-dnd-list`, and the tier list gets its cards from `data.ts`, which only works in a SvelteKit app as it is.

| Example                                                                                          | Source                                                |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| [Simple](https://tarb.github.io/svelte-dnd-list/simple)                                          | [Simple.svelte](src/examples/Simple.svelte)           |
| [Multiple lists, item morphing and programmatic moving](https://tarb.github.io/svelte-dnd-list/) | [Muppets.svelte](src/examples/Muppets.svelte)         |
| [Items of different sizes](https://tarb.github.io/svelte-dnd-list/variable)                      | [Variable.svelte](src/examples/Variable.svelte)       |
| [Scrollable containers](https://tarb.github.io/svelte-dnd-list/scroll)                           | [Scrollable.svelte](src/examples/Scrollable.svelte)   |
| [Programmatic control](https://tarb.github.io/svelte-dnd-list/programatic)                       | [Programatic.svelte](src/examples/Programatic.svelte) |
| [A board: lists inside of lists](https://tarb.github.io/svelte-dnd-list/board)                   | [Board.svelte](src/examples/Board.svelte)             |
| [Restricting where items can be dropped](https://tarb.github.io/svelte-dnd-list/groups)          | [Groups.svelte](src/examples/Groups.svelte)           |
| [Locking the drag to an axis](https://tarb.github.io/svelte-dnd-list/axis)                       | [Axis.svelte](src/examples/Axis.svelte)               |
| [Copying items, and a bin to drop them in](https://tarb.github.io/svelte-dnd-list/copy)          | [Copy.svelte](src/examples/Copy.svelte)               |
| [Lists that change while an item is dragged](https://tarb.github.io/svelte-dnd-list/live)        | [Live.svelte](src/examples/Live.svelte)               |

## Props

| Prop          | Type                             | Default   |                                                                                                                                                                                           |
| ------------- | -------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | `string`                         | required  | Identifies the list in drop events.                                                                                                                                                       |
| `type`        | drop zone class                  | required  | The layout: `VerticalDropZone`, `HorizontalDropZone` or `HorizontalCenterDropZone`. Fixed for the life of the list: wrap the list in `{#key}` to switch.                                  |
| `itemCount`   | `number`                         | required  | How many items the list has.                                                                                                                                                              |
| `children`    | snippet                          | required  | Renders an item, see [Rendering items](#rendering-items). Only a list that never has any items, such as a bin, can do without.                                                            |
| `itemSize`    | `number`                         |           | Size of every item along the list, in px. Leave it out for [items of any size](#items-of-any-size).                                                                                       |
| `ondrop`      | `(event: DropEvent) => void`     |           | Called when an item of this list was dragged, moved or removed. See [Drop events](#drop-events).                                                                                          |
| `keyFn`       | `(index) => string \| number`    |           | A unique key for the item at `index` that stays with the item, such as its id. Give one whenever items move between lists or have state, and for [lists that change](#lists-that-change). |
| `group`       | `string`                         |           | Lists only exchange items with lists of the same group. See [Restricting drops](#restricting-drops).                                                                                      |
| `allowDrop`   | `(from: Destination) => boolean` |           | Return false to refuse an item that comes from another list.                                                                                                                              |
| `allowDrag`   | `(index) => boolean`             | all items | Return false to keep an item from being dragged.                                                                                                                                          |
| `useHandle`   | `boolean`                        | `false`   | Only start a drag from an element with a `data-dnd-handle` attribute inside the item.                                                                                                     |
| `copy`        | `boolean`                        | `false`   | Drag a copy of the item and leave the item where it is. The copy is a snapshot of the item, taken when the drag starts.                                                                   |
| `lockAxis`    | `'x' \| 'y'`                     |           | Only let a dragged item move along this axis.                                                                                                                                             |
| `priority`    | `number`                         | `1`       | Where lists are inside of each other, the list with the highest priority gets the item, and then the innermost.                                                                           |
| `scrollSpeed` | `number`                         | `15`      | How fast to scroll when an item is dragged towards the edge of a scrollable area, in px per frame at 60Hz.                                                                                |
| `itemClass`   | `string`                         |           | Class for the element around every item.                                                                                                                                                  |
| `zoneClass`   | `string`                         |           | Class for the list element.                                                                                                                                                               |

## Rendering items

The `children` snippet is rendered once for every item, with:

- `index`: the index of the item to render
- `dragging`: true for the item that is being dragged or moved. In a `copy` list no item is, as it is the copy that moves.
- `drag`: the drag in progress, while it started in this list or is over it. It is the same for every item of the list. It has the list the dragged item came from and the one it is over as `sourceZone` and `destZone` (use their `id`), with `sourceIndex` and `hoverIndex`, the `type` of drag and the element that moves as `el`. In a list with a `keyFn`, `sourceIndex` is where the item is in your data at the moment you read it, so it can be used to look the item up there. `drag` is `undefined` from the moment the item is no longer in its list.

```svelte
<!-- a card takes another shape while it is dragged over the list "tier" -->
<DragDropList id="pool" type={HorizontalCenterDropZone} itemCount={pool.length} ondrop={onDrop}>
	{#snippet children({ index, dragging, drag })}
		<Card data={pool[index]} compact={!dragging || drag?.destZone?.id !== 'tier'} />
	{/snippet}
</DragDropList>
```

Transitions on the content of an item do not play when an item is added to or removed from the list, as that is what happens every time an item is dropped in another list. Mark a transition `|global` to have it play regardless.

`drag.hoverIndex` is there to show where the dragged item would go, by what the item at that index looks like. In a list without an `itemSize` that can be another size too: the list is measured again, and the dragged item stays at the index that this leaves it at until the pointer moves on.

## Drop events

`ondrop` is called once for every item that was dragged, moved with `move()` or removed with `remove()`, when the item has come to rest. Only the list the item comes from is told, also when the item went to another list, so lists that exchange items usually share one handler.

```ts
interface DropEvent {
	type: EventType; // UserDrag, UserCopy or Programmatic
	from: { dropZoneID: string; index: number };
	to?: { dropZoneID: string; index: number };
}
```

- `to === from`, the very same object: nothing moved. The item was dropped where it started, or the drag was cancelled.
- `to` is `undefined`: the item left every list. It was dropped outside of them or on a list that does not take it, or it was removed with `remove()`.
- otherwise the item goes to `to.index` of the list `to.dropZoneID`. Within its own list that is the index the item ends up at, which is what `reorder(items, from.index, to.index)` expects. In another list it is the index to insert it at.

`from.index` is where the item is in its list when it is dropped. That is where it was picked up, unless the [list changed](#lists-that-change) in between.

An item that was let go outside of every list is back where it came from by the time the handler is called. To have items deleted by dragging them somewhere, give them a list to be dropped in, as the [copy example](https://tarb.github.io/svelte-dnd-list/copy) does with its bin.

A handler for lists that exchange items can be as short as this:

```ts
let lists = $state<Record<string, Item[]>>({ todo: [], done: [] });

function onDrop({ from, to }: DropEvent) {
	if (!to || to === from) {
		return;
	}

	const [moving] = lists[from.dropZoneID].splice(from.index, 1);
	lists[to.dropZoneID].splice(to.index, 0, moving);
}
```

`on:drop` still works for components that have not switched to `ondrop` yet, with the event in `detail`. It is marked as deprecated, and will go when Svelte drops `on:`.

## Lists that change

A list can change while one of its items is being dragged: a message arrives, someone else deletes a card, the list is sorted. Give the list a `keyFn` and the drag carries on. The item that is held is known by its key, the other items take their new places around it, and the drop event has the index the item is at by then.

```svelte
<DragDropList
	id="inbox"
	type={VerticalDropZone}
	itemCount={messages.length}
	keyFn={(i) => messages[i].id}
	ondrop={onDrop}
>
	{#snippet children({ index })}
		<Message data={messages[index]} />
	{/snippet}
</DragDropList>
```

The key has to be something of the item that stays with it, such as its id. A `keyFn` that returns the index is worse than none: the list then takes whatever is at that index for the item that is held.

The drag is called off, and reported as a drop where `to === from`, when there is nothing left to carry on with:

- the item that is held is itself taken out of its list
- its list has no `keyFn`, and gets more or fewer items. Such a list only knows its items by their index, which says nothing about which item is held once the list has changed.

A list without a `keyFn` does not notice a change that leaves it with as many items as it had, such as being sorted. What is in the hand is then whatever is at that index now, and that is the item the drop event is about: a list that can change while it is in use needs a `keyFn`.

A list that an item from another list is held over can change with or without keys, it makes room afresh. An item that was let go of and is still on its way ends up where it was dropped. In a list with a `keyFn` that is in front of the item it was dropped in front of, in a list without one it is the index it was dropped at. An item that was dropped at the end of a list stays the last one in both.

`move()` and `remove()` are given an index, and what you do when they resolve is likely to go by that index too. When the list of their item changes before the item has arrived they are called off: `ondrop` is called with `to === from`, and they resolve to `false`. In a list with a `keyFn`, `from.index` is where the item is by then.

Lists can also come and go during a drag, along with the data they are about: a column of a board, say. When the list of the held item goes, the drag is over and nobody is told. A list that the item is held over just stops being there.

The [live data example](https://tarb.github.io/svelte-dnd-list/live) has lists that change in all of these ways.

## Items of any size

Leave out `itemSize` and every item is as big as its content. Items are measured when a drag starts, so they can all be different, and again when one of them changes size while another is dragged: an item that grows into place, a picture that loads. What an item is rendered as while it is `dragging` can be another size than the item: the room that is kept for it in its list is that of the item at rest. An item that is dragged to a narrower or wider list takes the size it will have there. That goes for content that looks different in another list as well, unless it gets there with a CSS transition: the dragged item is measured where the transition starts, so lists whose items change shape that way need an `itemSize`.

For space between the items, put a margin inside of the item, as the examples do, or set a `gap` on the list with `zoneClass`. Margins that differ from one item to the next are not supported.

A list stretches its items across itself: they are as wide as a vertical list and as high as a horizontal one. With another `align-items` on the list its own items can still be reordered, but an item that comes from another list is shown as big across the list as the first item there, until it is dropped.

## Sizing the list

The list element is `display: flex`, as high and wide as its parent, and scrolls when the items do not fit. Give that parent a size.

An empty list takes up no room by itself, so a list that can be empty needs to be given some, to have somewhere to drop the first item: a `min-height` or `min-width` on the list itself, through `zoneClass`, or a parent with a `height`. A `min-height` on the parent is not enough, as the list is `height: 100%` of a height that was never set.

Dragging an item towards the edge of a list that scrolls, or of the window, scrolls it.

## Handles

With `useHandle`, items are only dragged by the elements inside of them that have a `data-dnd-handle` attribute. On touch screens the rest of the item can then be used to scroll.

```svelte
<DragDropList id="list" useHandle type={VerticalDropZone} itemCount={items.length} ondrop={onDrop}>
	{#snippet children({ index })}
		<div class="row">
			<button data-dnd-handle aria-label="Drag to reorder">⠿</button>
			{items[index]}
		</div>
	{/snippet}
</DragDropList>
```

Without handles a drag starts anywhere in an item except in inputs, text areas, selects and anything `contenteditable`. Give other parts of an item that have a use of their own for the pointer, such as a slider, a `data-dnd-ignore` attribute to keep them from starting a drag, or have them stop the `pointerdown` event from bubbling. Both work with handles too.

## Restricting drops

Lists with a different `group` do not exchange items: a list without a group only takes items from other lists without one. `allowDrop` is for everything else. It is called when an item from another list is first dragged over the list, again when one of the two lists has changed since, and never for items of the list itself. It is given where the item comes from, as `from` in a drop event: `from.index` is where the item is in your data at that moment.

```svelte
<!-- takes fruit from the other fruit lists, and no more than three -->
<DragDropList
	id="basket"
	group="fruit"
	allowDrop={(from) => basket.length < 3}
	type={VerticalDropZone}
	itemCount={basket.length}
	ondrop={onDrop}
>
	...
</DragDropList>
```

A list that does not take an item is not there as far as the drag is concerned: letting go over it is letting go outside of every list.

## Moving items from code

Bind the list to get at its `dropzone` and its `move()` and `remove()` functions.

```svelte
<script lang="ts">
	let todo = $state<DragDropList>();
	let done = $state<DragDropList>();
</script>

<DragDropList bind:this={todo} id="todo" ... />
<DragDropList bind:this={done} id="done" ... />

<button onclick={() => done && todo?.move(0, 0, done.dropzone)}>Finish the first one</button>
```

- `move(srcIndex, destIndex, destZone, transitionDur = 500)` animates an item to another index, of the same list or of the list `destZone` belongs to. Groups and `allowDrop` do not apply.
- `remove(index, transitionDur = 500)` fades an item out while the others close the gap.

Both call `ondrop` when they are done, `remove()` without a `to`, and return a promise that resolves to `true` after that. It resolves to `false` when nothing was moved or removed:

- There was nothing to do: no such item, no such list on the page, or another item on the move already. `ondrop` is not called.
- The item did not go anywhere. It was moved to where it already was, the list of the item changed while the item was on its way (see [Lists that change](#lists-that-change)), or the list it was going to left the page. `ondrop` is called with `to === from`, for `remove()` as well: only a drop without a `to` is an item to take out of your data.

The index is the one the item has once the page is up to date with your data. That includes what you change right after the call: `list.move(0, 2, list.dropzone)` followed by `items.unshift(item)` moves the new item.

## Styling

`itemClass` and `zoneClass` have to be global classes, as the elements they end up on are not part of your component. These attributes can be styled as well:

| Attribute              |                                                                 |
| ---------------------- | --------------------------------------------------------------- |
| `data-dnd-zone`        | The list element. Its value is the `id` of the list.            |
| `data-dnd-over`        | On the list element while an item is dragged over the list.     |
| `data-dnd-item`        | The element around every item.                                  |
| `data-dnd-dragging`    | On the element of the item that is being dragged.               |
| `data-dnd-grounded`    | On that element while it is back in its list to be measured.    |
| `data-dnd-copy`        | The copy that is dragged from a `copy` list.                    |
| `data-dnd-placeholder` | Takes up the room of a dragged item, at the end of the list.    |
| `data-dnd-handle`      | Yours to put on the handles inside your items, see `useHandle`. |
| `data-dnd-ignore`      | Yours to put on parts of an item that should not start a drag.  |

The dragged item is moved with `translate`, which leaves `scale`, `rotate` and `transform` to you. An item that is shown a little bigger or turned while it is dragged, with `[data-dnd-dragging] { scale: 1.05; rotate: 2deg; }`, is shown that way around its middle and still takes the room in a list that it has without them.

A style for `[data-dnd-over]` can make the items of the list an item is over another size. The list is measured the way it is while the item is over it.

When a list changes during a drag it is measured again, with the dragged item back in its place for a moment that is never painted. The item keeps `data-dnd-dragging` for that, so that an animation on it does not start over. A style for the dragged item that changes how much room it takes, such as a margin, or anything that makes an item without an `itemSize` bigger or smaller, such as padding or bold text, would end up in what is measured: write it as `[data-dnd-dragging]:not([data-dnd-grounded])`.

## Accessibility

The list has `role="list"` and its items `role="listitem"`. Pressing Escape cancels a drag.

Dragging is all the list does by itself, and not everyone can drag. Give people another way to reorder, such as buttons that call `move()`, which is what the [programmatic example](https://tarb.github.io/svelte-dnd-list/programatic) does:

```svelte
<button
	aria-label="Move up"
	onclick={() => index > 0 && list?.move(index, index - 1, list.dropzone)}
>
	↑
</button>
```

A button that moves its own item within its list keeps the focus when the item has moved, so that it can be pressed again. This needs a `keyFn`: without one the elements stay where they are and only their content changes places, so the focus stays with the place, and the next press moves another item. In another list the item is rendered anew, so handing the focus on is up to you once `move()` has resolved, which the example does as well.

## Good to know

- One item can be on the move at a time, on the whole page. A list that is taken off the page while one of its items is on the move is not told anything.
- Lists are laid out left to right. Right to left layouts are not supported.
- A dragged item is taken out of its list with `position: fixed`. An ancestor with a `transform` is fine, one that is scaled or zoomed is not.
- The copy that is dragged out of a `copy` list is put at the end of `body`, or of the shadow root that the list is in, so that nothing gets in front of it. Styles that depend on where an item is in the page do not reach it there.
- Everything is rendered on the server like any other component, dragging starts working when the page is hydrated.

## Migrating from 0.1

Version 0.2 needs Svelte 5. Your own components do not have to use runes for it.

1. Render items with a snippet instead of `let:index`. If `npx sv migrate svelte-5` already did this for you, there is nothing to do.

   ```svelte
   <!-- before -->
   <DragDropList ... let:index let:drag>
   	<div>{items[index]}</div>
   </DragDropList>

   <!-- after -->
   <DragDropList ...>
   	{#snippet children({ index, drag })}
   		<div>{items[index]}</div>
   	{/snippet}
   </DragDropList>
   ```

2. Replace `on:drop={onDrop}` with `ondrop={onDrop}`, and take the event as it comes instead of from `detail`: `({ detail: { from, to } }: CustomEvent<DropEvent>)` becomes `({ from, to }: DropEvent)`. There is no hurry: `on:drop` still works, and will until Svelte drops `on:`.
3. Import everything from `svelte-dnd-list`. The deep imports (`svelte-dnd-list/types`, `/funcs`, `/VerticalDropZone` and so on) are gone.
4. In a component that uses runes, the items have to be `$state` for a drop to show: `let items = $state([...])`.
5. If you pass a `keyFn` that returns the index, which is what it did by default, take it out or have it return something of the item, such as its id. See [Lists that change](#lists-that-change).

The [changelog](CHANGELOG.md) has everything that changed, including what behaves differently.

## Development

```terminal
npm install
npm run dev
```

Use Node 24, as `.nvmrc` says, or 22.17 and later: `npm install` refuses versions that one of the tools does not support, which Node 23 and 25 are. `npm run check`, `npm run lint`, `npm run package` and `npm test` are what CI runs.

The tests in `src` run in Node. The ones in `tests` drag things around in a browser: the demo site, and the lists in `tests/lab`, a page of its own for everything that the demo site has no use for (`npm run lab` serves it for a look). They run in your own Chrome, or in the Chromium that `npx playwright install chromium` downloads when you run them with `PW_CHANNEL=chromium`.

With [Ardia](https://ardia.dev) as your browser, `npm run test:ardia` runs the same spec files in a background tab of the Ardia that is running, through its command line tool, and starts no other browser. Name parts of file names to run only those files, and `-g` for tests by their name: `npm run test:ardia -- live lab/shapes -g "changes"`. It builds and serves the demo site and the lab for the run, unless ports 4173 and 4174 serve them already, and closes its tab when it is done or interrupted. What it takes is in `tests/ardia`: a stand-in for the part of Playwright that the tests use, run by Node 22.18 or later.

`npm run build` builds the demo site into `docs`, which is what GitHub Pages serves: build it again, and commit it, when the library or an example has changed. CI says so when it was forgotten. `npm run package` builds the package into `dist`, and checks the component in `tests/package`, which uses the list the way an app would, against the types that the package ships.
