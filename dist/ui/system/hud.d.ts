import { type UIRect } from '../canvas/index.js';
import type { UIHUD } from './types.js';
import { Paint } from './paint.js';
/** Subtitles use a reserved readable width, independent of the physical rendering resolution. */
export declare function captions(p: Paint, text: string, box: UIRect, scale?: number, background?: boolean, speaker?: string): void;
export declare function hud(p: Paint, q: UIHUD): void;
