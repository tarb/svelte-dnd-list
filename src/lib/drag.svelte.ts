import type { Dragging } from './types.js';

let current = $state.raw<Dragging | undefined>(undefined);
let key = $state.raw<unknown>(undefined);

/** The move that is in progress anywhere on the page, for the lists to react to */
export const drag = {
	/**
	 * The move as the lists see it. An item that is no longer in its list is no longer on the
	 * move, also for the moment in which the engine has yet to hear that it is gone.
	 */
	get current(): Dragging | undefined {
		return current && current.sourceIndex >= 0 ? current : undefined;
	},
	set current(value: Dragging | undefined) {
		current = value;
	},

	/** The move as the engine has it, whatever has become of its item since */
	get published(): Dragging | undefined {
		return current;
	},

	/**
	 * What the item that is on the move is known by in its list: its key, or its index where
	 * the list has no keys. Unlike its index, that stays the same when the list changes, which
	 * is how the list finds the item again.
	 */
	get key(): unknown {
		return key;
	},
	set key(value: unknown) {
		key = value;
	}
};
