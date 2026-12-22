import { describe, expect, it } from 'vitest';
import { FRAME, scrollAmount } from './scroll.js';

describe('scrollAmount', () => {
	it('scrolls a first frame by the speed', () => {
		expect(scrollAmount(15, 0, 5000)).toBe(15);
	});

	it('scrolls by the time since the frame before, so that any screen scrolls as fast', () => {
		expect(scrollAmount(15, 5000, 5000 + FRAME)).toBeCloseTo(15);
		expect(scrollAmount(15, 5000, 5000 + FRAME / 2)).toBeCloseTo(7.5);
		expect(scrollAmount(15, 5000, 5000 + FRAME * 2)).toBeCloseTo(30);
	});

	it('does not make up for a frame that was a long time coming', () => {
		expect(scrollAmount(15, 5000, 6000)).toBeCloseTo(60);
	});

	it('does not scroll at a speed of 0', () => {
		expect(scrollAmount(0, 5000, 5016)).toBe(0);
	});
});
