# Changelog

## 0.2.0

The library is rewritten for Svelte 5. It needs Svelte 5 to run, the components that use it can be in runes mode or not. For Svelte 3 and 4, stay on 0.1.

### Breaking

- Items are rendered with a `children` snippet instead of the default slot: `let:index let:drag` becomes `{#snippet children({ index, drag })}`. This is what `npx sv migrate svelte-5` writes, so components that were migrated that way keep working as they are. Leftover `let:` directives fail loudly when the list is mounted.
- The package has a single entry point. Import everything from `svelte-dnd-list`: the deep imports `svelte-dnd-list/types`, `/funcs`, `/VerticalDropZone`, `/HorizontalDropZone`, `/HorizontalCenterDropZone` and `/DragDropList.svelte` are gone.
- The drop zone classes are implemented differently, and the `DropZone` interface with them. The three built in classes are used the same way, classes of your own that implemented the old interface need to be redone. Treat a `dropzone` as opaque apart from its `id`.
- `Direction` and `EventType` are objects with a type of the same name instead of `const enum`s, which could not be used with `isolatedModules`. Their values are the same. `EventType.Programatic` and `DropZoneConstuctable` got the spelling they deserve, as `EventType.Programmatic` and `DropZoneConstructable`; the old names still work.
- The `drag` given to items only has `type`, `sourceZone`, `destZone`, `sourceIndex`, `hoverIndex` and `el`. `hoverIndex` is `undefined` rather than `-1` when the item is over no list. The `Click` type is gone.
- A bound list only has `dropzone`, `move()` and `remove()`. Props can no longer be read from it, and `<svelte:options immutable />` is no longer of use.
- `ondrop` is the way to hear about drops, with the event as its argument instead of in `detail`. `on:drop` still works, in TypeScript as well, and will go when Svelte drops `on:`.

### Changed

- Where an item is dropped depends on where the item is, not on where the pointer is: an item takes the place of a neighbour once it covers more than half of it. It used to be the place under the pointer, which made it matter where in the item it was picked up.
- For a drop within a list, `to.index` is the index the item ends up at, from `0` to `itemCount - 1`. It could be `itemCount` before, for an item dropped below the last one, and dropping the last item below itself was reported as a move.
- A drag that is cancelled is reported as `to === from`, like an item that is dropped where it started. `to` is only `undefined` for an item that left every list.
- Dragging uses pointer events instead of mouse and touch events. To keep part of an item from starting a drag, give it a `data-dnd-ignore` attribute, or stop `pointerdown` from bubbling instead of `mousedown` and `touchstart`.
- With `useHandle`, touching an item outside of its handle is left to the browser, so that it can scroll.
- Lists and the window only scroll in the direction an item is being dragged in, instead of whenever it is held near an edge. A list that carries on beyond the window scrolls at the edge of the window, and the window does not scroll where the page hides what does not fit. Scrolling no longer depends on the refresh rate of the screen.
- Lists can change while an item is dragged. With a `keyFn` the drag carries on: the item that is held is known by its key, and the drop event has the index it is at by then. The drag is cancelled when that item itself is removed, or when a list without a `keyFn` gets more or fewer items, as it cannot tell them apart. `move()` and `remove()` are called off when the list of their item changes on the way: `ondrop` is called with `to === from`, and they resolve to `false`.
- `keyFn` has no default. It used to be the index, and a `keyFn` that returns the index has to go: the list takes it for a key that stays with the item, and follows the wrong item when the list changes during a drag.
- `priority` does what it says. It used to have no effect.
- `remove()` fades the item out all the way.
- The list element has `role="list"` and its `data-dnd-zone` attribute has the `id` of the list as its value, the elements around the items have `role="listitem"`.
- The style rule for `data-dnd-handle` only applies inside of a list.
- The demo site and the package are built with SvelteKit 3 and Vite 8. The component no longer needs sass.

### Added

- Items of any size: `itemSize` is optional. Without it every item is as big as its content. Items are measured when a drag starts, and again when one changes size during it ([#5](https://github.com/tarb/svelte-dnd-list/issues/5), [#6](https://github.com/tarb/svelte-dnd-list/issues/6)).
- `group`: lists only exchange items with lists of the same group ([#4](https://github.com/tarb/svelte-dnd-list/issues/4)).
- `allowDrop`: lets a list refuse an item that comes from another list ([#4](https://github.com/tarb/svelte-dnd-list/issues/4)).
- `lockAxis`: only lets a dragged item move along the x or the y axis ([#9](https://github.com/tarb/svelte-dnd-list/issues/9)).
- Pressing Escape cancels a drag.
- `dragging` in the argument of the `children` snippet: whether the item is the one being dragged.
- `type` on drop events: whether the item was dragged, dragged as a copy, or moved from code.
- `data-dnd-over` on the list an item is dragged over.
- `data-dnd-ignore` for parts of an item that should not start a drag.
- `data-dnd-grounded` on the dragged item while it is back in its list to be measured, for styles that are not to count then.
- The dragged item is moved with `translate`, so that `[data-dnd-dragging]` can be given a `scale`, a `rotate` or a `transform` of its own.
- A button inside of an item that moves the item within its list with `move()` keeps the focus.
- `move()` and `remove()` resolve to whether the item went anywhere.
- `DragDropList` is a named export as well as the default one, and its props are exported as `DragDropListProps`.
- Tests, and a workflow that runs them.

### Fixed

- Works with Svelte 5 ([#8](https://github.com/tarb/svelte-dnd-list/issues/8)).
- The package has an `exports` map with a `svelte` condition, which gets rid of the warning from vite-plugin-svelte ([#7](https://github.com/tarb/svelte-dnd-list/issues/7)), and its files import each other with file extensions, which fixes bundling with webpack and types under `node16` module resolution ([#6](https://github.com/tarb/svelte-dnd-list/issues/6)).
- `HorizontalCenterDropZone` no longer relies on `import.meta.env`, which only exists when the app is built with Vite ([#6](https://github.com/tarb/svelte-dnd-list/issues/6)).
- A drop could get stuck, taking every list on the page with it: when an item was let go exactly where it belonged in another list, when `move()` had nowhere to go, when transitions were turned off, when a list or an item went away during a drag, and when a drop handler threw.
- Lists inside of lists: pressing an item of the inner list dragged the item of the outer list around it.
- An item could be picked up again while it was still on its way to where it was dropped, or while `move()` was moving it.
- A second finger on the screen ended a drag or kept one from starting, and a touch that the browser took over left the item floating.
- Letting go of the mouse where the page could not see it, such as after dragging an image inside of an item, left the item following the pointer.
- A drag is no longer followed by a click on what is around the list.
- A list inside of something with a `transform`, such as a dialog, dragged its items away from the pointer.
- Form fields inside of an item could not be used without dragging the item along.
- The copy of an item from a `copy` list was dropped in the list it was last over, even after it was dragged back. Dragging a copy also broke up the list it came from when that was a `HorizontalCenterDropZone`.
- Scrolling with the wheel during a drag left the item where it would have been dropped before, and so did the list or the window scrolling by itself.
- Lists with padding, a border, or space between the items, and items that are not as wide as their list, were measured wrong.
- Making room for an item from another list made the list itself bigger, instead of what it scrolls.
- `HorizontalCenterDropZone`: the items jumped when an item was dropped in a list that it did not fit in, when one was moved from code, and after the list had become shorter.
- A list passed its `priority` and its `itemCount` to its drop zone the wrong way around.
- Text in items could be selected while dragging in Safari.
- The examples no longer change the data they import, which had the server render fewer cards with every request, and the lists of the scrolling example each have a list of their own. The demo site has its favicon back.

### Migrating from 0.1

1. Update to Svelte 5.
2. Replace `let:index` and `let:drag` with a snippet, unless `sv migrate` already did:

   ```svelte
   <DragDropList
   	id="example"
   	type={VerticalDropZone}
   	itemSize={50}
   	itemCount={items.length}
   	ondrop={onDrop}
   >
   	{#snippet children({ index, drag })}
   		<div>{items[index]}</div>
   	{/snippet}
   </DragDropList>
   ```

3. Replace `on:drop={onDrop}` with `ondrop={onDrop}`, and have the handler take the event itself instead of its `detail`. Until then `on:drop` works as before:

   ```ts
   function onDrop({ from, to }: DropEvent) {
   	if (!to || to === from) {
   		return;
   	}

   	items = reorder(items, from.index, to.index);
   }
   ```

4. In components that use runes, declare what the list renders with `$state`: `let items = $state([...])`.
5. Replace deep imports with imports from `svelte-dnd-list`.
6. If you looked at `drag.hoverIndex === -1`, `EventType` or `Direction` as numbers, or anything of a `dropzone` other than its `id`, see the breaking changes above.
