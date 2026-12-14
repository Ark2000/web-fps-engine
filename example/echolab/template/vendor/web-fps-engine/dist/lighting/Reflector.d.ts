import { DataTexture, type SpotLight } from 'three/webgpu';
export interface ReflectorOptions {
    /** Soft lower bound on the cookie's throw in world units. Default 0.48. */
    minimumThrow?: number;
    /** Distance where profile intensity halves before Three's range cutoff. Default 4.6. */
    halfDistance?: number;
}
/** A deterministic lens with a slightly decentered hotspot, corona and broad spill.
 * Encode linear energy as sRGB to preserve precision in the low-energy skirt. */
export declare function createReflectorCookie(): DataTexture;
export declare function installReflector(spot: SpotLight, options: ReflectorOptions): DataTexture;
