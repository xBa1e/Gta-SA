import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { AssetLoader, CharacterOutfitStyle, HumanAnimKey } from '../assets/AssetLoader';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { ControlsState, VehicleInstance } from '../types';
import {
  WATER_LEVEL,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  getSurfaceHeight,
  getTerrainHeight,
} from '../world/TerrainHeight';

type NPCRoutine = 'stroll' | 'chat' | 'jog' | 'dance';

interface LivingNPC {
  group: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Map<HumanAnimKey, THREE.AnimationAction>;
  currentAnim: HumanAnimKey;
  routine: NPCRoutine;
  pos: THREE.Vector3;
  heading: number;
  blockX: number;
  blockZ: number;
  halfSide: number;
  perimeterT: number;
  baseSpeed: number;
  dir: 1 | -1;
  pauseTimer: number;
  panicTimer: number;
  fleeDir: THREE.Vector3;
  knockVel: THREE.Vector3;
  knockY: number;
  knockVy: number;
}

interface ProtagonistRig {
  key: 'jason' | 'lucia';
  label: string;
  group: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Map<HumanAnimKey, THREE.AnimationAction>;
}

function lerpAngle(a: number, b: number, t: number): number {
  const d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + d * t;
}

export class CharacterManager {
  private protagonists: ProtagonistRig[] = [];
  private activeProtagIdx = 0;
  private playerAnim: HumanAnimKey = 'idle';

  public playerBody!: RAPIER.RigidBody;
  public playerCollider!: RAPIER.Collider;
  public playerController!: RAPIER.KinematicCharacterController;

  public playerPos = new THREE.Vector3(36, 1.2, 22);
  public playerHeading = Math.PI;
  public playerVel = new THREE.Vector3();
  public playerVy = 0;
  public playerGrounded = true;
  public coyoteTimer = 0;
  public hp = 100;
  public stamina = 100;
  private hitCooldown = 0;
  private playerVisible = true;

  public peds: LivingNPC[] = [];
  private pedFrameTick = 0;
  private outfitIdx = 0;

  private readonly PROTAG_OUTFITS: Array<{ name: string; top: number; bottom: number; shoe: number }> = [
    { name: '迈阿密默认原装', top: 0xffffff, bottom: 0xffffff, shoe: 0xffffff },
    { name: '海洋大道珊瑚潮牌', top: 0xff5e8a, bottom: 0x1e293b, shoe: 0xf8fafc },
    { name: '午夜街头机能黑', top: 0x1e2430, bottom: 0x334155, shoe: 0x38f7d9 },
    { name: '莱奥尼达海青休闲', top: 0x14b8a6, bottom: 0xf1f5f9, shoe: 0xfbbf24 },
    { name: '夕阳暖金度假风', top: 0xf59e0b, bottom: 0x1e3a5f, shoe: 0xf8fafc },
  ];

  constructor(
    private scene: THREE.Scene,
    private assets: AssetLoader,
    private physics: PhysicsWorld
  ) {}

  public get activeProtagonistName(): string {
    return this.protagonists[this.activeProtagIdx]?.label ?? 'Jason';
  }

  public init(): void {
    // 1. Dual realistic normal-proportioned adult human protagonists (Jason default + Lucia on G!)
    const jason = this.buildProtagonist('jason', 'Jason · 迈阿密男主');
    const lucia = this.buildProtagonist('lucia', 'Lucia · 莱奥尼达女主');
    lucia.group.visible = false;

    this.protagonists = [jason, lucia];

    const ctrl = this.physics.createPlayerController(this.playerPos);
    this.playerBody = ctrl.body;
    this.playerCollider = ctrl.collider;
    this.playerController = ctrl.controller;

    // 2. Spawn 16 diverse living Vice City citizens (distance-culled for 60 FPS!)
    const streetOutfits: CharacterOutfitStyle[] = [
      { topColor: 0xff6b8b, bottomColor: 0xf1f5f9, shoeColor: 0xffffff },
      { topColor: 0x2dd4bf, bottomColor: 0x1e293b, shoeColor: 0xe2e8f0 },
      { topColor: 0xfbbf24, bottomColor: 0x334155, shoeColor: 0x1e293b },
      { topColor: 0xf8fafc, bottomColor: 0x3b82f6, shoeColor: 0xf8fafc },
      { topColor: 0x18181b, bottomColor: 0x475569, shoeColor: 0xf43f5e },
      { topColor: 0x818cf8, bottomColor: 0x1e293b, shoeColor: 0xf8fafc },
    ];

    const strollBlocks: Array<[number, number]> = [
      [0, 0],
      [72, 0],
      [144, 0],
      [72, 72],
      [0, -72],
      [-72, 0],
    ];
    for (let i = 0; i < strollBlocks.length; i++) {
      const [bx, bz] = strollBlocks[i];
      const useLucia = i % 2 === 1;
      this.spawnNPC(
        useLucia ? 'lucia' : 'jason',
        streetOutfits[i % streetOutfits.length],
        'stroll',
        bx,
        bz,
        25.0,
        Math.random() * 190,
        1.45 + Math.random() * 0.45
      );
    }

    const chatPairs: Array<[number, number, number]> = [
      [25.2, 16, Math.PI * 0.5],
      [140, 22, Math.PI * 0.2],
      [212, 58, Math.PI * 0.45],
      [388, 26, -Math.PI * 0.4],
    ];
    for (let i = 0; i < chatPairs.length; i++) {
      const [cx, cz, baseYaw] = chatPairs[i];
      const ox = Math.sin(baseYaw) * 0.72;
      const oz = Math.cos(baseYaw) * 0.72;
      this.spawnStaticRoutineNPC('jason', streetOutfits[(i * 2) % streetOutfits.length], 'chat', cx - ox, cz - oz, baseYaw);
      this.spawnStaticRoutineNPC('lucia', streetOutfits[(i * 2 + 1) % streetOutfits.length], 'chat', cx + ox, cz + oz, baseYaw + Math.PI);
    }

    // Beach & Ocean Drive dancers
    const danceSpots: Array<[number, number, number, 'jason' | 'lucia']> = [
      [214, 72, -Math.PI / 2, 'lucia'],
      [152, 22, 0.1, 'lucia'],
    ];
    for (let i = 0; i < danceSpots.length; i++) {
      const [dx, dz, yaw, who] = danceSpots[i];
      this.spawnStaticRoutineNPC(who, streetOutfits[i % streetOutfits.length], 'dance', dx, dz, yaw);
    }
  }

  public cycleProtagonistOutfit(): string {
    this.outfitIdx = (this.outfitIdx + 1) % this.PROTAG_OUTFITS.length;
    const style = this.PROTAG_OUTFITS[this.outfitIdx];
    const protag = this.protagonists[this.activeProtagIdx];
    if (protag) {
      protag.group.traverse((ch) => {
        if (!(ch as THREE.Mesh).isMesh) return;
        const m = ch as THREE.Mesh;
        const n = (m.name || '').toLowerCase();
        const mat = m.material as THREE.MeshStandardMaterial;
        if (!mat || !mat.color) return;
        if (n.includes('outfit_top')) mat.color.setHex(style.top);
        else if (n.includes('outfit_bottom')) mat.color.setHex(style.bottom);
        else if (n.includes('footwear')) mat.color.setHex(style.shoe);
      });
    }
    return style.name;
  }

  private buildProtagonist(
    key: 'jason' | 'lucia',
    label: string,
    outfit?: CharacterOutfitStyle
  ): ProtagonistRig {
    const cloned = this.assets.cloneHuman(key, outfit);
    this.scene.add(cloned.group);
    const actions = new Map<HumanAnimKey, THREE.AnimationAction>();
    for (const [ak, clip] of cloned.clips.entries()) {
      actions.set(ak, cloned.mixer.clipAction(clip));
    }
    actions.get('idle')?.play();
    return { key, label, group: cloned.group, mixer: cloned.mixer, actions };
  }

  private spawnNPC(
    who: 'jason' | 'lucia',
    outfit: CharacterOutfitStyle | undefined,
    routine: NPCRoutine,
    bx: number,
    bz: number,
    halfSide: number,
    t0: number,
    speed: number
  ): LivingNPC {
    const cloned = this.assets.cloneHuman(who, outfit);
    this.scene.add(cloned.group);
    const actions = new Map<HumanAnimKey, THREE.AnimationAction>();
    for (const [ak, clip] of cloned.clips.entries()) {
      actions.set(ak, cloned.mixer.clipAction(clip));
    }
    const initAnim: HumanAnimKey = routine === 'jog' ? 'run' : 'walk';
    actions.get(initAnim)?.play();

    const p0 = this.perimeterPoint(bx, bz, halfSide, t0);
    cloned.group.position.set(p0.x, 0.22, p0.z);

    const npc: LivingNPC = {
      group: cloned.group,
      mixer: cloned.mixer,
      actions,
      currentAnim: initAnim,
      routine,
      pos: new THREE.Vector3(p0.x, 0.22, p0.z),
      heading: 0,
      blockX: bx,
      blockZ: bz,
      halfSide,
      perimeterT: t0,
      baseSpeed: speed,
      dir: Math.random() < 0.5 ? 1 : -1,
      pauseTimer: 0,
      panicTimer: 0,
      fleeDir: new THREE.Vector3(1, 0, 0),
      knockVel: new THREE.Vector3(),
      knockY: 0,
      knockVy: 0,
    };
    this.peds.push(npc);
    return npc;
  }

  private npcGroundY(x: number, z: number): number {
    if (Math.abs(x) <= 194 && Math.abs(z) <= 194) return 0.22;
    return Math.max(WATER_LEVEL + 0.05, getSurfaceHeight(x, z));
  }

  private spawnStaticRoutineNPC(
    who: 'jason' | 'lucia',
    outfit: CharacterOutfitStyle | undefined,
    routine: 'chat' | 'dance',
    x: number,
    z: number,
    yaw: number
  ): LivingNPC {
    const cloned = this.assets.cloneHuman(who, outfit);
    const gy = this.npcGroundY(x, z);
    cloned.group.position.set(x, gy, z);
    cloned.group.rotation.y = yaw;
    this.scene.add(cloned.group);

    const actions = new Map<HumanAnimKey, THREE.AnimationAction>();
    for (const [ak, clip] of cloned.clips.entries()) {
      actions.set(ak, cloned.mixer.clipAction(clip));
    }
    const initAnim: HumanAnimKey = routine === 'dance' ? 'dance' : 'talk';
    const act = actions.get(initAnim) ?? actions.get('idle');
    if (act) {
      act.time = Math.random() * 2.5;
      act.play();
    }

    const npc: LivingNPC = {
      group: cloned.group,
      mixer: cloned.mixer,
      actions,
      currentAnim: initAnim,
      routine,
      pos: new THREE.Vector3(x, gy, z),
      heading: yaw,
      blockX: x,
      blockZ: z,
      halfSide: 0,
      perimeterT: 0,
      baseSpeed: 0,
      dir: 1,
      pauseTimer: 0,
      panicTimer: 0,
      fleeDir: new THREE.Vector3(),
      knockVel: new THREE.Vector3(),
      knockY: 0,
      knockVy: 0,
    };
    this.peds.push(npc);
    return npc;
  }

  public switchProtagonist(): string {
    const prev = this.protagonists[this.activeProtagIdx];
    prev.group.visible = false;
    this.activeProtagIdx = (this.activeProtagIdx + 1) % this.protagonists.length;
    const next = this.protagonists[this.activeProtagIdx];
    next.group.visible = this.playerVisible;
    next.group.position.set(this.playerPos.x, this.playerPos.y - 0.86, this.playerPos.z);
    next.group.rotation.y = this.playerHeading;
    return next.label;
  }

  public setPlayerVisible(visible: boolean): void {
    this.playerVisible = visible;
    const cur = this.protagonists[this.activeProtagIdx];
    if (cur) cur.group.visible = visible;
    this.playerCollider.setEnabled(visible);
  }

  public teleportPlayer(pos: THREE.Vector3, heading: number): void {
    this.playerPos.copy(pos);
    this.playerHeading = heading;
    this.playerVel.set(0, 0, 0);
    this.playerVy = 0;
    this.playerBody.setNextKinematicTranslation({ x: pos.x, y: pos.y, z: pos.z });
    const cur = this.protagonists[this.activeProtagIdx];
    if (cur) {
      cur.group.position.set(pos.x, pos.y - 0.86, pos.z);
      cur.group.rotation.y = heading;
    }
  }

  public updatePlayerOnFoot(
    dt: number,
    controls: ControlsState,
    camYaw: number,
    vehicles: VehicleInstance[],
    onHitByCar: (damage: number) => void
  ): number {
    if (this.hitCooldown > 0) this.hitCooldown -= dt;

    const camFwdX = -Math.sin(camYaw);
    const camFwdZ = -Math.cos(camYaw);
    const camRightX = Math.cos(camYaw);
    const camRightZ = -Math.sin(camYaw);

    const moveX = camFwdX * controls.forward + camRightX * controls.right;
    const moveZ = camFwdZ * controls.forward + camRightZ * controls.right;
    const moveMag = Math.hypot(moveX, moveZ);

    const wantsSprint = controls.sprint && moveMag > 0.1 && this.stamina > 4;
    if (wantsSprint) this.stamina = Math.max(0, this.stamina - dt * 22);
    else this.stamina = Math.min(100, this.stamina + dt * 16);

    const targetSpeed = moveMag > 0.05 ? (wantsSprint ? 8.6 : 4.0) : 0;
    const targetVx = moveMag > 0.05 ? (moveX / moveMag) * targetSpeed : 0;
    const targetVz = moveMag > 0.05 ? (moveZ / moveMag) * targetSpeed : 0;

    const accel = this.playerGrounded ? 14 : 5.5;
    const blend = 1 - Math.exp(-dt * accel);
    this.playerVel.x += (targetVx - this.playerVel.x) * blend;
    this.playerVel.z += (targetVz - this.playerVel.z) * blend;

    if (this.playerGrounded) {
      this.coyoteTimer = 0.12;
      if (this.playerVy < 0) this.playerVy = -1.2;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
      this.playerVy += this.physics.gravityY * dt;
    }

    if (controls.jump && this.coyoteTimer > 0) {
      this.playerVy = 7.4;
      this.coyoteTimer = 0;
      this.playerGrounded = false;
    }

    this.playerController.computeColliderMovement(this.playerCollider, {
      x: this.playerVel.x * dt,
      y: this.playerVy * dt,
      z: this.playerVel.z * dt,
    });
    const corrected = this.playerController.computedMovement();
    this.playerGrounded = this.playerController.computedGrounded();

    const cur = this.playerBody.translation();
    const nx = THREE.MathUtils.clamp(cur.x + corrected.x, WORLD_MIN_X + 16, WORLD_MAX_X - 16);
    const nz = THREE.MathUtils.clamp(cur.z + corrected.z, WORLD_MIN_Z + 16, WORLD_MAX_Z - 16);
    const minGroundY = Math.max(WATER_LEVEL - 0.15, getTerrainHeight(nx, nz)) + 0.84;
    const ny = Math.max(minGroundY, cur.y + corrected.y);

    this.playerBody.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    this.playerPos.set(nx, ny, nz);

    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (horizSpeed > 0.45) {
      const desiredHeading = Math.atan2(this.playerVel.x, this.playerVel.z);
      this.playerHeading = lerpAngle(this.playerHeading, desiredHeading, 1 - Math.exp(-dt * 12));
    }

    if (this.hitCooldown <= 0) {
      for (const v of vehicles) {
        if (Math.abs(v.currentSpeedKmh) < 18) continue;
        const vt = v.chassisBody.translation();
        const dist = Math.hypot(vt.x - nx, vt.z - nz);
        if (dist < 2.6 && Math.abs(vt.y - ny) < 2.0) {
          this.hitCooldown = 1.4;
          const a = Math.atan2(nx - vt.x, nz - vt.z);
          this.playerVel.x += Math.sin(a) * 14;
          this.playerVel.z += Math.cos(a) * 14;
          this.playerVy = 5.5;
          this.hp = Math.max(0, this.hp - 18);
          onHitByCar(18);
          break;
        }
      }
    }

    // Smooth ReadyPlayerMe human skeletal transitions: Idle <-> Walk <-> Run <-> Jump!
    const protag = this.protagonists[this.activeProtagIdx];
    const nextAnim: HumanAnimKey = !this.playerGrounded
      ? 'jump'
      : horizSpeed > 5.6
        ? 'run'
        : horizSpeed > 0.5
          ? 'walk'
          : 'idle';

    if (nextAnim !== this.playerAnim) {
      const fromAct = protag.actions.get(this.playerAnim);
      const toAct = protag.actions.get(nextAnim) ?? protag.actions.get('idle');
      if (toAct) {
        toAct.reset().fadeIn(0.16).play();
        fromAct?.fadeOut(0.16);
      }
      this.playerAnim = nextAnim;
    }

    const activeAct = protag.actions.get(this.playerAnim);
    if (activeAct) {
      if (this.playerAnim === 'run') activeAct.timeScale = horizSpeed / 6.2;
      else if (this.playerAnim === 'walk') activeAct.timeScale = horizSpeed / 3.0;
      else activeAct.timeScale = 1.0;
    }
    protag.mixer.update(dt);

    protag.group.position.set(nx, ny - 0.86, nz);
    protag.group.rotation.y = this.playerHeading;
    return horizSpeed;
  }

  public updatePedestrians(
    dt: number,
    activeCar: VehicleInstance | null,
    hornActive: boolean,
    onPedHit: (pos: THREE.Vector3) => void
  ): void {
    this.pedFrameTick++;
    const carPos = activeCar ? activeCar.chassisBody.translation() : null;
    const carSpd = activeCar ? Math.abs(activeCar.currentSpeedKmh) : 0;

    for (let idx = 0; idx < this.peds.length; idx++) {
      const p = this.peds[idx];
      const distSq = (p.pos.x - this.playerPos.x) ** 2 + (p.pos.z - this.playerPos.z) ** 2;

      // Distance cull far NPCs (>130m hidden, >55m skinning updated at 1/3 rate for 60 FPS!)
      if (distSq > 130 * 130) {
        p.group.visible = false;
        continue;
      }
      p.group.visible = true;
      if (distSq < 55 * 55) {
        p.mixer.update(dt);
      } else if ((this.pedFrameTick + idx) % 3 === 0) {
        p.mixer.update(dt * 3);
      }

      // Physics knockback & tumble if struck by fast vehicle
      if (p.knockY > 0 || p.knockVel.lengthSq() > 0.2) {
        p.pos.x += p.knockVel.x * dt;
        p.pos.z += p.knockVel.z * dt;
        p.knockVel.multiplyScalar(Math.exp(-dt * 2.8));
        p.knockVy -= 18 * dt;
        p.knockY = Math.max(0, p.knockY + p.knockVy * dt);
        if (p.knockY === 0) p.knockVy = 0;
        p.group.position.set(p.pos.x, 0.22 + p.knockY, p.pos.z);
        p.group.rotation.x = p.knockY > 0.05 ? 1.15 : 0;
        continue;
      } else {
        p.group.rotation.x = 0;
      }

      // Dynamic GTA 6 threat reaction (speeding car, horn, near-miss)
      if (carPos) {
        const dx = p.pos.x - carPos.x;
        const dz = p.pos.z - carPos.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 2.35 && carSpd > 16) {
          const ang = Math.atan2(dx, dz);
          const launch = Math.min(18, carSpd * 0.24);
          p.knockVel.set(Math.sin(ang) * launch, 0, Math.cos(ang) * launch);
          p.knockVy = 5.5 + Math.min(4, carSpd * 0.04);
          p.knockY = 0.2;
          p.panicTimer = 6.5;
          onPedHit(p.pos.clone());
          continue;
        }

        if ((dist < 11.5 && carSpd > 26) || (dist < 16 && hornActive)) {
          p.panicTimer = 5.0;
          p.fleeDir.set(dx / Math.max(dist, 0.1), 0, dz / Math.max(dist, 0.1));
        }
      }

      if (p.panicTimer > 0) {
        p.panicTimer -= dt;
        this.switchNPCAnim(p, 'run');
        p.pos.x = THREE.MathUtils.clamp(p.pos.x + p.fleeDir.x * 5.8 * dt, WORLD_MIN_X + 20, WORLD_MAX_X - 20);
        p.pos.z = THREE.MathUtils.clamp(p.pos.z + p.fleeDir.z * 5.8 * dt, WORLD_MIN_Z + 20, WORLD_MAX_Z - 20);
        p.heading = lerpAngle(p.heading, Math.atan2(p.fleeDir.x, p.fleeDir.z), 1 - Math.exp(-dt * 10));
        const gy = this.npcGroundY(p.pos.x, p.pos.z);
        p.pos.y = gy;
        p.group.position.set(p.pos.x, gy, p.pos.z);
        p.group.rotation.y = p.heading;
        continue;
      }

      if (p.routine === 'chat') {
        this.switchNPCAnim(p, 'talk');
        continue;
      }
      if (p.routine === 'dance') {
        this.switchNPCAnim(p, 'dance');
        continue;
      }

      // Strollers occasionally pause to look at storefronts/phones, joggers keep running
      if (p.routine === 'stroll') {
        if (p.pauseTimer > 0) {
          p.pauseTimer -= dt;
          this.switchNPCAnim(p, 'idle');
          continue;
        }
        if (Math.random() < dt * 0.06) {
          p.pauseTimer = 2.5 + Math.random() * 3.0;
          continue;
        }
        this.switchNPCAnim(p, 'walk');
      } else {
        this.switchNPCAnim(p, 'run');
      }

      p.perimeterT += p.baseSpeed * p.dir * dt;
      const cur = this.perimeterPoint(p.blockX, p.blockZ, p.halfSide, p.perimeterT);
      const nxt = this.perimeterPoint(p.blockX, p.blockZ, p.halfSide, p.perimeterT + p.dir * 0.9);
      p.pos.set(cur.x, 0.22, cur.z);
      p.heading = Math.atan2(nxt.x - cur.x, nxt.z - cur.z);
      p.group.position.set(p.pos.x, 0.22, p.pos.z);
      p.group.rotation.y = p.heading;
    }
  }

  private switchNPCAnim(p: LivingNPC, next: HumanAnimKey): void {
    if (p.currentAnim === next) return;
    const fromA = p.actions.get(p.currentAnim);
    const toA = p.actions.get(next) ?? p.actions.get('idle');
    if (toA) {
      toA.reset().fadeIn(0.22).play();
      fromA?.fadeOut(0.22);
    }
    p.currentAnim = next;
  }

  private perimeterPoint(cx: number, cz: number, half: number, t: number): { x: number; z: number } {
    const L = half * 2;
    const tt = ((t % (L * 4)) + L * 4) % (L * 4);
    const side = Math.floor(tt / L);
    const u = tt - side * L - half;
    if (side === 0) return { x: cx + u, z: cz - half };
    if (side === 1) return { x: cx + half, z: cz + u };
    if (side === 2) return { x: cx - u, z: cz + half };
    return { x: cx - half, z: cz - u };
  }
}
