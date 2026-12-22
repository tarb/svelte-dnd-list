/**
 * The drag engine. There is one for the whole page, as an item can travel between lists and
 * only one item can be on the move at a time.
 */
import { flushSync, tick } from 'svelte';
import { drag } from './drag.svelte.js';
import { autoScroll, FRAME, scrollAmount, type Heading } from './scroll.js';
import {
	Direction,
	EventType,
	type Destination,
	type DropEvent,
	type DropZone,
	type Point,
	type Size
} from './types.js';

const ZONE_SELECTOR = '[data-dnd-zone]';
const DRAGGING_ATTR = 'data-dnd-dragging';
/** on the item that is being dragged for the moment it is back in its list, to be measured */
const GROUNDED_ATTR = 'data-dnd-grounded';
const COPY_ATTR = 'data-dnd-copy';
const OVER_ATTR = 'data-dnd-over';
const EASING = 'cubic-bezier(0.2, 0, 0, 1)';

/** how far the pointer has to travel before a press turns into a drag, in px */
const DRAG_TOLERANCE = 5;
/** how long the other items take to make room, in ms */
const SHIFT_DURATION = 200;
/** how long a dropped item takes to come to rest, in ms */
const DROP_DURATION = 200;
/** how far the pointer has to travel for it to count as heading somewhere else, in px */
const STEER_TOLERANCE = 3;
/** how much of that travel has to be along an axis for it to count as heading along that axis */
const STEER_SLOPE = 0.5;
/** how far an element is moved to find out whether a pixel is still a pixel where it is, in px */
const PROBE = 100;
/** how often a drag is looked at again without anything having said that it should be, in ms */
const PULSE = 150;
/**
 * How long after an item came to be held somewhere else an item that changes size is taken to
 * do so because of that, in ms: a page that shows where the item would go with another size
 */
const REACTION = 250;

/** The lists that were measured again just now, when there are none */
const NONE: ReadonlySet<DropZone> = new Set();

/** What the engine needs from a list, provided by the component */
export interface List {
	readonly zone: DropZone;
	/**
	 * The list was given a `keyFn`. Its items are then known by more than where they are, which
	 * is what it takes to still know the one that is being dragged once the list has changed.
	 */
	readonly keyed: boolean;
	/** what the item at `index` is known by: its key, or just that index */
	key(index: number): unknown;
	/**
	 * Where the item of this list that is on the move is in the list as the app has it right
	 * now, which the page may yet have to catch up with. `known` is where the page has it. -1
	 * when it is no longer in the list.
	 */
	index(known: number): number;
	/**
	 * How many items the list has as the app has it right now, which the page may yet have to
	 * catch up with. -1 when that cannot be told at the moment.
	 */
	length(): number;
	readonly copy: boolean;
	readonly scrollSpeed: number;
	readonly lockAxis: 'x' | 'y' | undefined;
	ondrop(event: DropEvent): void;
}

/** A pointer that went down on an item, and might turn into a drag */
interface Press {
	list: List;
	el: HTMLElement;
	/** how many items the list had: all that a list without keys can go by, to tell a change */
	count: number;
	pointerId: number;
	/** where the pointer went down */
	x: number;
	y: number;
	/** where in the item the pointer went down */
	grabX: number;
	grabY: number;
}

/** What the list an item comes from has a say in, when it comes to the size of that item */
interface Given {
	/** the `itemSize` of the list */
	itemSize: number | undefined;
	/** the room the list has across its items */
	across: number;
	/** the item takes up all of that room, and so is as big across the list as the list lets it be */
	follows: boolean;
	/**
	 * The item is as long as what is in it, and that was last seen in other room across the
	 * list than there is now. It is to be looked at again when it is shown as an item of its
	 * own list, which is the only time that what is in it says anything about its size there.
	 */
	stale: boolean;
	/**
	 * How big the item was across its list when it was last seen to be as long as it is taken
	 * to be. Undefined when it has not been seen at all since its list stopped saying how long
	 * its items are.
	 */
	fitted: number | undefined;
}

/** An item whose size is being watched */
interface Seen {
	zone: DropZone;
	width: number;
	height: number;
}

/** An item that is on the move */
interface Session {
	/** dragged by a pointer, as opposed to moved by `move()` or `remove()` */
	readonly user: boolean;
	readonly type: EventType;
	readonly list: List;
	readonly source: DropZone;
	/** where the item is in its list, which is somewhere else when that list changes */
	sourceIndex: number;
	/** how many items that list had when it was last looked at */
	count: number;
	/** the element of the item in its list */
	readonly item: HTMLElement;
	/** the element that moves: the item itself, or a copy of it */
	readonly el: HTMLElement;
	/** the inline style the item had before it was picked up, undefined for a copy */
	readonly restore: string | undefined;
	/** the size of the item in its own list */
	size: Size;
	/** what of that size is up to the list, as it was when the size was last looked at */
	given: Given;
	/** the element is below something scaled, where a pixel is not a pixel on screen */
	readonly scaled: boolean;
	/** the lists that hold styles which have to be removed again */
	readonly zones: Set<DropZone>;
	/** whether the lists met so far take the item */
	readonly accepts: Map<DropZone, boolean>;
	readonly timers: ReturnType<typeof setTimeout>[];
	/** settles the promise of `move()` or `remove()` with whether the item got there */
	readonly resolve: ((moved: boolean) => void) | undefined;
	/** the lists whose items have changed since they were measured, to be looked at again */
	readonly dirty: Set<DropZone>;
	/** the lists whose items are still the same ones, but no longer the size that was measured */
	readonly resized: Set<DropZone>;
	/** the items whose size is being watched, with the size they were last seen to have */
	readonly seen: Map<Element, Seen>;
	/** what watches them, once there has been something to watch */
	watcher: ResizeObserver | undefined;

	/** the lists that were measured again just now: what is done to their items is done at once */
	fresh: ReadonlySet<DropZone>;
	/**
	 * The item that comes right after the place the item was let go for, null when that place
	 * is the end of a list. It tells where that place is when the list changes before the item
	 * has got there. Undefined for an item that is not going anywhere.
	 */
	anchor: HTMLElement | null | undefined;
	/** the list the item is over */
	dest: DropZone | undefined;
	/** the index the item would be dropped at in `dest` */
	hover: number | undefined;
	/** client position of the point the element is positioned from */
	origin: Point;
	/** the size the element currently has */
	applied: Size;
	/** client position of the element */
	point: Point;
	/** the item was let go and is on its way to where it belongs */
	settling: boolean;
	/** the move was called off before the item got anywhere */
	cancelled: boolean;
	stopSettling: (() => void) | undefined;
	/** a list whose idea of the size of the item is from before the item was rendered for it */
	stale: DropZone | undefined;
	/** until when the lists are still on the move themselves, making or closing room */
	busyUntil: number;
	/**
	 * The steps the item has taken from one index to another since the pointer, the lists or
	 * what is scrolled last changed, as pairs of the two: the ones it does not take a second
	 * time by itself, see `steady`
	 */
	readonly been: number[];
	/** when the item last came to be held somewhere else, or the page last did something about that */
	reacted: number;
	/** how far the list of the item was scrolled when it was last arranged for the item being away */
	scrolled: number;
	/** has a drag looked at again every so often, for what moves under a pointer that is still */
	pulse: ReturnType<typeof setInterval> | undefined;

	// only used for user drags
	pointerId: number;
	x: number;
	y: number;
	/** where in its list the pointer went down, which is where a locked axis keeps it */
	readonly lockX: number;
	readonly lockY: number;
	/** where in the element the pointer is, which follows the size of the element */
	grabX: number;
	grabY: number;
	/** where in the item the pointer went down */
	readonly pressX: number;
	readonly pressY: number;
	/** how often the element was taken hold of somewhere else */
	regrips: number;
	/** which way the pointer is heading, and where it was when that was last looked at */
	readonly heading: Heading;
	turnX: Point;
	turnY: Point;
	frame: number;
	/** when the last frame ran, for scrolling at the same speed on any screen */
	frameTime: number;
	cursor: string;
}

const lists = new Map<Element, List>();
/** pointer events that a list has already claimed, for lists inside of lists */
const claimed = new WeakSet<Event>();

let press: Press | undefined;
let session: Session | undefined;
let listening = false;

/** Make a mounted list known, returns a function that forgets it again */
export function register(list: List): () => void {
	const el = list.zone.el;
	if (!el) return () => {};

	lists.set(el, list);
	return () => {
		if (lists.get(el) === list) lists.delete(el);
		forget(list.zone);
	};
}

/** Whether a list is on the page, as far as the engine has been told */
function mounted(zone: DropZone): boolean {
	return !!zone.el && lists.get(zone.el)?.zone === zone;
}

/** A list is going away, possibly in the middle of a drag */
function forget(zone: DropZone): void {
	if (press?.list.zone === zone) {
		press = undefined;
		unlisten();
	}

	const active = session;
	if (!active) return;

	if (active.source === zone) {
		// nobody left to tell about it
		teardown(active);
		active.resolve?.(false);
	} else {
		discard(active, zone);
	}
}

/**
 * The items of a list changed: there are more or fewer of them, they are in another order or
 * of another size. What was measured for a move in progress no longer holds, and the item that
 * is on the move may be somewhere else in its list by now. The page is in the middle of being
 * updated when this is called, so it is looked into as soon as that is done.
 */
export function invalidate(zone: DropZone): void {
	// A list without keys that got longer or shorter can no longer tell which of its items it
	// was that got pressed. One that is as long as it was has, as far as it knows, only got
	// items of another size.
	if (press?.list.zone === zone && !press.list.keyed && zone.count !== press.count) {
		press = undefined;
		if (!session) unlisten();
	}

	const active = session;
	if (!active) return;

	if (!active.zones.has(zone)) {
		// Nothing of this move is in that list. Whether it takes the item is something it
		// said of the list as it was, though. And it can still push the lists of the move
		// around on the page, under a pointer that is not moving: worth another look.
		active.accepts.delete(zone);
		active.been.length = 0;
		schedule();
		return;
	}

	if (!active.dirty.size) queueMicrotask(() => sync(active));
	active.dirty.add(zone);
}

/**
 * Bring a move up to date with the lists that have changed since they were measured.
 *
 * An item that is being dragged stays in the hand: it is followed to wherever it is in its
 * list now, the lists are measured again, and the drag carries on. That takes a list which
 * knows its items by more than their index, and an item that is still there.
 */
function sync(active: Session): void {
	const { dirty, resized } = active;
	if (session !== active || (!dirty.size && !resized.size)) return;

	if (dirty.size) {
		// The page can be behind on what the app has, when the app changes its lists again
		// right after it changed them. What is found on it is passed on to the app: where the
		// item is, for a list to say whether it takes it, and where it went. Have the page
		// catch up, so that this is said of the lists as the app has them.
		try {
			flushSync();
		} catch (error) {
			report(error);
		}
		if (session !== active) return;
	}

	const changed = new Set(dirty);
	const reshaped = new Set(resized);
	dirty.clear();
	resized.clear();

	try {
		update(active, changed, reshaped);
	} catch (error) {
		// Not something to carry on from, with lists that are only half looked at. The move
		// is called off, and the error is there to be seen.
		report(error);
		if (session === active) cancel(active);
	}
}

/** See `sync`: `changed` are the lists with other items, `reshaped` those with other sizes */
function update(
	active: Session,
	changed: ReadonlySet<DropZone>,
	reshaped: ReadonlySet<DropZone>
): void {
	const { source } = active;

	if (changed.has(source)) {
		// Where the item is now. A list with keys has its element to go by. One without can
		// only tell that it is as long as it was, and then takes the item to be where it was:
		// as long as that is still the element it was, and not one of a list that was rendered
		// all over, as happens to one that lost its `keyFn`.
		let index = -1;
		if (active.list.keyed) {
			index = source.items.indexOf(active.item);
		} else if (source.count === active.count && source.items[active.sourceIndex] === active.item) {
			index = active.sourceIndex;
		}

		const there = index >= 0 && index < source.count;
		// also for a move that is called off: its list is told where the item is by now
		if (there) active.sourceIndex = index;
		active.count = source.count;

		// A move from code named its item by an index, as it was when the move was asked for.
		// What the app goes on to do with that index is not ours to correct: the move is off.
		if (!there || !active.user) {
			cancel(active);
			return;
		}

		// what the other lists made of the item, they made of an item that was somewhere else
		active.accepts.clear();
	}

	if (active.settling) {
		// an item that is on its way is not held up by items that are another size by now
		if (changed.size) arrive(active, changed);
		return;
	}

	const lifted = active.type !== EventType.UserCopy;
	const fresh = new Set<DropZone>();
	// With other items in a list, where the item was held before says nothing any more. Nor
	// does it when items came to another size by themselves, as when a picture has loaded,
	// and not as what the page does about where the item is held: see `steady`.
	if (changed.size || performance.now() - active.reacted > REACTION) active.been.length = 0;
	else active.reacted = performance.now();

	for (const zone of [...changed, ...reshaped]) {
		if (fresh.has(zone)) continue;

		if (zone === source) {
			zone.remeasure(lifted ? () => ground(active) : undefined);
			fresh.add(zone);
		} else if (zone === active.dest) {
			zone.remeasure();
			if (changed.has(zone)) active.accepts.delete(zone);
			fresh.add(zone);
		} else {
			// not under the item right now: measured again if the item comes back to it
			leave(active, zone);
		}
	}

	// an item that is over another list, or over none, is still gone from its own
	if (lifted && fresh.has(source) && active.dest !== source) away(active, 0);

	active.fresh = fresh;
	try {
		track(active);
	} finally {
		active.fresh = NONE;
	}
	if (session !== active) return;

	watch(active, fresh);
	publish();
	schedule();
}

/** How far a list is scrolled along its items */
function scrolledTo(zone: DropZone): number {
	const el = zone.el;
	if (!el) return 0;

	return zone.direction === Direction.Vertical ? el.scrollTop : el.scrollLeft;
}

/**
 * Arrange the list of the item for the item being gone from it. Where its other items are
 * shown can depend on how far the list is scrolled, which is kept note of: a list that is
 * scrolled while its item is away is arranged again, see `hoverOver`.
 */
function away(active: Session, duration: number): void {
	const { source } = active;

	source.styleSourceMissing(active.sourceIndex, duration);
	active.scrolled = scrolledTo(source);
}

/**
 * The index the item is held at, having been worked out as `hover`. A page can make the item
 * at that index another size, to show where the dragged one would go. That has the list
 * measured again, which can put the dragged item at another index, where the page does the
 * same, and so on without end under a pointer that is not even moving.
 *
 * So the item does not go from one index to another a second time for as long as nothing
 * else has happened: the pointer went nowhere, nothing was scrolled, no list changed, and no
 * item came to another size other than right after the item was held somewhere else. Going
 * back once is fine, and is what an item does when one that arrived above it grows into
 * place. Going there again is going round in circles, and it comes to rest where it is.
 */
function steady(active: Session, hover: number): number {
	const { been } = active;
	const held = active.hover;
	if (held === undefined || hover === held) return hover;

	for (let i = 0; i < been.length; i += 2) {
		if (been[i] === held && been[i + 1] === hover) return held;
	}
	been.push(held, hover);
	return hover;
}

/**
 * A list changed under an item that was let go of, or that is moved from code. It was on its
 * way and is there at once: this is no time to work out where on the page "there" is now.
 *
 * The list is told right away. The page is up to date with what the app has, see `sync`, and
 * what is worked out here is only good for as long as that is so.
 */
function arrive(active: Session, changed: ReadonlySet<DropZone>): void {
	const { source, dest } = active;
	let there = changed.has(source);

	for (const zone of changed) {
		if (zone === dest) there = true;
		else if (zone !== source) leave(active, zone);
	}
	if (!there) return;

	if (dest && active.hover !== undefined) active.hover = landing(active, dest);
	finalize();
}

/**
 * Where an item that was let go of belongs in a list that has changed since: in front of the
 * item it was going to be in front of.
 */
function landing(active: Session, dest: DropZone): number {
	const { source, sourceIndex, anchor } = active;
	const within = dest === source;
	const last = within ? dest.count - 1 : dest.count;
	const headed = Math.max(0, Math.min(active.hover ?? 0, last));

	// staying where it is, wherever that is now
	if (anchor === undefined) return within ? sourceIndex : headed;
	if (anchor === null) return last;

	let index = dest.items.indexOf(anchor);
	// the item it was to go in front of is gone: as close to where it was headed as it gets
	if (index < 0 || index >= dest.count) return headed;
	// among the items of its own list the item itself does not count
	if (within && index > sourceIndex) --index;

	return index;
}

/** Remember what comes after the place an item is headed for, see `anchor` */
function mark(active: Session): void {
	const { source, sourceIndex, dest, hover } = active;

	active.anchor = undefined;
	if (!dest || hover === undefined || active.cancelled) return;

	let index = hover;
	if (dest === source) {
		// put back where it was, which is all a copy can be in its own list
		if (hover === sourceIndex || active.type === EventType.UserCopy) return;
		// among the items of its own list the item itself does not count
		if (hover > sourceIndex) ++index;
	}

	active.anchor = (index < dest.count ? dest.items[index] : null) ?? null;
}

/** The room a list has across its items */
function across(zone: DropZone): number {
	const el = zone.el;
	if (!el) return 0;

	return zone.direction === Direction.Vertical ? el.clientWidth : el.clientHeight;
}

/** What a list has a say in when it comes to the size of its item `el`, which is at `rect` */
function givenBy(zone: DropZone, el: HTMLElement, rect: DOMRect): Given {
	const list = zone.el;
	const given: Given = {
		itemSize: zone.itemSize,
		across: across(zone),
		follows: false,
		stale: false,
		fitted: zone.direction === Direction.Vertical ? rect.width : rect.height
	};
	if (!list) return given;

	const box = getComputedStyle(list);
	const item = getComputedStyle(el);
	const px = (value: string) => parseFloat(value) || 0;
	const [room, taken] =
		zone.direction === Direction.Vertical
			? [
					given.across - px(box.paddingLeft) - px(box.paddingRight),
					rect.width + px(item.marginLeft) + px(item.marginRight)
				]
			: [
					given.across - px(box.paddingTop) - px(box.paddingBottom),
					rect.height + px(item.marginTop) + px(item.marginBottom)
				];
	given.follows = Math.abs(room - taken) < 1;

	return given;
}

/**
 * The size of the item in its own list goes by the list as it is now, as far as the list
 * decides it: along the list by its `itemSize`, and across it by the room there is, which a
 * scrollbar takes from when the list has come to need one. That is looked at with the item
 * back in its list, see `ground`: with all of its items in it, a list has the room it will
 * have when the item is let go of there.
 *
 * Without an `itemSize` the item is as long as what is in it, which in other room across the
 * list can be longer or shorter. That is read from the item while it is shown as an item of
 * its own list: over another list it can look like anything. An item that is on its way
 * `home` without having been over its list again is read as it is, for want of better.
 *
 * Returns whether the item came out another size, which can leave its list with other room.
 */
function refit(active: Session, home: boolean): boolean {
	const { source, given, size, el } = active;
	const style = el.style;
	const [along, cross] =
		source.direction === Direction.Vertical
			? (['height', 'width'] as const)
			: (['width', 'height'] as const);
	const now: Given = { ...given, itemSize: source.itemSize, across: across(source) };
	active.given = now;

	let long = size[along];
	// an item that took up all of the room across its list still does
	const wide = given.follows ? Math.max(0, size[cross] + now.across - given.across) : size[cross];

	if (now.itemSize !== undefined) {
		if (given.itemSize !== undefined) {
			long = Math.max(0, long + now.itemSize - given.itemSize);
		} else {
			// the list has come to say how long its items are: as long as that makes this one
			style.boxSizing = '';
			style[along] = `${now.itemSize}px`;
			long = el.getBoundingClientRect()[along];
			style.boxSizing = 'border-box';
		}
		now.stale = false;
		now.fitted = wide;
	} else {
		if (given.itemSize !== undefined) {
			// the list no longer says how long its items are, and nothing is known of this one
			now.stale = true;
			now.fitted = undefined;
		} else if (wide !== size[cross]) {
			now.stale = true;
		}

		if (now.stale && (home || active.dest === source)) {
			style[along] = '';
			if (now.fitted === undefined) {
				style[cross] = `${wide}px`;
				long = el.getBoundingClientRect()[along];
			} else {
				// Longer or shorter by as much as the other room makes the item as it is right
				// now. That need not be how long it is at rest: an item that looks different
				// while it is dragged can be another size for it, and is not for long.
				style[cross] = `${now.fitted}px`;
				const before = el.getBoundingClientRect()[along];
				style[cross] = `${wide}px`;
				long = Math.max(0, long + el.getBoundingClientRect()[along] - before);
			}
			now.stale = false;
			now.fitted = wide;
		}
	}

	const changed = Math.abs(long - size[along]) > 0.01 || Math.abs(wide - size[cross]) > 0.01;
	if (changed) {
		active.size =
			along === 'height' ? { width: wide, height: long } : { width: long, height: wide };
	}
	return changed;
}

/**
 * Put the item that is being dragged back in its list for a moment, as big as it is there, so
 * that the list can be measured with all of its items in it. Returns what takes the item out
 * again. An item that is let go of where no list takes it is on its way `home`.
 *
 * It stays marked as the item that is being dragged: whatever the page has going on for such
 * an item, an animation of its own included, is not to start all over. It is marked as being
 * back in its list as well, for the styles of the list to go by.
 */
function ground(active: Session, home = false): () => void {
	const el = active.el;
	const style = el.style;
	const floating = style.cssText;

	style.cssText = active.restore ?? '';
	// whatever the page animates about an item, it is not to start on this
	style.transition = 'none';
	style.boxSizing = 'border-box';
	// what the look of a dragged item does to where it is, it is not to do to what is measured
	for (const property of ['transform', 'translate', 'rotate', 'scale']) {
		style.setProperty(property, 'none', 'important');
	}
	el.setAttribute(GROUNDED_ATTR, '');

	// As big as it was last taken to be there, and then as big as its list has it now. An item
	// of another size can leave the list with other room, by a scrollbar that comes or goes,
	// so that is looked at again: a few times at most, should the two never agree.
	const fit = () => {
		style.width = `${active.size.width}px`;
		style.height = `${active.size.height}px`;
	};
	fit();
	for (let round = 0; round < 3; ++round) {
		const changed = refit(active, home);
		fit();
		if (!changed) break;
	}

	return () => {
		el.removeAttribute(GROUNDED_ATTR);
		style.cssText = floating;
		// As big as it is in the air. A list writes the size it gives its items on them, and
		// may have done so since the item was picked up: that is its size in the list, above.
		style.width = `${active.applied.width}px`;
		style.height = `${active.applied.height}px`;

		// back in the air without anything of this being animated
		const { transition } = style;
		style.transition = 'none';
		void el.offsetWidth;
		style.transition = transition;
	};
}

/**
 * Keep an eye on the size of the items in the lists of a drag. A list of items of any size
 * has measured them as they were, and an item that only now comes to its size, growing into
 * place or waiting for a picture, leaves everything after it somewhere else.
 *
 * `measured` are the lists that were measured just now. The items of the others are still
 * taken to be the size they were when their list was: one that is another size by now, such
 * as when the page has a style for the list an item is over, is found out about here.
 */
function watch(active: Session, measured: ReadonlySet<DropZone>): void {
	if (typeof ResizeObserver === 'undefined') return;

	const { seen } = active;
	const before = new Map(seen);
	active.watcher?.disconnect();
	seen.clear();

	for (const zone of active.zones) {
		// items of a set size are as long as the list says, whatever is in them
		if (zone.itemSize !== undefined) continue;

		for (let i = 0; i < zone.count; ++i) {
			const el = zone.items[i];
			// what the dragged item itself looks like is not what its list goes by
			if (!el || el === active.el) continue;

			const known = measured.has(zone) ? undefined : before.get(el);
			seen.set(
				el,
				known?.zone === zone ? known : { zone, width: el.offsetWidth, height: el.offsetHeight }
			);
		}
	}
	if (!seen.size) return;

	active.watcher ??= new ResizeObserver((entries) => {
		if (session !== active || active.settling) return;

		for (const { target } of entries) {
			const known = seen.get(target);
			if (!known || !(target instanceof HTMLElement) || !active.zones.has(known.zone)) continue;

			const { offsetWidth: width, offsetHeight: height } = target;
			if (width === known.width && height === known.height) continue;

			known.width = width;
			known.height = height;
			// Looked into with the next frame. Right now the browser is in the middle of
			// telling about sizes, and is not to be given other ones to tell about.
			active.resized.add(known.zone);
			schedule();
		}
	});
	for (const el of seen.keys()) active.watcher.observe(el);
}

/**
 * Call a move off right now, as if the item had been put back where it was picked up. This
 * can happen while the page is being updated, so the list hears about it once that is done.
 */
function cancel(active: Session): void {
	active.cancelled = true;
	finalize(true);
}

/** Have a move undo what it did to a list that the item is not over */
function leave(active: Session, zone: DropZone): void {
	if (!active.zones.delete(zone)) return;

	zone.styleClear();
	active.accepts.delete(zone);
}

/** A list other than the source is gone, in the middle of a move */
function discard(active: Session, zone: DropZone): void {
	active.dirty.delete(zone);
	active.resized.delete(zone);
	leave(active, zone);
	if (active.dest !== zone) {
		// gone from the page, which can move the lists of the move under a pointer that is still
		schedule();
		return;
	}

	zone.el?.removeAttribute(OVER_ATTR);
	if (active.settling) {
		// on its way to a list that is no more
		cancel(active);
	} else {
		// still being dragged: over nothing for now, the next frame finds out what is there
		active.dest = undefined;
		active.hover = undefined;
		publish();
		schedule();
	}
}

/**
 * What an item is known by in its list, for the list to tell which of its items is on the move
 * while it changes. That is asked of the app, which may not have an answer.
 */
function known(list: List, index: number): { value: unknown } | undefined {
	try {
		return { value: list.key(index) };
	} catch (error) {
		report(error);
		return undefined;
	}
}

/**
 * Let the lists know about the move, for them to pass on to their items.
 *
 * The indexes are looked up when they are read. An app that changes a list has its items
 * rendered again before the engine hears of it, and those are not to be told where the item
 * was, in a list that may no longer even be that long.
 */
function publish(): void {
	const active = session;
	if (!active) {
		drag.current = undefined;
		return;
	}

	const { list, source, dest, hover } = active;
	drag.current = {
		type: active.type,
		sourceZone: source,
		get sourceIndex() {
			// Somebody who kept this is told of the move it was made for, which is over: where
			// the item was when that ended, and not where the item of a later move is.
			if (session !== active) return active.sourceIndex;
			return mounted(source) ? list.index(active.sourceIndex) : -1;
		},
		destZone: dest,
		get hoverIndex() {
			if (!dest || hover === undefined) return undefined;
			const count = session === active ? length(dest) : dest.count;
			return Math.max(0, Math.min(hover, dest === source ? count - 1 : count));
		},
		el: active.el
	};
}

/**
 * A list was asked where its item is and could not say, which happens when it is asked in the
 * middle of the page being updated. Let the lists know about the move once more when that is
 * done, for the ones that look at it to ask again.
 */
export function refresh(): void {
	const active = session;
	if (!active) return;

	queueMicrotask(() => {
		if (session === active) publish();
	});
}

/** How many items a list has as the app has it right now, as far as that can be told */
function length(zone: DropZone): number {
	const list = zone.el && lists.get(zone.el);
	const count = list?.zone === zone ? list.length() : -1;

	return count < 0 ? zone.count : count;
}

/**
 * How far an element is moved, as a value of `translate`. The element that is on the move is
 * put where it is with that, and not with a `transform`: whatever the page makes a dragged
 * item look like, scaled or turned a little, is then done to the item where it is, and does
 * not get to do something to how far it is moved as well.
 */
function translate(x: number, y: number): string {
	return `${x}px ${y}px`;
}

/**
 * The client position that an element which was taken out of the flow is positioned from:
 * where its top left corner is when it is not moved at all. It is worked out from where the
 * element is right now, in the middle of a transition or not.
 *
 * A look of its own that makes the element take up more room, scaled or turned, does so
 * around its middle. What it takes up more than it is big, it takes up on either side.
 */
function anchor(el: HTMLElement): Point {
	const rect = el.getBoundingClientRect();
	const style = getComputedStyle(el);
	const [x, y] = style.translate.split(' ').map(parseFloat);
	const more = (taken: number, size: string) => (taken - (parseFloat(size) || taken)) / 2;

	return {
		x: rect.left - (x || 0) + more(rect.width, style.width),
		y: rect.top - (y || 0) + more(rect.height, style.height)
	};
}

/**
 * Take an element out of the flow without moving it on screen. Returns the client position of
 * the point it is now positioned from, and whether it is below something that is scaled.
 */
function float(el: HTMLElement, rect: DOMRect): { origin: Point; scaled: boolean } {
	const style = el.style;
	style.position = 'fixed';
	style.left = '0';
	style.top = '0';
	style.margin = '0';
	style.zIndex = '1000';
	style.boxSizing = 'border-box';
	style.width = `${rect.width}px`;
	style.height = `${rect.height}px`;
	style.pointerEvents = 'none';
	style.transition = 'none';
	style.translate = 'none';

	// that point is the corner of the viewport, unless an ancestor is transformed
	const fixed = el.getBoundingClientRect();
	style.translate = translate(PROBE, PROBE);
	const probe = el.getBoundingClientRect();
	style.translate = 'none';
	const scaled =
		Math.abs(probe.left - fixed.left - PROBE) > 0.5 ||
		Math.abs(probe.top - fixed.top - PROBE) > 0.5;
	// below something scaled the element is not as big on screen as it is, look or no look
	const origin = scaled ? { x: fixed.left, y: fixed.top } : anchor(el);
	style.translate = translate(rect.left - origin.x, rect.top - origin.y);

	return { origin, scaled };
}

/** Put the element that is on the move with its top left corner at a client position */
function place(active: Session, point: Point): void {
	const el = active.el;

	// The point the element is positioned from is not always the corner of the window. Below a
	// transformed ancestor it moves along when something is scrolled, so it is worked out again.
	if (!active.scaled) active.origin = anchor(el);

	active.point = point;
	el.style.translate = translate(point.x - active.origin.x, point.y - active.origin.y);
}

/** Let an error of the app be seen, without it getting in the way of the drag */
function report(error: unknown): void {
	setTimeout(() => {
		throw error;
	});
}

function later(active: Session, delay: number, fn: () => void): void {
	active.timers.push(
		setTimeout(() => {
			if (session === active) fn();
		}, delay)
	);
}

/* -------------------------------------------------------------------------------------------
 * dragging with a pointer
 * ---------------------------------------------------------------------------------------- */

/** A pointer went down on an item of a list */
export function pointerDown(list: List, index: number, event: PointerEvent): void {
	// an item of a list inside this one got there first
	if (claimed.has(event)) return;
	// any finger will do, also when another one is resting on the screen
	if (session || event.button !== 0) return;

	// An item that is on its way out, with a transition, is still there to be pressed. It is
	// no longer the item at its index, and no longer there to be dragged.
	const el = event.currentTarget;
	if (!(el instanceof HTMLElement) || list.zone.items[index] !== el) return;

	claimed.add(event);
	const rect = el.getBoundingClientRect();
	press = {
		list,
		el,
		count: list.zone.count,
		pointerId: event.pointerId,
		x: event.clientX,
		y: event.clientY,
		grabX: event.clientX - rect.left,
		grabY: event.clientY - rect.top
	};
	listen();
}

function listen(): void {
	if (listening) return;
	listening = true;

	// capturing on the window, so that nothing in the page can keep these from us
	window.addEventListener('pointermove', onPointerMove, true);
	window.addEventListener('pointerup', onPointerUp, true);
	window.addEventListener('pointercancel', onPointerCancel, true);
	window.addEventListener('keydown', onKeyDown, true);
	window.addEventListener('dragstart', onNativeDrag, true);
	window.addEventListener('scroll', onScroll, true);
}

function unlisten(): void {
	if (!listening) return;
	listening = false;

	window.removeEventListener('pointermove', onPointerMove, true);
	window.removeEventListener('pointerup', onPointerUp, true);
	window.removeEventListener('pointercancel', onPointerCancel, true);
	window.removeEventListener('keydown', onKeyDown, true);
	window.removeEventListener('dragstart', onNativeDrag, true);
	window.removeEventListener('scroll', onScroll, true);
}

/** Something was scrolled, which moves the lists under a pointer that may well be still */
function onScroll(): void {
	if (session) session.been.length = 0;
	schedule();
}

/** The pointer of a drag is at `x`, `y` */
function pointAt(active: Session, x: number, y: number): void {
	// somewhere else than it was: where the item was held before is where it can be held again
	if (x !== active.x || y !== active.y) active.been.length = 0;

	active.x = x;
	active.y = y;
}

function onPointerMove(event: PointerEvent): void {
	// the mouse button was let go of where the page could not see it
	if (event.pointerType === 'mouse' && event.buttons === 0) {
		onPointerUp(event);
		return;
	}

	if (press) {
		if (event.pointerId !== press.pointerId) return;
		if (
			Math.abs(event.clientX - press.x) <= DRAG_TOLERANCE &&
			Math.abs(event.clientY - press.y) <= DRAG_TOLERANCE
		) {
			return;
		}
		if (!pickUp(press)) return;
	}

	const active = session;
	if (!active || !active.user || active.settling || event.pointerId !== active.pointerId) return;

	pointAt(active, event.clientX, event.clientY);
	steer(active);
	schedule();
}

/**
 * Keep track of which way the pointer is heading. Along each axis that is looked at again
 * every time the pointer has come far enough.
 */
function steer(active: Session): void {
	const at = pointer(active);
	const { heading } = active;
	// along a locked axis the pointer goes nowhere, it only moves along with its list
	const lock = active.list.lockAxis;

	const x = at.x - active.turnX.x;
	if (lock !== 'y' && Math.abs(x) >= STEER_TOLERANCE) {
		heading.x = towards(heading.x, x, at.y - active.turnX.y);
		active.turnX = at;
	}
	const y = at.y - active.turnY.y;
	if (lock !== 'x' && Math.abs(y) >= STEER_TOLERANCE) {
		heading.y = towards(heading.y, y, at.x - active.turnY.x);
		active.turnY = at;
	}
}

/**
 * Which way the pointer is heading along an axis, having come `along` it and `across` it. A hand
 * that drifts a little while going somewhere else is not heading anywhere along this axis, but
 * it is no longer heading the other way either.
 */
function towards(heading: number, along: number, across: number): number {
	const way = Math.sign(along);
	if (Math.abs(along) >= Math.abs(across) * STEER_SLOPE) return way;
	return heading === way ? heading : 0;
}

function onPointerUp(event: PointerEvent): void {
	if (press?.pointerId === event.pointerId) {
		press = undefined;
		unlisten();
		return;
	}

	const active = session;
	if (!active || !active.user || active.settling || event.pointerId !== active.pointerId) return;

	pointAt(active, event.clientX, event.clientY);
	try {
		track(active);
	} finally {
		// whatever went wrong there, the item is not left hanging in the air
		letGo(active, false);
		swallowClick();
	}
}

/**
 * Pressing in one place and letting go in another still counts as a click on whatever the
 * two places have in common, which is never what a drag was meant to do.
 */
function swallowClick(): void {
	const swallow = (event: MouseEvent) => {
		// the click that the browser makes of it, not one that the page makes itself: that is meant
		if (!event.isTrusted) return;

		event.stopPropagation();
		event.preventDefault();
		window.removeEventListener('click', swallow, true);
	};

	window.addEventListener('click', swallow, true);
	// that click, if there is one, comes right away
	setTimeout(() => window.removeEventListener('click', swallow, true));
}

const RELEASE = ['pointerup', 'pointercancel', 'pointerdown'] as const;

/**
 * A drag that ends while its pointer is still down, as it does with Escape, has nothing left
 * that listens for the pointer. Letting go then must not be taken for a click either.
 */
function awaitRelease(pointerId: number): void {
	const released = (event: PointerEvent) => {
		// the next press, of any pointer, means that this one was let go of out of sight
		if (event.type !== 'pointerdown' && event.pointerId !== pointerId) return;

		for (const type of RELEASE) window.removeEventListener(type, released, true);
		if (event.type === 'pointerup') swallowClick();
	};

	for (const type of RELEASE) window.addEventListener(type, released, true);
}

function onPointerCancel(event: PointerEvent): void {
	if (press?.pointerId === event.pointerId) {
		press = undefined;
		unlisten();
		return;
	}

	const active = session;
	if (!active || !active.user || active.settling || event.pointerId !== active.pointerId) return;

	letGo(active, true);
}

function onKeyDown(event: KeyboardEvent): void {
	const active = session;
	if (event.key !== 'Escape' || !active || !active.user || active.settling) return;

	// the key is spoken for, a dialog around the list should not close on it as well
	event.preventDefault();
	event.stopPropagation();
	awaitRelease(active.pointerId);
	letGo(active, true);
}

/** Images and links inside an item would otherwise start a drag of their own */
function onNativeDrag(event: DragEvent): void {
	event.preventDefault();
}

/** Turn a press into a drag */
function pickUp(pressed: Press): boolean {
	press = undefined;

	const { list, el } = pressed;
	const zone = list.zone;
	// where the item is by now: its list may have changed since it was pressed
	const index = zone.items.indexOf(el);
	if (session || !zone.el || index < 0 || index >= zone.count || !el.isConnected) {
		unlisten();
		return false;
	}

	const key = known(list, index);
	if (!key) {
		unlisten();
		return false;
	}

	// first of all: a page can have a style for the list an item is over that makes its items
	// another size, and the list is measured the way it is while the item is dragged
	zone.el.setAttribute(OVER_ATTR, '');
	zone.measure();
	const rect = el.getBoundingClientRect();
	const copy = list.copy;
	let moving = el;
	let restore: string | undefined;

	if (copy) {
		moving = el.cloneNode(true) as HTMLElement;
		moving.setAttribute(COPY_ATTR, '');
		moving.setAttribute('aria-hidden', 'true');
		// a second element with the same id or name would get in the way of the original
		for (const child of moving.querySelectorAll('[id], [name]')) {
			child.removeAttribute('id');
			child.removeAttribute('name');
		}
		// Next to everything else on the page, where nothing gets in front of it. Inside of a
		// custom element that is the top of that element, or its styles would not reach the copy.
		const root = el.getRootNode();
		(root instanceof ShadowRoot ? root : document.body).appendChild(moving);
	} else {
		restore = el.style.cssText;
		el.setAttribute(DRAGGING_ATTR, '');
	}

	const size = { width: rect.width, height: rect.height };
	const given = givenBy(zone, el, rect);
	// The others stay exactly where they are when the item stops taking up room. They are
	// seen to first: a list that got shorter for even a moment could scroll back for good.
	if (!copy) zone.styleSource(index, index, 0);
	const { origin, scaled } = float(moving, rect);
	const box = zone.el.getBoundingClientRect();
	const pressedAt = { x: pressed.x, y: pressed.y };

	const active: Session = {
		user: true,
		type: copy ? EventType.UserCopy : EventType.UserDrag,
		list,
		source: zone,
		sourceIndex: index,
		count: zone.count,
		item: el,
		el: moving,
		restore,
		size,
		given,
		scaled,
		zones: new Set([zone]),
		accepts: new Map(),
		timers: [],
		resolve: undefined,
		dirty: new Set(),
		resized: new Set(),
		seen: new Map(),
		watcher: undefined,
		fresh: NONE,
		anchor: undefined,
		dest: zone,
		hover: index,
		origin,
		applied: size,
		point: { x: rect.left, y: rect.top },
		settling: false,
		cancelled: false,
		stopSettling: undefined,
		stale: undefined,
		busyUntil: 0,
		been: [],
		reacted: 0,
		scrolled: 0,
		// What is on the page can move without the lists or the pointer having anything to do
		// with it: a picture that has loaded, something that grows into place. Nothing tells
		// when, so a drag is looked at again every so often.
		pulse: setInterval(schedule, PULSE),
		pointerId: pressed.pointerId,
		x: pressed.x,
		y: pressed.y,
		lockX: pressed.x - box.left,
		lockY: pressed.y - box.top,
		grabX: pressed.grabX,
		grabY: pressed.grabY,
		pressX: pressed.grabX,
		pressY: pressed.grabY,
		regrips: 0,
		heading: { x: 0, y: 0 },
		turnX: pressedAt,
		turnY: pressedAt,
		frame: 0,
		frameTime: 0,
		cursor: document.body.style.cursor
	};
	session = active;
	drag.key = key.value;
	document.body.style.cursor = 'grabbing';
	publish();
	watch(active, active.zones);

	// have the browser take note of where everything is, so that what follows is animated
	void moving.offsetWidth;
	moving.style.transition = resizing(SHIFT_DURATION);

	return true;
}

function resizing(duration: number): string {
	return `width ${duration}ms ${EASING}, height ${duration}ms ${EASING}`;
}

function schedule(): void {
	const active = session;
	if (active && active.user && !active.settling && !active.frame) {
		active.frame = requestAnimationFrame(onFrame);
	}
}

function onFrame(time: number): void {
	const active = session;
	if (!active || !active.user || active.settling) return;

	const amount = scrollAmount(active.list.scrollSpeed, active.frameTime, time);

	active.frame = 0;
	const over = track(active);
	if (session !== active) return;

	const { x, y } = pointer(active);
	// Below a transformed ancestor the element is positioned from that ancestor and not from
	// the window, which makes it part of what scrolls there.
	const { origin } = active;
	const held = Math.abs(origin.x) > 0.5 || Math.abs(origin.y) > 0.5 ? active.el : null;
	// scrolling moves things under the pointer, even when the pointer itself stays put
	if (autoScroll(x, y, over, amount, active.heading, held)) {
		// below a transformed ancestor the element went along with what was just scrolled
		if (held) place(active, active.point);
		active.frameTime = time;
		schedule();
	} else {
		active.frameTime = 0;
		// and so does a list that is still making or closing room, which moves what is after it
		if (performance.now() < active.busyUntil) schedule();
	}
}

/**
 * Where the pointer is taken to be. Along an axis that is locked that is where it went down:
 * not on the screen but in its list, which is somewhere else once the page is scrolled.
 */
function pointer(active: Session): Point {
	const lock = active.list.lockAxis;
	const box = lock && active.source.el?.getBoundingClientRect();

	return {
		x: box && lock === 'y' ? box.left + active.lockX : active.x,
		y: box && lock === 'x' ? box.top + active.lockY : active.y
	};
}

/** Bring a drag up to date with the pointer, returns the element under the pointer */
function track(active: Session): Element | null {
	// with the lists first, should one have changed without that having been looked into yet
	sync(active);
	if (session !== active) return null;

	const { x, y } = pointer(active);
	const over = elementUnder(x, y, active.el);
	const zone = findZone(active, over);

	let point = { x: x - active.grabX, y: y - active.grabY };
	hoverOver(active, zone, point);
	if (point.x !== x - active.grabX || point.y !== y - active.grabY) {
		// the element changed size and was taken hold of somewhere else, so it is elsewhere too
		point = { x: x - active.grabX, y: y - active.grabY };
		hoverOver(active, zone, point);
	}

	place(active, point);

	return over;
}

/** The element at a point, looking through the element that is being dragged */
function elementUnder(x: number, y: number, dragged: Element): Element | null {
	let el = document.elementFromPoint(x, y);
	if (el && dragged.contains(el)) {
		// part of the dragged element takes pointer events in spite of the element itself
		el = document.elementsFromPoint(x, y).find((other) => !dragged.contains(other)) ?? null;
	}

	// a custom element is as far as the document can see, the lists may be inside of it
	for (let inner = el; inner?.shadowRoot; el = inner) {
		inner = inner.shadowRoot.elementFromPoint(x, y);
		if (!inner || inner === el) break;
	}

	return el;
}

/** The closest list element around `el`, also across the boundaries of custom elements */
function closestZone(el: Element | null | undefined): Element | null {
	while (el) {
		const zone = el.closest(ZONE_SELECTOR);
		if (zone) return zone;

		const root = el.getRootNode();
		el = root instanceof ShadowRoot ? root.host : null;
	}
	return null;
}

function parentOf(el: Element): Element | null {
	if (el.parentElement) return el.parentElement;

	const root = el.getRootNode();
	return root instanceof ShadowRoot ? root.host : null;
}

/** The list under the pointer that takes the item: the highest priority, then the innermost */
function findZone(active: Session, over: Element | null): DropZone | undefined {
	let found: DropZone | undefined;

	for (let el = closestZone(over); el; el = closestZone(parentOf(el))) {
		const zone = lists.get(el)?.zone;
		if (zone && (!found || zone.priority > found.priority) && accepts(active, zone)) found = zone;
	}

	return found;
}

function accepts(active: Session, zone: DropZone): boolean {
	const { source } = active;
	if (zone === source) return true;

	let accepted = active.accepts.get(zone);
	if (accepted === undefined) {
		accepted = zone.group === source.group;
		if (accepted && zone.allowDrop) {
			// The list is likely to look the item up in what the app has, which is where the
			// item is asked for: the page, and with it the engine, can be behind on that.
			const index = mounted(source) ? active.list.index(active.sourceIndex) : -1;
			// not to be found there right now: no answer, and asked again with the next look
			if (index < 0) return false;

			try {
				accepted = !!zone.allowDrop({ dropZoneID: source.id, index });
			} catch (error) {
				// a list that cannot make up its mind does not take the item
				accepted = false;
				report(error);
			}
		}
		active.accepts.set(zone, accepted);
	}
	return accepted;
}

/** The dragged element, with its top left corner at `point`, is over `dest` */
function hoverOver(active: Session, dest: DropZone | undefined, point: Point): void {
	const { source, sourceIndex, fresh } = active;
	const lifted = active.type !== EventType.UserCopy;
	const entered = dest !== active.dest;
	// A list that was measured again just now has had everything undone that was done to its
	// items. That is done again at once: they were not on their way anywhere.
	const shift = (zone: DropZone) => (fresh.has(zone) ? 0 : SHIFT_DURATION);

	if (entered) {
		const previous = active.dest;
		if (previous === source) {
			if (lifted) away(active, shift(source));
		} else if (previous) {
			previous.styleDestReset(shift(previous));
		}
		previous?.el?.removeAttribute(OVER_ATTR);
		dest?.el?.setAttribute(OVER_ATTR, '');

		if (dest && !active.zones.has(dest)) {
			dest.measure();
			active.zones.add(dest);
			watch(active, new Set([dest]));
		}
		active.busyUntil = performance.now() + SHIFT_DURATION + FRAME;
		active.been.length = 0;
	} else if (lifted && dest !== source && scrolledTo(source) !== active.scrolled) {
		// the list of the item was scrolled while the item is away, by the app or by hand:
		// its other items are shown where they will be in a list that is scrolled this far
		away(active, 0);
	}

	let hover: number | undefined;
	let size = active.size;

	if (entered && dest === source && active.given.stale) {
		// back as an item of its own list, which has other room across it than when the item
		// was last seen there: measured again with the next frame, to see how long it is now
		active.resized.add(source);
		schedule();
	}

	if (dest === source) {
		hover = lifted ? source.sourceHover(point, sourceIndex) : sourceIndex;
		if (lifted && !entered) hover = steady(active, hover);
		if (lifted && (entered || fresh.has(source) || hover !== active.hover)) {
			source.styleSource(hover, sourceIndex, shift(source));
		}
	} else if (dest) {
		// making room can give the list a scrollbar, which makes its items another shape
		const reshaped = !entered && dest.refresh();
		const again = active.stale === dest;
		if (again) active.stale = undefined;

		size = dest.dragSize(active.size, active.el, again);
		hover = dest.destHover(point, size);
		if (!entered) hover = steady(active, hover);
		if (entered || again || reshaped || fresh.has(dest) || hover !== active.hover) {
			dest.styleDest(hover, size, reshaped ? 0 : shift(dest));
		}
	}

	resize(active, size);
	if (entered || hover !== active.hover) {
		active.dest = dest;
		active.hover = hover;
		active.reacted = performance.now();
		publish();
	}

	if (entered && dest && dest !== source && dest.itemSize === undefined) {
		// What an item looks like can depend on the list it is over, and with that how big it
		// is. It has not been rendered for this list yet, so it is measured again when it has.
		void tick().then(() => {
			if (session !== active || active.settling || active.dest !== dest) return;

			active.stale = dest;
			track(active);
		});
	}
}

function resize(active: Session, size: Size): void {
	if (size.width === active.applied.width && size.height === active.applied.height) return;

	active.applied = size;
	active.el.style.width = `${size.width}px`;
	active.el.style.height = `${size.height}px`;
	if (!active.user || active.settling) return;

	// Keep hold of the element where it was picked up, unless it is now too small for that:
	// then take hold of it at the same relative spot, so that it stays under the pointer.
	const grabX =
		active.pressX <= size.width
			? active.pressX
			: grip(active.pressX, active.size.width, size.width);
	const grabY =
		active.pressY <= size.height
			? active.pressY
			: grip(active.pressY, active.size.height, size.height);
	if (grabX === active.grabX && grabY === active.grabY) return;

	active.grabX = grabX;
	active.grabY = grabY;
	// held somewhere else, it is somewhere else: as good as a pointer that has moved
	active.been.length = 0;
	// let the element glide over to where it is now held, instead of jumping there
	const regrip = ++active.regrips;
	active.el.style.transition = `translate ${SHIFT_DURATION}ms ${EASING}, ${resizing(SHIFT_DURATION)}`;
	later(active, SHIFT_DURATION, () => {
		if (!active.settling && active.regrips === regrip) {
			active.el.style.transition = resizing(SHIFT_DURATION);
		}
	});
}

function grip(press: number, from: number, to: number): number {
	return from > 0 ? (press / from) * to : 0;
}

/** The pointer let go of the item, or the drag was cancelled */
function letGo(active: Session, cancelled: boolean): void {
	// a list that changed just now may have been the end of it
	sync(active);
	if (session !== active) return;

	unlisten();
	cancelAnimationFrame(active.frame);
	active.frame = 0;
	clearInterval(active.pulse);

	if (cancelled) {
		active.cancelled = true;
		hoverOver(active, undefined, active.point);
	}
	mark(active);

	const { source, sourceIndex, dest } = active;
	const lifted = active.type !== EventType.UserCopy;
	const hover = active.hover ?? 0;
	let size = active.size;
	let slot: () => Point;

	if (dest === source) {
		const at = lifted && active.hover !== undefined ? active.hover : sourceIndex;
		slot = () => source.sourceSlot(at, sourceIndex);
	} else if (dest) {
		size = dest.dragSize(active.size, active.el);
		slot = arriving(active, dest, hover, size);
	} else {
		// dropped on nothing: back to where it came from
		if (lifted) {
			if (active.given.stale) {
				// Its list has other room than when the item was last seen in it, and the item
				// has not been back since. How long it is there by now is found out on its way.
				source.remeasure(() => ground(active, true));
				away(active, 0);
				size = active.size;
			}
			source.styleSource(sourceIndex, sourceIndex, SHIFT_DURATION);
		}
		slot = () => source.sourceSlot(sourceIndex, sourceIndex);
	}

	settle(active, slot, size, DROP_DURATION);
}

/**
 * Where an item that is on its way to another list belongs, as a function to ask along the
 * way. A list that only now gets a scrollbar from the room it made, or loses it again, has
 * items of another shape all of a sudden, and makes room afresh.
 */
function arriving(active: Session, dest: DropZone, hover: number, size: Size): () => Point {
	return () => {
		if (dest.refresh()) {
			size = dest.dragSize(active.size, active.el);
			dest.styleDest(hover, size, 0);
			resize(active, size);
		}
		return dest.destSlot(hover, size);
	};
}

/**
 * Animate the element to where it belongs, then wrap the drag up. Where it belongs is a
 * `slot` of a list, which is asked for along the way: lists move, when the page is scrolled
 * or when a list above them is still closing the gap that the item left.
 */
function settle(active: Session, slot: () => Point, size: Size, duration: number): void {
	const el = active.el;
	active.settling = true;

	if (duration <= 0) {
		finalize();
		return;
	}

	// transitions that have nowhere to go never end, so do not rely on the event alone
	const onEnd = (event: TransitionEvent) => {
		if (event.target === el && event.propertyName === 'translate') done();
	};
	const timer = setTimeout(done, duration + 50);
	function done() {
		if (session === active) finalize();
	}

	const started = performance.now();
	let frame = requestAnimationFrame(follow);
	function follow() {
		frame = requestAnimationFrame(follow);

		const target = slot();
		const { x, y } = active.point;
		if (Math.abs(target.x - x) < 0.5 && Math.abs(target.y - y) < 0.5) return;

		// head for where the slot is now, to get there when it was going to get there anyway
		const left = Math.max(0, started + duration - performance.now());
		el.style.transition = `translate ${left}ms ${EASING}, ${resizing(duration)}`;
		place(active, target);
	}

	active.stopSettling = () => {
		clearTimeout(timer);
		cancelAnimationFrame(frame);
		el.removeEventListener('transitionend', onEnd);
	};

	el.addEventListener('transitionend', onEnd);
	el.style.transition = `translate ${duration}ms ${EASING}, ${resizing(duration)}`;
	resize(active, size);
	place(active, slot());
}

/** Put everything back the way it was */
function teardown(active: Session): void {
	if (session === active) session = undefined;

	// called off in the middle of a drag: the pointer that was dragging is still down
	if (active.user && !active.settling) awaitRelease(active.pointerId);

	// a press that is waiting to become a drag, while an item was moved from code, still is
	if (!press) unlisten();
	cancelAnimationFrame(active.frame);
	clearInterval(active.pulse);
	active.timers.forEach(clearTimeout);
	active.stopSettling?.();
	active.watcher?.disconnect();

	if (active.restore === undefined) {
		active.el.remove();
	} else {
		active.el.style.cssText = active.restore;
		active.el.removeAttribute(DRAGGING_ATTR);

		// the size its list gives the item may no longer be the one it was picked up with
		const { itemSize, direction } = active.source;
		const property = direction === Direction.Vertical ? 'height' : 'width';
		active.el.style[property] = itemSize === undefined ? '' : `${itemSize}px`;
	}
	active.zones.forEach((zone) => zone.styleClear());
	if (active.user) {
		document.body.style.cursor = active.cursor;
		active.dest?.el?.removeAttribute(OVER_ATTR);
	}

	publish();
}

/**
 * The item has arrived: clean up and tell the list where it went. When this happens in the
 * middle of the page being updated, the list is told `later`, once that is done. That is no
 * time to call into the app, where an error would take the page down with it.
 */
function finalize(later = false): void {
	const active = session;
	if (!active) return;

	const { source, sourceIndex, dest, hover, type } = active;
	const from: Destination = { dropZoneID: source.id, index: sourceIndex };
	let to: Destination | undefined;

	if (active.cancelled || (dest === source && hover === sourceIndex)) {
		// nothing moved: the very same object, so that `to === from` is all it takes to tell
		to = from;
	} else if (dest && hover !== undefined) {
		to = { dropZoneID: dest.id, index: hover };
	}

	// A button inside of an item that was used to move it, say, should still have the focus
	// afterwards. It loses it when the list puts the element of that item somewhere else, or
	// that of a neighbour of the item that moved.
	const root = active.item.getRootNode();
	const focused = (root instanceof ShadowRoot ? root : document).activeElement;
	const refocus = focused instanceof HTMLElement && !!source.el?.contains(focused);

	// by the time the list hears about it, the page is back to normal and free for the next move
	teardown(active);

	const tell = () => {
		try {
			// An item that was on its way to a list which has left the page in the meantime has
			// not gone anywhere: whatever that list held is likely to have gone with it.
			if (to && to !== from && dest && !mounted(dest)) {
				to = from;
				active.cancelled = true;
			}
			// and a list that has left the page itself has nobody left to tell
			if (mounted(source)) active.list.ondrop({ type, from, to });
		} finally {
			// whether it went anywhere: an item that was moved to where it is has not
			active.resolve?.(to !== from);
		}

		if (refocus) {
			void tick().then(() => {
				// only where the focus was lost, and not from wherever the app has put it since
				const now = (root instanceof ShadowRoot ? root : document).activeElement;
				if (focused.isConnected && (!now || now === document.body)) {
					focused.focus({ preventScroll: true });
				}
			});
		}
	};

	if (later) queueMicrotask(tell);
	else tell();
}

/* -------------------------------------------------------------------------------------------
 * moving from code
 * ---------------------------------------------------------------------------------------- */

/** Pick an item up for `move()` or `remove()` */
function take(
	list: List,
	index: number,
	dest: DropZone | undefined,
	hover: number | undefined,
	resolve: (moved: boolean) => void
): Session | undefined {
	const zone = list.zone;
	const el = zone.items[index];
	if (session || !zone.el?.isConnected || !el || index >= zone.count) return undefined;

	const key = known(list, index);
	if (!key) return undefined;

	zone.measure();
	if (dest && dest !== zone) dest.measure();

	const rect = el.getBoundingClientRect();
	const restore = el.style.cssText;
	const size = { width: rect.width, height: rect.height };
	const given = givenBy(zone, el, rect);

	el.setAttribute(DRAGGING_ATTR, '');
	zone.styleSource(index, index, 0);
	const { origin, scaled } = float(el, rect);

	const active: Session = {
		user: false,
		type: EventType.Programmatic,
		list,
		source: zone,
		sourceIndex: index,
		count: zone.count,
		item: el,
		el,
		restore,
		size,
		given,
		scaled,
		zones: new Set(dest ? [zone, dest] : [zone]),
		accepts: new Map(),
		timers: [],
		resolve,
		dirty: new Set(),
		resized: new Set(),
		seen: new Map(),
		watcher: undefined,
		fresh: NONE,
		anchor: undefined,
		dest,
		hover,
		origin,
		applied: size,
		point: { x: rect.left, y: rect.top },
		settling: false,
		cancelled: false,
		stopSettling: undefined,
		stale: undefined,
		busyUntil: 0,
		been: [],
		reacted: 0,
		scrolled: 0,
		pulse: undefined,
		pointerId: -1,
		x: 0,
		y: 0,
		lockX: 0,
		lockY: 0,
		grabX: 0,
		grabY: 0,
		pressX: 0,
		pressY: 0,
		regrips: 0,
		heading: { x: 0, y: 0 },
		turnX: { x: 0, y: 0 },
		turnY: { x: 0, y: 0 },
		frame: 0,
		frameTime: 0,
		cursor: ''
	};
	session = active;
	drag.key = key.value;
	publish();

	// have the browser take note of where everything is, so that what follows is animated
	void el.offsetWidth;

	return active;
}

/**
 * Animate the item at `index` of a list to `destIndex` of `dest`, which can be the same list.
 * The list is told about it with a drop event once the item has arrived.
 *
 * Resolves to false when nothing was moved. Without a drop event when there was nothing to do:
 * there is no such item, the destination is not on the page, or another item is on the move
 * already. With a drop event where `to === from` when the item did not go anywhere: it was
 * already there, the list of the item changed on the way, or the destination left the page.
 */
export async function move(
	list: List,
	index: number,
	destIndex: number,
	dest: DropZone,
	duration: number
): Promise<boolean> {
	// Whatever the app just did to its lists has to be on the page before it is measured. That
	// goes for what it does right after asking for this as well: `index` is the index of the
	// item on the page as it is then.
	await tick();

	return new Promise((resolve) => {
		const source = list.zone;
		// a list that is not on the page yet has no `dropzone` to pass either
		if (!(dest as DropZone | undefined)?.el?.isConnected) {
			resolve(false);
			return;
		}

		const same = dest === source;
		const last = same ? source.count - 1 : dest.count;
		const hover = Math.min(Math.max(Math.trunc(destIndex) || 0, 0), last);

		const active = take(list, index, dest, hover, resolve);
		if (!active) {
			resolve(false);
			return;
		}
		mark(active);

		if (same) {
			// let the item get going before the others make way for it
			const delay = duration * 0.25;
			const shift = Math.min(SHIFT_DURATION, duration - delay);
			later(active, delay, () => source.styleSource(hover, index, shift));
			settle(active, () => source.sourceSlot(hover, index), active.size, duration);
			return;
		}

		// What the item looks like can depend on the list it is in, and with that how big it is.
		// It is on its way once it has been rendered for the list it is going to.
		active.settling = true;
		void tick().then(() => {
			if (session !== active) return;

			const size = dest.dragSize(active.size, active.el);
			const delay = duration * 0.4;
			dest.styleDest(hover, size, Math.min(SHIFT_DURATION, duration));
			later(active, delay, () =>
				source.styleSourceMissing(index, Math.min(SHIFT_DURATION, duration - delay))
			);
			settle(active, arriving(active, dest, hover, size), size, duration);
		});
	});
}

/**
 * Fade the item at `index` of a list out while the others close the gap.
 * The list is told about it with a drop event that has no `to`.
 *
 * Resolves to false when nothing was removed. Without a drop event when there was nothing to
 * do: there is no such item, or another item is on the move already. With a drop event where
 * `to === from` when the list changed while the item was fading.
 */
export async function remove(list: List, index: number, duration: number): Promise<boolean> {
	await tick();

	return new Promise((resolve) => {
		const active = take(list, index, undefined, undefined, resolve);
		if (!active) {
			resolve(false);
			return;
		}

		const { source, el } = active;
		const delay = duration * 0.4;
		// the others are done closing the gap by the time the item is gone, which takes them a
		// frame to get going
		later(active, delay, () =>
			source.styleSourceMissing(
				index,
				Math.min(SHIFT_DURATION, Math.max(0, duration - delay - FRAME))
			)
		);
		later(active, duration, finalize);

		active.settling = true;
		el.style.transition = `opacity ${duration}ms ${EASING}`;
		el.style.opacity = '0';
	});
}
