import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import {
  BoxBatch,
  SHARED_GLOW,
  SHARED_HOIST_DOOR_MAT,
  SHARED_PAINT,
  makeFrame,
  type MountedFloor,
  type TowerMeta,
} from './UpperFloorBuilder';

export type ElevatorPhase = 'idle' | 'opening' | 'open' | 'closing' | 'moving';

export interface ElevatorHUDState {
  buildingName: string;
  floorCount: number;
  currentFloor: number;
  displayFloor: number;
  targetFloor: number;
  phase: ElevatorPhase;
  playerInside: boolean;
  playerNearOutside: boolean;
  playerFloor: number;
}

export interface ElevatorStepResult {
  insideCab: boolean;
  riding: boolean;
  cabFloorWorldY: number;
  clampCenter?: THREE.Vector3;
  clampYaw?: number;
  arrived: boolean;
}

const CAB_W = 2.46;
const CAB_D = 2.46;
const CAB_H = 2.75;
const DOOR_W = 1.72;
const DOOR_H = 2.46;
const BRASS = 0xffc358;
const CREAM = 0xffedc4;
const SEA = 0x45e7d3;
const INK = 0x172038;

export class ElevatorSystem {
  public currentFloor = 0;
  public targetFloor = 0;
  public displayFloor = 0;
  public cabY = 0;
  public phase: ElevatorPhase = 'idle';
  public doorOpen = 0;
  public playerInside = false;
  public playerNearOutside = false;
  public playerFloor = 0;

  private holdTimer = 0;
  private readonly cabGroup = new THREE.Group();
  private readonly leftCabDoor: THREE.Mesh;
  private readonly rightCabDoor: THREE.Mesh;
  private readonly doorGeo: THREE.BoxGeometry;
  private readonly cabMeshes: THREE.Object3D[] = [];
  private readonly cabBody: RAPIER.RigidBody;
  private readonly doorCollider: RAPIER.Collider;
  private readonly colliderHandles: number[] = [];
  private readonly originLocalX: number;
  private readonly originLocalZ: number;
  private readonly transform: THREE.Matrix4;

  constructor(
    public readonly tower: TowerMeta,
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld,
    private readonly cameraObstacles: Set<number>
  ) {
    this.transform = makeFrame(tower.origin, tower.yaw);
    this.originLocalX = tower.core.elevCenterX;
    this.originLocalZ = tower.core.elevCenterZ;
    this.cabY = tower.floorYs[0] ?? 0;

    // Build visual elevator cab inside local cabGroup
    const paint = new BoxBatch();
    const glow = new BoxBatch();
    // Floor & ceiling
    paint.add(0, -0.06, 0, CAB_W, 0.12, CAB_D, 0x2e374b);
    paint.add(0, CAB_H + 0.05, 0, CAB_W, 0.1, CAB_D, 0x232a3b);
    glow.add(0, CAB_H - 0.02, 0, CAB_W - 0.55, 0.05, CAB_D - 0.55, CREAM);
    // Back, left & right walls with sleek brass handrail + illuminated button panel
    paint.add(0, CAB_H * 0.5, -CAB_D * 0.5 + 0.05, CAB_W, CAB_H, 0.1, 0x3b4860);
    paint.add(0, 1.05, -CAB_D * 0.5 + 0.14, CAB_W - 0.35, 0.07, 0.08, BRASS);
    paint.add(-CAB_W * 0.5 + 0.05, CAB_H * 0.5, 0, 0.1, CAB_H, CAB_D, 0x333f55);
    paint.add(CAB_W * 0.5 - 0.05, CAB_H * 0.5, 0, 0.1, CAB_H, CAB_D, 0x333f55);
    // Illuminated control panel on right cab wall
    paint.add(CAB_W * 0.5 - 0.12, 1.32, 0.55, 0.06, 0.85, 0.32, INK);
    glow.add(CAB_W * 0.5 - 0.16, 1.48, 0.55, 0.03, 0.22, 0.2, SEA);
    glow.add(CAB_W * 0.5 - 0.16, 1.16, 0.55, 0.03, 0.32, 0.18, BRASS);
    // Front door jambs
    const sideW = (CAB_W - DOOR_W) * 0.5;
    for (const s of [-1, 1]) {
      paint.add(s * (CAB_W * 0.5 - sideW * 0.5), CAB_H * 0.5, CAB_D * 0.5 - 0.05, sideW, CAB_H, 0.1, INK);
    }
    paint.add(0, (DOOR_H + CAB_H) * 0.5, CAB_D * 0.5 - 0.05, DOOR_W, CAB_H - DOOR_H, 0.1, INK);

    const pMesh = paint.build(this.scene, SHARED_PAINT, false);
    const gMesh = glow.build(this.scene, SHARED_GLOW, false);
    if (pMesh) {
      this.scene.remove(pMesh);
      this.cabGroup.add(pMesh);
      this.cabMeshes.push(pMesh);
    }
    if (gMesh) {
      this.scene.remove(gMesh);
      this.cabGroup.add(gMesh);
      this.cabMeshes.push(gMesh);
    }

    const panelW = DOOR_W * 0.5 - 0.015;
    this.doorGeo = new THREE.BoxGeometry(panelW, DOOR_H, 0.07);
    this.leftCabDoor = new THREE.Mesh(this.doorGeo, SHARED_HOIST_DOOR_MAT);
    this.rightCabDoor = new THREE.Mesh(this.doorGeo, SHARED_HOIST_DOOR_MAT);
    this.leftCabDoor.position.set(-DOOR_W * 0.25, DOOR_H * 0.5, CAB_D * 0.5 - 0.04);
    this.rightCabDoor.position.set(DOOR_W * 0.25, DOOR_H * 0.5, CAB_D * 0.5 - 0.04);
    this.cabGroup.add(this.leftCabDoor, this.rightCabDoor);
    this.scene.add(this.cabGroup);

    // Kinematic Rapier rigid body holding cab floor, ceiling, 3 side walls & front door collider
    const api = physics.rapier;
    const wp = this.cabWorldPos();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tower.yaw);
    this.cabBody = physics.world.createRigidBody(
      api.RigidBodyDesc.kinematicPositionBased().setTranslation(wp.x, wp.y, wp.z).setRotation(q)
    );
    const addCol = (lx: number, ly: number, lz: number, hx: number, hy: number, hz: number) => {
      const col = physics.world.createCollider(api.ColliderDesc.cuboid(hx, hy, hz).setTranslation(lx, ly, lz), this.cabBody);
      this.colliderHandles.push(col.handle);
      this.cameraObstacles.add(col.handle);
      return col;
    };
    addCol(0, -0.095, 0.08, CAB_W * 0.5, 0.08, CAB_D * 0.5 + 0.16); // Recessed -15mm below cab floor plane for zero kinematic skin snag
    addCol(0, CAB_H + 0.06, 0, CAB_W * 0.5, 0.06, CAB_D * 0.5); // Ceiling
    addCol(0, CAB_H * 0.5, -CAB_D * 0.5 + 0.05, CAB_W * 0.5, CAB_H * 0.5, 0.07); // Back
    addCol(-CAB_W * 0.5 + 0.05, CAB_H * 0.5, 0, 0.07, CAB_H * 0.5, CAB_D * 0.5); // Left
    addCol(CAB_W * 0.5 - 0.05, CAB_H * 0.5, 0, 0.07, CAB_H * 0.5, CAB_D * 0.5); // Right
    this.doorCollider = addCol(0, DOOR_H * 0.5, CAB_D * 0.5 - 0.03, DOOR_W * 0.5, DOOR_H * 0.5, 0.06);

    this.syncVisualPose(new Map());
  }

  private cabWorldPos(): THREE.Vector3 {
    return new THREE.Vector3(this.originLocalX, this.cabY, this.originLocalZ).applyMatrix4(this.transform);
  }

  private toLocal(pos: THREE.Vector3): THREE.Vector3 {
    const dx = pos.x - this.tower.origin.x;
    const dz = pos.z - this.tower.origin.z;
    const s = Math.sin(this.tower.yaw);
    const c = Math.cos(this.tower.yaw);
    return new THREE.Vector3(dx * c - dz * s, pos.y - this.tower.origin.y, dx * s + dz * c);
  }

  private findClosestFloor(localY: number): number {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < this.tower.floorYs.length; i++) {
      const dist = Math.abs(localY - this.tower.floorYs[i]);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best;
  }

  public callOrSelect(floorIndex: number): boolean {
    const clamped = THREE.MathUtils.clamp(floorIndex, 0, this.tower.floorYs.length - 1);
    if (clamped === this.currentFloor && (this.phase === 'idle' || this.phase === 'closing')) {
      this.targetFloor = clamped;
      this.phase = 'opening';
      return true;
    }
    if (clamped === this.currentFloor && (this.phase === 'opening' || this.phase === 'open')) {
      this.holdTimer = 4.5;
      return true;
    }
    this.targetFloor = clamped;
    if (this.phase === 'open' || this.phase === 'opening') {
      this.phase = 'closing';
    } else if (this.phase === 'idle') {
      this.phase = 'moving';
    }
    return true;
  }

  public stepTargetFloor(delta: 1 | -1): boolean {
    const base = this.phase === 'moving' || this.phase === 'closing' ? this.targetFloor : this.currentFloor;
    const next = THREE.MathUtils.clamp(base + delta, 0, this.tower.floorYs.length - 1);
    if (next === base && this.phase !== 'idle') return false;
    return this.callOrSelect(next);
  }

  public getHUDState(): ElevatorHUDState {
    return {
      buildingName: this.tower.name,
      floorCount: this.tower.floorYs.length,
      currentFloor: this.currentFloor,
      displayFloor: this.displayFloor,
      targetFloor: this.targetFloor,
      phase: this.phase,
      playerInside: this.playerInside,
      playerNearOutside: this.playerNearOutside,
      playerFloor: this.playerFloor,
    };
  }

  public step(
    dt: number,
    playerPos: THREE.Vector3 | null,
    mountedFloors: Map<number, MountedFloor>
  ): ElevatorStepResult {
    let arrived = false;
    this.playerInside = false;
    this.playerNearOutside = false;

    if (playerPos) {
      const lp = this.toLocal(playerPos);
      this.playerFloor = this.findClosestFloor(lp.y - 0.9);
      const dx = lp.x - this.originLocalX;
      const dz = lp.z - this.originLocalZ;
      const dy = lp.y - 0.9 - this.cabY;

      if (Math.abs(dx) < CAB_W * 0.5 - 0.1 && Math.abs(dz) < CAB_D * 0.5 - 0.05 && dy > -0.55 && dy < CAB_H) {
        this.playerInside = true;
      } else if (
        Math.abs(dx) < 1.65 &&
        lp.z >= this.tower.core.elevDoorZ - 0.15 &&
        lp.z <= this.tower.core.elevDoorZ + 2.05 &&
        Math.abs(lp.y - 0.9 - this.tower.floorYs[this.playerFloor]) < 1.25
      ) {
        this.playerNearOutside = true;
      }
    }

    // Convenience: walking right up to the doors when cab is parked on your floor opens them smoothly!
    if (this.playerNearOutside && this.phase === 'idle' && this.playerFloor === this.currentFloor) {
      this.phase = 'opening';
    }

    if (this.phase === 'opening') {
      this.doorOpen = Math.min(1, this.doorOpen + dt * 2.3);
      if (this.doorOpen >= 1) {
        this.phase = 'open';
        this.holdTimer = 4.5;
      }
    } else if (this.phase === 'open') {
      if (this.playerInside || this.playerNearOutside) {
        this.holdTimer = Math.max(this.holdTimer, 2.2);
      } else {
        this.holdTimer -= dt;
        if (this.holdTimer <= 0) this.phase = 'closing';
      }
    } else if (this.phase === 'closing') {
      this.doorOpen = Math.max(0, this.doorOpen - dt * 2.5);
      if (this.doorOpen <= 0) {
        this.phase = this.targetFloor !== this.currentFloor ? 'moving' : 'idle';
      }
    } else if (this.phase === 'moving') {
      const targetY = this.tower.floorYs[this.targetFloor];
      const diff = targetY - this.cabY;
      const absDiff = Math.abs(diff);
      // Smooth trapezoidal speed profile (cruises cleanly up to 5.6 m/s in tall skyscrapers!)
      const maxSpeed = Math.min(5.6, Math.max(1.4, absDiff * 2.6));
      const stepDist = Math.min(absDiff, maxSpeed * dt);
      this.cabY += Math.sign(diff) * stepDist;
      this.displayFloor = this.findClosestFloor(this.cabY);
      if (Math.abs(targetY - this.cabY) < 0.015) {
        this.cabY = targetY;
        this.currentFloor = this.targetFloor;
        this.displayFloor = this.targetFloor;
        this.phase = 'opening';
        arrived = true;
      }
    }

    this.syncVisualPose(mountedFloors);

    const riding = this.playerInside && (this.phase === 'moving' || this.phase === 'closing');
    return {
      insideCab: this.playerInside,
      riding,
      cabFloorWorldY: this.tower.origin.y + this.cabY,
      clampCenter: riding ? this.cabWorldPos() : undefined,
      clampYaw: riding ? this.tower.yaw : undefined,
      arrived,
    };
  }

  private syncVisualPose(mountedFloors: Map<number, MountedFloor>): void {
    const wp = this.cabWorldPos();
    this.cabGroup.position.copy(wp);
    this.cabGroup.rotation.y = this.tower.yaw;

    const slide = this.doorOpen * (DOOR_W * 0.48);
    this.leftCabDoor.position.x = -DOOR_W * 0.25 - slide;
    this.rightCabDoor.position.x = DOOR_W * 0.25 + slide;

    const doorsPassable = this.doorOpen > 0.72 && this.phase !== 'moving';
    this.doorCollider.setEnabled(!doorsPassable);
    this.cabBody.setNextKinematicTranslation({ x: wp.x, y: wp.y, z: wp.z });

    // Sync outer hoistway doors on all currently mounted floors
    for (const [fIdx, mf] of mountedFloors.entries()) {
      const isHere = fIdx === this.currentFloor && this.phase !== 'moving';
      const fSlide = isHere ? slide : 0;
      if (mf.hoistwayLeft) {
        const lp = new THREE.Vector3(
          mf.hoistwayLeftClosedX - fSlide,
          mf.plan.floorY + DOOR_H * 0.5,
          this.tower.core.elevDoorZ - 0.04
        ).applyMatrix4(this.transform);
        mf.hoistwayLeft.position.copy(lp);
      }
      if (mf.hoistwayRight) {
        const rp = new THREE.Vector3(
          mf.hoistwayRightClosedX + fSlide,
          mf.plan.floorY + DOOR_H * 0.5,
          this.tower.core.elevDoorZ - 0.04
        ).applyMatrix4(this.transform);
        mf.hoistwayRight.position.copy(rp);
      }
      if (mf.hoistwayBlocker) {
        mf.hoistwayBlocker.setEnabled(!(isHere && doorsPassable));
      }
    }
  }

  public dispose(): void {
    this.scene.remove(this.cabGroup);
    for (const m of this.cabMeshes) {
      if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
    }
    this.doorGeo.dispose();
    for (const h of this.colliderHandles) this.cameraObstacles.delete(h);
    if (this.physics.world.getRigidBody(this.cabBody.handle)) {
      this.physics.world.removeRigidBody(this.cabBody);
    }
  }
}
