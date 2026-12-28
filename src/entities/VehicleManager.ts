import * as THREE from 'three';
import type { AssetLoader } from '../assets/AssetLoader';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { ParticleSystem } from '../world/Particles';
import { ROAD_COORDS } from '../world/CityBuilder';
import {
  WATER_LEVEL,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  getSurfaceHeight,
  getTerrainHeight,
} from '../world/TerrainHeight';
import {
  VehicleDamageSystem,
  createInitialDamageState,
  type DamageReport,
} from './VehicleDamage';
import type { ControlsState, VehicleInstance, VehicleKind, VehicleSpec } from '../types';

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  ferrari: {
    kind: 'ferrari',
    modelKey: 'ferrari',
    displayName: 'Grotti Turismo R',
    category: '旗舰超跑 · Supercar',
    mass: 1380,
    engineForce: 16200,
    maxSpeedKmh: 252,
    brakeForce: 48,
    handbrakeForce: 70,
    steerMax: 0.48,
    suspensionRest: 0.19,
    suspensionStiffness: 68,
    suspensionCompression: 6.2,
    suspensionRelaxation: 6.6,
    maxSuspensionTravel: 0.13,
    frictionSlip: 3.2,
    driftFrictionSlip: 0.92,
    sideFriction: 1.42,
    awd: true,
    chassisHalfExtents: [0.96, 0.36, 2.2],
    chassisOffsetY: 0.54,
    defaultColor: 0xd91c24,
    enginePitchBase: 78,
  },
  concept_gt: {
    kind: 'concept_gt',
    modelKey: 'car_concept',
    displayName: 'Pfister Leonida GT',
    category: '未来概念超跑 · Hypercar',
    mass: 1460,
    engineForce: 16800,
    maxSpeedKmh: 258,
    brakeForce: 50,
    handbrakeForce: 72,
    steerMax: 0.48,
    suspensionRest: 0.2,
    suspensionStiffness: 66,
    suspensionCompression: 6.0,
    suspensionRelaxation: 6.4,
    maxSuspensionTravel: 0.14,
    frictionSlip: 3.25,
    driftFrictionSlip: 0.95,
    sideFriction: 1.44,
    awd: true,
    chassisHalfExtents: [0.98, 0.38, 2.26],
    chassisOffsetY: 0.56,
    defaultColor: 0x0ea5e9,
    enginePitchBase: 72,
  },
  classic_gt: {
    kind: 'classic_gt',
    modelKey: 'car_concept',
    displayName: 'Imponte Vice GT',
    category: '罪恶都市性能轿跑 · Grand Tourer',
    mass: 1520,
    engineForce: 16000,
    maxSpeedKmh: 232,
    brakeForce: 46,
    handbrakeForce: 66,
    steerMax: 0.5,
    suspensionRest: 0.21,
    suspensionStiffness: 62,
    suspensionCompression: 5.6,
    suspensionRelaxation: 6.0,
    maxSuspensionTravel: 0.15,
    frictionSlip: 2.95,
    driftFrictionSlip: 0.82,
    sideFriction: 1.28,
    awd: false,
    chassisHalfExtents: [0.98, 0.38, 2.26],
    chassisOffsetY: 0.56,
    defaultColor: 0x1e3a8a,
    enginePitchBase: 58,
  },
  police: {
    kind: 'police',
    modelKey: 'car_concept',
    displayName: 'VCPD Interceptor',
    category: '罪恶都市警用拦截车 · Police',
    mass: 1640,
    engineForce: 17200,
    maxSpeedKmh: 242,
    brakeForce: 52,
    handbrakeForce: 70,
    steerMax: 0.5,
    suspensionRest: 0.22,
    suspensionStiffness: 64,
    suspensionCompression: 5.8,
    suspensionRelaxation: 6.2,
    maxSuspensionTravel: 0.15,
    frictionSlip: 3.3,
    driftFrictionSlip: 1.0,
    sideFriction: 1.42,
    awd: true,
    chassisHalfExtents: [0.98, 0.38, 2.26],
    chassisOffsetY: 0.56,
    defaultColor: 0x111827,
    hasSiren: true,
    enginePitchBase: 64,
  },
  drift_spider: {
    kind: 'drift_spider',
    modelKey: 'ferrari',
    displayName: 'Turismo Vice Drift',
    category: '漂移特调超跑 · Drift',
    mass: 1340,
    engineForce: 15800,
    maxSpeedKmh: 238,
    brakeForce: 45,
    handbrakeForce: 68,
    steerMax: 0.56,
    suspensionRest: 0.19,
    suspensionStiffness: 66,
    suspensionCompression: 5.8,
    suspensionRelaxation: 6.2,
    maxSuspensionTravel: 0.13,
    frictionSlip: 2.7,
    driftFrictionSlip: 0.72,
    sideFriction: 1.15,
    awd: false,
    chassisHalfExtents: [0.96, 0.36, 2.2],
    chassisOffsetY: 0.54,
    defaultColor: 0xff3b8d,
    enginePitchBase: 82,
  },
  rally_coupe: {
    kind: 'rally_coupe',
    modelKey: 'rally',
    displayName: 'BF Weevil Turbo',
    category: '街头涡轮钢炮 · Street',
    mass: 1240,
    engineForce: 14200,
    maxSpeedKmh: 210,
    brakeForce: 42,
    handbrakeForce: 62,
    steerMax: 0.52,
    suspensionRest: 0.23,
    suspensionStiffness: 56,
    suspensionCompression: 5.2,
    suspensionRelaxation: 5.6,
    maxSuspensionTravel: 0.16,
    frictionSlip: 2.95,
    driftFrictionSlip: 0.85,
    sideFriction: 1.28,
    awd: true,
    chassisHalfExtents: [0.88, 0.4, 2.02],
    chassisOffsetY: 0.58,
    defaultColor: 0xf97316,
    enginePitchBase: 66,
  },
  taxi: {
    kind: 'taxi',
    modelKey: 'rally',
    displayName: 'Vice Express Cab',
    category: '可选副业出租车 · Taxi',
    mass: 1320,
    engineForce: 13400,
    maxSpeedKmh: 196,
    brakeForce: 40,
    handbrakeForce: 58,
    steerMax: 0.5,
    suspensionRest: 0.23,
    suspensionStiffness: 54,
    suspensionCompression: 5.2,
    suspensionRelaxation: 5.6,
    maxSuspensionTravel: 0.16,
    frictionSlip: 2.85,
    driftFrictionSlip: 0.9,
    sideFriction: 1.24,
    awd: false,
    chassisHalfExtents: [0.88, 0.4, 2.02],
    chassisOffsetY: 0.58,
    defaultColor: 0xf5b716,
    hasTaxiSign: true,
    enginePitchBase: 60,
  },
};

const VICE_PAINT_PALETTE = [
  0xd91c24, // Rosso Corsa
  0xff3b8d, // Vice City Magenta
  0x06b6d4, // Ocean Turquoise
  0xffb300, // Leonida Gold
  0x1d4ed8, // Cobalt Metallic
  0x10b981, // Tropical Emerald
  0xf8fafc, // Pearl White
  0x151922, // Obsidian Black
];

export interface VehicleCallbacks {
  onImpact: (car: VehicleInstance, deltaSpeed: number, point: THREE.Vector3, report: DamageReport) => void;
  onStuntLanded: (car: VehicleInstance, airTime: number, distance: number, flips: number) => void;
}

export class VehicleManager {
  public vehicles: VehicleInstance[] = [];
  public damageSystem: VehicleDamageSystem;
  private nextId = 1;
  private prevVelMap = new Map<number, THREE.Vector3>();
  private bodyMaterialsMap = new Map<number, THREE.MeshPhysicalMaterial[]>();
  private impactCooldownMap = new Map<number, number>();

  // Scratch vectors to avoid per-frame allocations
  private tmpQ = new THREE.Quaternion();
  private tmpCurrPos = new THREE.Vector3();
  private tmpFwd = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpUp = new THREE.Vector3();
  private tmpVel = new THREE.Vector3();
  private tmpDeltaVel = new THREE.Vector3();

  constructor(
    private scene: THREE.Scene,
    private assets: AssetLoader,
    private physics: PhysicsWorld,
    private particles: ParticleSystem
  ) {
    this.damageSystem = new VehicleDamageSystem(scene, physics, particles);
  }

  public spawnInitialFleet(): void {
    // Showcase realistic Vice City fleet parked across Ocean Drive, Pegassi Residences & outer Leonida biomes!
    this.spawnVehicle('ferrari', new THREE.Vector3(31.8, 0.95, 16), Math.PI, 0xd91c24, false);
    this.spawnVehicle('concept_gt', new THREE.Vector3(40.2, 1.0, 9), 0, 0x06b6d4, false);
    this.spawnVehicle('rally_coupe', new THREE.Vector3(24, 1.0, 27), Math.PI * 0.5, 0xf5b716, false);
    this.spawnVehicle('police', new THREE.Vector3(-31.8, 1.0, 12), Math.PI, 0x111827, false);
    this.spawnVehicle('ferrari', new THREE.Vector3(88, 0.95, 22), Math.PI * 0.72, 0xf8fafc, false);
    this.spawnVehicle('rally_coupe', new THREE.Vector3(144, 1.0, 29), Math.PI * 0.5, 0xf5b716, false);
    this.spawnVehicle('drift_spider', new THREE.Vector3(104, 0.95, 22), Math.PI, 0xff3b8d, false);
    this.spawnVehicle('rally_coupe', new THREE.Vector3(-138, 1.05, -56), 0, 0x10b981, false);
    this.spawnVehicle('taxi', new THREE.Vector3(104, 1.0, -18), Math.PI, 0xf5b716, false);
    this.spawnVehicle('ferrari', new THREE.Vector3(186, 0.95, 108), Math.PI / 2, 0xffb300, false);

    // Outer Leonida Biomes Fleet
    const keyY = getTerrainHeight(386, 20) + 1.05;
    this.spawnVehicle('rally_coupe', new THREE.Vector3(386, keyY, 20), Math.PI * 0.85, 0xf59e0b, false);
    const mtnY = getTerrainHeight(-82, -296) + 1.1;
    this.spawnVehicle('rally_coupe', new THREE.Vector3(-82, mtnY, -296), 0.15, 0x10b981, false);
    this.spawnVehicle('classic_gt', new THREE.Vector3(-128, 1.15, 241), Math.PI * 0.35, 0x0d9488, false);
    this.spawnVehicle('rally_coupe', new THREE.Vector3(-198, 1.45, 108), -Math.PI / 2, 0xf97316, false);

    // Cruising AI photorealistic traffic (5 well-spaced sleek cars to keep FPS silky!)
    const aiSpawns: Array<[VehicleKind, number, number, 'x' | 'z', 1 | -1, number]> = [
      ['concept_gt', 36 + 3.6, -78, 'z', 1, 0xf8fafc],
      ['rally_coupe', -36 - 3.6, 84, 'z', -1, 0x10b981],
      ['police', -108 + 3.6, -64, 'z', 1, 0x111827],
      ['ferrari', -48, 36 + 3.6, 'x', 1, 0x151922],
      ['taxi', 82, -36 - 3.6, 'x', -1, 0xf5b716],
    ];

    for (const [kind, x, z, axis, sign, color] of aiSpawns) {
      const yaw = axis === 'z' ? (sign > 0 ? 0 : Math.PI) : sign > 0 ? Math.PI / 2 : -Math.PI / 2;
      const v = this.spawnVehicle(kind, new THREE.Vector3(x, 1.0, z), yaw, color, true);
      v.aiLaneAxis = axis;
      v.aiSign = sign;
      v.aiSpeed = kind === 'ferrari' || kind === 'concept_gt' ? 15.5 : 12;
    }
  }

  public spawnVehicle(
    kind: VehicleKind,
    pos: THREE.Vector3,
    yaw: number,
    paintColor?: number,
    isAI = false
  ): VehicleInstance {
    const spec = VEHICLE_SPECS[kind];
    const color = paintColor ?? spec.defaultColor;
    const built = this.assets.instantiateVehicle(spec, color);

    const { body, collider, controller } = this.physics.createVehicleRig(spec, pos, yaw, built.wheels);
    built.root.position.copy(pos);
    built.root.rotation.y = yaw;
    this.scene.add(built.root);

    let sirenBar: VehicleInstance['sirenBar'];
    if (spec.hasSiren) {
      sirenBar = this.attachPoliceLightbar(built.root, built.size.y - spec.chassisOffsetY);
    }

    const id = this.nextId++;
    this.prevVelMap.set(id, new THREE.Vector3());
    this.bodyMaterialsMap.set(id, built.bodyMaterials);
    this.impactCooldownMap.set(id, 0);

    const qInit = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);

    const instance: VehicleInstance = {
      id,
      spec,
      root: built.root,
      chassisBody: body,
      chassisCollider: collider,
      controller,
      wheels: built.wheels,
      tailMaterials: built.tailMaterials,
      headlightMaterials: built.headlightMaterials,
      glassMaterials: built.glassMaterials,
      deformTargets: built.deformTargets,
      headlightMeshes: [],
      sirenBar,
      paintColor: color,
      hp: 100,
      maxHp: 100,
      damage: createInitialDamageState(),
      prevPos: pos.clone(),
      prevQuat: qInit,
      isPlayerControlled: false,
      isAI,
      isPoliceChaser: false,
      aiSpeed: 12,
      aiLaneAxis: 'z',
      aiSign: 1,
      aiTurnCooldown: 0,
      currentSteer: 0,
      currentSpeedKmh: 0,
      groundedWheels: 4,
      airTime: 0,
      airStartPos: pos.clone(),
      airTotalRoll: 0,
      isDrifting: false,
      driftIntensity: 0,
      smokeAcc: 0,
      hornActive: false,
      flippedTimer: 0,
    };

    this.vehicles.push(instance);
    return instance;
  }

  private attachPoliceLightbar(root: THREE.Group, roofY: number): VehicleInstance['sirenBar'] {
    const barGroup = new THREE.Group();
    barGroup.position.set(0, roofY + 0.04, -0.05);

    const baseMat = new THREE.MeshStandardMaterial({ color: 0x151922, roughness: 0.4, metalness: 0.7 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.06, 0.24), baseMat);
    barGroup.add(base);

    const redMat = new THREE.MeshStandardMaterial({
      color: 0xff2233,
      emissive: 0xff1122,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    const blueMat = new THREE.MeshStandardMaterial({
      color: 0x2277ff,
      emissive: 0x1166ff,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    const geo = new THREE.BoxGeometry(0.46, 0.12, 0.2);
    const redMesh = new THREE.Mesh(geo, redMat);
    redMesh.position.set(0.29, 0.08, 0);
    const blueMesh = new THREE.Mesh(geo, blueMat);
    blueMesh.position.set(-0.29, 0.08, 0);

    const redLight = new THREE.PointLight(0xff2233, 0, 18, 1.5);
    redLight.position.set(0.35, 0.32, 0);
    const blueLight = new THREE.PointLight(0x2288ff, 0, 18, 1.5);
    blueLight.position.set(-0.35, 0.32, 0);

    barGroup.add(redMesh, blueMesh, redLight, blueLight);
    root.add(barGroup);

    return { redLight, blueLight, redMesh, blueMesh, active: false };
  }

  public spawnNearPlayer(kind: VehicleKind, playerPos: THREE.Vector3, forwardYaw: number): VehicleInstance {
    const offset = new THREE.Vector3(Math.sin(forwardYaw) * 6.8, 0, Math.cos(forwardYaw) * 6.8);
    const spawnPos = playerPos.clone().add(offset);
    spawnPos.x = THREE.MathUtils.clamp(spawnPos.x, WORLD_MIN_X + 20, WORLD_MAX_X - 20);
    spawnPos.z = THREE.MathUtils.clamp(spawnPos.z, WORLD_MIN_Z + 20, WORLD_MAX_Z - 20);
    spawnPos.y = Math.max(playerPos.y, getSurfaceHeight(spawnPos.x, spawnPos.z)) + 1.25;
    const paint =
      kind === 'police' || kind === 'taxi'
        ? VEHICLE_SPECS[kind].defaultColor
        : VICE_PAINT_PALETTE[Math.floor(Math.random() * VICE_PAINT_PALETTE.length)];
    return this.spawnVehicle(kind, spawnPos, forwardYaw + Math.PI / 2, paint, false);
  }

  public findNearest(pos: THREE.Vector3, maxDist = 5.4): VehicleInstance | null {
    let best: VehicleInstance | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      const tr = v.chassisBody.translation();
      const d = Math.hypot(tr.x - pos.x, tr.z - pos.z);
      if (d < bestD && Math.abs(tr.y - pos.y) < 3.5) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  public repairOnly(car: VehicleInstance): void {
    const mats = this.bodyMaterialsMap.get(car.id) ?? [];
    this.damageSystem.repairVehicle(car, mats);
  }

  public repairAndRespray(car: VehicleInstance): number {
    const nextColor = VICE_PAINT_PALETTE[Math.floor(Math.random() * VICE_PAINT_PALETTE.length)];
    car.paintColor = nextColor;
    const mats = this.bodyMaterialsMap.get(car.id) ?? [];
    this.damageSystem.repairVehicle(car, mats);
    return nextColor;
  }

  public tunePerformance(car: VehicleInstance): void {
    car.spec = {
      ...car.spec,
      engineForce: Math.min(24000, Math.round(car.spec.engineForce * 1.15)),
      maxSpeedKmh: Math.min(310, Math.round(car.spec.maxSpeedKmh + 22)),
    };
    this.repairAndRespray(car);
  }

  public applySimulatedCrash(car: VehicleInstance, intensity = 16, localDir = new THREE.Vector3(0, 0, -1)): DamageReport {
    const rot = car.chassisBody.rotation();
    this.tmpQ.set(rot.x, rot.y, rot.z, rot.w);
    const worldDelta = localDir.clone().normalize().multiplyScalar(intensity).applyQuaternion(this.tmpQ);
    const mats = this.bodyMaterialsMap.get(car.id) ?? [];
    return this.damageSystem.applyCollisionDamage(car, intensity, worldDelta, mats);
  }

  public snapInterpolation(car: VehicleInstance): void {
    const tr = car.chassisBody.translation();
    const rot = car.chassisBody.rotation();
    car.prevPos.set(tr.x, tr.y, tr.z);
    car.prevQuat.set(rot.x, rot.y, rot.z, rot.w);
    car.root.position.copy(car.prevPos);
    car.root.quaternion.copy(car.prevQuat);
    this.prevVelMap.get(car.id)?.set(0, 0, 0);
  }

  public flipUpright(car: VehicleInstance): void {
    const tr = car.chassisBody.translation();
    const rot = car.chassisBody.rotation();
    const q = new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const yaw = Math.atan2(fwd.x, fwd.z);
    const upright = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    car.chassisBody.setTranslation({ x: tr.x, y: tr.y + 1.35, z: tr.z }, true);
    car.chassisBody.setRotation({ x: upright.x, y: upright.y, z: upright.z, w: upright.w }, true);
    car.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    car.chassisBody.setLinvel({ x: 0, y: 1.5, z: 0 }, true);
    car.flippedTimer = 0;
    this.snapInterpolation(car);
  }

  public toggleSiren(car: VehicleInstance): boolean {
    if (!car.sirenBar) return false;
    car.sirenBar.active = !car.sirenBar.active;
    return car.sirenBar.active;
  }

  /**
   * PHASE 1 (Runs strictly inside the fixed 1/60s physics accumulator BEFORE physics.step):
   * Snapshots pre-step transforms for smooth visual interpolation, updates Rapier raycast vehicle
   * controls, applies damage-aware engine degradation & capped downforce.
   */
  public stepPhysics(
    fixedDt: number,
    activeCar: VehicleInstance | null,
    controls: ControlsState,
    playerPos: THREE.Vector3,
    wantedLevel: number
  ): void {
    for (const v of this.vehicles) {
      if (v.spec.kind === 'police' && v !== activeCar) {
        v.isPoliceChaser = wantedLevel > 0;
        if (v.sirenBar) v.sirenBar.active = wantedLevel > 0;
      }
    }

    for (const car of this.vehicles) {
      const ctrl = car.controller;
      const body = car.chassisBody;
      const spec = car.spec;

      const tr = body.translation();
      const rot = body.rotation();
      const lv = body.linvel();

      // Snapshot pre-step pose for buttery frame interpolation!
      car.prevPos.set(tr.x, tr.y, tr.z);
      car.prevQuat.set(rot.x, rot.y, rot.z, rot.w);

      const cd = this.impactCooldownMap.get(car.id) ?? 0;
      if (cd > 0) this.impactCooldownMap.set(car.id, Math.max(0, cd - fixedDt));

      const distSqToPlayer = (tr.x - playerPos.x) ** 2 + (tr.z - playerPos.z) ** 2;
      const isIdleParked = !car.isPlayerControlled && !car.isAI && !car.isPoliceChaser;
      const speedSq = lv.x * lv.x + lv.y * lv.y + lv.z * lv.z;
      if (isIdleParked && distSqToPlayer > 78 * 78 && speedSq < 0.04) {
        continue;
      }

      const av = body.angvel();
      this.tmpQ.set(rot.x, rot.y, rot.z, rot.w);
      this.tmpFwd.set(0, 0, 1).applyQuaternion(this.tmpQ);
      this.tmpRight.set(1, 0, 0).applyQuaternion(this.tmpQ);
      this.tmpUp.set(0, 1, 0).applyQuaternion(this.tmpQ);
      this.tmpVel.set(lv.x, lv.y, lv.z);

      const forwardSpeed = this.tmpVel.dot(this.tmpFwd);
      const lateralSpeed = this.tmpVel.dot(this.tmpRight);
      car.currentSpeedKmh = forwardSpeed * 3.6;

      let throttle = 0;
      let steerTarget = 0;
      let handbrake = false;
      let nitro = false;
      let brakeInput = false;

      // Engine health factor: damaged cars lose top speed; wrecked (hp=0) stalls cleanly!
      const engineHealthMul =
        car.hp <= 0 ? 0.0 : car.hp < 20 ? 0.65 : car.hp < 44 ? 0.84 : 1.0;

      if (car === activeCar) {
        throttle = car.hp <= 0 ? 0 : controls.forward;
        handbrake = controls.handbrake;
        nitro = car.hp > 0 && controls.nitro && throttle > 0.1;
        car.hornActive = controls.horn;

        const speedNorm = Math.min(1, Math.abs(car.currentSpeedKmh) / 185);
        const maxSteerNow = THREE.MathUtils.lerp(spec.steerMax, spec.steerMax * 0.34, speedNorm);
        // Subtle damaged-alignment steering pull when one side is heavily crumpled
        const alignPull =
          car.hp < 55 ? (car.damage.zones.left - car.damage.zones.right) * 0.065 : 0;
        steerTarget = THREE.MathUtils.clamp(-controls.right * maxSteerNow + alignPull, -spec.steerMax, spec.steerMax);

        if (throttle < -0.1 && forwardSpeed > 1.8) brakeInput = true;
      } else if (car.isPoliceChaser && car.hp > 0) {
        const dx = playerPos.x - tr.x;
        const dz = playerPos.z - tr.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 195 && dist > 6) {
          const desiredYaw = Math.atan2(dx, dz);
          const curYaw = Math.atan2(this.tmpFwd.x, this.tmpFwd.z);
          const diff = ((desiredYaw - curYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
          steerTarget = THREE.MathUtils.clamp(diff * 0.9, -spec.steerMax, spec.steerMax);
          throttle = dist > 12 ? 0.92 : 0.4;
        }
      } else if (car.isAI && car.hp > 0) {
        const ai = this.computeTrafficAI(car, tr, this.tmpFwd, fixedDt);
        throttle = ai.throttle;
        steerTarget = ai.steer;
        brakeInput = ai.brake;
      }

      const steerRate = car === activeCar ? 10.0 : 6.0;
      car.currentSteer += (steerTarget - car.currentSteer) * Math.min(1, fixedDt * steerRate);

      const maxSpdMs = ((nitro ? spec.maxSpeedKmh * 1.22 : spec.maxSpeedKmh) * engineHealthMul) / 3.6;
      let engineF = 0;
      let frontBrake = 0;
      let rearBrake = 0;

      if (car.hp <= 0) {
        // Wrecked car gently rolls to a halt
        frontBrake = 14;
        rearBrake = 14;
      } else if (brakeInput) {
        frontBrake = spec.brakeForce;
        rearBrake = spec.brakeForce * 0.85;
      } else if (handbrake) {
        rearBrake = spec.handbrakeForce;
        engineF = throttle > 0 ? spec.engineForce * 0.35 * engineHealthMul : 0;
      } else if (Math.abs(throttle) > 0.04) {
        const goingForward = throttle > 0;
        const speedLimit = goingForward ? maxSpdMs : 16;
        const atLimit = goingForward ? forwardSpeed >= speedLimit : forwardSpeed <= -speedLimit;
        if (!atLimit) {
          engineF =
            throttle *
            spec.engineForce *
            engineHealthMul *
            (goingForward ? (nitro ? 1.48 : 1.0) : 0.65);
        }
      } else if (!car.isAI && !car.isPoliceChaser) {
        if (Math.abs(forwardSpeed) < 0.8) {
          frontBrake = 18;
          rearBrake = 18;
        } else {
          frontBrake = 2.5;
          rearBrake = 2.5;
        }
      }

      const wheelCount = ctrl.numWheels();
      for (let i = 0; i < wheelCount; i++) {
        const isFront = i < 2;
        ctrl.setWheelSteering(i, isFront ? car.currentSteer : 0);

        const driveWeight = spec.awd ? 0.5 : isFront ? 0.0 : 1.0;
        ctrl.setWheelEngineForce(i, engineF * driveWeight);
        ctrl.setWheelBrake(i, isFront ? frontBrake : rearBrake);

        const rearSlide = !isFront && handbrake;
        ctrl.setWheelFrictionSlip(i, rearSlide ? spec.driftFrictionSlip : spec.frictionSlip);
        ctrl.setWheelSideFrictionStiffness(i, rearSlide ? spec.sideFriction * 0.42 : spec.sideFriction);
      }

      ctrl.updateVehicle(fixedDt);

      let grounded = 0;
      for (let i = 0; i < wheelCount; i++) {
        if (ctrl.wheelIsInContact(i)) grounded++;
      }
      car.groundedWheels = grounded;

      if (car === activeCar) {
        // Gentle capped aero downforce (keeps tires planted at 250 km/h WITHOUT bottoming out springs!)
        if (grounded >= 2 && Math.abs(forwardSpeed) > 14) {
          const aero = Math.min(spec.mass * 1.4, spec.mass * 0.018 * Math.abs(forwardSpeed)) * fixedDt;
          body.applyImpulse({ x: 0, y: -aero, z: 0 }, true);
        }
        if (nitro && grounded >= 2) {
          const push = spec.mass * 8.8 * fixedDt;
          body.applyImpulse({ x: this.tmpFwd.x * push, y: 0, z: this.tmpFwd.z * push }, true);
        }
        if (grounded === 0) {
          const torqueStrength = spec.mass * 2.1 * fixedDt;
          const pitchAxis = this.tmpRight.clone().multiplyScalar(controls.forward * torqueStrength);
          const rollAxis = this.tmpFwd.clone().multiplyScalar(-controls.right * torqueStrength * 1.15);
          body.applyTorqueImpulse(
            {
              x: pitchAxis.x + rollAxis.x,
              y: pitchAxis.y + rollAxis.y,
              z: pitchAxis.z + rollAxis.z,
            },
            true
          );
        }
      }

      if (tr.y < WATER_LEVEL - 1.45) {
        body.setTranslation({ x: 32, y: 2.5, z: 16 }, true);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        this.snapInterpolation(car);
      }

      const absLat = Math.abs(lateralSpeed);
      const isDriftingNow =
        grounded >= 2 && Math.abs(forwardSpeed) > 6.5 && (absLat > 3.0 || (handbrake && Math.abs(forwardSpeed) > 9));
      car.isDrifting = isDriftingNow;
      car.driftIntensity = isDriftingNow ? Math.min(1, (absLat - 1.5) / 7.5 + (handbrake ? 0.35 : 0)) : 0;

      if (car === activeCar) {
        if (grounded === 0 && tr.y > 1.6) {
          if (car.airTime === 0) {
            car.airStartPos.set(tr.x, tr.y, tr.z);
            car.airTotalRoll = 0;
          }
          car.airTime += fixedDt;
          car.airTotalRoll += Math.abs(av.x * this.tmpFwd.x + av.y * this.tmpFwd.y + av.z * this.tmpFwd.z) * fixedDt;
        }
        if (this.tmpUp.y < 0.25 && this.tmpVel.length() < 2.2) car.flippedTimer += fixedDt;
        else car.flippedTimer = 0;
      }
    }
  }

  /**
   * PHASE 2 (Runs right AFTER physics.step(fixedDt) inside the fixed accumulator):
   * Measures exact fixed-step collision delta-V (immune to frame-time spikes!) and triggers
   * 3D vehicle damage, flying debris, stunt landings, and impacts!
   */
  public postPhysicsStep(
    activeCar: VehicleInstance | null,
    callbacks: VehicleCallbacks
  ): void {
    for (const car of this.vehicles) {
      const body = car.chassisBody;
      const tr = body.translation();
      const lv = body.linvel();

      this.tmpVel.set(lv.x, lv.y, lv.z);
      const prevV = this.prevVelMap.get(car.id)!;
      this.tmpDeltaVel.subVectors(this.tmpVel, prevV);
      prevV.copy(this.tmpVel);

      // Weight horizontal impact strongly so normal spring landings don't falsely damage bumpers!
      const horizDelta = Math.hypot(this.tmpDeltaVel.x, this.tmpDeltaVel.z);
      const vertDelta = Math.abs(this.tmpDeltaVel.y);
      const effectiveDeltaV = Math.max(horizDelta, vertDelta * 0.62);

      const cooldown = this.impactCooldownMap.get(car.id) ?? 0;
      if (effectiveDeltaV > 6.2 && cooldown <= 0) {
        this.impactCooldownMap.set(car.id, 0.22);
        const mats = this.bodyMaterialsMap.get(car.id) ?? [];
        const report = this.damageSystem.applyCollisionDamage(
          car,
          effectiveDeltaV,
          this.tmpDeltaVel,
          mats
        );
        if (car === activeCar) {
          const rot = body.rotation();
          this.tmpQ.set(rot.x, rot.y, rot.z, rot.w);
          this.tmpFwd.set(0, 0, 1).applyQuaternion(this.tmpQ);
          const impactPt = new THREE.Vector3(tr.x, tr.y + 0.3, tr.z).addScaledVector(this.tmpFwd, 1.8);
          callbacks.onImpact(car, effectiveDeltaV, impactPt, report);
        }
      }

      // Check stunt landing cleanly right after physics step
      if (car === activeCar && car.groundedWheels >= 2 && car.airTime > 0) {
        const dist = Math.hypot(tr.x - car.airStartPos.x, tr.z - car.airStartPos.z);
        if (car.airTime > 0.72 && dist > 11) {
          const flips = Math.floor(car.airTotalRoll / (Math.PI * 1.45));
          callbacks.onStuntLanded(car, car.airTime, dist, flips);
        }
        car.airTime = 0;
        car.airTotalRoll = 0;
      }
    }
  }

  /**
   * PHASE 3 (Runs ONCE per render frame AFTER all fixed physics steps complete):
   * Interpolates every vehicle's rendered transform between prevPos/prevQuat and current physics
   * state by `alpha` (0..1), guaranteeing zero high-speed twitching or frame-mismatch stutter!
   */
  public syncVisuals(
    alpha: number,
    renderDt: number,
    activeCar: VehicleInstance | null,
    controls: ControlsState,
    playerPos: THREE.Vector3
  ): void {
    const now = performance.now() * 0.001;
    const tAlpha = THREE.MathUtils.clamp(alpha, 0, 1);

    for (const car of this.vehicles) {
      const tr = car.chassisBody.translation();
      const distSqToPlayer = (tr.x - playerPos.x) ** 2 + (tr.z - playerPos.z) ** 2;
      const isIdleParked = !car.isPlayerControlled && !car.isAI && !car.isPoliceChaser;
      if (isIdleParked && distSqToPlayer > 210 * 210) {
        car.root.visible = false;
        continue;
      }
      car.root.visible = true;

      const rot = car.chassisBody.rotation();
      this.tmpCurrPos.set(tr.x, tr.y, tr.z);
      this.tmpQ.set(rot.x, rot.y, rot.z, rot.w);

      // Smooth sub-step visual interpolation (eliminates high-speed jitter completely!)
      car.root.position.lerpVectors(car.prevPos, this.tmpCurrPos, tAlpha);
      car.root.quaternion.slerpQuaternions(car.prevQuat, this.tmpQ, tAlpha);

      const ctrl = car.controller;
      const spec = car.spec;
      const wheelCount = ctrl.numWheels();
      const wheelSmooth = 1 - Math.exp(-renderDt * 24);

      for (let i = 0; i < Math.min(wheelCount, car.wheels.length); i++) {
        const w = car.wheels[i];
        const conn = ctrl.wheelChassisConnectionPointCs(i);
        const suspLen = ctrl.wheelSuspensionLength(i) ?? spec.suspensionRest;
        const steer = ctrl.wheelSteering(i) ?? 0;
        const rotAng = ctrl.wheelRotation(i) ?? 0;

        if (conn) {
          const rawY = conn.y - suspLen + spec.chassisOffsetY;
          const clampedY = THREE.MathUtils.clamp(rawY, w.restVisualY - 0.085, w.restVisualY + 0.075);
          w.steerPivot.position.y += (clampedY - w.steerPivot.position.y) * wheelSmooth;
        }
        w.steerPivot.rotation.y = steer;
        w.spinPivot.rotation.x = rotAng;
      }

      // Taillight glow (dimmed/broken when rear is smashed!)
      const brakeLit =
        car === activeCar &&
        (controls.handbrake || (controls.forward < -0.1 && car.currentSpeedKmh > 6));
      const brakingGlow = car.damage.taillightsBroken
        ? brakeLit
          ? 0.45
          : 0.08
        : brakeLit
          ? 3.2
          : 0.75;
      for (const tm of car.tailMaterials) tm.emissiveIntensity = brakingGlow;

      if (car.sirenBar) {
        if (car.sirenBar.active) {
          const phase = Math.sin(now * 16) > 0;
          car.sirenBar.redLight.intensity = phase ? 10 : 0.4;
          car.sirenBar.blueLight.intensity = phase ? 0.4 : 10;
          (car.sirenBar.redMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = phase ? 3.8 : 0.4;
          (car.sirenBar.blueMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = phase ? 0.4 : 3.8;
        } else {
          car.sirenBar.redLight.intensity = 0;
          car.sirenBar.blueLight.intensity = 0;
          (car.sirenBar.redMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.25;
          (car.sirenBar.blueMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.25;
        }
      }

      // Active player exhaust nitro flames & drift tire smoke (positioned using interpolated car.root!)
      if (car === activeCar) {
        this.tmpFwd.set(0, 0, 1).applyQuaternion(car.root.quaternion);
        if (car.hp > 0 && controls.nitro && controls.forward > 0.1 && car.groundedWheels >= 2) {
          const tailPos = car.root.position
            .clone()
            .addScaledVector(this.tmpFwd, -2.2)
            .add(new THREE.Vector3(0, -0.15, 0));
          this.particles.emitNitroFlame(tailPos, this.tmpFwd.clone().negate());
        }
        if (car.isDrifting) {
          car.smokeAcc += renderDt * (12 + car.driftIntensity * 22);
          while (car.smokeAcc >= 1) {
            car.smokeAcc -= 1;
            for (const wi of [2, 3]) {
              const cp = ctrl.wheelContactPoint(wi);
              if (cp) {
                this.particles.emitTireSmoke(
                  new THREE.Vector3(cp.x, cp.y + 0.1, cp.z),
                  0.7 + car.driftIntensity * 0.6
                );
              }
            }
          }
        }
      }
    }

    // Update flying physical debris & progressive damage smoke/steam/fire particles!
    this.damageSystem.updateVisualEffects(renderDt, this.vehicles);
  }

  private computeTrafficAI(
    car: VehicleInstance,
    tr: { x: number; y: number; z: number },
    fwd: THREE.Vector3,
    dt: number
  ): { throttle: number; steer: number; brake: boolean } {
    if (car.aiTurnCooldown > 0) car.aiTurnCooldown -= dt;

    if (Math.abs(tr.x) > 195 || Math.abs(tr.z) > 195) {
      car.aiSign = (car.aiSign * -1) as 1 | -1;
      car.aiTurnCooldown = 3.0;
    }

    if (car.aiTurnCooldown <= 0) {
      const coord = car.aiLaneAxis === 'z' ? tr.z : tr.x;
      for (const r of ROAD_COORDS) {
        if (Math.abs(coord - r) < 3.5 && Math.random() < 0.38) {
          car.aiLaneAxis = car.aiLaneAxis === 'z' ? 'x' : 'z';
          car.aiSign = Math.random() < 0.5 ? 1 : -1;
          car.aiTurnCooldown = 4.5;
          break;
        }
      }
    }

    const targetYaw =
      car.aiLaneAxis === 'z'
        ? car.aiSign > 0
          ? 0
          : Math.PI
        : car.aiSign > 0
          ? Math.PI / 2
          : -Math.PI / 2;

    const laneCoord = car.aiLaneAxis === 'z' ? tr.x : tr.z;
    const nearestRoad = ROAD_COORDS.reduce((a, b) =>
      Math.abs(a - laneCoord) < Math.abs(b - laneCoord) ? a : b
    );
    const desiredLane = nearestRoad + (car.aiLaneAxis === 'z' ? -3.6 * car.aiSign : 3.6 * car.aiSign);
    const laneErr = THREE.MathUtils.clamp((desiredLane - laneCoord) * 0.08, -0.35, 0.35);

    const curYaw = Math.atan2(fwd.x, fwd.z);
    const yawErr = ((targetYaw - curYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    const laneSteerAdjust = car.aiLaneAxis === 'z' ? laneErr * car.aiSign : -laneErr * car.aiSign;
    const steer = THREE.MathUtils.clamp(yawErr * 0.9 + laneSteerAdjust, -0.45, 0.45);

    let blocked = false;
    for (const other of this.vehicles) {
      if (other === car) continue;
      const ot = other.chassisBody.translation();
      const dx = ot.x - tr.x;
      const dz = ot.z - tr.z;
      const ahead = dx * fwd.x + dz * fwd.z;
      const side = Math.abs(dx * -fwd.z + dz * fwd.x);
      if (ahead > 1.5 && ahead < 11.5 && side < 3.2) {
        blocked = true;
        break;
      }
    }

    if (blocked) return { throttle: 0, steer, brake: true };
    const curSpeedMs = Math.abs(car.currentSpeedKmh) / 3.6;
    return { throttle: curSpeedMs < car.aiSpeed ? 0.55 : 0.08, steer, brake: false };
  }
}
