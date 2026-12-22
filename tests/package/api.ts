/*
 * The types of the built package, the way an app sees them. This file is only ever checked,
 * by `npm run package`, and never run.
 */
import type { Component } from 'svelte';
import DragDropList, {
	DragDropList as Named,
	Direction,
	EventType,
	HorizontalCenterDropZone,
	HorizontalDropZone,
	VerticalDropZone,
	reorder,
	type Destination,
	type DragDropListProps,
	type Dragging,
	type DropEvent,
	type DropZone,
	type DropZoneConstructable,
	type DropZoneConstuctable,
	type ItemContext,
	type Point,
	type Size
} from 'svelte-dnd-list';

export const zones: DropZoneConstructable[] = [
	VerticalDropZone,
	HorizontalDropZone,
	HorizontalCenterDropZone
];
export const misspelled: DropZoneConstuctable = VerticalDropZone;
export const zone: DropZone = new VerticalDropZone('a', 3, 1, 50);
export const direction: Direction = Direction.Vertical;
export const kinds: EventType[] = [
	EventType.Programmatic,
	EventType.Programatic,
	EventType.UserDrag,
	EventType.UserCopy
];
export const numbers: number[] = reorder([1, 2, 3], 0, 2);

export function handler({ type, from, to }: DropEvent): Destination | undefined {
	const kind: EventType = type;
	void kind;
	return to === from ? undefined : to;
}

export function look(context: ItemContext): [number, boolean, Dragging | undefined] {
	return [context.index, context.dragging, context.drag];
}

export const origin: Point = { x: 0, y: 0 };
export const size: Size = { width: 0, height: 0 };

// the component is a plain Svelte 5 component, under both of its names
export const component: Component<DragDropListProps> = DragDropList;
export const same: typeof DragDropList = Named;

// a list that is bound has its drop zone and two functions, and nothing else
export function use(list: DragDropList): Promise<boolean>[] {
	// @ts-expect-error props can not be read from a list
	void list.itemCount;
	// @ts-expect-error and neither is there anything by another name
	void list.moveTo;

	return [list.move(0, 1, list.dropzone), list.move(0, 1, list.dropzone, 200), list.remove(0)];
}

export const props: DragDropListProps = {
	id: 'list',
	type: VerticalDropZone,
	itemCount: 0,
	// @ts-expect-error a prop that does not exist
	itemsCount: 0
};
