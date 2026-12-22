import { on } from 'svelte/events';
import { invalidate } from './engine.js';
import type { DropZone } from './types.js';

/**
 * Makes the action that keeps the `items` of a list in step with the page: which element is
 * the item at which index. It also lets the engine know when that changes, as a drag that is
 * under way was measured for the items the way they were.
 *
 * The action is also what hears a pointer go down on an item, and passes that on to `press`.
 */
export function tracker(zone: DropZone, press: (event: PointerEvent, index: number) => void) {
	const { items } = zone;
	// the index of every item element there is, those on their way out included
	const tracked = new Map<HTMLElement, number>();

	return (node: HTMLElement, index: number) => {
		// Listened for on the item itself, and not where Svelte gathers the events of a whole
		// app: something around the list that keeps presses to itself would keep them from
		// there. Added the way Svelte would have it, something inside of the item that keeps a
		// press to itself still does, whichever way it listens.
		const off = on(node, 'pointerdown', (event) => press(event, index));

		function claim(at: number) {
			tracked.set(node, (index = at));
			items[at] = node;
			invalidate(zone);
		}

		function release() {
			// the item that takes over the index may have got there first
			if (items[index] !== node) return;

			items[index] = undefined;
			// An item that is on its way out, with a transition, can be brought back in. It then
			// simply carries on at its old index, which another item may have held in between.
			for (const [other, at] of tracked) {
				if (at === index && other !== node && other.isConnected) {
					items[index] = other;
					break;
				}
			}
		}

		claim(index);

		return {
			update(next: number) {
				release();
				claim(next);
			},
			destroy() {
				off();
				tracked.delete(node);
				release();
				invalidate(zone);
			}
		};
	};
}
