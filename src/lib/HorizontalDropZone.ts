import BaseDropZone from './BaseDropZone.js';
import { Direction } from './types.js';

/** A row of items laid out from left to right */
export default class HorizontalDropZone extends BaseDropZone {
	readonly direction: Direction = Direction.Horizontal;
	readonly containerClass: string = 'horizontal';
}
