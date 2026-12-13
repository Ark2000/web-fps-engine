import type { Vec3Like } from '../../world/SpatialWorld';
export interface NavNode {
    id: number;
    x: number;
    y: number;
    z: number;
    neighbors: number[];
    costs: number[];
}
/**
 * Zero-allocation A* navigation graph using preallocated binary heap and generation stamps.
 * Replaces per-query Map/Set allocations in AI pathfinding.
 */
export declare class NavGraph {
    readonly nodes: NavNode[];
    private gScore;
    private fScore;
    private cameFrom;
    private closedStamp;
    private openStamp;
    private heap;
    private heapPos;
    private stamp;
    addNode(x: number, y: number, z: number): number;
    connect(a: number, b: number, bidirectional?: boolean): void;
    private ensureScratch;
    nearest(p: Vec3Like, allow?: (node: NavNode) => boolean): number;
    route(from: Vec3Like, to: Vec3Like, allow?: (node: NavNode) => boolean, out?: NavNode[]): NavNode[];
}
