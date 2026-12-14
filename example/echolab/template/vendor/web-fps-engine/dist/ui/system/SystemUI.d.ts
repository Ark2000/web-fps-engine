import type { CanvasSurface, UIEvent } from '../canvas/index.js';
import type { UIAction, UIScreen, UISystemLayout, UITheme } from './types.js';
/**
 * Data in, semantic actions out. Call within surface.begin()/end(). The host
 * owns file dialogs, persistence, text localisation, rendering and time.
 */
export declare class SystemUI {
    readonly surface: CanvasSurface;
    readonly layout: UISystemLayout;
    private pendingInput?;
    private theme;
    private input;
    private readonly nav;
    constructor(surface: CanvasSurface, onAction: (action: UIAction) => void, theme?: Partial<UITheme>);
    setTheme(theme: Partial<UITheme>): void;
    reset(): void;
    handle(event: UIEvent): boolean;
    key(e: KeyboardEvent): boolean;
    draw(screen: UIScreen, timeSeconds?: number): void;
}
