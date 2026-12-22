import { describe, expect, it } from 'vitest';
import {
	destHover,
	destShift,
	destSlot,
	missingShift,
	planDest,
	sourceHover,
	sourceShift,
	sourceSlot,
	type Layout
} from './layout';

interface Box {
	gap: number;
	boxSize: number;
	centered: boolean;
}

/**
 * Where a flex container puts children of the given sizes: one after the other with `gap`
 * in between, centred as a whole for as long as they fit when `centered`.
 */
function flex(sizes: number[], { gap, boxSize, centered }: Box): number[] {
	const total = sizes.reduce((sum, size) => sum + size, 0) + gap * Math.max(0, sizes.length - 1);
	let position = centered ? Math.max(0, (boxSize - total) / 2) : 0;

	return sizes.map((size) => {
		const start = position;
		position += size + gap;
		return start;
	});
}

/** What a list would measure for a container with children of the given sizes */
function snapshot(sizes: number[], box: Box): Layout {
	const starts = flex(sizes, box);
	const last = sizes.length - 1;

	return {
		starts,
		sizes,
		gap: box.gap,
		end: sizes.length ? starts[last] + sizes[last] + box.gap : box.centered ? box.boxSize / 2 : 0,
		boxSize: box.boxSize,
		centered: box.centered
	};
}

/** A small deterministic random number generator, so that failures can be reproduced */
function random(seed: number): () => number {
	return () => {
		seed = (seed * 1664525 + 1013904223) % 4294967296;
		return seed / 4294967296;
	};
}

function cases(count: number, minItems: number): { sizes: number[]; box: Box }[] {
	const next = random(count * 7919 + minItems);
	const result = [];

	for (let i = 0; i < count; ++i) {
		const length = minItems + Math.floor(next() * 7);
		const sizes = Array.from({ length }, () => 10 + Math.floor(next() * 290));
		const gap = next() < 0.5 ? 0 : 12;
		const total = sizes.reduce((sum, size) => sum + size, 0) + gap * Math.max(0, length - 1);
		// containers that are smaller than, about the size of, and larger than their content
		const boxSize = Math.max(50, Math.round(total * (0.4 + next() * 1.6)));

		result.push({ sizes, box: { gap, boxSize, centered: next() < 0.5 } });
	}

	return result;
}

function move<T>(list: T[], from: number, to: number): T[] {
	const result = list.slice();
	result.splice(to, 0, ...result.splice(from, 1));
	return result;
}

describe('dragging within a list', () => {
	it('starts out at the index the item came from', () => {
		for (const { sizes, box } of cases(300, 1)) {
			const layout = snapshot(sizes, box);
			sizes.forEach((_, source) => {
				expect(sourceHover(layout, source, layout.starts[source])).toBe(source);
			});
		}
	});

	it('only ever moves on in the direction of the drag, without skipping an index', () => {
		for (const { sizes, box } of cases(100, 1)) {
			const layout = snapshot(sizes, box);
			const far = layout.end + 400;

			sizes.forEach((_, source) => {
				let previous = sourceHover(layout, source, -far);
				expect(previous).toBe(0);

				for (let lead = -400; lead <= far; lead += 1) {
					const hover = sourceHover(layout, source, lead);
					expect(hover - previous === 0 || hover - previous === 1).toBe(true);
					previous = hover;
				}
				expect(previous).toBe(sizes.length - 1);
			});
		}
	});

	it('swaps same sized items once they overlap by more than half', () => {
		for (const gap of [0, 12]) {
			const size = 50;
			const layout = snapshot([size, size, size, size, size], {
				gap,
				boxSize: 1000,
				centered: false
			});

			for (let source = 0; source < 5; ++source) {
				for (let lead = -100; lead <= 400; lead += 3) {
					const slots = lead / (size + gap);
					// exactly half way is a tie, which either neighbour may win
					if (Math.abs(slots % 1) === 0.5) continue;

					const expected = Math.min(4, Math.max(0, Math.round(slots)));
					expect(sourceHover(layout, source, lead)).toBe(expected);
				}
			}
		}
	});

	it('shows the other items exactly where they end up when the item is dropped', () => {
		for (const { sizes, box } of cases(300, 1)) {
			const layout = snapshot(sizes, box);

			sizes.forEach((size, source) => {
				// the dragged item no longer takes up room, a filler of its size at the end does
				const others = sizes.filter((_, i) => i !== source);
				const flow = flex([...others, size], box);

				for (let hover = 0; hover < sizes.length; ++hover) {
					const dropped = flex(move(sizes, source, hover), box);
					const order = move(
						sizes.map((_, i) => i),
						source,
						hover
					);

					sizes.forEach((_, index) => {
						if (index === source) return;

						const shown =
							flow[index < source ? index : index - 1] + sourceShift(layout, source, hover, index);
						expect(shown).toBeCloseTo(dropped[order.indexOf(index)], 6);
					});
					expect(sourceSlot(layout, source, hover)).toBeCloseTo(dropped[hover], 6);
				}
			});
		}
	});

	it('picks the index whose gap is closest to the dragged item', () => {
		for (const { sizes, box } of cases(60, 2)) {
			const layout = snapshot(sizes, box);

			sizes.forEach((_, source) => {
				for (let lead = -50; lead <= layout.end + 50; lead += 7) {
					const hover = sourceHover(layout, source, lead);
					const distance = Math.abs(sourceSlot(layout, source, hover) - lead);

					for (let other = 0; other < sizes.length; ++other) {
						const alternative = Math.abs(sourceSlot(layout, source, other) - lead);
						expect(distance).toBeLessThanOrEqual(alternative + 1e-6);
					}
				}
			});
		}
	});

	it('closes the gap in a list that keeps its filler when the item is dragged out of it', () => {
		for (const { sizes, box } of cases(300, 1)) {
			const layout = snapshot(sizes, box);

			sizes.forEach((size, source) => {
				const others = sizes.filter((_, i) => i !== source);
				const flow = flex([...others, size], box);
				const without = flex(others, box);

				others.forEach((_, position) => {
					expect(flow[position] + missingShift(layout, source)).toBeCloseTo(without[position], 6);
				});
			});
		}
	});
});

describe('dragging into another list', () => {
	it('shows the items exactly where they end up when the item is dropped', () => {
		for (const { sizes, box } of cases(300, 0)) {
			const layout = snapshot(sizes, box);

			for (const size of [20, 75, 310]) {
				const plan = planDest(layout, size);
				// a filler at the end of the list takes up room like any other child would
				const flow = flex(plan.filler ? [...sizes, size] : sizes, box);

				for (let hover = 0; hover <= sizes.length; ++hover) {
					const inserted = sizes.slice();
					inserted.splice(hover, 0, size);
					const dropped = flex(inserted, box);

					sizes.forEach((_, index) => {
						const shown = flow[index] + destShift(plan, hover, index);
						expect(shown).toBeCloseTo(dropped[index < hover ? index : index + 1], 6);
					});
					expect(destSlot(layout, plan, hover)).toBeCloseTo(dropped[hover], 6);
				}
			}
		}
	});

	it('only needs a filler when the list has to scroll to show the item', () => {
		const box = { gap: 0, boxSize: 500, centered: true };

		expect(planDest(snapshot([100, 100], box), 100).filler).toBe(false);
		expect(planDest(snapshot([100, 100, 100, 100], box), 100).filler).toBe(false);
		expect(planDest(snapshot([100, 100, 100, 100], box), 101).filler).toBe(true);
		expect(planDest(snapshot([100, 100, 100, 100, 100, 100], box), 100).filler).toBe(true);
		expect(planDest(snapshot([100, 100], { ...box, centered: false }), 100).filler).toBe(true);
	});

	it('inserts the item where its gap is closest to it', () => {
		for (const { sizes, box } of cases(100, 0)) {
			const layout = snapshot(sizes, box);
			const plan = planDest(layout, 60);
			let previous = 0;

			for (let lead = -200; lead <= layout.end + 200; lead += 5) {
				const hover = destHover(layout, plan, lead);
				expect(hover).toBeGreaterThanOrEqual(previous);
				previous = hover;

				const distance = Math.abs(destSlot(layout, plan, hover) - lead);
				for (let other = 0; other <= sizes.length; ++other) {
					const alternative = Math.abs(destSlot(layout, plan, other) - lead);
					expect(distance).toBeLessThanOrEqual(alternative + 1e-6);
				}
			}
			expect(previous).toBe(sizes.length);
		}
	});

	it('puts the first item of an empty centred list in the middle', () => {
		const layout = snapshot([], { gap: 0, boxSize: 400, centered: true });
		const plan = planDest(layout, 100);

		expect(destHover(layout, plan, 150)).toBe(0);
		expect(destSlot(layout, plan, 0)).toBe(150);
	});
});
