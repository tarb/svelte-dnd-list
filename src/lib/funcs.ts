/**
 * Move the item at `startIndex` so that it ends up at `endIndex`, without changing `list`.
 *
 * Handy in a drop handler, for a drop within one list:
 * `items = reorder(items, from.index, to.index)`
 */
export function reorder<T>(list: readonly T[], startIndex: number, endIndex: number): T[] {
	const result = list.slice();
	if (startIndex < 0 || startIndex >= result.length) return result;

	const [removed] = result.splice(startIndex, 1);
	result.splice(Math.max(0, endIndex), 0, removed);

	return result;
}
