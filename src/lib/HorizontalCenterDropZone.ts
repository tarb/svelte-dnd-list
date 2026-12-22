import BaseDropZone from './BaseDropZone.js';
import { Direction } from './types.js';

/** A row of items that is centred in the list for as long as the items fit */
export default class HorizontalCenterDropZone extends BaseDropZone {
	readonly direction: Direction = Direction.Horizontal;
	readonly containerClass: string = 'horizontal center';
	protected override readonly centered: boolean = true;
}
