import { tick } from 'svelte';
import * as layout from './layout.js';
import { Direction, type Destination, type DropZone, type Point, type Size } from './types.js';

const EASING = 'cubic-bezier(0.2, 0, 0, 1)';
const FILLER_ATTR = 'data-dnd-placeholder';
const ITEM_ATTR = 'data-dnd-item';

const px = (value: string): number => parseFloat(value) || 0;

/**
 * A list whose items are laid out one after the other along one axis.
 *
 * Items can have any size: their positions are measured when a drag starts, and from then on
 * the other items are only ever moved with transforms.
 */
export default abstract class BaseDropZone implements DropZone {
	id: string;
	group: string | undefined = undefined;
	priority: number;
	count: number;
	itemSize: number | undefined;
	el: HTMLElement | null | undefined = undefined;
	items: (HTMLElement | null | undefined)[] = [];
	allowDrop: ((from: Destination) => boolean) | undefined = undefined;
	itemClass: string | undefined = undefined;

	abstract readonly direction: Direction;
	abstract readonly containerClass: string;

	/** centre the items in the list for as long as they fit */
	protected readonly centered: boolean = false;

	/** the item positions, measured before the drag touched anything */
	private snapshot: layout.Layout | undefined;
	/** cross axis position and size of every measured item */
	private crosses: number[] = [];
	private crossSizes: number[] = [];
	/** cross axis position of the content box */
	private cross = 0;
	/** cross axis size of an item */
	private crossSize = 0;
	/**
	 * How much of its size across the list an item is moved towards the start of the list:
	 * none when the list lines its items up at the start, half of it when it centres them
	 */
	private lean = 0;
	/** the room the list had across its items when it was measured, which a scrollbar takes from */
	private clientCross = 0;
	/** the size of an item along the list, where `itemSize` is not all there is to it */
	private fixedSize: number | undefined;
	/** the space the list itself puts between two items */
	private flexGap = 0;
	/** the part of the space between two items that is theirs, as margins, and not the list's */
	private spacing = 0;
	/**
	 * The margin at the end of an item of a centred list. The last item has it replaced by one
	 * that centres the list, and gets it back when the filler comes after it.
	 */
	private trailing = 0;
	/** how many items are taking up room in the list, next to the filler */
	private inFlow = 0;
	/** the size an item from another list turned out to have along this list */
	private foreign: number | undefined;
	/** the transform currently applied to every item */
	private shifts: (number | undefined)[] = [];
	/** the elements that were given a transform, which may no longer all be in `items` */
	private styled = new Set<HTMLElement>();
	/** keeps the scrollable size of the list stable while an item is out of the flow */
	private filler: HTMLElement | undefined;
	private plan: layout.DestPlan | undefined;
	private planSize = NaN;

	constructor(id: string, count: number, priority: number, itemSize?: number) {
		this.id = id;
		this.count = count;
		this.priority = priority;
		this.itemSize = itemSize;
	}

	private get vertical(): boolean {
		return this.direction === Direction.Vertical;
	}

	/** Client position of the list's content, as if it was not scrolled */
	private origin(el: HTMLElement): Point {
		const rect = el.getBoundingClientRect();
		return { x: rect.left - el.scrollLeft, y: rect.top - el.scrollTop };
	}

	/** Content coordinate of the leading edge of an element at `point` */
	private lead(point: Point): number {
		if (!this.el) return 0;

		const origin = this.origin(this.el);
		return this.vertical ? point.y - origin.y : point.x - origin.x;
	}

	private toClient(main: number, cross: number): Point {
		if (!this.el) return { x: 0, y: 0 };

		const origin = this.origin(this.el);
		return this.vertical
			? { x: origin.x + cross, y: origin.y + main }
			: { x: origin.x + main, y: origin.y + cross };
	}

	measure(): void {
		const el = this.el;
		if (!el) return;

		const vertical = this.vertical;
		const origin = this.origin(el);
		const style = getComputedStyle(el);
		const starts: number[] = [];
		const sizes: number[] = [];
		const crosses: number[] = [];
		const crossSizes: number[] = [];

		// first of all, so that a list which cannot be measured is not asked again and again
		this.clientCross = vertical ? el.clientWidth : el.clientHeight;
		const filler = this.kept(el);

		for (let i = 0; i < this.count; ++i) {
			const item = this.items[i];
			if (!item) break;

			const rect = item.getBoundingClientRect();
			starts.push(vertical ? rect.top - origin.y : rect.left - origin.x);
			sizes.push(vertical ? rect.height : rect.width);
			crosses.push(vertical ? rect.left - origin.x : rect.top - origin.y);
			crossSizes.push(vertical ? rect.width : rect.height);
		}

		const count = starts.length;
		const padStart = px(vertical ? style.paddingTop : style.paddingLeft);
		const padEnd = px(vertical ? style.paddingBottom : style.paddingRight);
		const boxStart = (vertical ? el.clientTop : el.clientLeft) + padStart;
		const boxSize = Math.max(0, (vertical ? el.clientHeight : el.clientWidth) - padStart - padEnd);
		const flexGap = this.gapOf(el, vertical ? style.rowGap : style.columnGap, boxSize);
		const first = this.items[0];
		let gap = flexGap;
		let end = boxStart + (this.centered ? boxSize / 2 : 0);

		if (this.centered && filler && count) {
			// Measured again with the filler in place, which has the items start where the list
			// does. What is planned for them goes by where they are without it: centred.
			const span = starts[count - 1] + sizes[count - 1] - starts[0];
			const shift = boxStart + Math.max(0, (boxSize - span) / 2) - starts[0];
			for (let i = 0; i < count; ++i) starts[i] += shift;
		}

		this.trailing = 0;
		this.fixedSize = undefined;
		this.cross = 0;
		this.crossSize = 0;
		this.lean = 0;

		if (count > 1 && first) {
			gap = starts[1] - starts[0] - sizes[0];
			if (this.centered) this.trailing = this.margins(first)[1];
		} else if (count === 1 && first) {
			// no second item to tell how far apart they would be, but the margins of this one do
			const [before, after] = this.alone(el, () => this.margins(first));
			gap += before + after;
			if (this.centered) this.trailing = after;
		} else if (!count) {
			// no item at all: something that is like one tells where the first one would be
			const probe = document.createElement('div');
			probe.setAttribute(ITEM_ATTR, '');
			probe.className = this.itemClass ?? '';
			probe.style.visibility = 'hidden';
			if (this.itemSize !== undefined) {
				probe.style.flex = '0 0 auto';
				probe.style[vertical ? 'height' : 'width'] = `${this.itemSize}px`;
			}
			// in front of the filler, if the list is being measured again with that in place
			el.insertBefore(probe, filler ?? null);

			const rect = probe.getBoundingClientRect();
			const [before, after] = this.alone(el, () => this.margins(probe));
			// an empty centred list puts its first item in the middle
			if (!this.centered) end = vertical ? rect.top - origin.y : rect.left - origin.x;
			gap += before + after;
			this.cross = vertical ? rect.left - origin.x : rect.top - origin.y;
			this.crossSize = vertical ? rect.width : rect.height;
			if (this.itemSize !== undefined) this.fixedSize = vertical ? rect.height : rect.width;
			if (this.centered) this.trailing = after;
			if (!this.crossSize) {
				// The list does not stretch its items across itself, and something without a
				// size is not where something with a size would be. Give it one, to see how
				// the list lines its items up.
				probe.style[vertical ? 'width' : 'height'] = '100px';
				const sized = probe.getBoundingClientRect();
				this.lean = (this.cross - (vertical ? sized.left - origin.x : sized.top - origin.y)) / 100;
			}
			probe.remove();
		}

		if (count) {
			end = starts[count - 1] + sizes[count - 1] + gap;
			this.cross = crosses[0];
			this.crossSize = crossSizes[0];
			// padding or a border can make an item bigger than the `itemSize` it was given
			if (this.itemSize !== undefined) this.fixedSize = sizes[0];
		}

		this.snapshot = { starts, sizes, gap, end, boxSize, centered: this.centered };
		this.crosses = crosses;
		this.crossSizes = crossSizes;
		this.flexGap = flexGap;
		this.spacing = Math.max(0, gap - flexGap);
		this.plan = undefined;
		this.foreign = undefined;
	}

	refresh(): boolean {
		const el = this.el;
		if (!el || !this.snapshot) return false;
		if ((this.vertical ? el.clientWidth : el.clientHeight) === this.clientCross) return false;

		this.remeasure();
		return true;
	}

	remeasure(ground?: () => () => void): void {
		const el = this.el;
		if (!el) return;

		// the way the items are without the drag having moved them
		for (const item of this.styled) {
			item.style.transition = 'none';
			item.style.transform = '';
			if (!item.isConnected) this.styled.delete(item);
		}
		this.shifts = [];

		if (!ground) {
			// with the filler still there: the list may be scrolled into the room that it makes
			this.measure();
			return;
		}

		// With every item where the list puts it, the one that is being dragged included, the
		// filler that stood in for that one steps aside. Together they take up as much room as
		// before, so the list has no reason to scroll back. The filler goes first, and nothing
		// is looked at in between: the item is put back in a list that is the way it will be
		// with the item in it, scrollbar or no scrollbar.
		const filler = this.filler;
		this.filler = undefined;
		filler?.remove();
		const lift = ground();

		try {
			this.measure();
		} finally {
			// whatever went wrong there, the item is not left lying in its list
			if (filler) {
				el.appendChild(filler);
				this.filler = filler;
			}
			lift();
		}
	}

	/**
	 * The filler, where the list has one. A list that loses its last item is emptied in one go
	 * by Svelte, and the filler goes with everything else. It is put back, at the end of the
	 * list, where whatever the list is given next comes in front of it.
	 */
	private kept(el: HTMLElement): HTMLElement | undefined {
		const filler = this.filler;
		if (filler && filler.parentNode !== el) el.appendChild(filler);

		return filler;
	}

	/** The size the filler has, or is on its way to */
	private filled(): number {
		return this.filler ? px(this.filler.style[this.vertical ? 'height' : 'width']) : 0;
	}

	/** The space the list puts between two of its items, whichever way that is written down */
	private gapOf(el: HTMLElement, value: string, boxSize: number): number {
		if (/^[\d.]+px$/.test(value)) return parseFloat(value);
		if (/^[\d.]+%$/.test(value)) return (parseFloat(value) / 100) * boxSize;
		if (!/\d/.test(value)) return 0;

		// anything else, such as calc(): the distance between two things that are in the list
		const probes = [document.createElement('div'), document.createElement('div')];
		for (const probe of probes) {
			probe.style.cssText = 'flex: 0 0 0px; margin: 0; visibility: hidden;';
			el.appendChild(probe);
		}
		const [a, b] = probes.map((probe) => probe.getBoundingClientRect());
		probes.forEach((probe) => probe.remove());

		return this.vertical ? b.top - a.top : b.left - a.left;
	}

	/** The margins of an item along the list, before it and after it */
	private margins(item: HTMLElement): [number, number] {
		const style = getComputedStyle(item);
		return this.vertical
			? [px(style.marginTop), px(style.marginBottom)]
			: [px(style.marginLeft), px(style.marginRight)];
	}

	/**
	 * Look at the only item of a list. As the first and the last one of a centred list, its
	 * margins are the ones that centre the list: for a moment it is neither, to see its own.
	 */
	private alone<T>(el: HTMLElement, look: () => T): T {
		if (!this.centered) return look();

		const probes = (['afterbegin', 'beforeend'] as const).map((where) => {
			const probe = document.createElement('div');
			probe.style.display = 'none';
			return el.insertAdjacentElement(where, probe);
		});
		const seen = look();
		probes.forEach((probe) => probe?.remove());

		return seen;
	}

	dragSize(original: Size, el?: HTMLElement, again = false): Size {
		const vertical = this.vertical;
		const cross = this.crossSize || (vertical ? original.width : original.height);
		if (again) this.foreign = undefined;
		let main = this.itemSize === undefined ? this.foreign : (this.fixedSize ?? this.itemSize);

		if (main === undefined) {
			main = vertical ? original.height : original.width;
			// content can take up more or less room when it is laid out as wide as this list
			if (el) main = this.foreign = this.natural(el, cross) || main;
		}

		return vertical ? { width: cross, height: main } : { width: main, height: cross };
	}

	/** The size `el` takes along the list when it is made as big across it as the items are */
	private natural(el: HTMLElement, cross: number): number {
		const vertical = this.vertical;
		const style = el.style;
		const { width, height, transition } = style;

		style.transition = 'none';
		style[vertical ? 'width' : 'height'] = `${cross}px`;
		style[vertical ? 'height' : 'width'] = 'auto';
		// The size it is laid out with, and not the room it takes up on screen: a dragged item
		// that the page shows a little bigger, or turned, is not that much bigger in a list.
		const laid = getComputedStyle(el);
		const size = px(vertical ? laid.height : laid.width);

		style.width = width;
		style.height = height;
		// the size it had is back in place before it is allowed to animate again
		void el.offsetWidth;
		style.transition = transition;

		return size;
	}

	sourceHover(point: Point, sourceIndex: number): number {
		const snapshot = this.snapshot;
		if (!snapshot || sourceIndex >= snapshot.starts.length) return sourceIndex;

		return layout.sourceHover(snapshot, sourceIndex, this.lead(point));
	}

	sourceSlot(hover: number, sourceIndex: number): Point {
		const snapshot = this.snapshot;
		if (!snapshot || sourceIndex >= snapshot.starts.length) return this.toClient(0, this.cross);

		return this.toClient(
			layout.sourceSlot(snapshot, sourceIndex, hover),
			this.crosses[sourceIndex] ?? this.cross
		);
	}

	styleSource(hover: number, sourceIndex: number, duration: number): void {
		const snapshot = this.snapshot;
		if (!snapshot || sourceIndex >= snapshot.starts.length) return;

		// the filler takes up exactly the room the item did, so nothing else in the list moves
		this.inFlow = snapshot.starts.length - 1;
		this.fill(
			snapshot.sizes[sourceIndex] + this.spacing - this.trailing,
			this.crossSizes[sourceIndex],
			duration
		);
		for (let i = 0; i < snapshot.starts.length; ++i) {
			if (i !== sourceIndex) {
				this.shift(i, layout.sourceShift(snapshot, sourceIndex, hover, i), duration);
			}
		}
	}

	styleSourceMissing(sourceIndex: number, duration: number): void {
		const snapshot = this.snapshot;
		if (!snapshot || sourceIndex >= snapshot.starts.length) return;

		const el = this.el;
		const count = snapshot.starts.length;
		let distance = 0;
		this.inFlow = count - 1;

		if (el && this.filled() > 0 && this.scrollRange(el) > 0) {
			// A list that scrolls keeps its filler: without it the list could scroll back, and
			// would stay that way if the item returns. The others are moved to where they will
			// be instead, which is where a list that does scroll back will leave them. A list
			// that only came to scroll after it gave its filler up is not going to scroll back.
			const range = this.scrollRange(el) - layout.pitch(snapshot, sourceIndex);
			const scroll = this.vertical ? el.scrollTop : el.scrollLeft;
			distance =
				layout.missingShift(snapshot, sourceIndex) + Math.max(0, scroll - Math.max(0, range));
		} else {
			// without the filler the list is laid out the way it will be when the item is gone
			this.fill(0, undefined, duration);
		}

		for (let i = 0; i < count; ++i) {
			if (i !== sourceIndex) this.shift(i, distance, duration);
		}
	}

	/** How far the list can be scrolled */
	private scrollRange(el: HTMLElement): number {
		return this.vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
	}

	private planFor(size: Size): layout.DestPlan | undefined {
		const snapshot = this.snapshot;
		if (!snapshot) return undefined;

		const main = this.vertical ? size.height : size.width;
		if (!this.plan || this.planSize !== main) {
			this.plan = layout.planDest(snapshot, main);
			this.planSize = main;
		}
		return this.plan;
	}

	destHover(point: Point, size: Size): number {
		const snapshot = this.snapshot;
		const plan = this.planFor(size);
		if (!snapshot || !plan) return 0;

		return layout.destHover(snapshot, plan, this.lead(point));
	}

	destSlot(hover: number, size: Size): Point {
		const snapshot = this.snapshot;
		const plan = this.planFor(size);
		if (!snapshot || !plan) return this.toClient(0, this.cross);

		const across = this.vertical ? size.width : size.height;
		return this.toClient(layout.destSlot(snapshot, plan, hover), this.cross - this.lean * across);
	}

	styleDest(hover: number, size: Size, duration: number): void {
		const snapshot = this.snapshot;
		const plan = this.planFor(size);
		if (!snapshot || !plan) return;

		this.inFlow = snapshot.starts.length;
		if (plan.filler) {
			const main = this.vertical ? size.height : size.width;
			const cross = this.vertical ? size.width : size.height;
			this.fill(
				main + (snapshot.starts.length ? this.spacing - this.trailing : 0),
				cross,
				duration
			);
		} else if (this.filler) {
			// a list that has come to have room for the item after all, having lost an item
			this.fill(0, undefined, duration);
		}
		for (let i = 0; i < snapshot.starts.length; ++i) {
			this.shift(i, layout.destShift(plan, hover, i), duration);
		}
	}

	styleDestReset(duration: number): void {
		if (this.filler) this.fill(0, undefined, duration);
		for (let i = 0; i < this.shifts.length; ++i) {
			if (this.shifts[i] !== undefined) this.shift(i, 0, duration);
		}
	}

	styleClear(): void {
		for (const item of this.styled) {
			item.style.transform = '';
			item.style.transition = '';
		}
		this.styled.clear();
		this.shifts = [];

		// The filler stays until the page is up to date. A list that was scrolled into the room
		// of its filler would otherwise scroll back for good if it is looked at before the item
		// that was dropped there is one of its own.
		const filler = this.filler;
		this.filler = undefined;
		if (filler) void tick().then(() => filler.remove());
		this.snapshot = undefined;
		this.plan = undefined;
		this.foreign = undefined;
	}

	/** Move an item away from where the layout put it */
	private shift(index: number, distance: number, duration: number): void {
		const item = this.items[index];
		if (!item || this.shifts[index] === distance) return;

		this.shifts[index] = distance;
		this.styled.add(item);
		item.style.transition = duration > 0 ? `transform ${duration}ms ${EASING}` : 'none';
		item.style.transform = this.vertical
			? `translateY(${distance}px)`
			: `translateX(${distance}px)`;
	}

	/**
	 * Give the filler at the end of the list a size along the list, creating it if needed.
	 * Across the list it is as big as the item it stands in for, as that item may be all that
	 * keeps the list from collapsing.
	 */
	private fill(size: number, cross: number | undefined, duration: number): void {
		const el = this.el;
		if (!el) return;

		const vertical = this.vertical;
		const property = vertical ? 'height' : 'width';
		const margin = vertical ? 'marginTop' : 'marginLeft';
		// an empty filler should not even leave the gap that the list puts between its items
		const gap = (to: number) =>
			to === 0 && this.inFlow > 0 ? `${-this.flexGap - this.trailing}px` : '0px';

		let filler = this.kept(el);
		if (!filler) {
			filler = this.filler = document.createElement('div');
			filler.setAttribute(FILLER_ATTR, '');
			filler.setAttribute('aria-hidden', 'true');
			filler.style.flex = '0 0 auto';
			// no bigger than the list across it either, or it would be the filler that the list
			// gets a second scrollbar for, once it has one that takes up room
			filler.style[vertical ? 'maxWidth' : 'maxHeight'] = '100%';
			if (cross !== undefined) filler.style[vertical ? 'width' : 'height'] = `${cross}px`;

			const from = duration > 0 ? 0 : size;
			filler.style[property] = `${from}px`;
			filler.style[margin] = gap(from);
			el.appendChild(filler);
			if (duration <= 0) return;

			// let the browser see the empty filler, so that it has something to transition from
			void filler.offsetWidth;
		}

		filler.style.transition =
			duration > 0 ? `${property} ${duration}ms ${EASING}, margin ${duration}ms ${EASING}` : 'none';
		filler.style[property] = `${size}px`;
		filler.style[margin] = gap(size);
	}
}
