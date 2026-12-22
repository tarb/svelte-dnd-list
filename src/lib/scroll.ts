/** The share of a scrollable area, measured from each edge, in which dragging scrolls it */
const REGION = 1 / 3;

/** How long a frame takes on a 60Hz screen, in ms */
export const FRAME = 1000 / 60;

/**
 * How far to scroll at most in the frame at `time`, when the frame before it was at `last` or
 * there was none (0). `speed` is in px per frame of a 60Hz screen, whatever the screen really
 * does: twice the frames scroll half as far each.
 */
export function scrollAmount(speed: number, last: number, time: number): number {
	// a first frame counts for one, and one that was a long time coming for no more than four
	const elapsed = last ? Math.min(time - last, 4 * FRAME) : FRAME;
	return (speed * elapsed) / FRAME;
}

/** Scroll offsets can be fractional, so "scrolled to the end" needs some slack */
const SLACK = 1;

/**
 * Which way the pointer is heading along both axes: -1 towards the start, 1 towards the end,
 * 0 when it has not gone anywhere yet. An area only scrolls the way the pointer is heading, so
 * that picking something up near an edge does not send the list off by itself.
 */
export interface Heading {
	x: number;
	y: number;
}

/** Parts of a pixel that could not be scrolled yet, so that slow scrolling still adds up */
const remainders = new WeakMap<Element, { x: number; y: number }>();

function scrollBy(el: Element, x: number, y: number): void {
	let rest = remainders.get(el);
	if (!rest) remainders.set(el, (rest = { x: 0, y: 0 }));

	rest.x += x;
	rest.y += y;
	const left = Math.trunc(rest.x);
	const top = Math.trunc(rest.y);
	rest.x -= left;
	rest.y -= top;

	// right away, also where the page asks for smooth scrolling
	if (left || top) el.scrollBy({ left, top, behavior: 'instant' });
}

/**
 * How far to scroll along one axis for a pointer at `position` in an area that spans
 * `start` to `end`. The closer to the edge, the faster. With `beyond` the area keeps scrolling
 * at full speed when the pointer is dragged past its edge.
 */
function speed(
	position: number,
	start: number,
	end: number,
	offset: number,
	max: number,
	amount: number,
	heading: number,
	beyond: boolean
): number {
	const region = (end - start) * REGION;
	if (region <= 0) return 0;

	const fromStart = position - start;
	const fromEnd = end - position;

	if (heading < 0 && fromStart < region && (beyond || fromStart > 0) && offset > 0) {
		return -amount * (1 - Math.max(0, fromStart) / region);
	}
	if (heading > 0 && fromEnd < region && (beyond || fromEnd > 0) && offset < max - SLACK) {
		return amount * (1 - Math.max(0, fromEnd) / region);
	}
	return 0;
}

const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll';
const hides = (overflow: string) => overflow === 'hidden' || overflow === 'clip';

/** The element around `el`, also when that is on the other side of a shadow root */
function parentOf(el: Element): Element | null {
	if (el.parentElement) return el.parentElement;

	const root = el.getRootNode();
	return root instanceof ShadowRoot ? root.host : null;
}

/** Part of the window, in client coordinates */
interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** Something around the pointer that holds more than it shows */
interface Scroller {
	el: Element;
	/** how far it can be scrolled along each axis, 0 where it does not scroll */
	x: number;
	y: number;
	/** the part of it that can be seen */
	box: Box;
}

/**
 * What the page says about the overflow of the window. That is said on `html`, or else on
 * `body`, which then does not scroll by itself, whatever its own style seems to say.
 */
function windowOverflow(): { x: string; y: string; from: Element } {
	let from: Element = document.documentElement;
	let style = getComputedStyle(from);

	if (style.overflowX === 'visible' && style.overflowY === 'visible' && document.body) {
		from = document.body;
		style = getComputedStyle(from);
	}
	return { x: style.overflowX, y: style.overflowY, from };
}

/**
 * Whether what is being dragged is the last thing in what `area` scrolls. An element that is
 * dragged below a transformed ancestor is content like any other there, and held at the edge
 * it would be given more room to scroll into for as long as it is held.
 */
function endsWith(area: Element, held: Element | null, vertical: boolean, page: boolean): boolean {
	if (!held || !area.contains(held)) return false;

	const rect = held.getBoundingClientRect();
	const box = page ? undefined : area.getBoundingClientRect();

	return vertical
		? rect.bottom - (box ? box.top + area.clientTop : 0) + area.scrollTop >=
				area.scrollHeight - SLACK
		: rect.right - (box ? box.left + area.clientLeft : 0) + area.scrollLeft >=
				area.scrollWidth - SLACK;
}

/**
 * Scroll whatever is under the pointer when it is dragged towards an edge: the closest
 * scrollable ancestor of `over` that still has somewhere to go, and failing that the window.
 * `amount` is how far to scroll at most, in px. `held` is the element that is being dragged,
 * where that is part of what scrolls.
 *
 * Returns true when something was scrolled, in which case it should be called again on the
 * next frame, as the pointer does not have to move for the scrolling to carry on.
 */
export function autoScroll(
	x: number,
	y: number,
	over: Element | null,
	amount: number,
	heading: Heading,
	held: Element | null = null
): boolean {
	const root = document.scrollingElement;
	const page = windowOverflow();
	// without the scrollbars, which the pointer cannot be dragged under
	const width = root?.clientWidth ?? window.innerWidth;
	const height = root?.clientHeight ?? window.innerHeight;

	// from the inside out
	const around: Scroller[] = [];
	for (let el = over; el && el !== root; el = parentOf(el)) {
		const overflowY = el.scrollHeight - el.clientHeight;
		const overflowX = el.scrollWidth - el.clientWidth;
		if ((overflowY <= 0 && overflowX <= 0) || el === page.from) continue;

		const style = getComputedStyle(el);
		if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;

		around.push({
			el,
			x: overflowX > 0 && scrolls(style.overflowX) ? overflowX : 0,
			y: overflowY > 0 && scrolls(style.overflowY) ? overflowY : 0,
			box: el.getBoundingClientRect()
		});
	}

	// Only the part that can be seen counts. The edge of a list that carries on below the
	// window is, as far as dragging towards it goes, the edge of the window.
	let seen: Box = { left: 0, top: 0, right: width, bottom: height };
	for (let i = around.length - 1; i >= 0; i--) {
		const { box } = around[i];
		seen = {
			left: Math.max(seen.left, box.left),
			top: Math.max(seen.top, box.top),
			right: Math.min(seen.right, box.right),
			bottom: Math.min(seen.bottom, box.bottom)
		};
		around[i].box = seen;
	}

	for (const { el, box, x: rangeX, y: rangeY } of around) {
		// with nowhere to go on, there is still the way back
		const maxY = endsWith(el, held, true, false) ? 0 : rangeY;
		const maxX = endsWith(el, held, false, false) ? 0 : rangeX;
		const top = rangeY
			? speed(y, box.top, box.bottom, el.scrollTop, maxY, amount, heading.y, false)
			: 0;
		const left = rangeX
			? speed(x, box.left, box.right, el.scrollLeft, maxX, amount, heading.x, false)
			: 0;

		if (top || left) {
			scrollBy(el, left, top);
			return true;
		}
	}

	if (!root) return false;

	// the pointer can be dragged out of the window, which should keep it scrolling
	const maxY = endsWith(root, held, true, true) ? 0 : root.scrollHeight - height;
	const maxX = endsWith(root, held, false, true) ? 0 : root.scrollWidth - width;
	const top = hides(page.y)
		? 0
		: speed(y, 0, height, root.scrollTop, maxY, amount, heading.y, true);
	const left = hides(page.x)
		? 0
		: speed(x, 0, width, root.scrollLeft, maxX, amount, heading.x, true);

	if (top || left) {
		scrollBy(root, left, top);
		return true;
	}
	return false;
}
