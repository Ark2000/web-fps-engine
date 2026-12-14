import type { NavGraph, NavNode } from './NavGraph';
export type StalkerState = 'idle' | 'patrol' | 'investigate' | 'search' | 'chase' | 'retreat';
export interface StalkerTune {
    patrolSpeed?: number;
    searchSpeed?: number;
    chaseSpeed?: number;
    loseSightSec?: number;
    searchSec?: number;
}
/**
 * Lightweight, DOM-free stalker AI skeleton & pacing director.
 * Games supply their own visual body, audio cues, and custom states on top.
 */
export declare class StalkerAI {
    readonly graph: NavGraph;
    readonly tune: Required<StalkerTune>;
    state: StalkerState;
    readonly pos: {
        x: number;
        y: number;
        z: number;
    };
    yaw: number;
    readonly memory: {
        x: number;
        y: number;
        z: number;
        valid: boolean;
    };
    stateTime: number;
    private readonly path;
    private pathIndex;
    constructor(graph: NavGraph, tune?: StalkerTune);
    transition(next: StalkerState): void;
    setTarget(x: number, y: number, z: number, allow?: (n: NavNode) => boolean): void;
    stepAlongPath(dt: number, speed: number): boolean;
}
export declare class Director {
    tension: number;
    heat: number;
    truce: number;
    update(dt: number, pressure: number, coolRate?: number): void;
    addHeat(amount: number): void;
    startTruce(seconds: number): void;
}
