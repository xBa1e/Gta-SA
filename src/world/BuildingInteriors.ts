import * as THREE from 'three';
import type { DoorPush } from '../entities/PushArm';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { getTerrainHeight } from './TerrainHeight';
import { SwingDoor } from './SwingDoor';
import {
  computeCoreLayout,
  computeFloorElevations,
  getFloorDimensions,
  mountTowerFloor,
  subtractRects,
  type BuildingKind,
  type MountedFloor,
  type TowerMeta,
} from './UpperFloorBuilder';
import {
  ElevatorSystem,
  type ElevatorHUDState,
  type ElevatorStepResult,
} from './ElevatorSystem';

export type RoomKind = BuildingKind;

export interface RoomSpec {
  name: string;
  kind: RoomKind;
  width: number;
  depth: number;
  height: number;
  facade: THREE.Material;
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  totalHeight?: number;
  floorHeight?: number;
  setbackHeight?: number;
  setbackWidth?: number;
  setbackDepth?: number;
}

export interface LocationInfo {
  buildingName: string;
  floorIndex: number;
  floorCount: number;
  roomLabel: string | null;
}

interface Room {
  name: string;
  origin: THREE.Vector3;
  yaw: number;
  width: number;
  depth: number;
  height: number;
  totalHeight: number;
  kind: RoomKind;
  details: THREE.InstancedMesh;
  accents: THREE.InstancedMesh;
  door: SwingDoor;
  tower?: TowerMeta;
}

interface ActiveTowerRuntime {
  room: Room;
  tower: TowerMeta;
  mounted: Map<number, MountedFloor>;
  elevator: ElevatorSystem;
}

const cube = new THREE.BoxGeometry();
const ink = 0x172038;
const brass = 0xffc358;
const cream = 0xffedc4;
const sea = 0x45e7d3;
const paint = new THREE.MeshStandardMaterial({ roughness: .77, emissive: 0x15101d });
const glow = new THREE.MeshBasicMaterial();
const unit = new THREE.Vector3(1, 1, 1);
const up = new THREE.Vector3(0, 1, 0);
const frame = (p: THREE.Vector3, yaw: number) =>
  new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(up, yaw), unit);

class Boxes {
  private pieces: { matrix: THREE.Matrix4; color: number }[] = [];

  constructor(private transform = new THREE.Matrix4()) {}

  add(x: number, y: number, z: number, w: number, h: number, d: number, color: number, yaw = 0): void {
    const matrix = frame(new THREE.Vector3(x, y, z), yaw).scale(new THREE.Vector3(w, h, d));
    this.pieces.push({ matrix: matrix.premultiply(this.transform), color });
  }

  append(box: Boxes): void {
    this.pieces.push(...box.pieces);
  }

  build(scene: THREE.Scene, material: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(cube, material, this.pieces.length);
    this.pieces.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new THREE.Color(color));
    });
    mesh.castShadow = mesh.receiveShadow = material !== glow;
    scene.add(mesh);
    return mesh;
  }
}

export class BuildingInteriors {
  readonly rooms: Room[] = [];
  private batches = new Map<THREE.Material, Boxes>();
  private cameraObstacles = new Set<number>();
  private cameraLimit = Infinity;
  private activeTower: ActiveTowerRuntime | null = null;
  private isDriving = false;
  pushing = false;
  pushSpeed = 0;
  elevatorStep: ElevatorStepResult | null = null;
  elevatorArrived = false;

  constructor(private scene: THREE.Scene, private physics: PhysicsWorld) {}

  private batch(material: THREE.Material, boxes: Boxes): void {
    if (!this.batches.has(material)) this.batches.set(material, new Boxes());
    this.batches.get(material)!.append(boxes);
  }

  finish(): void {
    this.batches.forEach((boxes, material) => boxes.build(this.scene, material));
    this.batches.clear();
  }

  setDriving(driving: boolean): void {
    this.isDriving = driving;
    if (driving && this.activeTower) {
      this.unmountActiveTower();
    }
  }

  // All openings, colliders, furnishings and door hinges share one local frame.
  // +Z points out to the street. Multi-story buildings keep ceiling cutouts for stairs & elevator.
  add(group: THREE.Group, spec: RoomSpec): void {
    const { width: w, depth: d, height: h, kind, name } = spec;
    const origin = new THREE.Vector3(spec.x, spec.y, spec.z).applyQuaternion(group.quaternion).add(group.position);
    const yaw = group.rotation.y + (spec.yaw ?? 0);
    const transform = frame(origin, yaw);
    const facade = new Boxes(transform), trim = new Boxes(transform), lights = new Boxes(transform);
    const inside = new Boxes(transform);
    const solid = (x: number, y: number, z: number, width: number, height: number, depth: number, turn = 0) => {
      const p = new THREE.Vector3(x, y, z).applyMatrix4(transform);
      const { collider } = this.physics.createStaticBox(p.x, p.y, p.z, width/2, height/2, depth/2, yaw+turn);
      this.cameraObstacles.add(collider.handle);
    };
    const round = kind === 'rotunda';
    const garage = kind === 'garage';
    const tiny = kind === 'lookout';
    const accent = kind === 'office' ? sea : kind === 'cabin' || round ? brass : 0xff5587;

    // Multi-story tower descriptor (zero upper-floor geometry allocated until player approaches!)
    let tower: TowerMeta | undefined;
    const totalHeight = spec.totalHeight ?? h;
    if (!garage && !tiny && kind !== 'cabin' && totalHeight > h + 2.6 && w >= 12 && d >= 12) {
      const floorYs = computeFloorElevations(h, totalHeight, spec.floorHeight ?? (kind === 'office' ? 3.8 : 3.6));
      if (floorYs.length >= 2) {
        const minW = round ? 18.4 : Math.min(w - 0.45, (spec.setbackWidth ?? w) - 0.35);
        const minD = round ? 18.4 : Math.min(d - 0.45, (spec.setbackDepth ?? d) - 0.35);
        tower = {
          id: this.rooms.length + 1,
          name,
          kind,
          origin: origin.clone(),
          yaw,
          baseWidth: w,
          baseDepth: d,
          lobbyHeight: h,
          totalHeight,
          setbackHeight: spec.setbackHeight,
          setbackWidth: spec.setbackWidth,
          setbackDepth: spec.setbackDepth,
          floorYs,
          core: computeCoreLayout(minW, minD),
          accent,
        };
      }
    }

    const front = d/2;
    const wall = (x: number, y: number, z: number, width: number, height: number, turn = 0) => {
      facade.add(x, y, z, width, height, .22, 0xffffff, turn);
      solid(x, y, z, width, height, .22, turn);
      // Interior lining hides the outdoor storefront texture.
      inside.add(x - Math.sin(turn)*.112, y, z - Math.cos(turn)*.112, width, height, .018, 0xb9c6d8, turn);
    };
    const span = round ? d*Math.tan(Math.PI/16) : w;
    const dw = tiny ? 1.42 : 1.92;
    const dh = Math.min(2.65, h-.1);
    const sideW = (span-dw)/2;
    for (const side of [-1, 1]) wall(side*(dw+sideW)/2, h/2, front, sideW, h);
    wall(0, (dh+h)/2, front, dw, h-dh);
    if (round) {
      for (let i = 1; i < 16; i++) {
        const turn = i*Math.PI/8;
        wall(front*Math.sin(turn), h/2, front*Math.cos(turn), span+.04, h, turn);
      }
      // Ground floor circular slab
      const floorSlab = new THREE.Mesh(
        new THREE.CylinderGeometry(front/Math.cos(Math.PI/16), front/Math.cos(Math.PI/16), .1, 16),
        paint.clone()
      );
      floorSlab.material.color.setHex(0x536580);
      floorSlab.rotation.y = Math.PI/16;
      floorSlab.position.copy(origin);
      floorSlab.position.y -= 0.025;
      this.scene.add(floorSlab);
      if (!tower) {
        const ceilSlab = floorSlab.clone();
        ceilSlab.material = paint.clone();
        (ceilSlab.material as THREE.MeshStandardMaterial).color.setHex(0x353149);
        ceilSlab.position.y = origin.y + h;
        this.scene.add(ceilSlab);
      }
    } else if (!garage) {
      wall(0, h/2, -front, w, h, Math.PI);
      for (const sign of [-1, 1]) wall(sign*w/2, h/2, 0, d, h, sign*Math.PI/2);
      inside.add(0, -.03, 0, w, .11, d, kind === 'cabin' ? 0x9a6250 : 0x4a556e);
      if (!tower) inside.add(0, h, 0, w, .1, d, 0x353149);
    }

    if (tower) {
      // Pierced 1F ceiling: exact cutouts for both the stairwell and the elevator shaft!
      const ceilHalfW = round ? 14.2 : w / 2;
      const ceilHalfD = round ? 14.2 : d / 2;
      const ceilRects = subtractRects(
        { x0: -ceilHalfW, x1: ceilHalfW, z0: -ceilHalfD, z1: ceilHalfD },
        [tower.core.stairHole, tower.core.elevHole]
      );
      for (const r of ceilRects) {
        const rw = r.x1 - r.x0;
        const rd = r.z1 - r.z0;
        const rx = (r.x0 + r.x1) * 0.5;
        const rz = (r.z0 + r.z1) * 0.5;
        inside.add(rx, h, rz, rw, 0.1, rd, 0x353149);
        solid(rx, h + 0.05, rz, rw, 0.14, rd);
      }
    } else {
      solid(0, h+.05, 0, w, .14, d);
    }
    if (kind === 'cabin' || tiny) solid(0, -.07, 0, w, .14, d);
    for (const side of [-1, 1]) {
      trim.add(side*(dw/2+.08), dh/2, front, .16, dh, .38, ink);
      lights.add(side*(dw/2+.08), dh/2, front, .055, dh, .4, accent);
    }
    trim.add(0, dh+.04, front, dw+.34, .12, .4, ink);
    lights.add(0, dh+.04, front, dw+.25, .055, .42, cream);
    if (!tiny) {
      // A small stepped marquee marks a working entrance from both sides.
      for (let i = -2; i <= 2; i++) lights.add(i*.15, dh+.21+Math.abs(i)*.1, front, .15,.11,.28, brass);
      for (const side of [-1,1]) {
        trim.add(side*1.57, 1.54, front+.19, .3,.95,.21, ink);
        lights.add(side*1.57, 1.54, front+.31, .17,.72,.08, cream);
      }
    }
    const pieces = new Boxes();
    pieces.add(dw/2, dh/2, 0, dw-.03, dh-.03,.105, ink);
    pieces.add(dw/2, dh*.69, 0, dw-.24, dh*.5,.113, 0x32708b);
    pieces.add(dw/2, dh*.72, 0, .065, dh*.44,.13, ink);
    pieces.add(dw/2, dh*.22, 0, dw-.25, dh*.28,.118, 0x964551);
    pieces.add(dw/2, .16, 0, dw-.24,.11,.13, brass);
    pieces.add(dw/2, 1.32, 0, dw-.17,.17,.15, ink);
    pieces.add(dw/2, 1.32, 0, dw-.28,.086,.24, brass);
    const leaf = pieces.build(this.scene, paint);
    const center = new THREE.Vector3(0,0,front).applyMatrix4(transform);
    const door = new SwingDoor(this.physics, center, yaw, dw, dh, leaf);
    this.cameraObstacles.add(door.collider.handle);
    this.batch(spec.facade, facade);
    this.batch(paint, trim);
    this.batch(glow, lights);

    // Furnished ground floors. Keep the centre line, stair entry & elevator landing completely clear!
    const light = new Boxes(transform);
    if (!garage) {
      const wide = w >= 10;
      const rugW = Math.min(tower ? 5.4 : 8, w*.58);
      const rugD = tower ? Math.min(d*.38, 6.2) : d*.52;
      const rugZ = tower ? Math.min(d*.16, 2.8) : 0;
      inside.add(0, .035, rugZ, rugW, .013, rugD, ink);
      inside.add(0, .046, rugZ, rugW-.22, .012, rugD-.22, accent);
      inside.add(0, .056, rugZ, rugW-.38, .012, rugD-.38, kind === 'office' ? 0x214466 : 0x60324c);
      const rear = -front+.19;
      const scale = Math.min(.46, (h-.3)/9, (span-.6)/19);
      const middle = h*.55;
      if (wide && kind !== 'cabin') {
        // Stepped brass inlay, floor joints, cornices and fluted wall lights.
        for (let i=-5; i<=5; i++) {
          const x = (5-Math.abs(i))*.31;
          for (const sign of [-1,1]) {
            if (sign<0 && !x) continue;
            inside.add(x*sign,.064,rugZ+i*.31,.32,.006,.32,brass);
            if (x>.65) inside.add((x-.62)*sign,.065,rugZ+i*.31,.31,.006,.31,accent);
          }
        }
        for (let i=-4; i<=4; i++) {
          const len = round ? .79 : .98;
          inside.add(i*w/10,.026,0,.045,.004,d*len,0x37415c);
          inside.add(0,.026,i*d/10,w*len,.004,.045,0x37415c);
        }
        if (!round) {
          inside.add(0,.59,rear,w-.25,1.18,.1,ink);
          light.add(0,1.18,rear+.06,w-.25,.055,.035,brass);
          inside.add(0,h-.2,rear,w-.25,.4,.12,ink);
          light.add(0,h-.38,rear+.06,w-.25,.065,.05,accent);
          for (const side of [-1,1]) {
            const count = Math.floor((w/2-4.5)/3.5);
            for (let k=0;k<count;k++) {
              const x = side*(4.5+(k+.5)*(w/2-4.5)/count);
              inside.add(x,h/2,rear+.05,1.16,h,.16,0x333351);
              for (const edge of [-1,1]) inside.add(x+edge*.42,h/2,rear+.15,.08,h,.06,brass);
              light.add(x,h*.57,rear+.17,.24,h*.43,.09,cream);
              light.add(x,h*.57,rear+.17,.5,h*.27,.08,cream);
            }
          }
        }
        if (!tower) {
          for (const side of [-1,1]) {
            inside.add(side*3.8,h-.17,0,.66,.34,d*.74,ink);
            light.add(side*3.8,h-.36,0,.14,.055,d*.73,accent);
            light.add(0,h-.09,side*3.1,6.9,.06,.13,cream);
          }
        } else {
          // Clean central ceiling strip avoiding the stair & elevator voids
          light.add(0, h-.09, rugZ, 4.2, .06, .16, cream);
        }
      }
      // Block-print seascape. The same palette appears on the rug and reception desk.
      inside.add(0, middle, rear, 19*scale, 8*scale,.12, ink);
      for (let i=0; i<7; i++) {
        light.add(0, middle+(3-i)*scale, rear+.07, 18*scale, scale,.04,
          [0x524791,0x9c58a4,0xea6390,0xff9371,0x3988a5,0x255482,0x242945][i]);
      }
      for (const [i, width] of [[0, 3], [1, 4], [2, 3], [-1, 2], [-2, 1]]) {
        light.add(-scale*2, middle+i*scale, rear+.1, width*scale, scale*.94,.035, i<0 ? brass : cream);
      }
      for (let i=0; i<7; i++) {
        const levels = [2,3,4,5,4,3,3][i];
        light.add((i+2)*scale, middle+scale*(-3.5+levels/2), rear+.11, scale, levels*scale,.04, ink);
      }
      for (const side of [-1,1]) {
        if (!tower) light.add(side*w*.23, h-.075, 0, .17,.07,d*.64, cream);
        if (!tiny) {
          const px = tower ? side * Math.min(w * 0.34, 4.6) : side*Math.min(8, w*.36);
          const pz = tower ? front - 1.55 : -d*.26;
          inside.add(px,.4,pz, .75,.8,.75, ink);
          inside.add(px,.78,pz,.84,.12,.84, brass);
          for (let j=-1; j<=1; j++) inside.add(px+j*.29,1.23,pz,.26,1.4-Math.abs(j)*.52,.4, j===0 ? 0x277355 : 0x51bd81);
          solid(px,.68,pz,.8,1.36,.8);
        }
      }
      if (wide) {
        const deskW = tower ? 4.4 : 5;
        const desk = tower ? Math.max(-5.1, Math.min(-4.1, tower.core.elevDoorZ - 1.5)) : -d*.25;
        inside.add(0,.58,desk,deskW,1.1,1.1,0x573842);
        inside.add(0,1.15,desk,deskW+0.2,.12,1.25,cream);
        light.add(0,.87,desk+.56,deskW-0.2,.065,.04,accent);
        solid(0,.6,desk,deskW+0.2,1.2,1.25);
        for (const side of [-1,1]) {
          const sx = tower ? side*Math.min(9.5, w*.39) : side*Math.min(9,w*.34);
          const sz = tower ? Math.min(d*.27, front - 2.35) : d*.13;
          const sofaLen = tower ? 3.0 : 3.6;
          inside.add(sx,.33,sz,1.32,.58,sofaLen,ink);
          inside.add(sx+side*.53,.82,sz,.32,1.05,sofaLen,accent);
          for (let k=-1; k<=1; k++) inside.add(sx,.66,sz+k*(sofaLen*0.32),1.15,.23,sofaLen*0.3,accent);
          solid(sx,.57,sz,1.32,1.14,sofaLen);
          // Freestanding pixel lamps and a matching screen on the counter.
          if (!tower) {
            inside.add(sx,1.05,sz+2.28,.12,2.1,.12,brass);
            light.add(sx,2.04,sz+2.28,.67,.65,.67,cream);
          }
          inside.add(side*1.4,1.43,desk,.63,.43,.1,ink);
          light.add(side*1.4,1.43,desk+.06,.54,.35,.03,sea);
        }
      }
    } else {
      inside.add(0, 3.8, front-.15, w,.28,.1, accent);
      light.add(0, 4.6, front-.18, w*.8,.14,.1, cream);
    }
    const details = inside.build(this.scene, paint);
    const accents = light.build(this.scene, glow);
    this.rooms.push({
      name,
      origin,
      yaw,
      width: w,
      depth: d,
      height: h,
      totalHeight,
      kind,
      details,
      accents,
      door,
      tower,
    });
  }

  // Raised buildings use a walkable incline with its high edge flush to the porch.
  porch(group: THREE.Group, deckW: number, deckD: number, top: number, run: number, material: THREE.Material): void {
    const yaw = group.rotation.y;
    const point = (x: number, y: number, z: number) =>
      new THREE.Vector3(x,y,z).applyQuaternion(group.quaternion).add(group.position);
    const deck = point(0,top-.16,0);
    const floor = this.physics.createStaticBox(deck.x,deck.y,deck.z, deckW/2,.16,deckD/2,yaw);
    this.cameraObstacles.add(floor.collider.handle);
    const foot = point(0,0,deckD/2+run);
    const rise = group.position.y + top - getTerrainHeight(foot.x,foot.z) + .06;
    const slope = Math.atan2(rise,run);
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(2.35,.22,Math.hypot(run,rise)), material);
    ramp.position.set(0, top-rise/2-.11*Math.cos(slope), deckD/2+run/2-.11*Math.sin(slope));
    ramp.rotation.x = slope;
    ramp.receiveShadow = true;
    group.add(ramp);
    const mid = point(0,ramp.position.y,ramp.position.z);
    this.physics.createStaticBox(mid.x,mid.y,mid.z,1.175,.11,Math.hypot(run,rise)/2,yaw,slope);
  }

  private toBuildingLocal(r: Room, pos: THREE.Vector3): { lx: number; ly: number; lz: number } {
    const x = pos.x - r.origin.x;
    const z = pos.z - r.origin.z;
    const s = Math.sin(r.yaw);
    const c = Math.cos(r.yaw);
    return { lx: x * c - z * s, ly: pos.y - r.origin.y, lz: x * s + z * c };
  }

  private findFloorIndex(tower: TowerMeta, localY: number): number {
    let idx = 0;
    for (let i = 0; i < tower.floorYs.length; i++) {
      if (localY + 0.35 >= tower.floorYs[i]) idx = i;
    }
    return idx;
  }

  inside(pos: THREE.Vector3): Room | undefined {
    return this.rooms.find(r => {
      const x = pos.x - r.origin.x;
      const z = pos.z - r.origin.z;
      const y = pos.y - r.origin.y;
      if (y < -0.1 || y > r.totalHeight + 0.25 || Math.abs(x) > 25 || Math.abs(z) > 25) return false;
      if (r.kind === 'rotunda') {
        const rad = y > r.height ? 13.6 : r.width / 2;
        return x * x + z * z < rad * rad;
      }
      const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
      const lx = x * c - z * s;
      const lz = x * s + z * c;
      const hw = r.tower && r.tower.setbackHeight !== undefined && y >= r.tower.setbackHeight - 0.5 && r.tower.setbackWidth
        ? r.tower.setbackWidth / 2
        : r.width / 2;
      const hd = r.tower && r.tower.setbackHeight !== undefined && y >= r.tower.setbackHeight - 0.5 && r.tower.setbackDepth
        ? r.tower.setbackDepth / 2
        : r.depth / 2;
      return Math.abs(lx) < hw && Math.abs(lz) < hd;
    });
  }

  getLocationInfo(pos: THREE.Vector3): LocationInfo | null {
    const r = this.inside(pos);
    if (!r) return null;
    if (!r.tower) {
      return { buildingName: r.name, floorIndex: 0, floorCount: 1, roomLabel: '一楼大厅' };
    }
    const { lx, ly, lz } = this.toBuildingLocal(r, pos);
    const floorIndex = this.findFloorIndex(r.tower, ly - 0.85);
    let roomLabel: string | null = floorIndex === 0 ? '一楼大厅' : '走廊';
    if (this.activeTower && this.activeTower.tower === r.tower) {
      if (this.activeTower.elevator.playerInside) {
        roomLabel = '电梯轿厢';
      } else {
        const sh = r.tower.core.stairHole;
        if (lx >= sh.x0 && lx <= sh.x1 && lz >= sh.z0 && lz <= sh.z1) {
          roomLabel = '楼梯间';
        } else if (floorIndex >= 1) {
          const mf = this.activeTower.mounted.get(floorIndex);
          if (mf) {
            for (const rm of mf.plan.rooms) {
              if (lx >= rm.rect.x0 && lx <= rm.rect.x1 && lz >= rm.rect.z0 && lz <= rm.rect.z1) {
                roomLabel = rm.label;
                break;
              }
            }
          }
        }
      }
    }
    return {
      buildingName: r.name,
      floorIndex,
      floorCount: r.tower.floorYs.length,
      roomLabel,
    };
  }

  private unmountActiveTower(): void {
    if (!this.activeTower) return;
    for (const mf of this.activeTower.mounted.values()) {
      mf.dispose(this.scene, this.physics, this.cameraObstacles);
    }
    this.activeTower.mounted.clear();
    this.activeTower.elevator.dispose();
    this.activeTower = null;
    this.elevatorStep = null;
  }

  private updateTowerStreaming(pos: THREE.Vector3 | null): void {
    if (!pos || this.isDriving) {
      if (this.activeTower) this.unmountActiveTower();
      return;
    }

    // 1. Choose the single active multi-story tower (building player is inside, or nearest within entrance margin)
    let chosen: Room | undefined = this.inside(pos);
    if (chosen && !chosen.tower) chosen = undefined;

    if (!chosen) {
      let bestDistSq = 22 * 22;
      if (this.activeTower) {
        // Hysteresis keeps current active tower mounted until player moves well away
        const dSq = this.activeTower.room.origin.distanceToSquared(pos);
        if (dSq < 26 * 26) chosen = this.activeTower.room;
      }
      if (!chosen) {
        for (const r of this.rooms) {
          if (!r.tower) continue;
          const dx = pos.x - r.origin.x;
          const dz = pos.z - r.origin.z;
          const dSq = dx * dx + dz * dz;
          const trigger = Math.max(r.width, r.depth) * 0.5 + 8.5;
          if (dSq < trigger * trigger && dSq < bestDistSq) {
            bestDistSq = dSq;
            chosen = r;
          }
        }
      }
    }

    if (!chosen || !chosen.tower) {
      if (this.activeTower) this.unmountActiveTower();
      return;
    }

    if (!this.activeTower || this.activeTower.tower !== chosen.tower) {
      this.unmountActiveTower();
      this.activeTower = {
        room: chosen,
        tower: chosen.tower,
        mounted: new Map(),
        elevator: new ElevatorSystem(chosen.tower, this.scene, this.physics, this.cameraObstacles),
      };
    }

    // 2. Maintain a compact 3-floor sliding window [curFloor-1 .. curFloor+1] (+ elevator target floor when riding!)
    const { tower, mounted, elevator } = this.activeTower;
    const localY = pos.y - tower.origin.y - 0.85;
    const curFloor = this.findFloorIndex(tower, Math.max(0, localY));
    const maxF = tower.floorYs.length - 1;
    const wanted = new Set<number>();
    wanted.add(curFloor);
    if (curFloor > 0) wanted.add(curFloor - 1);
    if (curFloor < maxF) wanted.add(curFloor + 1);
    if (elevator.phase === 'moving' || elevator.phase === 'closing') {
      wanted.add(elevator.targetFloor);
      if (elevator.targetFloor > 0) wanted.add(elevator.targetFloor - 1);
      if (elevator.targetFloor < maxF) wanted.add(elevator.targetFloor + 1);
    }

    // Unmount floors outside the sliding window first to keep collider & GPU buffer count flat
    for (const [fIdx, mf] of mounted.entries()) {
      if (!wanted.has(fIdx)) {
        mf.dispose(this.scene, this.physics, this.cameraObstacles);
        mounted.delete(fIdx);
      }
    }
    // Mount needed floors on demand
    for (const fIdx of wanted) {
      if (!mounted.has(fIdx)) {
        mounted.set(fIdx, mountTowerFloor(tower, fIdx, this.scene, this.physics, this.cameraObstacles));
      }
    }
  }

  getElevatorHUDState(): ElevatorHUDState | null {
    if (!this.activeTower) return null;
    const st = this.activeTower.elevator.getHUDState();
    return st.playerInside || st.playerNearOutside ? st : null;
  }

  interactElevator(): boolean {
    if (!this.activeTower) return false;
    const el = this.activeTower.elevator;
    if (el.playerNearOutside) {
      return el.callOrSelect(el.playerFloor);
    }
    if (el.playerInside) {
      const top = el.tower.floorYs.length - 1;
      return el.stepTargetFloor(el.currentFloor >= top ? -1 : 1);
    }
    return false;
  }

  selectElevatorFloor(floorIndex: number): boolean {
    if (!this.activeTower) return false;
    if (!this.activeTower.elevator.playerInside && !this.activeTower.elevator.playerNearOutside) return false;
    return this.activeTower.elevator.callOrSelect(floorIndex);
  }

  stepElevatorFloor(delta: 1 | -1): boolean {
    if (!this.activeTower || !this.activeTower.elevator.playerInside) return false;
    return this.activeTower.elevator.stepTargetFloor(delta);
  }

  getStreamingStats(): {
    totalBuildings: number;
    multiStoryBuildings: number;
    activeBuilding: string | null;
    mountedFloors: number[];
    activeDoors: number;
  } {
    let multi = 0;
    for (const r of this.rooms) if (r.tower) multi++;
    let activeDoors = 0;
    const mountedFloors: number[] = [];
    if (this.activeTower) {
      for (const [fIdx, mf] of this.activeTower.mounted.entries()) {
        mountedFloors.push(fIdx);
        activeDoors += mf.doors.length;
      }
      mountedFloors.sort((a, b) => a - b);
    }
    return {
      totalBuildings: this.rooms.length,
      multiStoryBuildings: multi,
      activeBuilding: this.activeTower?.tower.name ?? null,
      mountedFloors,
      activeDoors,
    };
  }

  getTowerInfo(nameOrIndex: string | number): {
    name: string;
    origin: THREE.Vector3;
    yaw: number;
    floorYs: number[];
    dimensions: { width: number; depth: number };
    stairCenter: THREE.Vector3;
    elevatorCenter: THREE.Vector3;
    frontDoor: THREE.Vector3;
  } | null {
    const r =
      typeof nameOrIndex === 'number'
        ? this.rooms[nameOrIndex]
        : this.rooms.find((x) => x.name === nameOrIndex && x.tower) ?? this.rooms.find((x) => x.name === nameOrIndex);
    if (!r || !r.tower) return null;
    const t = r.tower;
    const tr = frame(t.origin, t.yaw);
    return {
      name: t.name,
      origin: t.origin.clone(),
      yaw: t.yaw,
      floorYs: [...t.floorYs],
      dimensions: getFloorDimensions(t, 1),
      stairCenter: new THREE.Vector3(t.core.stairMidX, 0, t.core.stairHole.z1 + 0.6).applyMatrix4(tr),
      elevatorCenter: new THREE.Vector3(t.core.elevCenterX, 0, t.core.elevCenterZ).applyMatrix4(tr),
      frontDoor: r.door.center.clone(),
    };
  }

  step(dt: number, pos: THREE.Vector3 | null, dx=0, dz=0, grounded=false): DoorPush | null {
    this.updateTowerStreaming(pos);

    let push: DoorPush | null = null;
    for (const room of this.rooms) {
      const reach = room.door.step(dt, pos, dx, dz, grounded);
      if (reach) {
        push = reach;
        this.pushSpeed = room.door.speed;
      }
    }

    this.elevatorStep = null;
    if (this.activeTower) {
      for (const mf of this.activeTower.mounted.values()) {
        for (const d of mf.doors) {
          const reach = d.step(dt, pos, dx, dz, grounded);
          if (reach) {
            push = reach;
            this.pushSpeed = d.speed;
          }
        }
      }
      const elRes = this.activeTower.elevator.step(dt, pos, this.activeTower.mounted);
      this.elevatorStep = elRes;
      if (elRes.arrived) this.elevatorArrived = true;
    }

    this.pushing = !!push;
    return push;
  }

  updateVisibility(camera: THREE.Vector3): void {
    for (const r of this.rooms) {
      const dx = camera.x - r.origin.x;
      const dz = camera.z - r.origin.z;
      const close = dx * dx + dz * dz < 45 * 45;
      r.details.visible = r.accents.visible = close;
    }
  }

  clipCamera(focus: THREE.Vector3, eye: THREE.Vector3, dt: number): void {
    const dir = eye.clone().sub(focus);
    const distance = dir.length();
    if (distance < .01) return;
    dir.divideScalar(distance);
    const ray = new this.physics.rapier.Ray(focus, dir);
    const hit = this.physics.world.castRay(ray, distance+.3, true, undefined, undefined, undefined, undefined,
      col => this.cameraObstacles.has(col.handle));
    const limit = hit ? Math.max(.1, hit.timeOfImpact-.32) : distance;
    this.cameraLimit = Math.min(limit, this.cameraLimit+dt*9);
    eye.copy(focus).addScaledVector(dir, this.cameraLimit);
  }
}
