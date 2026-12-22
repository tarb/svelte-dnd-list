import { createEventDispatcher } from 'svelte';
import type { DropEvent } from './types.js';

/**
 * Before there was `ondrop`, drops were listened for with `on:drop`, and there is no way for a
 * list to tell that somebody still does. So that those lists do not go quiet, the event is
 * still dispatched. This goes when Svelte lets go of `on:`.
 *
 * Has to be called while the component is set up.
 */
export function legacyDrop(): (event: DropEvent) => void {
	const dispatch = createEventDispatcher<{ drop: DropEvent }>();

	return (event) => {
		dispatch('drop', event);
	};
}
