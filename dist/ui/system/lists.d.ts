import { Paint } from './paint.js';
import type { Navigation } from './navigation.js';
import type { UIOption, UIMenu, UIDialog } from './types.js';
import type { UIRect } from '../canvas/index.js';
export declare function listRows(p: Paint, n: Navigation, items: readonly UIOption[], r: UIRect, h: number, paint: (o: UIOption, b: UIRect, i: number) => void): void;
export declare function optionRow(p: Paint, o: UIOption, b: UIRect, i: number, mode: 'menu' | 'save' | 'journal'): void;
export declare function menu(p: Paint, n: Navigation, q: UIMenu): void;
export declare function dialog(p: Paint, q: UIDialog): void;
