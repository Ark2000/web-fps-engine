import type { UITheme } from './types.js';
/** A warm, low-key default. Themes are plain data, not shared mutable state. */
export declare function createUITheme(overrides?: Partial<UITheme>): UITheme;
