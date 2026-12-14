import { type CanvasSurface, type UIEvent, type UIRect } from '../canvas/index.js';
import type { UIAction, UIGridItem, UIOption, UISetting, UISystemLayout, UIScreen } from './types.js';
import { Reader } from './reader.js';
type Control = {
    option: UIOption;
    rect: UIRect;
    row?: UISetting;
    track?: UIRect;
    cell?: UIGridItem;
};
type Finger = {
    x: number;
    y: number;
    list: boolean;
    offset: number;
    kind: 'pending' | 'scroll' | 'range' | 'drag';
    control: Control;
    lastValue?: number;
};
type Scroll = {
    items: readonly UIOption[];
    rect: UIRect;
    row: number;
    limit: number;
};
export declare function rangeValue(row: Extract<UISetting, {
    type: 'range';
}>, value: number): number;
/** Per-screen, per-contact input ownership. No callbacks are bound to the document. */
export declare class Navigation {
    readonly s: CanvasSurface;
    readonly send: (a: UIAction) => void;
    readonly layout: UISystemLayout;
    readonly reader: Reader;
    readonly controls: Map<string, Control>;
    readonly fingers: Map<number, Finger>;
    scroll: number;
    list?: Scroll;
    lastSelected: string;
    selected: string;
    page: string;
    cursor: string;
    lastHover: string;
    private assignedBack;
    dragging?: {
        item: UIGridItem;
        dx: number;
        dy: number;
    };
    screen?: UIScreen;
    constructor(s: CanvasSurface, send: (a: UIAction) => void, layout: UISystemLayout);
    reset(): void;
    begin(screen: UIScreen): string;
    register: (o: UIOption, r: UIRect, adjust?: boolean, focus?: boolean) => void;
    setList(items: readonly UIOption[], r: UIRect, h: number): number;
    reveal(id: string, pad?: number): void;
    key(e: KeyboardEvent): boolean;
    handle(e: UIEvent): boolean;
    private setRange;
    private adjust;
}
export {};
