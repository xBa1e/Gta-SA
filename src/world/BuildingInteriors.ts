import * as THREE from 'three';
import type { DoorPush } from '../entities/PushArm';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { getTerrainHeight } from './TerrainHeight';
import { SwingDoor } from './SwingDoor';

type RoomKind = 'hotel' | 'office' | 'rotunda' | 'garage' | 'cabin' | 'lookout';
interface RoomSpec {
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
}
interface Room {
  name: string;
  origin: THREE.Vector3;
  yaw: number;
  width: number;
  depth: number;
  height: number;
  kind: RoomKind;
  details: THREE.InstancedMesh;
  accents: THREE.InstancedMesh;
  door: SwingDoor;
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
  pushing = false;
  pushSpeed = 0;

  constructor(private scene: THREE.Scene, private physics: PhysicsWorld) {}

  private batch(material: THREE.Material, boxes: Boxes): void {
    if (!this.batches.has(material)) this.batches.set(material, new Boxes());
    this.batches.get(material)!.append(boxes);
  }

  finish(): void {
    this.batches.forEach((boxes, material) => boxes.build(this.scene, material));
    this.batches.clear();
  }

  // All openings, colliders, furnishings and door hinges share one local frame.
  // +Z points out to the street. The enclosing structure above the lobby stays intact.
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
      for (const [y, color] of [[-.025, 0x536580], [h, 0x353149]]) {
        const slab = new THREE.Mesh(new THREE.CylinderGeometry(front/Math.cos(Math.PI/16), front/Math.cos(Math.PI/16), .1, 16), paint.clone());
        slab.material.color.setHex(color);
        slab.rotation.y = Math.PI/16;
        slab.position.copy(origin);
        slab.position.y += y;
        this.scene.add(slab);
      }
    } else if (!garage) {
      wall(0, h/2, -front, w, h, Math.PI);
      for (const sign of [-1, 1]) wall(sign*w/2, h/2, 0, d, h, sign*Math.PI/2);
      inside.add(0, -.03, 0, w, .11, d, kind === 'cabin' ? 0x9a6250 : 0x4a556e);
      inside.add(0, h, 0, w, .1, d, 0x353149);
    }
    solid(0, h+.05, 0, w, .14, d);
    if (kind === 'cabin' || tiny) solid(0, -.07, 0, w, .14, d);
    const accent = kind === 'office' ? sea : kind === 'cabin' || round ? brass : 0xff5587;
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

    // Furnished ground floors. Keep the centre line clear even in the short huts.
    const light = new Boxes(transform);
    if (!garage) {
      const wide = w >= 10;
      const rugW = Math.min(8, w*.58);
      const rugD = d*.52;
      inside.add(0, .035, 0, rugW, .013, rugD, ink);
      inside.add(0, .046, 0, rugW-.22, .012, rugD-.22, accent);
      inside.add(0, .056, 0, rugW-.38, .012, rugD-.38, kind === 'office' ? 0x214466 : 0x60324c);
      const rear = -front+.19;
      const scale = Math.min(.46, (h-.3)/9, (span-.6)/19);
      const middle = h*.55;
      if (wide && kind !== 'cabin') {
        // Stepped brass inlay, floor joints, cornices and fluted wall lights.
        for (let i=-5; i<=5; i++) {
          const x = (5-Math.abs(i))*.31;
          for (const sign of [-1,1]) {
            if (sign<0 && !x) continue;
            inside.add(x*sign,.064,i*.31,.32,.006,.32,brass);
            if (x>.65) inside.add((x-.62)*sign,.065,i*.31,.31,.006,.31,accent);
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
        for (const side of [-1,1]) {
          inside.add(side*3.8,h-.17,0,.66,.34,d*.74,ink);
          light.add(side*3.8,h-.36,0,.14,.055,d*.73,accent);
          light.add(0,h-.09,side*3.1,6.9,.06,.13,cream);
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
        light.add(side*w*.23, h-.075, 0, .17,.07,d*.64, cream);
        if (!tiny) {
          const px = side*Math.min(8, w*.36), pz = -d*.26;
          inside.add(px,.4,pz, .75,.8,.75, ink);
          inside.add(px,.78,pz,.84,.12,.84, brass);
          for (let j=-1; j<=1; j++) inside.add(px+j*.29,1.23,pz,.26,1.4-Math.abs(j)*.52,.4, j===0 ? 0x277355 : 0x51bd81);
          solid(px,.68,pz,.8,1.36,.8);
        }
      }
      if (wide) {
        const desk = -d*.25;
        inside.add(0,.58,desk,5,1.1,1.1,0x573842);
        inside.add(0,1.15,desk,5.2,.12,1.25,cream);
        light.add(0,.87,desk+.56,4.8,.065,.04,accent);
        solid(0,.6,desk,5.2,1.2,1.25);
        for (const side of [-1,1]) {
          const sx = side*Math.min(9,w*.34), sz = d*.13;
          inside.add(sx,.33,sz,1.32,.58,3.6,ink);
          inside.add(sx+side*.53,.82,sz,.32,1.05,3.6,accent);
          for (let k=-1; k<=1; k++) inside.add(sx,.66,sz+k*1.15,1.15,.23,1.1,accent);
          solid(sx,.57,sz,1.32,1.14,3.6);
          // Freestanding pixel lamps and a matching screen on the counter.
          inside.add(sx,1.05,sz+2.28,.12,2.1,.12,brass);
          light.add(sx,2.04,sz+2.28,.67,.65,.67,cream);
          inside.add(side*1.6,1.43,desk,.63,.43,.1,ink);
          light.add(side*1.6,1.43,desk+.06,.54,.35,.03,sea);
        }
      }
    } else {
      inside.add(0, 3.8, front-.15, w,.28,.1, accent);
      light.add(0, 4.6, front-.18, w*.8,.14,.1, cream);
    }
    const details = inside.build(this.scene, paint);
    const accents = light.build(this.scene, glow);
    this.rooms.push({ name, origin, yaw, width: w, depth: d, height: h, kind, details, accents, door });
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

  inside(pos: THREE.Vector3): Room | undefined {
    return this.rooms.find(r => {
      const x = pos.x-r.origin.x, z = pos.z-r.origin.z, y = pos.y-r.origin.y;
      if (y<0 || y>r.height || Math.abs(x)>25 || Math.abs(z)>25) return false;
      if (r.kind === 'rotunda') return x*x + z*z < (r.width/2)**2;
      const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
      return Math.abs(x*c-z*s)<r.width/2 && Math.abs(x*s+z*c)<r.depth/2;
    });
  }

  step(dt: number, pos: THREE.Vector3 | null, dx=0, dz=0, grounded=false): DoorPush | null {
    let push: DoorPush | null = null;
    for (const room of this.rooms) {
      const reach = room.door.step(dt, pos, dx, dz, grounded);
      if (reach) {
        push = reach;
        this.pushSpeed = room.door.speed;
      }
    }
    this.pushing = !!push;
    return push;
  }

  updateVisibility(camera: THREE.Vector3): void {
    for (const r of this.rooms) {
      const close = camera.distanceToSquared(r.origin) < 45*45;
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
