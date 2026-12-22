import { describe, expect, it } from 'vitest';
import { reorder } from './funcs';

describe('reorder', () => {
	it('moves an item towards the end', () => {
		expect(reorder([1, 2, 3, 4, 5], 0, 2)).toEqual([2, 3, 1, 4, 5]);
		expect(reorder([1, 2, 3, 4, 5], 1, 4)).toEqual([1, 3, 4, 5, 2]);
	});

	it('moves an item towards the start', () => {
		expect(reorder([1, 2, 3, 4, 5], 4, 1)).toEqual([1, 5, 2, 3, 4]);
		expect(reorder([1, 2, 3, 4, 5], 2, 0)).toEqual([3, 1, 2, 4, 5]);
	});

	it('leaves the list it was given alone', () => {
		const list = [1, 2, 3];

		expect(reorder(list, 0, 2)).not.toBe(list);
		expect(reorder(list, 1, 1)).toEqual([1, 2, 3]);
		expect(list).toEqual([1, 2, 3]);
	});

	it('copes with indexes that are out of range', () => {
		expect(reorder([1, 2, 3], 0, 99)).toEqual([2, 3, 1]);
		expect(reorder([1, 2, 3], 2, -5)).toEqual([3, 1, 2]);
		expect(reorder([1, 2, 3], 7, 0)).toEqual([1, 2, 3]);
		expect(reorder([1, 2, 3], -1, 0)).toEqual([1, 2, 3]);
	});
});
