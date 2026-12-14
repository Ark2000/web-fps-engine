import { type UIEvent, type UIRect } from '../canvas/index.js';
import { type Paint } from './paint.js';
/** Independent scroll position for overflowing prose beside a selectable list. */
export declare class Reader {
    private id;
    private fingerprint;
    private line;
    private max;
    private visible;
    private size;
    private drag?;
    private active;
    begin(): void;
    reset(): void;
    draw(p: Paint, body: string | undefined, region: UIRect, size: number, id: string, label: string): void;
    key(e: KeyboardEvent, focused: string): boolean;
    handle(e: UIEvent): boolean;
}
