import type { Destination, Dragging, EventType } from '../../src/lib/types';

/** A drop event, the way the handler of a list got it */
export interface Logged {
	/** the list whose handler was called */
	list: string;
	type: EventType;
	from: Destination;
	to: Destination | undefined;
	/** `to` was the very same object as `from` */
	same: boolean;
	/** it came in through `on:drop`, as the `detail` of an event */
	legacy: boolean;
}

/** What the lab lets a test get at, as `window.lab` */
export interface Lab {
	/** every drop event so far, in order */
	events: Logged[];
	/** every click on a row or on the button inside of it, as `row:A1` and `button:A1` */
	clicks: string[];
	/** have the next drop handler throw, once */
	throwOnDrop: boolean;
	/** what the list "b" says to an item from another list: take it, refuse it, or throw */
	allow: 'yes' | 'no' | 'throw';
	/**
	 * The text of the item that the list "b" found, in the data, at the index it was asked
	 * about: every time it was asked whether it takes an item. `?` when there was none there.
	 */
	asked: string[];
	/** move the items in the data when they are dropped, as an app would */
	apply: boolean;
	/**
	 * What the items of the list "look" were given every time they were rendered: their text,
	 * with a `*` when they were told that they are the one being dragged, and after a `:` the
	 * text of the item that `drag.sourceIndex` names, `-` when there was no drag.
	 */
	given: string[];
	/**
	 * Every time an item of the list "look" was rendered with a `drag.hoverIndex` that the list
	 * the item is held over has no room for, as `index>items`.
	 */
	beyond: string[];
	/** the first `drag` that an item of the list "look" was given, which it kept */
	kept: Dragging | undefined;

	/** the text of the items of a list, as the data has them */
	texts(id: string): string[];
	/** add an item to the front of a list */
	add(id: string): void;
	removeLast(id: string): void;
	/** take the item at `index` out of a list */
	removeAt(id: string, index: number): void;
	/** take every item out of a list, in one go */
	empty(id: string): void;
	/** take the list "a" or "b" off the page, or put it back */
	show(id: string, shown: boolean): void;
	/**
	 * `lookSize` and `plainSize` are the `itemSize` of the lists "look" and "plain". Without a
	 * value the list "look" has none: its items are as high as what is in them.
	 */
	set(name: 'outerPriority' | 'scrollSpeed' | 'lookSize' | 'plainSize', value?: number): void;
	/** `move()` of a list, to the list `dest` or within the list itself */
	move(id: string, index: number, destIndex: number, dest?: string): Promise<boolean>;
	/** `remove()` of a list, followed by taking the item out of the data */
	remove(id: string, index: number): Promise<boolean>;
	/** mount a list that is not told how to render its items, returns what it has to say */
	mountWithoutChildren(): string;
}

/** What the page of shapes lets a test get at, as `window.shapes` */
export interface Shapes {
	/** have the drop handler look at where things are before it moves the item, as apps do */
	readOnDrop: boolean;
	/** `move()` of a list, to the list `dest` */
	move(id: string, index: number, destIndex: number, dest: string): Promise<boolean>;
	/** add an item to the front of a list, or as its `last` one */
	add(id: string, last?: boolean): void;
	/** take the first item out of a list, or its `last` one */
	remove(id: string, last?: boolean): void;
}

declare global {
	interface Window {
		lab: Lab;
		shapes: Shapes;
	}
}
