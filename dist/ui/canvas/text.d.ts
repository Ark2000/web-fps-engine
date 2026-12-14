/** Text is measured with the active canvas font. Never assign a DOM element or use a CSS ruler. */
type MeasureContext = Pick<CanvasRenderingContext2D, 'measureText'>;
/** Truncate one line at a grapheme boundary, including the suffix in the width budget. */
export declare function fitText(ctx: MeasureContext, text: string, maxWidth: number, suffix?: string): string;
/** Optional explicit invalidation after replacing a font with another of identical advance width. */
export declare function clearTextCache(ctx: MeasureContext): void;
/**
 * Word-aware wrapping with explicit line breaks, CJK punctuation, and an optional line budget.
 * A glyph wider than the available column remains a single grapheme on its own line.
 */
export declare function wrapText(ctx: MeasureContext, text: string, maxWidth: number, maxLines?: number): string[];
export interface UITextOptions {
    /** Canvas font shorthand. Defaults to the current font. */
    font?: string;
    maxWidth?: number;
    maxLines?: number;
    lineHeight?: number;
    align?: CanvasTextAlign;
    color?: CanvasRenderingContext2D['fillStyle'];
}
export interface UITextBlock {
    lines: string[];
    width: number;
    height: number;
    lineHeight: number;
}
/** Return precisely the rows and line boxes that drawText will paint, without changing the context. */
export declare function measureTextBlock(ctx: CanvasRenderingContext2D, text: string, o?: UITextOptions): UITextBlock;
/** x is the text alignment anchor. top is the top of the first line box. */
export declare function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, top: number, o?: UITextOptions): UITextBlock;
export {};
