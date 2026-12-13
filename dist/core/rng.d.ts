export declare const PI: number;
export declare const TAU: number;
export declare const HALF_PI: number;
export declare function clamp(v: number, lo?: number, hi?: number): number;
export declare function mix(a: number, b: number, t: number): number;
export declare function damp(a: number, b: number, lambda: number, dt: number): number;
export declare function ease(t: number): number;
export declare function wrapAngle(a: number): number;
export interface Rng {
    (): number;
    range(lo: number, hi: number): number;
    int(lo: number, hi: number): number;
    pick<T>(arr: readonly T[]): T;
}
export declare function createRng(seed?: number): Rng;
export declare function createLcg(seed?: number): (lo?: number, hi?: number) => number;
