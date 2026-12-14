import type { UIRect } from '../canvas/index.js';
/** Game-provided content; the system renderer supplies no locale, setting names or lore. */
export interface UIOption {
    id: string;
    label: string;
    detail?: string;
    /** On an action, shortcut text for a keyboard; on a list row, supplemental content. */
    hint?: string;
    padHint?: string;
    disabled?: boolean;
    active?: boolean;
    icon?: string;
    index?: string;
    completed?: boolean;
    image?: CanvasImageSource;
    warning?: boolean;
}
export type UIValue = string | number | boolean;
export interface UIAction {
    id: string;
    value?: UIValue;
    /** Grid coordinates in cells when a drag was released. The game accepts/rejects the placement. */
    drop?: {
        x: number;
        y: number;
    };
}
export interface UITheme {
    accent: string;
    text: string;
    muted: string;
    background: string;
    warning: string;
    font: string;
    display: string;
    mono: string;
    scale: number;
    reducedMotion: boolean;
    contrast: boolean;
    /** Horizontal space between display letters in em. */
    tracking: number;
}
export type UISetting = UIOption & ({
    type: 'toggle';
    value: boolean;
    labels?: readonly [string, string];
} | {
    type: 'range';
    value: number;
    min: number;
    max: number;
    step: number;
    unit?: string;
    format?: (value: number) => string;
} | {
    type: 'choice';
    value: string;
    options: readonly {
        id: string;
        label: string;
    }[];
} | {
    type: 'binding';
    value: string;
    listening?: boolean;
} | {
    type: 'action';
    value?: string;
});
export interface UIScreenBase {
    /** Use explicit input when the game already tracks it. Auto-detected by default. */
    input?: 'touch' | 'keyboard' | 'gamepad';
    title: string;
    eyebrow?: string;
    subtitle?: string;
    /** Unique action IDs across all visible items, tabs, back and footer. */
    items?: readonly UIOption[];
    tabs?: readonly UIOption[];
    footer?: readonly UIOption[];
    back?: UIOption;
    background?: CanvasImageSource;
    selected?: string;
    /** Separate view identity for two logical pages of the same kind. */
    page?: string;
    /** A string such as a locale-specific date, version, or counter. */
    status?: string;
    transparent?: boolean;
}
export interface UIMenu extends UIScreenBase {
    kind: 'menu' | 'title' | 'pause' | 'saves';
    body?: string;
    image?: CanvasImageSource;
    /** Optional game artwork mark, drawn outside the text. */
    emblem?: CanvasImageSource;
}
export interface UIDialog extends UIScreenBase {
    kind: 'dialog' | 'error' | 'loading';
    progress?: number;
}
export interface UISettings extends UIScreenBase {
    kind: 'settings';
    rows: readonly UISetting[];
    image?: CanvasImageSource;
}
export type UIMapBox = readonly [number, number, number, number];
export interface UIMapData {
    width: number;
    height: number;
    rooms?: readonly UIMapBox[];
    objects?: readonly UIMapBox[];
    paths?: readonly (readonly [number, number, number, number])[];
    markers?: readonly (UIOption & {
        x: number;
        y: number;
    })[];
    player?: {
        x: number;
        y: number;
        angle: number;
    };
    image?: CanvasImageSource;
}
export interface UIJournal extends UIScreenBase {
    kind: 'journal' | 'map' | 'tasks';
    body?: string;
    /** Scrollable text target, registered only when needed. Defaults to @wfe/body. */
    bodyId?: string;
    image?: CanvasImageSource;
    map?: UIMapData;
    heading?: string;
    caption?: string;
    actions?: readonly UIOption[];
}
export interface UIGridItem extends UIOption {
    x: number;
    y: number;
    w: number;
    h: number;
    rotated?: boolean;
}
export interface UIInventory extends UIScreenBase {
    kind: 'inventory';
    columns: number;
    rows: number;
    items: readonly UIGridItem[];
    actions?: readonly UIOption[];
    /** Preview may be game rendered behind the transparent surface. */
    preview?: CanvasImageSource;
    stats?: readonly {
        label: string;
        value: string;
    }[];
    target?: {
        x: number;
        y: number;
        w: number;
        h: number;
        valid: boolean;
    };
    /** Opt out when the host owns 3D item dragging. */
    externalDrag?: boolean;
}
export interface UIInspect extends UIScreenBase {
    kind: 'inspect';
    image?: CanvasImageSource;
    /** Optional region for an external orbit/zoom controller. */
    gesture?: UIOption;
    scale?: number;
    rotation?: number;
}
export interface UIControl extends UIOption, UIRect {
}
export interface UIHUD extends UIScreenBase {
    kind: 'hud';
    caption?: string;
    speaker?: string;
    captionScale?: number;
    captionBackground?: boolean;
    notice?: string;
    prompt?: UIOption;
    progress?: number;
    crosshair?: boolean;
    controls?: readonly UIControl[];
}
export type UIScreen = UIMenu | UIDialog | UISettings | UIJournal | UIInventory | UIInspect | UIHUD;
/** The same geometry is exposed to 3D renderers and used for the 2D drawing and hit pass. */
export interface UISystemLayout {
    grid?: UIRect;
    preview?: UIRect;
    specimen?: UIRect;
    map?: UIRect;
    list?: UIRect;
    body?: UIRect;
}
