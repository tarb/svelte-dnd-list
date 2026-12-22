/**
 * The geometry of a list along its main axis, as pure functions so it can be unit tested.
 *
 * All positions are "content coordinates": distances along the main axis from the start of the
 * list element, as if the list was not scrolled.
 *
 * While an item is dragged it is taken out of the flow (`position: fixed`) and a filler of the
 * same size is appended to the end of its list, so the other items close the gap. They are then
 * shifted with transforms to open a gap wherever the item would be dropped.
 */

/** A snapshot of a list, taken before any item is moved */
export interface Layout {
	/** start of every item */
	starts: number[];
	/** size of every item */
	sizes: number[];
	/** space between two neighbouring items */
	gap: number;
	/** where an item appended to the list would start */
	end: number;
	/** size of the content box of the list */
	boxSize: number;
	/** the items are centred in the list for as long as they fit */
	centered: boolean;
}

/** How a list makes room for an item that comes from another list */
export interface DestPlan {
	/** how far the items after the gap move */
	pitch: number;
	/** the list needs a filler at its end, so the room for the item can be scrolled to */
	filler: boolean;
	/** transform of the items before the gap */
	shiftBefore: number;
	/** how far the items before the gap end up from where they were measured */
	visualBefore: number;
}

/** The distance the items after `index` move when it is taken out of the list */
export function pitch(layout: Layout, index: number): number {
	const { starts, end } = layout;
	return (index + 1 < starts.length ? starts[index + 1] : end) - starts[index];
}

/** The distance from the start of the first item to the end of the last one */
export function extent(layout: Layout): number {
	const { starts, sizes } = layout;
	const last = starts.length - 1;
	return last < 0 ? 0 : starts[last] + sizes[last] - starts[0];
}

/** The space in front of the first item of a centred list whose items span `size` */
function centerOffset(layout: Layout, size: number): number {
	return layout.centered ? Math.max(0, (layout.boxSize - size) / 2) : 0;
}

/**
 * The index the dragged item `source` would end up at, given the position of its leading edge:
 * the one whose gap is closest to where the item is.
 *
 * That makes the result a function of the position alone, so it can not flicker between two
 * indexes whatever the sizes of the items involved, and it has an item swap places with a
 * neighbour once it covers more than half of it.
 */
export function sourceHover(layout: Layout, source: number, lead: number): number {
	const last = layout.starts.length - 1;
	let hover = 0;

	while (
		hover < last &&
		(sourceSlot(layout, source, hover) + sourceSlot(layout, source, hover + 1)) / 2 < lead
	) {
		++hover;
	}

	return hover;
}

/** The transform of item `index` while `source` hovers at `hover` in its own list */
export function sourceShift(layout: Layout, source: number, hover: number, index: number): number {
	// the index among the items that are still in the flow
	const position = index < source ? index : index - 1;
	return position >= hover ? pitch(layout, source) : 0;
}

/** Where `source` comes to rest when it is dropped at `hover` in its own list */
export function sourceSlot(layout: Layout, source: number, hover: number): number {
	const { starts, end } = layout;
	if (hover <= source) return starts[hover];

	return (hover + 1 < starts.length ? starts[hover + 1] : end) - pitch(layout, source);
}

/**
 * The transform of the items left behind when `source` is dragged out of a list that keeps
 * its filler: a centred list centres what is left.
 */
export function missingShift(layout: Layout, source: number): number {
	if (!layout.centered) return 0;

	const size = extent(layout);
	const remaining = layout.starts.length > 1 ? size - pitch(layout, source) : 0;
	return centerOffset(layout, remaining) - centerOffset(layout, size);
}

/** Work out how a list makes room for an item of `size` that comes from another list */
export function planDest(layout: Layout, size: number): DestPlan {
	const count = layout.starts.length;
	const step = size + (count ? layout.gap : 0);
	if (!layout.centered) return { pitch: step, filler: true, shiftBefore: 0, visualBefore: 0 };

	const before = extent(layout);
	const after = count ? before + step : size;
	const offset = centerOffset(layout, before);

	// no longer fits: the filler pushes the items to the start, where they are meant to be
	if (after > layout.boxSize) {
		return { pitch: step, filler: true, shiftBefore: 0, visualBefore: -offset };
	}

	// still fits: the items part around the gap and stay centred as a whole
	const shift = centerOffset(layout, after) - offset;
	return { pitch: step, filler: false, shiftBefore: shift, visualBefore: shift };
}

/**
 * The index an item from another list would be inserted at, given the position of its leading
 * edge: again the one whose gap is closest to where the item is.
 */
export function destHover(layout: Layout, plan: DestPlan, lead: number): number {
	const count = layout.starts.length;
	let hover = 0;

	while (
		hover < count &&
		(destSlot(layout, plan, hover) + destSlot(layout, plan, hover + 1)) / 2 < lead
	) {
		++hover;
	}

	return hover;
}

/** The transform of item `index` while an item from another list hovers at `hover` */
export function destShift(plan: DestPlan, hover: number, index: number): number {
	return plan.shiftBefore + (index >= hover ? plan.pitch : 0);
}

/** Where an item from another list comes to rest when it is dropped at `hover` */
export function destSlot(layout: Layout, plan: DestPlan, hover: number): number {
	const { starts, end } = layout;
	return (hover < starts.length ? starts[hover] : end) + plan.visualBefore;
}
