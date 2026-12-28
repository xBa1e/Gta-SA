import * as THREE from 'three';

export const WORLD_MIN_X = -350;
export const WORLD_MAX_X = 470;
export const WORLD_MIN_Z = -355;
export const WORLD_MAX_Z = 345;
export const WATER_LEVEL = -0.58;

export type LeonidaBiome =
  | 'downtown'
  | 'ocean_drive'
  | 'vice_beach'
  | 'leonida_keys'
  | 'mount_kalaga'
  | 'grassrivers'
  | 'port_gellhorn'
  | 'bay_water';

export interface MountainRoadPoint {
  x: number;
  z: number;
  y: number;
}

/**
 * Winding panoramic highway climbing from Vice City's northern avenues (-36 & +36)
 * smoothly up to Mount Kalaga Overlook (y = 18.5m) past the giant VICE CITY hillside sign!
 */
const MOUNTAIN_ROAD_CONTROL: Array<[number, number, number]> = [
  [-36, -186, 0.0],
  [-38, -214, 1.8],
  [-68, -238, 6.2],
  [-112, -254, 12.2],
  [-118, -280, 17.6],
  [-80, -296, 19.2], // Mount Kalaga Panoramic Overlook Plateau
  [-28, -292, 18.0],
  [22, -278, 13.8], // Passing below the illuminated VICE CITY hillside sign
  [60, -254, 8.6],
  [54, -222, 3.2],
  [36, -186, 0.0],
];

function buildMountainRoadSamples(): MountainRoadPoint[] {
  const pts = MOUNTAIN_ROAD_CONTROL.map(([x, z, y]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  const samples = curve.getPoints(96);
  return samples.map((p) => ({ x: p.x, z: p.z, y: Math.max(0, p.y) }));
}

export const MOUNTAIN_ROAD_SAMPLES: MountainRoadPoint[] = buildMountainRoadSamples();

export const CAUSEWAY_Z = 36;
export const CAUSEWAY_START_X = 192;
export const CAUSEWAY_DECK_START_X = 240;
export const CAUSEWAY_DECK_END_X = 324;
export const CAUSEWAY_END_X = 364;
export const CAUSEWAY_DECK_Y = 7.4;

export const BOARDWALK_Z = 108;
export const BOARDWALK_START_X = -188;
export const BOARDWALK_END_X = -292;
export const BOARDWALK_Y = 0.52;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return (a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz;
}

function fbm(x: number, z: number): number {
  let v = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    v += amp * valueNoise2D(x * freq, z * freq);
    freq *= 2.04;
    amp *= 0.48;
  }
  return v;
}

/**
 * Closest distance and interpolated elevation along Mount Kalaga scenic mountain road.
 */
export function queryMountainRoad(x: number, z: number): { dist: number; roadY: number; index: number } {
  if (z > -182 || z < -320 || x < -148 || x > 92) {
    return { dist: 999, roadY: 0, index: 0 };
  }
  let bestD2 = 1e9;
  let bestY = 0;
  let bestIdx = 0;
  for (let i = 0; i < MOUNTAIN_ROAD_SAMPLES.length - 1; i++) {
    const a = MOUNTAIN_ROAD_SAMPLES[i];
    const b = MOUNTAIN_ROAD_SAMPLES[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    let t = len2 > 1e-6 ? ((x - a.x) * dx + (z - a.z) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 < bestD2) {
      bestD2 = d2;
      bestY = a.y + (b.y - a.y) * t;
      bestIdx = i;
    }
  }
  return { dist: Math.sqrt(bestD2), roadY: bestY, index: bestIdx };
}

/**
 * Computes exact ground height of the continuous 3D Leonida heightfield.
 * - Urban core [-196..+196, -196..+196]: guaranteed flat y = 0.0 for crisp city streets & traffic
 * - East: Vice Beach sloping into translucent Turquoise Bay -> offshore Leonida Key Island
 * - North / NW: Mount Kalaga National Park rising to ~32m with carved winding overlook highway
 * - West / SW: Grassrivers Wetlands shallow flooded marsh basin & mossy hummocks
 * - South: Port Gellhorn flat industrial concrete harbor apron dropping into deep bay
 */
export function getTerrainHeight(x: number, z: number): number {
  // 1. Flat urban Vice City basin guarantee
  if (x >= -196 && x <= 196 && z >= -196 && z <= 196) {
    return 0;
  }

  const nLow = fbm(x * 0.011 + 11.3, z * 0.011 - 7.1);
  const nMid = fbm(x * 0.028 - 4.7, z * 0.028 + 3.9);

  // Start with urban elevation 0 and blend smoothly outward by biome zone
  let h = 0;

  // --- EAST: Vice Beach -> Turquoise Bay -> Leonida Key Offshore Island ---
  if (x > 196) {
    // Beach gently slopes 0 -> -0.18 across x=196..234, then drops into turquoise seabed (-3.6m)
    const beachSlope = -0.18 * smoothstep(196, 234, x);
    const seaDrop = -3.45 * smoothstep(232, 264, x);
    const sandRipple = (nMid - 0.5) * 0.35 * smoothstep(198, 220, x);
    h = beachSlope + seaDrop + sandRipple;

    // Offshore Leonida Key Main Tropical Island centered around (392, 36)
    const kx = (x - 392) / 68;
    const kz = (z - 36) / 96;
    const keyDist = Math.hypot(kx, kz) + (nLow - 0.5) * 0.24;
    if (keyDist < 1.25) {
      const islandMask = 1 - smoothstep(0.42, 1.15, keyDist);
      const islandRelief = 3.2 + nLow * 2.1 + (nMid - 0.5) * 0.8;
      // Flatten central safehouse & causeway arrival area cleanly around y = 2.4m
      const flatPad = 1 - smoothstep(16, 42, Math.hypot(x - 384, z - 28));
      const targetKeyH = THREE.MathUtils.lerp(-3.6, islandRelief, islandMask);
      const paddedKeyH = THREE.MathUtils.lerp(targetKeyH, 2.35, flatPad * islandMask);
      h = Math.max(h, paddedKeyH);
    }

    // Secondary Northern Sandbar Islet (like Leonida Keys aerial vista!) around (322, -125)
    const ix = (x - 322) / 34;
    const iz = (z + 125) / 42;
    const isletDist = Math.hypot(ix, iz) + (nMid - 0.5) * 0.26;
    if (isletDist < 1.15) {
      const isletMask = 1 - smoothstep(0.35, 1.05, isletDist);
      h = Math.max(h, THREE.MathUtils.lerp(-3.6, 1.75 + nLow * 1.1, isletMask));
    }

    // Small Southern Reef Cay around (338, 178)
    const sx = (x - 338) / 28;
    const sz = (z - 178) / 34;
    const cayDist = Math.hypot(sx, sz) + (nMid - 0.5) * 0.25;
    if (cayDist < 1.1) {
      const cayMask = 1 - smoothstep(0.3, 1.0, cayDist);
      h = Math.max(h, THREE.MathUtils.lerp(-3.6, 1.4 + nLow * 0.8, cayMask));
    }
  }

  // --- NORTH & NORTHWEST: Mount Kalaga National Park Mountain Range ---
  if (z < -196) {
    const northFactor = smoothstep(-196, -242, z);
    const eastFade = 1 - smoothstep(155, 228, x); // taper smoothly into the northeast ocean bay

    // Dramatic multi-ridge Florida/Kalaga mountain massifs
    const peakKalaga =
      29.5 * Math.exp(-(((x + 155) / 98) ** 2 + ((z + 305) / 72) ** 2));
    const peakSignRidge =
      22.5 * Math.exp(-(((x - 68) / 86) ** 2 + ((z + 278) / 58) ** 2));
    const peakWest =
      25.0 * Math.exp(-(((x + 265) / 88) ** 2 + ((z + 235) / 82) ** 2));
    const foothill = (4.5 + nLow * 11.5 + nMid * 3.8) * northFactor;

    const mountainH = (foothill + peakKalaga + peakSignRidge + peakWest) * eastFade;

    if (x <= 196) {
      h = mountainH;
    } else {
      // Northeast coastal headland tapering smoothly down into the turquoise ocean
      h = THREE.MathUtils.lerp(mountainH, h, smoothstep(196, 232, x));
    }

    // Carve flat pad for the iconic VICE CITY hillside sign at (58, -258)
    const signPad = 1 - smoothstep(20, 38, Math.hypot(x - 58, z + 258));
    if (signPad > 0.001) {
      h = THREE.MathUtils.lerp(h, 15.6, signPad);
    }

    // Carve flat scenic summit overlook parking pad around (-78, -296)
    const overlookPad = 1 - smoothstep(14, 28, Math.hypot(x + 78, z + 296));
    if (overlookPad > 0.001) {
      h = THREE.MathUtils.lerp(h, 19.2, overlookPad);
    }

    // Smoothly carve the winding paved Mount Kalaga mountain highway into the terrain!
    const roadInfo = queryMountainRoad(x, z);
    if (roadInfo.dist < 19) {
      const roadBlend = 1 - smoothstep(7.2, 18.5, roadInfo.dist);
      h = THREE.MathUtils.lerp(h, roadInfo.roadY, roadBlend);
    }
  }

  // --- WEST & SOUTHWEST: Grassrivers Wetlands & Swamp Marsh ---
  if (x < -196) {
    const westT = smoothstep(-196, -222, x);
    // North of z = -80 transitions smoothly into Mount Kalaga forested foothills
    const swampWeight = smoothstep(-115, -45, z) * (1 - smoothstep(235, 295, z));

    if (swampWeight > 0.001) {
      // Shallow marsh bed (-1.05m) with organic raised mossy cypress hummocks (+0.2..+0.9m)
      const hummock = Math.max(0, nMid - 0.56) * 3.4;
      const marshBed = -1.12 + hummock + (nLow - 0.5) * 0.45;
      const swampH = THREE.MathUtils.lerp(0, marshBed, westT);

      // Keep small solid dry landing mound around Grassrivers Airboat Shack at (-298, 108)
      const shackPad = 1 - smoothstep(11, 22, Math.hypot(x + 298, z - 108));
      const finalSwampH = THREE.MathUtils.lerp(swampH, 0.35, shackPad);

      if (z >= -196) {
        h = THREE.MathUtils.lerp(h, finalSwampH, swampWeight);
      } else {
        h = THREE.MathUtils.lerp(h, finalSwampH, swampWeight * 0.5);
      }
    }

    // Northwest forested bluff connecting West edge to Mount Kalaga
    if (z <= -45 && z >= -196) {
      const bluffWeight = smoothstep(-45, -135, z) * westT;
      const bluffH = (6.5 + nLow * 10.5 + nMid * 3.0) * bluffWeight;
      h = Math.max(h, bluffH);
    }
  }

  // --- SOUTH: Port Gellhorn Industrial Harbor & Starlet Motel Strip ---
  if (z > 196) {
    const portEastFade = 1 - smoothstep(186, 232, x);
    const portWestFade = 1 - smoothstep(-198, -238, x);
    const inPortX = portEastFade * portWestFade;

    // Flat concrete port quay z = 196..278 (y = 0.15m), then steep quay drop into deep harbor (-3.6m)
    const quayDrop = -3.85 * smoothstep(276, 286, z);
    const portH = 0.12 * smoothstep(196, 206, z) + quayDrop;

    if (x >= -196 && x <= 196) {
      h = portH;
    } else if (x > 196) {
      // Blend port quay smoothly into Vice Beach / south harbor water
      const southSea = -3.6 * smoothstep(224, 276, z);
      h = THREE.MathUtils.lerp(Math.min(h, southSea), portH, inPortX);
    } else {
      // Blend southwest wetlands into deep south bay
      const southSea = -3.4 * smoothstep(235, 290, z);
      h = THREE.MathUtils.lerp(Math.min(h, southSea), portH, inPortX);
    }
  }

  return h;
}

/**
 * Exact drivable deck elevation of the Neon-Underlit Leonida Keys Causeway Bridge
 * (returns null if (x, z) is outside the bridge footprint).
 */
export function getCausewayBridgeHeight(x: number, z: number): number | null {
  if (Math.abs(z - CAUSEWAY_Z) > 8.6 || x < CAUSEWAY_START_X || x > CAUSEWAY_END_X) return null;
  if (x <= CAUSEWAY_DECK_START_X) {
    const t = (x - CAUSEWAY_START_X) / (CAUSEWAY_DECK_START_X - CAUSEWAY_START_X);
    return t * CAUSEWAY_DECK_Y;
  }
  if (x >= CAUSEWAY_DECK_END_X) {
    const t = (x - CAUSEWAY_DECK_END_X) / (CAUSEWAY_END_X - CAUSEWAY_DECK_END_X);
    return THREE.MathUtils.lerp(CAUSEWAY_DECK_Y, 2.35, t);
  }
  // Graceful shallow arched span across the bay center
  const u = (x - CAUSEWAY_DECK_START_X) / (CAUSEWAY_DECK_END_X - CAUSEWAY_DECK_START_X);
  return CAUSEWAY_DECK_Y + Math.sin(u * Math.PI) * 0.95;
}

/**
 * Returns the highest drivable/walkable surface height at (x, z), accounting for
 * the 3D terrain, the Neon Causeway Bridge, the Grassrivers Timber Boardwalk, and Vice Pier.
 */
export function getSurfaceHeight(x: number, z: number): number {
  let y = getTerrainHeight(x, z);
  const bridgeY = getCausewayBridgeHeight(x, z);
  if (bridgeY !== null) y = Math.max(y, bridgeY);

  // Grassrivers elevated timber boardwalk
  if (Math.abs(z - BOARDWALK_Z) <= 5.5 && x <= BOARDWALK_START_X && x >= BOARDWALK_END_X) {
    y = Math.max(y, BOARDWALK_Y);
  }

  // Vice Beach Harbor Pier
  if (Math.abs(z - 108) <= 8.2 && x >= 193 && x <= 255) {
    y = Math.max(y, 1.25);
  }

  return y;
}

export function getBiomeAt(x: number, z: number): LeonidaBiome {
  if (z < -198 && x < 215) return 'mount_kalaga';
  if (x < -198 && z < -60) return 'mount_kalaga';
  if (x < -198 && z >= -60 && z <= 250) return 'grassrivers';
  if (z > 198 && x >= -205 && x <= 210) return 'port_gellhorn';
  if (x > 315 && Math.hypot((x - 392) / 76, (z - 36) / 104) < 1.15) return 'leonida_keys';
  if (x > 240) {
    const bridgeY = getCausewayBridgeHeight(x, z);
    if (bridgeY !== null) return 'leonida_keys';
    return 'bay_water';
  }
  if (x > 186) return 'vice_beach';
  if (x > 95) return 'ocean_drive';
  return 'downtown';
}
