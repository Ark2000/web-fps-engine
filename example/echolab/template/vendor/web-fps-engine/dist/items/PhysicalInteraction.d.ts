import type { Vec3Like } from '../world/SpatialWorld';
import type { InteractionSystem, InteractionTarget } from './InteractionSystem';
export type GripSource = 'mouse' | 'touch' | 'pad';
export type GripRelease = 'cancel' | 'hold' | 'tap' | 'drag';
export interface TrackDirection {
    axisX: number;
    axisY: number;
}
/**
 * Unit direction of increasing travel in screen pixels (right/down).
 * Use current camera matrices, a world point on the control, and a world
 * direction. For a rail seen end-on, choose a natural push/pull fallback.
 * A perspective derivative at the contact includes off-centre foreshortening.
 * Assumes square pixels and a camera frustum matched to the viewport.
 */
export declare function projectTrack(camera: {
    matrixWorldInverse: {
        elements: ArrayLike<number>;
    };
    isOrthographicCamera?: boolean;
}, contact: Vec3Like, axis: Vec3Like, fallback?: TrackDirection): TrackDirection;
/**
 * Scale a camera-local target along its view ray to fit an arm's reach
 * sphere. This keeps a first-person hand aligned to an off-axis contact.
 * Returns zero if the forward segment misses the sphere.
 */
export declare function gripReach(target: Vec3Like, shoulder: Vec3Like, radius: number): number;
export interface GripPose {
    x: number;
    z: number;
    yaw: number;
    pitch: number;
}
export interface GripMemoryOptions {
    /** Seconds during which a sliding handle can be grabbed again. */
    duration?: number;
    /** Maximum displacement of the player in metres. */
    distance?: number;
    /** Maximum turn from the releasing pose, in radians per axis. */
    angle?: number;
    /** Tolerance at the hit point in metres for a surface-mounted handle. */
    margin?: number;
}
/** Short recovery window for a moving grip. Never steals a fresh hover. */
export declare class GripMemory {
    readonly id: string;
    private readonly pose;
    private readonly until;
    private readonly distance;
    private readonly angle;
    private readonly margin;
    constructor(id: string, pose: GripPose, now: number, options?: GripMemoryOptions);
    resolve(interaction: InteractionSystem, pose: GripPose, eye: Vec3Like, now: number): InteractionTarget | null;
}
export interface LinearTravelOptions {
    /** End-to-end length of the moving part in metres. */
    metres: number;
    /** CSS pixels needed for a full stroke, before clamping. */
    pixels: number;
    /** Response rate while held or coasting, in reciprocal seconds. */
    follow?: number;
    /** Response rate for a one-tap command, in reciprocal seconds. */
    assist?: number;
    /** Speed in metres per second at which sound and vibration saturate. */
    loudSpeed?: number;
    /** Maximum normalized coast after releasing a flick. Zero turns it off. */
    coast?: number;
}
export interface TravelFeedback {
    kind: 'blocked' | 'stop' | 'slide';
    level: number;
}
/**
 * One normalized linear constraint with dynamic stops. Supply the collision
 * interval on every step. Read value to drive geometry and contact anchors;
 * velocity, level and sound describe actual motion, not desired motion.
 */
export declare class LinearTravel {
    readonly metres: number;
    readonly pixels: number;
    readonly follow: number;
    readonly assist: number;
    readonly loudSpeed: number;
    readonly coast: number;
    value: number;
    target: number;
    held: boolean;
    coasting: boolean;
    velocity: number;
    speed: number;
    level: number;
    sound: TravelFeedback | null;
    blocked: boolean;
    private distance;
    private blockCooldown;
    private peak;
    private cooldown;
    private lastLevel;
    constructor(options: LinearTravelOptions, position?: number);
    toggle(): void;
    grab(): void;
    move(pixels: number): void;
    /** Cancel freezes immediately. A manual drag can coast. Low-level callers
     * may omit both arguments for click assist or an exact displacement. */
    release(cancel?: boolean, manual?: boolean): void;
    step(dt: number, lo?: number, hi?: number): number;
}
export interface RailStrokeOptions {
    source?: GripSource;
    /** Pointer event timeStamp at contact, in milliseconds. */
    stamp?: number;
    /** Override pixels for a full stroke, e.g. a shorter touch gesture. */
    pixels?: number;
    /** CSS pixel distance to disambiguate a tap from a drag. */
    slop?: number;
    /** A still press longer than this many seconds never toggles the part. */
    tapSeconds?: number;
    /** Default on for mouse and touch, off for pad. */
    tapAssist?: boolean;
}
/**
 * One grip, one axis, from pointerdown to pointerup. Relative samples are
 * consumed before each step and once more on finish, even if the entire
 * gesture landed between frames. The opening direction is fixed at contact.
 */
export declare class RailStroke {
    readonly axis: LinearTravel;
    readonly direction: TrackDirection;
    readonly source: GripSource;
    private readonly stamp?;
    private readonly slop;
    private readonly tapSeconds;
    private readonly tapAssist;
    private readonly scale;
    private age;
    private x;
    private y;
    private sum;
    private result?;
    moved: boolean;
    constructor(axis: LinearTravel, direction: TrackDirection, options?: RailStrokeOptions);
    move(x: number, y: number): void;
    /** Add real player movement along the opening axis, in metres. */
    walk(metres: number): void;
    private queue;
    /** Pass false to buffer cursor motion during a lock or grip transfer. */
    advance(dt: number, transfer?: boolean): void;
    finish(cancel?: boolean, stamp?: number, suppressTap?: boolean): GripRelease;
}
export interface LeverStrokeOptions {
    /** CSS pixels from the rest stop to the latch. */
    travel: number;
    /** Direction toward the latch. Default upward. */
    direction?: TrackDirection;
    slop?: number;
    /** Fraction of travel required on release. */
    threshold?: number;
    /** Spring return rate, in reciprocal seconds. */
    spring?: number;
}
/** Lever motion in absolute screen coordinates. An incomplete or rejected
 * throw springs back. The host commits an accepted latch, once, on release. */
export declare class LeverStroke {
    private readonly x;
    private readonly y;
    private readonly direction;
    private readonly travel;
    private readonly slop;
    private readonly threshold;
    private readonly spring;
    private ended;
    moved: boolean;
    value: number;
    constructor(x: number, y: number, options: LeverStrokeOptions);
    move(x: number, y: number): number;
    release(cancel?: boolean): boolean;
    /** Advance only when the host has released or rejected the latch. */
    step(dt: number): number;
}
export type DetentedDialOptions = {
    initial: number;
    slop?: number;
} & ({
    /** Step mode. One detent per signed swipe on the given axis. */
    detentPixels: number;
    direction?: TrackDirection;
    /** Fraction past midpoint needed to change detents, default 0.09. */
    hysteresis?: number;
} | {
    /** Rim mode. Absolute CSS coordinates, clockwise positive. */
    cx: number;
    cy: number;
    radius: number;
    /** Signed change in units per radian of twist. */
    unitsPerRadian: number;
    /** Signed change in units per CSS pixel near the spindle. */
    finePerPixel?: number;
    min: number;
    max: number;
});
/**
 * Detented wheel or continuous rotary control. A step wheel resists jitter
 * about a boundary. A continuous dial unwraps angular increments and ignores
 * chords crossing the spindle. Start near its centre for fine adjustment.
 */
export declare class DetentedDial {
    private readonly x;
    private readonly y;
    private readonly options;
    readonly initial: number;
    readonly rim: boolean;
    private readonly direction;
    private readonly slop;
    private u;
    private v;
    private detent;
    moved: boolean;
    value: number;
    constructor(x: number, y: number, options: DetentedDialOptions);
    move(x: number, y: number): number;
}
