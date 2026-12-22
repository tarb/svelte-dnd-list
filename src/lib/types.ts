import type { Snippet } from 'svelte';

export const Direction = {
	Vertical: 0,
	Horizontal: 1
} as const;
export type Direction = (typeof Direction)[keyof typeof Direction];

export const EventType = {
	/** the item is being moved by `move()` or `remove()` */
	Programmatic: 0,
	/** @deprecated misspelling kept for backwards compatibility, use `Programmatic` */
	Programatic: 0,
	/** the user is dragging the item */
	UserDrag: 1,
	/** the user is dragging a copy of the item (`copy` lists) */
	UserCopy: 2
} as const;
export type EventType = (typeof EventType)[keyof typeof EventType];

export interface Point {
	x: number;
	y: number;
}

export interface Size {
	width: number;
	height: number;
}

/** A position in a list */
export interface Destination {
	/** `id` of the list */
	dropZoneID: string;
	index: number;
}

export interface DropEvent {
	/** how the item was moved: dragged, dragged as a copy, or by `move()` / `remove()` */
	type: EventType;
	/**
	 * Where the item came from: the index it had in its list when it was dropped. A list that
	 * changed while the item was dragged can have made that another one than it was picked up at.
	 */
	from: Destination;
	/**
	 * Where the item went:
	 * - the same object as `from` when nothing moved: the item was dropped back where it
	 *   started, or the drag was cancelled. `to === from` is all it takes to tell.
	 * - `undefined` when the item left every list: it was dropped outside of them, or on a
	 *   list that does not take it, or it was removed with `remove()`
	 * - otherwise the list and the index the item now belongs at. Within its own list that is
	 *   the index the item ends up at, from `0` to `itemCount - 1`. In another list it is
	 *   the index to insert it at, from `0` to the `itemCount` of that list.
	 */
	to?: Destination;
}

/**
 * The drag that is currently in progress, passed to the `children` snippet of the lists involved.
 * One that is kept until the drag is over goes on to say how that drag ended.
 */
export interface Dragging {
	readonly type: EventType;
	/** the list the item comes from */
	readonly sourceZone: DropZone;
	/**
	 * Index of the item in the list it comes from, as that list is now. In a list with a
	 * `keyFn` that is where the item is in your data at the moment this is read, and -1 when
	 * it is no longer there: `drag` is `undefined` from then on.
	 */
	readonly sourceIndex: number;
	/** the list the item is currently over, if any */
	readonly destZone: DropZone | undefined;
	/** the index the item would be dropped at in `destZone`, which that list has room for */
	readonly hoverIndex: number | undefined;
	/** the element that is moving */
	readonly el: HTMLElement;
}

/** The argument of the `children` snippet */
export interface ItemContext {
	/** index of the item to render */
	index: number;
	/** this item is the one that is being dragged or moved */
	dragging: boolean;
	/** the drag in progress, when it started in this list or is currently over it */
	drag: Dragging | undefined;
}

/** The props of `DragDropList` */
export interface DragDropListProps {
	/** Identifies the list in drop events. */
	id: string;
	/** The layout: `VerticalDropZone`, `HorizontalDropZone` or `HorizontalCenterDropZone`. */
	type: DropZoneConstructable;
	/** How many items the list has. */
	itemCount: number;
	/**
	 * Size of every item along the list, in px. Leave it out for items that are sized by their
	 * content, which can then all be different.
	 */
	itemSize?: number;
	/** Renders the item at `index`. Only a list that never has any items can do without. */
	children?: Snippet<[ItemContext]>;
	/**
	 * Called once for every item of this list that was dragged, moved or removed, when it has
	 * come to rest. Only the list an item comes from is told, also when it goes to another.
	 */
	ondrop?: (event: DropEvent) => void;
	/**
	 * A unique key for the item at `index` that stays with the item wherever it goes, such as
	 * its id: never the index itself. A list with keys still knows the item that is being
	 * dragged when the list changes, and lets the drag carry on.
	 */
	keyFn?: (index: number) => string | number;
	/** Lists only exchange items with lists of the same group. */
	group?: string;
	/** Where several lists overlap, the one with the highest priority gets the item. */
	priority?: number;
	/** Only start a drag from elements with a `data-dnd-handle` attribute inside the item. */
	useHandle?: boolean;
	/** Drag a copy of the item, and leave the item where it is. */
	copy?: boolean;
	/** Only let a dragged item move along this axis. */
	lockAxis?: 'x' | 'y';
	/** Return false to keep the item at `index` from being dragged. */
	allowDrag?: (index: number) => boolean;
	/** Return false to keep an item that comes from another list from being dropped here. */
	allowDrop?: (from: Destination) => boolean;
	/** How fast to scroll when an item is dragged to the edge of a scrollable area, in px per frame. */
	scrollSpeed?: number;
	/** Class for the element around every item. */
	itemClass?: string;
	/** Class for the list element. */
	zoneClass?: string;
}

export interface DropZoneConstructable {
	new (id: string, count: number, priority: number, itemSize?: number): DropZone;
}

/** @deprecated misspelling kept for backwards compatibility, use `DropZoneConstructable` */
export type DropZoneConstuctable = DropZoneConstructable;

/**
 * The layout of a list. Every `DragDropList` creates one from its `type` prop and exposes it as
 * `dropzone`, which is what you pass to `move()` to name the destination list.
 *
 * Treat it as opaque apart from its `id`: everything else is there for the lists themselves,
 * and can change in any release.
 */
export interface DropZone {
	/** `id` of the list */
	id: string;
	/** `group` of the list, lists only exchange items within their group */
	group: string | undefined;
	priority: number;
	/** number of items in the list */
	count: number;
	/** fixed main axis size of the items, `undefined` when items are sized by their content */
	itemSize: number | undefined;
	readonly direction: Direction;
	/** class names for the list element */
	readonly containerClass: string;
	/** the list element */
	el: HTMLElement | null | undefined;
	/** the item elements, by index */
	items: (HTMLElement | null | undefined)[];
	/** decides if an item from another list may be dropped here */
	allowDrop: ((from: Destination) => boolean) | undefined;
	/** class of the elements around the items, which tells an empty list what an item would be like */
	itemClass?: string;

	/*
	 * Everything below is used by the drag engine. Points are in client (viewport) coordinates
	 * and always describe the top left corner of the dragged element.
	 */

	/** Take a snapshot of the item positions. Called before any styles are applied to the list. */
	measure(): void;
	/**
	 * Take the snapshot again if the list has changed shape since, which it does when making
	 * room for an item gives it a scrollbar. Returns whether it did.
	 */
	refresh(): boolean;
	/**
	 * Take the snapshot again in the middle of a drag, because the items of the list are no
	 * longer the ones that were measured. Everything that was done to the items is undone at
	 * once, and is to be done again.
	 *
	 * The list an item is dragged from passes `ground`, which puts that item back in the list
	 * and returns what takes it out again: the list is then measured with all of its items in it.
	 */
	remeasure(ground?: () => () => void): void;
	/**
	 * The size a dragged element takes on while it is over this list. With the element itself
	 * to go by, a list of items of any size can tell how much room its content will take, which
	 * it remembers for the rest of the drag unless it is asked `again`.
	 */
	dragSize(original: Size, el?: HTMLElement, again?: boolean): Size;

	/** The index an item of this list would be dropped at when dragged to `point`. */
	sourceHover(point: Point, sourceIndex: number): number;
	/** Where an item of this list comes to rest when dropped at `hover`. */
	sourceSlot(hover: number, sourceIndex: number): Point;
	/** Arrange the other items of this list around the one being dragged. */
	styleSource(hover: number, sourceIndex: number, duration: number): void;
	/** Arrange the other items as if the dragged one had left the list. */
	styleSourceMissing(sourceIndex: number, duration: number): void;

	/** The index an item from another list would be inserted at when dragged to `point`. */
	destHover(point: Point, size: Size): number;
	/** Where an item from another list comes to rest when dropped at `hover`. */
	destSlot(hover: number, size: Size): Point;
	/** Make room for an item from another list at `hover`. */
	styleDest(hover: number, size: Size, duration: number): void;
	/** Close the room made by `styleDest`. */
	styleDestReset(duration: number): void;

	/** Remove every style applied by the methods above and forget the snapshot. */
	styleClear(): void;
}
