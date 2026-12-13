/**
 * Reusable TSL post-processing & shading building blocks that compile natively
 * to WGSL on WebGPU and transparently fall back to GLSL3 on WebGL2.
 */
/** Narkowicz ACES filmic tone mapping curve (linear HDR -> [0, 1] linear). */
export declare const acesFilm: import("three/tsl").FnNode<[any], import("three/webgpu").Node<"vec3">>;
/** Accurate sRGB OETF (linear [0, 1] -> display sRGB [0, 1]). */
export declare const linearToSrgb: import("three/tsl").FnNode<[any], import("three/webgpu").Node<"vec3">>;
/** Screen-space hash in [0, 1) for film grain and dithering. */
export declare const hash12: import("three/tsl").FnNode<[any], import("three/webgpu").Node<"float">>;
/**
 * Triangular PDF 8-bit anti-banding dither (adds ±1/255 LSB).
 * Eliminates dark fog / hallway gradient banding in horror & atmospheric scenes.
 */
export declare const triangularDither: import("three/tsl").FnNode<[any, any], import("three/webgpu").Node<"float">>;
/** Subtle animated cinematic film grain (returns signed offset around 0). */
export declare const filmGrain: import("three/tsl").FnNode<[any, any, any], import("three/webgpu").Node<"vec3">>;
/** Smooth radial vignette multiplier in [1 - strength, 1]. */
export declare const vignette: import("three/tsl").FnNode<[any, any, any], import("three/webgpu").Node<"float">>;
/**
 * WFE signature optical split-tone & micro-contrast curve:
 * cool shadow floor, warm tungsten highlights, gentle S-curve micro-contrast
 * that preserves near-black detail in dark corridors and interiors.
 */
export declare const wfeOpticalGrade: import("three/tsl").FnNode<[any, any, any], import("three/webgpu").Node<"float">>;
/**
 * Default WFE signature WebGPU post-processing grade node.
 * Takes HDR linear color, optional AO & Bloom (with subtle warm optical halation),
 * applies ACES filmic + WFE optical split-tone + vignette + fine analog grain + sRGB + triangular dither.
 */
export declare function buildDefaultGradeNode(ctx: {
    color: any;
    bloom: any;
    ao: any;
    uv: any;
    time: any;
    bloomStrength: any;
    aoStrength: any;
    exposure: any;
    vignetteStrength: any;
    grainStrength: any;
    warmth: any;
    contrast: any;
}): any;
