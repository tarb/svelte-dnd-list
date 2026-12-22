import BaseDropZone from './BaseDropZone.js';
import { Direction } from './types.js';

/** A list of items stacked from top to bottom */
export default class VerticalDropZone extends BaseDropZone {
	readonly direction: Direction = Direction.Vertical;
	readonly containerClass: string = 'vertical';
}
