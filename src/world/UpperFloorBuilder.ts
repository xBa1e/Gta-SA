import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { SwingDoor } from './SwingDoor';

export type BuildingKind = 'hotel' | 'office' | 'rotunda' | 'garage' | 'cabin' | 'lookout';

export type RoomTheme =
  | 'bedroom'
  | 'lounge'
  | 'kitchen_bar'
  | 'exec_office'
  | 'conference'
  | 'studio_office'
  | 'gym'
  | 'vip_club'
  | 'library_study'
  | 'penthouse_suite';

export const ROOM_THEME_LABELS: Record<RoomTheme, string> = {
  bedroom: '海景客房',
  lounge: '雅致客厅',
  kitchen_bar: '吧台厨房',
  exec_office: '总裁办公室',
  conference: '现代会议室',
  studio_office: '开放工作室',
  gym: '精品健身房',
  vip_club: '霓虹酒廊',
  library_study: '书房档案室',
  penthouse_suite: '顶层景观套房',
};

export interface Rect2D {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface CoreLayout {
  stairHole: Rect2D;
  elevHole: Rect2D;
  stairMidX: number;
  elevCenterX: number;
  elevCenterZ: number;
  elevDoorZ: number;
}

export interface TowerMeta {
  id: number;
  name: string;
  kind: BuildingKind;
  origin: THREE.Vector3;
  yaw: number;
  baseWidth: number;
  baseDepth: number;
  lobbyHeight: number;
  totalHeight: number;
  setbackHeight?: number;
  setbackWidth?: number;
  setbackDepth?: number;
  floorYs: number[];
  core: CoreLayout;
  accent: number;
}

export interface RoomPlan {
  code: string;
  theme: RoomTheme;
  label: string;
  rect: Rect2D;
  doorX: number;
  doorZ: number;
  doorYaw: number;
  doorWall: 'z0' | 'z1';
}

export interface FloorPlan {
  floorIndex: number;
  floorY: number;
  floorHeight: number;
  width: number;
  depth: number;
  corridorZ0: number;
  corridorZ1: number;
  rooms: RoomPlan[];
  isTopFloor: boolean;
  isRotunda: boolean;
}

export interface MountedFloor {
  floorIndex: number;
  plan: FloorPlan;
  meshes: THREE.Object3D[];
  bodies: RAPIER.RigidBody[];
  colliderHandles: number[];
  doors: SwingDoor[];
  hoistwayLeft?: THREE.Mesh;
  hoistwayRight?: THREE.Mesh;
  hoistwayBlocker?: RAPIER.Collider;
  hoistwayLeftClosedX: number;
  hoistwayRightClosedX: number;
  dispose(scene: THREE.Scene, physics: PhysicsWorld, cameraObstacles: Set<number>): void;
}

export const SHARED_CUBE = new THREE.BoxGeometry(1, 1, 1);
export const SHARED_PAINT = new THREE.MeshStandardMaterial({ roughness: 0.77, emissive: 0x15101d });
export const SHARED_GLOW = new THREE.MeshBasicMaterial();
export const SHARED_GLASS = new THREE.MeshPhysicalMaterial({
  color: 0x6ec3e6,
  roughness: 0.1,
  metalness: 0.18,
  transparent: true,
  opacity: 0.3,
  depthWrite: false,
});
export const SHARED_HOIST_DOOR_MAT = new THREE.MeshStandardMaterial({
  color: 0x3b4860,
  roughness: 0.34,
  metalness: 0.72,
});

const INK = 0x172038;
const BRASS = 0xffc358;
const CREAM = 0xffedc4;
const SEA = 0x45e7d3;
const CORAL = 0xff5587;
const UNIT = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

export function makeFrame(p: THREE.Vector3, yaw: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(UP, yaw), UNIT);
}

export class BoxBatch {
  private pieces: { matrix: THREE.Matrix4; color: number }[] = [];

  constructor(private transform = new THREE.Matrix4()) {}

  add(x: number, y: number, z: number, w: number, h: number, d: number, color: number, yaw = 0, pitch = 0): void {
    if (w <= 0.002 || h <= 0.002 || d <= 0.002) return;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, d));
    this.pieces.push({ matrix: matrix.premultiply(this.transform), color });
  }

  get count(): number {
    return this.pieces.length;
  }

  build(scene: THREE.Scene, material: THREE.Material, castShadow = true): THREE.InstancedMesh | null {
    if (this.pieces.length === 0) return null;
    const mesh = new THREE.InstancedMesh(SHARED_CUBE, material, this.pieces.length);
    const col = new THREE.Color();
    for (let i = 0; i < this.pieces.length; i++) {
      mesh.setMatrixAt(i, this.pieces[i].matrix);
      mesh.setColorAt(i, col.setHex(this.pieces[i].color));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = castShadow && material !== SHARED_GLOW && material !== SHARED_GLASS;
    mesh.receiveShadow = material !== SHARED_GLOW && material !== SHARED_GLASS;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    return mesh;
  }
}

export function subtractRect(r: Rect2D, h: Rect2D): Rect2D[] {
  const ix0 = Math.max(r.x0, h.x0);
  const ix1 = Math.min(r.x1, h.x1);
  const iz0 = Math.max(r.z0, h.z0);
  const iz1 = Math.min(r.z1, h.z1);
  if (ix0 >= ix1 - 1e-4 || iz0 >= iz1 - 1e-4) return [r];
  const out: Rect2D[] = [];
  if (r.z0 < iz0 - 1e-4) out.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: iz0 });
  if (iz1 < r.z1 - 1e-4) out.push({ x0: r.x0, x1: r.x1, z0: iz1, z1: r.z1 });
  if (r.x0 < ix0 - 1e-4) out.push({ x0: r.x0, x1: ix0, z0: iz0, z1: iz1 });
  if (ix1 < r.x1 - 1e-4) out.push({ x0: ix1, x1: r.x1, z0: iz0, z1: iz1 });
  return out;
}

export function subtractRects(base: Rect2D, holes: Rect2D[]): Rect2D[] {
  let rects = [base];
  for (const h of holes) {
    const next: Rect2D[] = [];
    for (const r of rects) next.push(...subtractRect(r, h));
    rects = next;
  }
  return rects;
}

export function computeCoreLayout(minW: number, minD: number): CoreLayout {
  // Keep both vertical cores comfortably inside even the tightest 12.96m skyscraper setback
  // while leaving a clean 5.8m central span between stairwell and elevator shaft!
  const halfX = Math.min(6.0, minW * 0.465);
  const halfZ = Math.min(5.75, minD * 0.455);
  const stairW = 3.2;
  const elevW = 2.75;
  const elevD = 2.75;
  const sx0 = -halfX;
  const sx1 = sx0 + stairW;
  const ex1 = halfX;
  const ex0 = ex1 - elevW;
  const sz0 = -halfZ;
  const sz1 = 0.1;
  const ez0 = -halfZ;
  const ez1 = ez0 + elevD;
  return {
    stairHole: { x0: sx0, x1: sx1, z0: sz0, z1: sz1 },
    elevHole: { x0: ex0, x1: ex1, z0: ez0, z1: ez1 },
    stairMidX: (sx0 + sx1) * 0.5,
    elevCenterX: (ex0 + ex1) * 0.5,
    elevCenterZ: (ez0 + ez1) * 0.5,
    elevDoorZ: ez1,
  };
}

export function computeFloorElevations(lobbyHeight: number, totalHeight: number, desiredFloorH = 3.8): number[] {
  const ys = [0];
  if (totalHeight <= lobbyHeight + 2.6) return ys;
  const upperSpan = totalHeight - lobbyHeight;
  const upperCount = Math.max(1, Math.floor(upperSpan / desiredFloorH));
  const actualH = upperSpan / upperCount;
  for (let i = 0; i < upperCount; i++) {
    ys.push(lobbyHeight + i * actualH);
  }
  return ys;
}

export function getFloorDimensions(tower: TowerMeta, floorIndex: number): { width: number; depth: number } {
  if (tower.kind === 'rotunda') {
    return { width: 18.4, depth: 18.4 };
  }
  const fy = tower.floorYs[floorIndex] ?? 0;
  if (
    tower.setbackHeight !== undefined &&
    tower.setbackWidth !== undefined &&
    tower.setbackDepth !== undefined &&
    fy >= tower.setbackHeight - 0.5
  ) {
    return { width: tower.setbackWidth - 0.35, depth: tower.setbackDepth - 0.35 };
  }
  if (floorIndex === 0) {
    return { width: tower.baseWidth, depth: tower.baseDepth };
  }
  // Slightly inset inside the exterior facade box so interior walls never z-fight exterior siding
  return { width: tower.baseWidth - 0.45, depth: tower.baseDepth - 0.45 };
}

function pickTheme(
  kind: BuildingKind,
  seed: number,
  floorIndex: number,
  roomSlot: number,
  isTopFloor: boolean,
  usedOnFloor: Set<RoomTheme>
): RoomTheme {
  if (isTopFloor && roomSlot === 0) return 'penthouse_suite';
  const hotelPool: RoomTheme[] = ['bedroom', 'lounge', 'kitchen_bar', 'vip_club', 'gym', 'library_study'];
  const officePool: RoomTheme[] = ['exec_office', 'conference', 'studio_office', 'library_study', 'lounge', 'kitchen_bar', 'gym'];
  const pool = kind === 'office' ? officePool : hotelPool;
  const start = Math.abs(seed * 7 + floorIndex * 3 + roomSlot * 5) % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const candidate = pool[(start + i) % pool.length];
    if (!usedOnFloor.has(candidate)) {
      usedOnFloor.add(candidate);
      return candidate;
    }
  }
  return pool[start];
}

export function computeFloorPlan(tower: TowerMeta, floorIndex: number): FloorPlan {
  const floorY = tower.floorYs[floorIndex];
  const nextY = floorIndex + 1 < tower.floorYs.length ? tower.floorYs[floorIndex + 1] : tower.totalHeight;
  const floorHeight = Math.max(3.1, nextY - floorY);
  const { width, depth } = getFloorDimensions(tower, floorIndex);
  const isTopFloor = floorIndex === tower.floorYs.length - 1;
  const isRotunda = tower.kind === 'rotunda';
  const hx = width * 0.5 - 0.14;
  const hz = depth * 0.5 - 0.14;
  const corridorZ0 = tower.core.stairHole.z1; // +0.1
  const corridorZ1 = Math.min(hz - 3.2, corridorZ0 + (width >= 28 ? 2.4 : 2.15));
  const rooms: RoomPlan[] = [];
  const usedThemes = new Set<RoomTheme>();
  const variant = Math.abs(tower.id * 5 + floorIndex * 3) % 3;
  const floorNum = floorIndex + 1;
  let roomSeq = 1;

  const pushRoom = (rect: Rect2D, doorX: number, doorZ: number, doorYaw: number, doorWall: 'z0' | 'z1') => {
    const rw = rect.x1 - rect.x0;
    const rd = rect.z1 - rect.z0;
    if (rw < 2.6 || rd < 2.4) return;
    const theme = pickTheme(tower.kind, tower.id, floorIndex, roomSeq - 1, isTopFloor, usedThemes);
    const code = `${floorNum}${String(roomSeq).padStart(2, '0')}`;
    roomSeq++;
    rooms.push({
      code,
      theme,
      label: `${code} · ${ROOM_THEME_LABELS[theme]}`,
      rect,
      doorX: THREE.MathUtils.clamp(doorX, rect.x0 + 1.05, rect.x1 - 1.05),
      doorZ,
      doorYaw,
      doorWall,
    });
  };

  // 1. Front Wing (South, +Z side facing street) — layout varies cleanly by width, floor variant & top floor!
  const frontZ0 = corridorZ1;
  const frontZ1 = hz;
  if (frontZ1 - frontZ0 >= 2.6) {
    if (width >= 30) {
      // Grand buildings like Ocean View Hotel (40m wide): 3 or 4 spacious suites along the oceanfront
      const splits =
        isTopFloor || variant === 1
          ? [-hx, -hx * 0.45, hx * 0.45, hx]
          : variant === 2
            ? [-hx, -hx * 0.34, 0, hx * 0.34, hx]
            : [-hx, -hx * 0.5, 0, hx * 0.5, hx];
      for (let i = 0; i < splits.length - 1; i++) {
        const x0 = splits[i];
        const x1 = splits[i + 1];
        pushRoom({ x0, x1, z0: frontZ0, z1: frontZ1 }, (x0 + x1) * 0.5, frontZ0, Math.PI, 'z0');
      }
    } else if (isTopFloor && width < 17) {
      // Compact skyscraper top penthouse: full-width panoramic sky suite!
      pushRoom({ x0: -hx, x1: hx, z0: frontZ0, z1: frontZ1 }, 0, frontZ0, Math.PI, 'z0');
    } else {
      // Standard hotels, lower skyscrapers & Pegassi Residences: 2 rooms with floor-varying split!
      const splitRatio = isTopFloor ? 0.34 : variant === 0 ? 0 : variant === 1 ? 0.22 : -0.22;
      const splitX = THREE.MathUtils.clamp(hx * splitRatio, -hx + 3.4, hx - 3.4);
      pushRoom({ x0: -hx, x1: splitX, z0: frontZ0, z1: frontZ1 }, (-hx + splitX) * 0.5, frontZ0, Math.PI, 'z0');
      pushRoom({ x0: splitX, x1: hx, z0: frontZ0, z1: frontZ1 }, (splitX + hx) * 0.5, frontZ0, Math.PI, 'z0');
    }
  }

  // 2. Rear Center Room (between Stairwell & Elevator Shaft, opening into Elevator Vestibule)
  const rearX0 = tower.core.stairHole.x1;
  const rearX1 = tower.core.elevHole.x0;
  const rearZ0 = -hz;
  const rearZ1 = tower.core.elevDoorZ;
  if (rearX1 - rearX0 >= 3.2 && rearZ1 - rearZ0 >= 2.5) {
    pushRoom({ x0: rearX0, x1: rearX1, z0: rearZ0, z1: rearZ1 }, (rearX0 + rearX1) * 0.5, rearZ1, 0, 'z1');
  }

  // 3. West Wing (left of Stairwell, opening directly onto Main Corridor at z = corridorZ0)
  const westX0 = -hx;
  const westX1 = tower.core.stairHole.x0;
  if (westX1 - westX0 >= 2.9) {
    if (westX1 - westX0 >= 10.5) {
      const mid = (westX0 + westX1) * 0.5;
      pushRoom({ x0: westX0, x1: mid, z0: -hz, z1: corridorZ0 }, (westX0 + mid) * 0.5, corridorZ0, 0, 'z1');
      pushRoom({ x0: mid, x1: westX1, z0: -hz, z1: corridorZ0 }, (mid + westX1) * 0.5, corridorZ0, 0, 'z1');
    } else {
      pushRoom({ x0: westX0, x1: westX1, z0: -hz, z1: corridorZ0 }, (westX0 + westX1) * 0.5, corridorZ0, 0, 'z1');
    }
  }

  // 4. East Wing (right of Elevator Shaft, opening directly onto Main Corridor at z = corridorZ0)
  const eastX0 = tower.core.elevHole.x1;
  const eastX1 = hx;
  if (eastX1 - eastX0 >= 2.9) {
    if (eastX1 - eastX0 >= 10.5) {
      const mid = (eastX0 + eastX1) * 0.5;
      pushRoom({ x0: eastX0, x1: mid, z0: -hz, z1: corridorZ0 }, (eastX0 + mid) * 0.5, corridorZ0, 0, 'z1');
      pushRoom({ x0: mid, x1: eastX1, z0: -hz, z1: corridorZ0 }, (mid + eastX1) * 0.5, corridorZ0, 0, 'z1');
    } else {
      pushRoom({ x0: eastX0, x1: eastX1, z0: -hz, z1: corridorZ0 }, (eastX0 + eastX1) * 0.5, corridorZ0, 0, 'z1');
    }
  }

  return {
    floorIndex,
    floorY,
    floorHeight,
    width,
    depth,
    corridorZ0,
    corridorZ1,
    rooms,
    isTopFloor,
    isRotunda,
  };
}

/**
 * Adds a smooth, climbable switchback (U-turn) staircase connecting `floorY` to `nextFloorY`
 * inside `core.stairHole`. Visible pixel treads sit on top of clean ~24-32 deg inclined ramp colliders.
 */
function buildSwitchbackStaircase(
  core: CoreLayout,
  floorY: number,
  rise: number,
  paint: BoxBatch,
  glow: BoxBatch,
  glass: BoxBatch,
  solid: (x: number, y: number, z: number, w: number, h: number, d: number, yaw?: number, pitch?: number) => void,
  accent: number,
  isGroundFloor: boolean
): void {
  const { x0, x1, z0, z1 } = core.stairHole;
  const midX = (x0 + x1) * 0.5;
  const laneW = (x1 - x0 - 0.14) * 0.5; // ~1.53m clear width per flight
  const lane1X = x0 + laneW * 0.5; // Outer lane: climbs from z1 -> landingZ
  const lane2X = x1 - laneW * 0.5; // Inner lane: climbs from landingZ -> z1
  const landingD = 1.6;
  const landingZ0 = z0;
  const landingZ1 = z0 + landingD;
  const run = z1 - landingZ1; // ~4.2m horizontal run
  const halfRise = rise * 0.5;
  const slope = Math.atan2(halfRise, run);
  const hyp = Math.hypot(run, halfRise);
  const midY = floorY + halfRise;

  // Mid-floor turnaround landing slab (visual + solid physics)
  paint.add(midX, midY - 0.08, (landingZ0 + landingZ1) * 0.5, x1 - x0 - 0.04, 0.16, landingD, 0x3b4661);
  glow.add(midX, midY + 0.005, landingZ1 - 0.06, x1 - x0 - 0.25, 0.02, 0.06, BRASS);
  solid(midX, midY - 0.08, (landingZ0 + landingZ1) * 0.5, x1 - x0 - 0.04, 0.16, landingD);

  // Flight 1 (Left lane): ascends from (z = z1, y = floorY) to (z = landingZ1, y = midY)
  const steps = Math.max(8, Math.round(halfRise / 0.22));
  const stepRun = run / steps;
  const stepRise = halfRise / steps;
  for (let i = 0; i < steps; i++) {
    const sy = floorY + (i + 0.5) * stepRise;
    const sz = z1 - (i + 0.5) * stepRun;
    paint.add(lane1X, sy - stepRise * 0.22, sz, laneW, stepRise * 0.65, stepRun + 0.04, i % 2 === 0 ? 0x4b5773 : 0x414c66);
    glow.add(lane1X, floorY + (i + 1) * stepRise - 0.015, sz - stepRun * 0.44, laneW - 0.14, 0.025, 0.04, BRASS);
  }
  // Smooth inclined collider under Flight 1 (+Z is low, -Z is high => pitch = +slope in Three.js YXZ!)
  solid(
    lane1X,
    floorY + halfRise * 0.5 - 0.11 * Math.cos(slope),
    landingZ1 + run * 0.5 - 0.11 * Math.sin(slope),
    laneW,
    0.22,
    hyp + 0.16,
    0,
    slope
  );

  // Flight 2 (Right lane): ascends from (z = landingZ1, y = midY) to (z = z1, y = floorY + rise)
  for (let i = 0; i < steps; i++) {
    const sy = midY + (i + 0.5) * stepRise;
    const sz = landingZ1 + (i + 0.5) * stepRun;
    paint.add(lane2X, sy - stepRise * 0.22, sz, laneW, stepRise * 0.65, stepRun + 0.04, i % 2 === 0 ? 0x4b5773 : 0x414c66);
    glow.add(lane2X, midY + (i + 1) * stepRise - 0.015, sz + stepRun * 0.44, laneW - 0.14, 0.025, 0.04, BRASS);
  }
  // Smooth inclined collider under Flight 2 (-Z is low, +Z is high => pitch = -slope!)
  solid(
    lane2X,
    midY + halfRise * 0.5 - 0.11 * Math.cos(slope),
    landingZ1 + run * 0.5 + 0.11 * Math.sin(slope),
    laneW,
    0.22,
    hyp + 0.16,
    0,
    -slope
  );

  // Center balustrade divider + brass handrail between Flight 1 and Flight 2
  const divZ = landingZ1 + run * 0.5;
  paint.add(midX, floorY + rise * 0.5, divZ, 0.1, rise, run, INK);
  solid(midX, floorY + rise * 0.5, divZ, 0.1, rise, run);
  // Sloped glass guardrails along Flight 1 & Flight 2 inner sides
  glass.add(midX - 0.08, floorY + halfRise * 0.5 + 0.55, divZ, 0.04, 0.72, hyp, 0, slope);
  glass.add(midX + 0.08, midY + halfRise * 0.5 + 0.55, divZ, 0.04, 0.72, hyp, 0, -slope);

  // Stairwell ambient vertical wall lighting strip
  glow.add(x0 + 0.08, midY + 0.9, landingZ0 + 0.8, 0.06, 1.4, 0.25, CREAM);
  glow.add(midX, floorY + 2.55, z1 + 0.08, 1.35, 0.26, 0.06, accent);

  // On Ground Floor, enclose the space strictly underneath Flight 2 (below mid-landing) so players never walk under the ramp
  if (isGroundFloor) {
    const underH = Math.max(0.5, halfRise - 0.16);
    paint.add(lane2X, floorY + underH * 0.5, landingZ1 + run * 0.5, laneW, underH, run - 0.12, 0x2a3348);
    solid(lane2X, floorY + underH * 0.5, landingZ1 + run * 0.5, laneW, underH, run - 0.12);
  }
}

function buildInteriorDoorLeaf(scene: THREE.Scene, dw: number, dh: number, panelColor: number): THREE.InstancedMesh {
  const pieces = new BoxBatch();
  pieces.add(dw / 2, dh / 2, 0, dw - 0.03, dh - 0.03, 0.09, INK);
  pieces.add(dw / 2, dh * 0.68, 0, dw - 0.22, dh * 0.46, 0.102, panelColor);
  pieces.add(dw / 2, dh * 0.24, 0, dw - 0.22, dh * 0.28, 0.102, panelColor);
  pieces.add(dw / 2, 0.14, 0, dw - 0.2, 0.1, 0.112, BRASS);
  pieces.add(dw * 0.82, 1.12, 0, 0.16, 0.07, 0.2, BRASS);
  pieces.add(dw * 0.82, 1.12, 0, 0.09, 0.2, 0.12, INK);
  return pieces.build(scene, SHARED_PAINT)!;
}

function addRoomFurniture(
  room: RoomPlan,
  floorY: number,
  fh: number,
  accent: number,
  paint: BoxBatch,
  glow: BoxBatch,
  glass: BoxBatch,
  solid: (x: number, y: number, z: number, w: number, h: number, d: number, yaw?: number) => void
): void {
  const { x0, x1, z0, z1 } = room.rect;
  const rw = x1 - x0;
  const rd = z1 - z0;
  const cx = (x0 + x1) * 0.5;
  const cz = (z0 + z1) * 0.5;
  // Direction pointing AWAY from the doorway toward the back window wall of the room!
  const awaySign = room.doorWall === 'z0' ? 1 : -1; // +1 for front rooms (door at z0), -1 for rear rooms (door at z1)
  const backZ = awaySign > 0 ? z1 - 0.35 : z0 + 0.35;
  const safeMidZ = cz + awaySign * Math.min(0.95, rd * 0.16);
  const sideX = x0 + 0.55;
  const rightX = x1 - 0.55;

  // Distinct flooring mat + ceiling luminaire per theme
  const floorColors: Record<RoomTheme, number> = {
    bedroom: 0x7b5642,
    lounge: 0x454f69,
    kitchen_bar: 0xc2c8d2,
    exec_office: 0x5c3e32,
    conference: 0x3b485e,
    studio_office: 0x465266,
    gym: 0x262c38,
    vip_club: 0x221734,
    library_study: 0x674736,
    penthouse_suite: 0x8d7252,
  };
  const rugColors: Record<RoomTheme, number> = {
    bedroom: 0x9c4564,
    lounge: 0x26657c,
    kitchen_bar: 0x3b4b5c,
    exec_office: 0x263a5c,
    conference: 0x2d586e,
    studio_office: 0x3a4870,
    gym: 0x1b6656,
    vip_club: 0x681c59,
    library_study: 0x285641,
    penthouse_suite: 0x6f2d52,
  };
  const wainscotColors: Record<RoomTheme, number> = {
    bedroom: 0x6e434f,
    lounge: 0x2b4d63,
    kitchen_bar: 0x4b5c6e,
    exec_office: 0x4e3026,
    conference: 0x334861,
    studio_office: 0x353c59,
    gym: 0x1f3a3c,
    vip_club: 0x3b1347,
    library_study: 0x513627,
    penthouse_suite: 0x4d3448,
  };
  const artColors: Record<RoomTheme, [number, number]> = {
    bedroom: [0xea6390, 0xffbe6b],
    lounge: [0x3988a5, 0x45e7d3],
    kitchen_bar: [0xffbe3b, 0xff7096],
    exec_office: [0x2c6e91, 0xffc358],
    conference: [0x45e7d3, 0x8ae8ff],
    studio_office: [0x818cf8, 0x45e7d3],
    gym: [0x34d399, 0x38bdf8],
    vip_club: [0xff2c8c, 0x38f7d9],
    library_study: [0xc79246, 0x3fe089],
    penthouse_suite: [0xffc358, 0xff5587],
  };

  paint.add(cx, floorY + 0.014, cz, rw - 0.24, 0.025, rd - 0.24, floorColors[room.theme]);
  if (rw > 3.6 && rd > 3.4) {
    paint.add(cx, floorY + 0.032, safeMidZ, Math.min(rw - 1.5, 4.4), 0.016, Math.min(rd - 1.8, 3.2), rugColors[room.theme]);
  }
  // Distinct theme wainscot paneling, baseboard, framed wall art & sconces on the door-side interior wall
  const doorFaceZ = room.doorZ + awaySign * 0.1;
  const wc = wainscotColors[room.theme];
  const [artA, artB] = artColors[room.theme];
  const leftSpan = room.doorX - 0.96 - (x0 + 0.12);
  const rightSpan = x1 - 0.12 - (room.doorX + 0.96);
  if (leftSpan > 0.35) {
    const lx = x0 + 0.12 + leftSpan * 0.5;
    paint.add(lx, floorY + 0.52, doorFaceZ, leftSpan, 1.04, 0.04, wc);
    paint.add(lx, floorY + 1.06, doorFaceZ, leftSpan, 0.06, 0.07, BRASS);
    if (leftSpan > 1.35) {
      paint.add(lx, floorY + 1.82, doorFaceZ + awaySign * 0.03, Math.min(1.5, leftSpan - 0.45), 0.95, 0.06, INK);
      glow.add(lx, floorY + 1.82, doorFaceZ + awaySign * 0.07, Math.min(1.3, leftSpan - 0.65), 0.74, 0.03, artA);
    }
  }
  if (rightSpan > 0.35) {
    const rx = room.doorX + 0.96 + rightSpan * 0.5;
    paint.add(rx, floorY + 0.52, doorFaceZ, rightSpan, 1.04, 0.04, wc);
    paint.add(rx, floorY + 1.06, doorFaceZ, rightSpan, 0.06, 0.07, BRASS);
    if (rightSpan > 1.35) {
      paint.add(rx, floorY + 1.82, doorFaceZ + awaySign * 0.03, Math.min(1.5, rightSpan - 0.45), 0.95, 0.06, INK);
      glow.add(rx, floorY + 1.82, doorFaceZ + awaySign * 0.07, Math.min(1.3, rightSpan - 0.65), 0.74, 0.03, artB);
    }
  }
  // Glowing sconces flanking the interior doorway + ceiling cove strip
  for (const s of [-1, 1]) {
    const sx = room.doorX + s * 1.06;
    if (sx > x0 + 0.35 && sx < x1 - 0.35) {
      paint.add(sx, floorY + 1.65, doorFaceZ + awaySign * 0.04, 0.14, 0.42, 0.08, INK);
      glow.add(sx, floorY + 1.65, doorFaceZ + awaySign * 0.09, 0.09, 0.3, 0.05, artA);
    }
  }
  glow.add(cx, floorY + fh - 0.22, doorFaceZ + awaySign * 0.05, Math.min(rw - 0.8, 5.2), 0.06, 0.05, artB);

  // Ceiling lamp tailored per room
  const lampColor = room.theme === 'vip_club' ? CORAL : room.theme === 'conference' || room.theme === 'studio_office' ? 0xdff6ff : CREAM;
  glow.add(cx, floorY + fh - 0.1, cz, Math.min(rw * 0.48, 2.8), 0.07, 0.34, lampColor);

  switch (room.theme) {
    case 'bedroom': {
      // King bed placed along the side/back wall, keeping the door zone wide open
      const bedW = Math.min(2.2, rw * 0.42);
      const bedD = Math.min(2.3, rd * 0.44);
      const bx = cx;
      const bz = backZ - awaySign * (bedD * 0.5 + 0.15);
      paint.add(bx, floorY + 0.26, bz, bedW, 0.44, bedD, 0x3f2c27);
      paint.add(bx, floorY + 0.56, bz, bedW - 0.1, 0.24, bedD - 0.1, 0xe8e2d8);
      paint.add(bx, floorY + 0.62, bz - awaySign * 0.18, bedW - 0.14, 0.18, bedD * 0.62, 0x9c4564);
      paint.add(bx, floorY + 0.78, bz + awaySign * (bedD * 0.42), bedW + 0.1, 0.92, 0.16, 0x2b1f1c);
      // Pillows
      for (const s of [-1, 1]) {
        paint.add(bx + s * bedW * 0.24, floorY + 0.73, bz + awaySign * (bedD * 0.26), bedW * 0.36, 0.15, 0.38, CREAM);
      }
      solid(bx, floorY + 0.44, bz, bedW, 0.88, bedD);
      // Nightstands + warm lamps
      if (rw >= 4.4) {
        for (const s of [-1, 1]) {
          const nx = bx + s * (bedW * 0.5 + 0.42);
          paint.add(nx, floorY + 0.3, bz + awaySign * (bedD * 0.28), 0.55, 0.6, 0.5, 0x3f2c27);
          glow.add(nx, floorY + 0.78, bz + awaySign * (bedD * 0.28), 0.26, 0.32, 0.26, CREAM);
        }
      }
      // Side wardrobe closet
      if (rw >= 4.2 && rd >= 3.8) {
        paint.add(sideX + 0.25, floorY + 1.1, safeMidZ, 0.65, 2.2, Math.min(2.1, rd * 0.42), 0x4c352d);
        paint.add(sideX + 0.59, floorY + 1.1, safeMidZ, 0.04, 0.4, 0.08, BRASS);
        solid(sideX + 0.25, floorY + 1.1, safeMidZ, 0.65, 2.2, Math.min(2.1, rd * 0.42));
      }
      break;
    }

    case 'lounge': {
      // L-shaped sectional sofa + glass coffee table + glowing widescreen TV console
      const sofaW = Math.min(2.8, rw * 0.48);
      const sofaZ = backZ - awaySign * 0.85;
      paint.add(cx, floorY + 0.28, sofaZ, sofaW, 0.48, 0.96, 0x2b3b55);
      paint.add(cx, floorY + 0.68, sofaZ + awaySign * 0.36, sofaW, 0.68, 0.24, 0x375172);
      solid(cx, floorY + 0.46, sofaZ, sofaW, 0.92, 0.96);
      // Coffee table
      const tblZ = sofaZ - awaySign * 1.15;
      if (Math.abs(tblZ - room.doorZ) > 1.35) {
        paint.add(cx, floorY + 0.22, tblZ, Math.min(1.6, sofaW * 0.6), 0.36, 0.72, 0x2a2632);
        glass.add(cx, floorY + 0.43, tblZ, Math.min(1.68, sofaW * 0.62), 0.05, 0.78, 0x8be2ff);
        solid(cx, floorY + 0.22, tblZ, Math.min(1.6, sofaW * 0.6), 0.44, 0.72);
      }
      // Side TV wall console
      paint.add(rightX - 0.15, floorY + 0.32, safeMidZ, 0.52, 0.64, Math.min(2.2, rd * 0.45), INK);
      paint.add(rightX - 0.04, floorY + 1.38, safeMidZ, 0.1, 1.05, Math.min(1.85, rd * 0.38), INK);
      glow.add(rightX - 0.1, floorY + 1.38, safeMidZ, 0.04, 0.9, Math.min(1.7, rd * 0.34), SEA);
      solid(rightX - 0.15, floorY + 0.32, safeMidZ, 0.52, 0.64, Math.min(2.2, rd * 0.45));
      // Corner lamp
      paint.add(sideX + 0.2, floorY + 0.92, backZ - awaySign * 0.4, 0.1, 1.84, 0.1, BRASS);
      glow.add(sideX + 0.2, floorY + 1.85, backZ - awaySign * 0.4, 0.42, 0.42, 0.42, CREAM);
      break;
    }

    case 'kitchen_bar': {
      // Marble island bar counter + stools + side fridge/cabinet wall
      const barW = Math.min(2.9, rw * 0.52);
      paint.add(cx, floorY + 0.48, safeMidZ, barW, 0.94, 0.9, 0x313847);
      paint.add(cx, floorY + 0.98, safeMidZ, barW + 0.16, 0.1, 1.05, 0xf2eee6);
      glow.add(cx, floorY + 0.88, safeMidZ - awaySign * 0.48, barW - 0.2, 0.06, 0.04, accent);
      solid(cx, floorY + 0.52, safeMidZ, barW + 0.1, 1.04, 1.0);
      // 3 Barstools
      const stoolCount = barW >= 2.2 ? 3 : 2;
      for (let i = 0; i < stoolCount; i++) {
        const sx = cx + (i - (stoolCount - 1) * 0.5) * 0.82;
        const sz = safeMidZ - awaySign * 0.82;
        if (Math.abs(sz - room.doorZ) > 0.9) {
          paint.add(sx, floorY + 0.34, sz, 0.12, 0.66, 0.12, BRASS);
          paint.add(sx, floorY + 0.7, sz, 0.38, 0.1, 0.38, CORAL);
        }
      }
      // Fridge & upper cabinets on side wall
      paint.add(sideX + 0.3, floorY + 1.02, backZ - awaySign * 0.6, 0.78, 2.04, 0.85, 0x9aa9bd);
      paint.add(sideX + 0.7, floorY + 1.25, backZ - awaySign * 0.6, 0.04, 0.55, 0.06, INK);
      solid(sideX + 0.3, floorY + 1.02, backZ - awaySign * 0.6, 0.78, 2.04, 0.85);
      break;
    }

    case 'exec_office': {
      // Wide mahogany executive desk + dual glowing monitors + leather chair + rear bookcase
      const deskW = Math.min(2.7, rw * 0.46);
      paint.add(cx, floorY + 0.42, safeMidZ, deskW, 0.82, 1.05, 0x4b2c25);
      paint.add(cx, floorY + 0.85, safeMidZ, deskW + 0.12, 0.08, 1.12, 0x2c1c1a);
      solid(cx, floorY + 0.44, safeMidZ, deskW + 0.1, 0.88, 1.1);
      // Dual monitors
      for (const s of [-0.46, 0.46]) {
        paint.add(cx + s, floorY + 1.16, safeMidZ, 0.64, 0.42, 0.07, INK);
        glow.add(cx + s, floorY + 1.16, safeMidZ - awaySign * 0.04, 0.56, 0.34, 0.03, SEA);
      }
      // Executive chair behind desk
      const chairZ = safeMidZ + awaySign * 0.85;
      paint.add(cx, floorY + 0.34, chairZ, 0.65, 0.52, 0.62, INK);
      paint.add(cx, floorY + 0.85, chairZ + awaySign * 0.25, 0.65, 0.75, 0.16, 0x232d42);
      // Side credenza & trophy/bookshelf
      paint.add(rightX - 0.25, floorY + 1.05, safeMidZ, 0.52, 2.1, Math.min(2.4, rd * 0.48), 0x3b2621);
      glow.add(rightX - 0.52, floorY + 1.6, safeMidZ, 0.04, 0.08, Math.min(2.0, rd * 0.4), BRASS);
      solid(rightX - 0.25, floorY + 1.05, safeMidZ, 0.52, 2.1, Math.min(2.4, rd * 0.48));
      break;
    }

    case 'conference': {
      // Long central conference table + chairs + giant glowing presentation wall display
      const tblW = Math.min(2.0, rw * 0.38);
      const tblD = Math.min(3.4, rd * 0.52);
      paint.add(cx, floorY + 0.42, safeMidZ, tblW, 0.08, tblD, 0x29364a);
      paint.add(cx, floorY + 0.21, safeMidZ, tblW * 0.45, 0.42, tblD * 0.72, INK);
      solid(cx, floorY + 0.42, safeMidZ, tblW, 0.84, tblD);
      const rows = Math.max(2, Math.min(4, Math.floor(tblD / 0.9)));
      for (let i = 0; i < rows; i++) {
        const rz = safeMidZ + (i - (rows - 1) * 0.5) * 0.85;
        for (const s of [-1, 1]) {
          paint.add(cx + s * (tblW * 0.5 + 0.38), floorY + 0.38, rz, 0.42, 0.68, 0.42, 0x3b5372);
        }
      }
      // Large presentation screen on side wall
      paint.add(sideX + 0.06, floorY + 1.5, safeMidZ, 0.1, 1.35, Math.min(2.8, rd * 0.52), INK);
      glow.add(sideX + 0.12, floorY + 1.5, safeMidZ, 0.04, 1.18, Math.min(2.6, rd * 0.48), 0x8ae8ff);
      break;
    }

    case 'studio_office': {
      // Paired developer / trading workstations along both side walls + server rack
      const stations = Math.max(1, Math.min(2, Math.floor((rd - 1.6) / 1.8)));
      for (const sx of [sideX + 0.4, rightX - 0.4]) {
        const inward = sx < cx ? 1 : -1;
        for (let i = 0; i < stations; i++) {
          const sz = safeMidZ + (i - (stations - 1) * 0.5) * 1.75;
          paint.add(sx, floorY + 0.39, sz, 0.82, 0.76, 1.38, 0x364258);
          paint.add(sx - inward * 0.22, floorY + 1.06, sz, 0.08, 0.45, 0.72, INK);
          glow.add(sx - inward * 0.16, floorY + 1.06, sz, 0.04, 0.36, 0.64, i % 2 === 0 ? SEA : CORAL);
          solid(sx, floorY + 0.42, sz, 0.82, 0.84, 1.38);
          paint.add(sx + inward * 0.68, floorY + 0.38, sz, 0.46, 0.72, 0.46, 0x202736);
        }
      }
      break;
    }

    case 'gym': {
      // Treadmills + weight bench + glowing wall mirror
      const unitCount = rw >= 5.2 ? 2 : 1;
      for (let i = 0; i < unitCount; i++) {
        const tx = cx + (i - (unitCount - 1) * 0.5) * 1.45;
        const tz = safeMidZ;
        paint.add(tx, floorY + 0.12, tz, 0.86, 0.22, 1.9, INK);
        paint.add(tx, floorY + 0.76, tz + awaySign * 0.78, 0.86, 1.1, 0.2, 0x3b485c);
        glow.add(tx, floorY + 1.15, tz + awaySign * 0.68, 0.58, 0.24, 0.06, SEA);
        solid(tx, floorY + 0.55, tz, 0.88, 1.1, 1.9);
      }
      // Weight rack & illuminated mirror on side wall
      paint.add(sideX + 0.28, floorY + 0.42, safeMidZ, 0.52, 0.84, Math.min(2.2, rd * 0.44), 0x232934);
      glass.add(sideX + 0.04, floorY + 1.55, safeMidZ, 0.05, 1.65, Math.min(2.6, rd * 0.52), 0xbff5ff);
      glow.add(sideX + 0.06, floorY + 2.4, safeMidZ, 0.05, 0.07, Math.min(2.6, rd * 0.52), SEA);
      solid(sideX + 0.28, floorY + 0.42, safeMidZ, 0.52, 0.84, Math.min(2.2, rd * 0.44));
      break;
    }

    case 'vip_club': {
      // Neon lounge cocktail bar + DJ booth + plush VIP booth sofa
      const barW = Math.min(2.6, rw * 0.45);
      paint.add(cx, floorY + 0.52, backZ - awaySign * 0.75, barW, 1.04, 0.82, 0x1e1330);
      glow.add(cx, floorY + 0.92, backZ - awaySign * 1.18, barW - 0.1, 0.1, 0.05, CORAL);
      glow.add(cx, floorY + 0.2, backZ - awaySign * 1.18, barW - 0.1, 0.08, 0.05, SEA);
      // Equalizer light blocks on DJ desk
      for (let i = -2; i <= 2; i++) {
        glow.add(cx + i * 0.34, floorY + 1.24, backZ - awaySign * 0.75, 0.2, 0.18 + (Math.abs(i) % 2) * 0.16, 0.2, i % 2 === 0 ? CORAL : SEA);
      }
      solid(cx, floorY + 0.55, backZ - awaySign * 0.75, barW, 1.1, 0.86);
      // Side velvet booth seating
      paint.add(sideX + 0.45, floorY + 0.38, safeMidZ, 0.9, 0.76, Math.min(2.5, rd * 0.46), 0x6f1e56);
      solid(sideX + 0.45, floorY + 0.38, safeMidZ, 0.9, 0.76, Math.min(2.5, rd * 0.46));
      break;
    }

    case 'library_study': {
      // Tall bookshelves along both sides + central reading desk with green banker's lamp
      for (const sx of [sideX + 0.24, rightX - 0.24]) {
        const len = Math.min(2.6, rd * 0.52);
        paint.add(sx, floorY + 1.12, safeMidZ, 0.46, 2.24, len, 0x4b2f23);
        // Colorful book rows
        for (let row = 0; row < 3; row++) {
          paint.add(sx + (sx < cx ? 0.14 : -0.14), floorY + 0.58 + row * 0.58, safeMidZ, 0.24, 0.26, len - 0.25, [0x9c3d4d, 0x2e6858, 0xc79246][row]);
        }
        solid(sx, floorY + 1.12, safeMidZ, 0.46, 2.24, len);
      }
      if (rw >= 4.4) {
        paint.add(cx, floorY + 0.4, safeMidZ, 1.5, 0.78, 0.92, 0x5c3928);
        glow.add(cx + 0.36, floorY + 0.94, safeMidZ, 0.28, 0.16, 0.18, 0x3fe089);
        solid(cx, floorY + 0.4, safeMidZ, 1.5, 0.78, 0.92);
      }
      break;
    }

    case 'penthouse_suite': {
      // Grand luxury centerpiece: emerald billiards table + velvet lounge + illuminated marble bar
      const poolW = Math.min(2.6, rw * 0.38);
      const poolD = Math.min(1.55, rd * 0.36);
      paint.add(cx, floorY + 0.44, safeMidZ, poolW, 0.82, poolD, 0x3b231d);
      paint.add(cx, floorY + 0.87, safeMidZ, poolW - 0.24, 0.08, poolD - 0.24, 0x1d7c59);
      glow.add(cx, floorY + fh - 0.45, safeMidZ, poolW - 0.2, 0.12, 0.38, BRASS);
      solid(cx, floorY + 0.45, safeMidZ, poolW, 0.9, poolD);
      // Luxury lounge sofa along side
      if (rw >= 6.2) {
        paint.add(sideX + 0.65, floorY + 0.36, safeMidZ, 1.1, 0.72, Math.min(3.0, rd * 0.52), 0x312848);
        paint.add(rightX - 0.55, floorY + 0.52, safeMidZ, 0.95, 1.04, Math.min(2.8, rd * 0.48), 0xf0ebe2);
        glow.add(rightX - 1.04, floorY + 0.92, safeMidZ, 0.05, 0.08, Math.min(2.4, rd * 0.42), BRASS);
        solid(sideX + 0.65, floorY + 0.36, safeMidZ, 1.1, 0.72, Math.min(3.0, rd * 0.52));
        solid(rightX - 0.55, floorY + 0.52, safeMidZ, 0.95, 1.04, Math.min(2.8, rd * 0.48));
      }
      break;
    }
  }
}

/**
 * Builds and mounts ONE complete floor (`floorIndex >= 0`) of a multi-story tower on demand.
 * - For `floorIndex === 0`: adds ONLY the 1F->2F staircase + 1F elevator landing frame/doors (since 1F walls/lobby are static).
 * - For `floorIndex >= 1`: builds floor slab (with stairwell + elevator cutouts), panoramic perimeter walls,
 *   interior corridor & room partitions, interactive SwingDoors, distinct room furnishings, elevator landing doors,
 *   and next-floor switchback staircase (or top-floor safety railings + penthouse ceiling).
 */
export function mountTowerFloor(
  tower: TowerMeta,
  floorIndex: number,
  scene: THREE.Scene,
  physics: PhysicsWorld,
  cameraObstacles: Set<number>
): MountedFloor {
  const plan = computeFloorPlan(tower, floorIndex);
  const transform = makeFrame(tower.origin, tower.yaw);
  const paint = new BoxBatch(transform);
  const glow = new BoxBatch(transform);
  const glass = new BoxBatch(transform);
  const bodies: RAPIER.RigidBody[] = [];
  const colliderHandles: number[] = [];
  const doors: SwingDoor[] = [];
  const extraMeshes: THREE.Object3D[] = [];

  const solid = (x: number, y: number, z: number, w: number, h: number, d: number, turn = 0, pitch = 0) => {
    if (w <= 0.005 || h <= 0.005 || d <= 0.005) return;
    const p = new THREE.Vector3(x, y, z).applyMatrix4(transform);
    const { body, collider } = physics.createStaticBox(p.x, p.y, p.z, w * 0.5, h * 0.5, d * 0.5, tower.yaw + turn, pitch);
    bodies.push(body);
    colliderHandles.push(collider.handle);
    cameraObstacles.add(collider.handle);
  };

  const { floorY, floorHeight: fh, width: fw, depth: fd, isTopFloor, isRotunda } = plan;
  const { core, accent } = tower;

  // Elevator hoistway landing doors (animated sliding metallic panels + solid blocker when closed)
  const elevDoorW = 1.72;
  const elevDoorH = 2.48;
  const panelW = elevDoorW * 0.5 - 0.02;
  const hoistGeo = new THREE.BoxGeometry(panelW, elevDoorH, 0.09);
  const hoistwayLeftClosedX = core.elevCenterX - elevDoorW * 0.25;
  const hoistwayRightClosedX = core.elevCenterX + elevDoorW * 0.25;

  const makeHoistPanel = (lx: number): THREE.Mesh => {
    const m = new THREE.Mesh(hoistGeo, SHARED_HOIST_DOOR_MAT);
    const wp = new THREE.Vector3(lx, floorY + elevDoorH * 0.5, core.elevDoorZ - 0.04).applyMatrix4(transform);
    m.position.copy(wp);
    m.rotation.y = tower.yaw;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    extraMeshes.push(m);
    return m;
  };
  const hoistwayLeft = makeHoistPanel(hoistwayLeftClosedX);
  const hoistwayRight = makeHoistPanel(hoistwayRightClosedX);

  const blockerPos = new THREE.Vector3(core.elevCenterX, floorY + elevDoorH * 0.5, core.elevDoorZ).applyMatrix4(transform);
  const blockerBox = physics.createStaticBox(
    blockerPos.x,
    blockerPos.y,
    blockerPos.z,
    elevDoorW * 0.5,
    elevDoorH * 0.5,
    0.09,
    tower.yaw
  );
  bodies.push(blockerBox.body);
  colliderHandles.push(blockerBox.collider.handle);
  cameraObstacles.add(blockerBox.collider.handle);

  // Elevator door surround frame, glowing floor number indicator & call button
  const elevSideW = Math.max(0.15, (core.elevHole.x1 - core.elevHole.x0 - elevDoorW) * 0.5);
  for (const s of [-1, 1]) {
    const sx = s < 0 ? core.elevHole.x0 + elevSideW * 0.5 : core.elevHole.x1 - elevSideW * 0.5;
    paint.add(sx, floorY + fh * 0.5, core.elevDoorZ, elevSideW, fh, 0.18, INK);
    solid(sx, floorY + fh * 0.5, core.elevDoorZ, elevSideW, fh, 0.18);
  }
  paint.add(core.elevCenterX, floorY + (elevDoorH + fh) * 0.5, core.elevDoorZ, elevDoorW, fh - elevDoorH, 0.18, INK);
  solid(core.elevCenterX, floorY + (elevDoorH + fh) * 0.5, core.elevDoorZ, elevDoorW, fh - elevDoorH, 0.18);
  // Glowing brass elevator trim + call button
  glow.add(core.elevCenterX, floorY + elevDoorH + 0.16, core.elevDoorZ + 0.1, 0.62, 0.18, 0.04, BRASS);
  glow.add(core.elevHole.x1 - 0.22, floorY + 1.28, core.elevDoorZ + 0.11, 0.12, 0.22, 0.05, SEA);
  // Side & rear elevator shaft enclosure walls
  paint.add(core.elevHole.x0, floorY + fh * 0.5, core.elevCenterZ, 0.16, fh, core.elevHole.z1 - core.elevHole.z0, 0x2b344b);
  paint.add(core.elevHole.x1, floorY + fh * 0.5, core.elevCenterZ, 0.16, fh, core.elevHole.z1 - core.elevHole.z0, 0x2b344b);
  paint.add(core.elevCenterX, floorY + fh * 0.5, core.elevHole.z0, core.elevHole.x1 - core.elevHole.x0, fh, 0.16, 0x2b344b);
  solid(core.elevHole.x0, floorY + fh * 0.5, core.elevCenterZ, 0.16, fh, core.elevHole.z1 - core.elevHole.z0);
  solid(core.elevHole.x1, floorY + fh * 0.5, core.elevCenterZ, 0.16, fh, core.elevHole.z1 - core.elevHole.z0);
  solid(core.elevCenterX, floorY + fh * 0.5, core.elevHole.z0, core.elevHole.x1 - core.elevHole.x0, fh, 0.16);

  // Staircase connecting this floor UP to next floor (if not Top Floor)
  if (!isTopFloor) {
    buildSwitchbackStaircase(core, floorY, fh, paint, glow, glass, solid, accent, floorIndex === 0);
  }

  // Stairwell perimeter enclosure walls (West, North, East) so players stay cleanly inside the stairwell
  const sh = core.stairHole;
  const swLen = sh.z1 - sh.z0;
  const swMidZ = (sh.z0 + sh.z1) * 0.5;
  paint.add(sh.x0, floorY + fh * 0.5, swMidZ, 0.16, fh, swLen, 0x323b54);
  paint.add(sh.x1, floorY + fh * 0.5, swMidZ, 0.16, fh, swLen, 0x323b54);
  paint.add((sh.x0 + sh.x1) * 0.5, floorY + fh * 0.5, sh.z0, sh.x1 - sh.x0, fh, 0.16, 0x323b54);
  solid(sh.x0, floorY + fh * 0.5, swMidZ, 0.16, fh, swLen);
  solid(sh.x1, floorY + fh * 0.5, swMidZ, 0.16, fh, swLen);
  solid((sh.x0 + sh.x1) * 0.5, floorY + fh * 0.5, sh.z0, sh.x1 - sh.x0, fh, 0.16);

  // For Ground Floor (floorIndex === 0), lobby walls & floor already exist in BuildingInteriors!
  if (floorIndex >= 1) {
    const hx = fw * 0.5;
    const hz = fd * 0.5;

    // 1. Walkable Floor Slab with exact cutouts for Stairwell + Elevator Shaft!
    const slabRects = subtractRects({ x0: -hx, x1: hx, z0: -hz, z1: hz }, [core.stairHole, core.elevHole]);
    for (const r of slabRects) {
      const rw = r.x1 - r.x0;
      const rd = r.z1 - r.z0;
      const rx = (r.x0 + r.x1) * 0.5;
      const rz = (r.z0 + r.z1) * 0.5;
      paint.add(rx, floorY - 0.08, rz, rw, 0.16, rd, 0x3e4963);
      solid(rx, floorY - 0.08, rz, rw, 0.16, rd);
    }

    // For Pegassi Rotunda: extend subtle curved balcony rim deck out to circular glass radius so zero void shows
    if (isRotunda) {
      const rimColor = 0x45536d;
      const ext = 3.8;
      paint.add(0, floorY - 0.09, hz + ext * 0.5, fw * 0.72, 0.14, ext, rimColor);
      paint.add(0, floorY - 0.09, -hz - ext * 0.5, fw * 0.72, 0.14, ext, rimColor);
      paint.add(hx + ext * 0.5, floorY - 0.09, 0, ext, 0.14, fd * 0.72, rimColor);
      paint.add(-hx - ext * 0.5, floorY - 0.09, 0, ext, 0.14, fd * 0.72, rimColor);
    }

    // Top Floor: close off the unused Left stairwell half with a glass & brass safety railing + full ceiling!
    if (isTopFloor) {
      const railW = (sh.x1 - sh.x0) * 0.5;
      const railX = sh.x0 + railW * 0.5;
      paint.add(railX, floorY + 0.52, sh.z1, railW, 0.08, 0.08, BRASS);
      paint.add(railX, floorY + 1.04, sh.z1, railW, 0.08, 0.1, BRASS);
      glass.add(railX, floorY + 0.54, sh.z1, railW - 0.08, 0.94, 0.04, 0x8ad8ff);
      solid(railX, floorY + 0.55, sh.z1, railW, 1.1, 0.12);
      // Full enclosed penthouse ceiling
      paint.add(0, floorY + fh + 0.06, 0, fw, 0.14, fd, 0x2f2d45);
      solid(0, floorY + fh + 0.06, 0, fw, 0.14, fd);
    }

    // 2. Panoramic Exterior Perimeter Walls (sill + header + mullions + translucent glass view of Vice City!)
    const addWindowedWall = (x: number, z: number, span: number, yaw: number) => {
      const sillH = 0.86;
      const headH = 0.52;
      const winH = Math.max(1.2, fh - sillH - headH);
      const winY = floorY + sillH + winH * 0.5;
      const wallCol = tower.kind === 'office' ? 0x9aa8bd : 0xc7bea9;
      paint.add(x, floorY + sillH * 0.5, z, span, sillH, 0.18, wallCol, yaw);
      paint.add(x, floorY + fh - headH * 0.5, z, span, headH, 0.18, wallCol, yaw);
      glass.add(x, winY, z, span - 0.2, winH, 0.04, 0x7bc8eb, yaw);
      const bays = Math.max(2, Math.round(span / 4.2));
      const dx = Math.cos(yaw);
      const dz = -Math.sin(yaw);
      for (let i = 0; i <= bays; i++) {
        const u = -span * 0.5 + (i / bays) * span;
        paint.add(x + dx * u, winY, z + dz * u, 0.34, winH, 0.22, INK, yaw);
      }
      // Single continuous solid collider along perimeter wall
      solid(x, floorY + fh * 0.5, z, span, fh, 0.22, yaw);
    };
    addWindowedWall(0, hz, fw, 0);
    addWindowedWall(0, -hz, fw, Math.PI);
    addWindowedWall(hx, 0, fd, Math.PI * 0.5);
    addWindowedWall(-hx, 0, fd, -Math.PI * 0.5);

    // 3. Carpeted Main Corridor & Elevator Vestibule Trim + Lighting
    const corrMidZ = (plan.corridorZ0 + plan.corridorZ1) * 0.5;
    const corrD = plan.corridorZ1 - plan.corridorZ0;
    paint.add(0, floorY + 0.018, corrMidZ, fw - 0.3, 0.024, corrD - 0.12, tower.kind === 'office' ? 0x2b3e57 : 0x522a46);
    paint.add(0, floorY + 0.025, corrMidZ, fw - 0.6, 0.02, Math.max(0.6, corrD - 0.72), accent);
    paint.add(
      (core.stairHole.x1 + core.elevHole.x1) * 0.5,
      floorY + 0.018,
      (core.elevDoorZ + plan.corridorZ0) * 0.5,
      core.elevHole.x1 - core.stairHole.x1,
      0.024,
      plan.corridorZ0 - core.elevDoorZ,
      0x34425c
    );
    // Corridor ceiling light bars
    const lightCount = Math.max(2, Math.round(fw / 6.5));
    for (let i = 0; i < lightCount; i++) {
      const lx = -hx + 1.8 + ((fw - 3.6) * (i + 0.5)) / lightCount;
      glow.add(lx, floorY + fh - 0.08, corrMidZ, 1.8, 0.06, 0.24, CREAM);
    }
    glow.add(core.elevCenterX, floorY + fh - 0.08, core.elevDoorZ + 1.2, 1.5, 0.06, 0.28, CREAM);

    // 4. Build Room Partitions, Doorways, Interactive SwingDoors, and Distinct Room Furniture!
    const dw = 1.62;
    const dh = Math.min(2.44, fh - 0.25);
    const wallMatColor = tower.kind === 'office' ? 0xb4c0d2 : 0xd3c7b4;
    const doorColors = [0x6e4736, 0x3b5875, 0x7c3e4f, 0x36594f, 0x53456e];

    const addPartitionWithDoor = (x0: number, x1: number, z: number, doorX: number, doorYaw: number, roomIdx: number) => {
      const leftLen = doorX - dw * 0.5 - x0;
      const rightLen = x1 - (doorX + dw * 0.5);
      if (leftLen > 0.04) {
        paint.add(x0 + leftLen * 0.5, floorY + fh * 0.5, z, leftLen, fh, 0.16, wallMatColor);
        solid(x0 + leftLen * 0.5, floorY + fh * 0.5, z, leftLen, fh, 0.16);
      }
      if (rightLen > 0.04) {
        paint.add(doorX + dw * 0.5 + rightLen * 0.5, floorY + fh * 0.5, z, rightLen, fh, 0.16, wallMatColor);
        solid(doorX + dw * 0.5 + rightLen * 0.5, floorY + fh * 0.5, z, rightLen, fh, 0.16);
      }
      // Header above door
      if (fh - dh > 0.05) {
        paint.add(doorX, floorY + (dh + fh) * 0.5, z, dw, fh - dh, 0.16, wallMatColor);
        solid(doorX, floorY + (dh + fh) * 0.5, z, dw, fh - dh, 0.16);
      }
      // Door jamb trim & glowing room-number plate
      for (const s of [-1, 1]) {
        paint.add(doorX + s * (dw * 0.5 + 0.06), floorY + dh * 0.5, z, 0.11, dh, 0.24, INK);
      }
      paint.add(doorX, floorY + dh + 0.04, z, dw + 0.22, 0.09, 0.24, INK);
      glow.add(doorX, floorY + dh + 0.18, z + (doorYaw === 0 ? 0.11 : -0.11), 0.42, 0.14, 0.04, accent);

      // Interactive two-way pushable SwingDoor!
      const leaf = buildInteriorDoorLeaf(scene, dw, dh, doorColors[(tower.id + floorIndex + roomIdx) % doorColors.length]);
      const center = new THREE.Vector3(doorX, floorY, z).applyMatrix4(transform);
      const door = new SwingDoor(physics, center, tower.yaw + doorYaw, dw, dh, leaf);
      doors.push(door);
      colliderHandles.push(door.collider.handle);
      cameraObstacles.add(door.collider.handle);
    };

    // Track interior vertical divider walls between adjacent rooms so each divider is created only once
    const addedDividers = new Set<string>();
    const addDivider = (x: number, z0: number, z1: number) => {
      if (Math.abs(x) >= hx - 0.22) return;
      if (Math.abs(x - core.stairHole.x0) < 0.15 || Math.abs(x - core.stairHole.x1) < 0.15) return;
      if (Math.abs(x - core.elevHole.x0) < 0.15 || Math.abs(x - core.elevHole.x1) < 0.15) return;
      const key = `${Math.round(x * 10)}_${Math.round(z0 * 10)}_${Math.round(z1 * 10)}`;
      if (addedDividers.has(key)) return;
      addedDividers.add(key);
      paint.add(x, floorY + fh * 0.5, (z0 + z1) * 0.5, 0.16, fh, z1 - z0, wallMatColor);
      solid(x, floorY + fh * 0.5, (z0 + z1) * 0.5, 0.16, fh, z1 - z0);
    };

    plan.rooms.forEach((room, idx) => {
      const doorWallZ = room.doorWall === 'z0' ? room.rect.z0 : room.rect.z1;
      addPartitionWithDoor(room.rect.x0, room.rect.x1, doorWallZ, room.doorX, room.doorYaw, idx);
      addDivider(room.rect.x0, room.rect.z0, room.rect.z1);
      addDivider(room.rect.x1, room.rect.z0, room.rect.z1);
      addRoomFurniture(room, floorY, fh, accent, paint, glow, glass, solid);
    });
  }

  const paintMesh = paint.build(scene, SHARED_PAINT, false);
  const glowMesh = glow.build(scene, SHARED_GLOW, false);
  const glassMesh = glass.build(scene, SHARED_GLASS, false);
  if (paintMesh) extraMeshes.push(paintMesh);
  if (glowMesh) extraMeshes.push(glowMesh);
  if (glassMesh) extraMeshes.push(glassMesh);

  return {
    floorIndex,
    plan,
    meshes: extraMeshes,
    bodies,
    colliderHandles,
    doors,
    hoistwayLeft,
    hoistwayRight,
    hoistwayBlocker: blockerBox.collider,
    hoistwayLeftClosedX,
    hoistwayRightClosedX,
    dispose(sc: THREE.Scene, ph: PhysicsWorld, camObs: Set<number>): void {
      for (const d of doors) {
        camObs.delete(d.collider.handle);
        d.dispose(sc, ph);
      }
      for (const h of colliderHandles) camObs.delete(h);
      for (const b of bodies) {
        if (ph.world.getRigidBody(b.handle)) ph.world.removeRigidBody(b);
      }
      for (const m of extraMeshes) {
        sc.remove(m);
        if ((m as THREE.InstancedMesh).isInstancedMesh) {
          (m as THREE.InstancedMesh).dispose();
        }
      }
      hoistGeo.dispose();
    },
  };
}
