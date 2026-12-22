import type { ComponentConstructorOptions, SvelteComponent } from 'svelte';
import List from './DragDropList.svelte';
import type { DragDropListProps, DropEvent } from './types.js';

export { default as HorizontalCenterDropZone } from './HorizontalCenterDropZone.js';
export { default as HorizontalDropZone } from './HorizontalDropZone.js';
export { default as VerticalDropZone } from './VerticalDropZone.js';
export { reorder } from './funcs.js';
export * from './types.js';

/** What the events of a component are to TypeScript, for lists that still use `on:drop` */
interface LegacyEvents {
	/** @deprecated Use `ondrop`, which gets the event itself instead of a `CustomEvent`. */
	drop: CustomEvent<DropEvent>;
}

/** A list that is bound with `bind:this` */
export type DragDropList = ReturnType<typeof List>;

// A Svelte 5 component has no events in its types. The types of one that can be constructed do,
// and that is where the type check of Svelte looks for them.
export const DragDropList = List as typeof List &
	(new (
		options: ComponentConstructorOptions<DragDropListProps>
	) => SvelteComponent<DragDropListProps, LegacyEvents> &
		Pick<DragDropList, 'dropzone' | 'move' | 'remove'>);

export default DragDropList;
