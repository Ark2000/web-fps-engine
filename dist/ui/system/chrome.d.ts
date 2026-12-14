import { Paint } from './paint.js';
import type { UIRect } from '../canvas/index.js';
import type { UIOption } from './types.js';
export declare function backdrop(p: Paint): void;
export declare function horizontal(p: Paint, list: readonly UIOption[], r: UIRect, mode?: 'tab' | 'action' | 'foot', align?: 'left' | 'center' | 'right'): void;
export declare function header(p: Paint): void;
export declare function footer(p: Paint): void;
