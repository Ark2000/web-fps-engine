import type { UIInventory, UIInspect } from './types.js';
import type { Navigation } from './navigation.js';
import { Paint } from './paint.js';
/** A single calculated grid drives hits, external models and placement feedback. */
export declare function inventory(p: Paint, n: Navigation, q: UIInventory): void;
export declare function inspect(p: Paint, q: UIInspect): void;
