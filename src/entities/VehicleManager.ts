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
  onImpact: (car: VehicleInstance, deltaSpeed: number, point: THREE.Vector3) => void;
  onStuntLanded: (car: VehicleInstance, airTime: number, distance: number, flips: number) => void;
}

export class VehicleManager {
  public vehicles: VehicleInstance[] = [];
  private nextId = 1;
  private prevVelMap = new Map<number, THREE.Vector3>();
  private bodyMaterialsMap = new Map<number, THREE.MeshPhysicalMaterial[]>();

  constructor(
    private scene: THREE.Scene,
    private assets: AssetLoader,
    private physics: PhysicsWorld,
    private particles: ParticleSystem
  ) {}

  public spawnInitialFleet(): void {
    // Showcase realistic Vice City fleet parked across Ocean Drive, Pegassi Residences & outer Leonida biomes!
    this.spawnVehicle('ferrari', new THREE.Vector3(31.8, 0.95, 16), Math.PI, 0xd91c24, false);
    this.spawnVehicle('concept_gt', new THREE.Vector3(40.2, 1.0, 9), 0, 0x06b6d4, false);
    this.spawnVehicle('rally_coupe', new THREE.Vector3(24, 1.0, 27), Math.PI * 0.5, 0xf5b716, false);
    this.spawnVehicle('police', new THREE.Vector3(-31.8, 1.0, 12), Math.PI, 0x111827, false);
    // Pearl White Grotti Cheetah outside Pegassi Residences Rotunda (ULTIMATE_EDITION_GROTTI_CHEETAH_01.jpg!)
    this.spawnVehicle('ferrari', new THREE.Vector3(88, 0.95, 22), Math.PI * 0.72, 0xf8fafc, false);
    // Vintage Vice Yellow Coupe outside Ocean View Hotel (VAPID_STANIER_01.jpg!)
    this.spawnVehicle('rally_coupe', new THREE.Vector3(144, 1.0, 29), Math.PI * 0.5, 0xf5b716, false);
    this.spawnVehicle('drift_spider', new THREE.Vector3(104, 0.95, 22), Math.PI, 0xff3b8d, false);
    this.spawnVehicle('rally_coupe', new THREE.Vector3(-138, 1.05, -56), 0, 0x10b981, false);
    this.spawnVehicle('taxi', new THREE.Vector3(104, 1.0, -18), Math.PI, 0xf5b716, false);
    this.spawnVehicle('ferrari', new THREE.Vector3(186, 0.95, 108), Math.PI / 2, 0xffb300, false);

    // Outer Leonida Biomes Fleet!
    // 1. Classic retro collector car parked under Leonida Key Stilt Safehouse (SAFEHOUSE_VEHICLES_01.jpg!)
    const keyY = getTerrainHeight(386, 20) + 1.05;
    this.spawnVehicle('rally_coupe', new THREE.Vector3(386, keyY, 20), Math.PI * 0.85, 0xf59e0b, false);
    // 2. Rally off-roader parked at Mount Kalaga Scenic Summit Overlook!
    const mtnY = getTerrainHeight(-82, -296) + 1.1;
    this.spawnVehicle('rally_coupe', new THREE.Vector3(-82, mtnY, -296), 0.15, 0x10b981, false);
    // 3. Vintage collector coupe outside Port Gellhorn Starlet Motel (Port_Gellhorn_01.jpg!)
    this.spawnVehicle('classic_gt', new THREE.Vector3(-128, 1.15, 241), Math.PI * 0.35, 0x0d9488, false);
    // 4. Muscle car ready at Grassrivers Swamp Boardwalk entrance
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

    const instance: VehicleInstance = {
      id,
      spec,
      root: built.root,
      chassisBody: body,
      chassisCollider: collider,
      controller,
      wheels: built.wheels,
      tailMaterials: built.tailMaterials,
      headlightMeshes: [],
      sirenBar,
      paintColor: color,
      hp: 100,
      maxHp: 100,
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

  public repairAndRespray(car: VehicleInstance): number {
    car.hp = car.maxHp;
    const nextColor = VICE_PAINT_PALETTE[Math.floor(Math.random() * VICE_PAINT_PALETTE.length)];
    car.paintColor = nextColor;
    const mats = this.bodyMaterialsMap.get(car.id) ?? [];
    for (const m of mats) m.color.setHex(nextColor);
    return nextColor;
  }

  public tunePerformance(car: VehicleInstance): void {
    car.hp = car.maxHp;
    car.spec = {
      ...car.spec,
      engineForce: Math.min(24000, Math.round(car.spec.engineForce * 1.15)),
      maxSpeedKmh: Math.min(310, Math.round(car.spec.maxSpeedKmh + 22)),
    };
    this.repairAndRespray(car);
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
  }

  public toggleSiren(car: VehicleInstance): boolean {
    if (!car.sirenBar) return false;
    car.sirenBar.active = !car.sirenBar.active;
    return car.sirenBar.active;
  }

  public updatePhysicsAndVisuals(
    dt: number,
    activeCar: VehicleInstance | null,
    controls: ControlsState,
    playerPos: THREE.Vector3,
    wantedLevel: number,
    callbacks: VehicleCallbacks
  ): void {
    const now = performance.now() * 0.001;
    const tmpQ = new THREE.Quaternion();
    const tmpFwd = new THREE.Vector3();
    const tmpRight = new THREE.Vector3();
    const tmpUp = new THREE.Vector3();
    const tmpVel = new THREE.Vector3();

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
      const lv = body.linvel();
      const distSqToPlayer = (tr.x - playerPos.x) ** 2 + (tr.z - playerPos.z) ** 2;

      // Performance culling: distant stationary parked vehicles skip Rapier raycast suspension until approached!
      const isIdleParked = !car.isPlayerControlled && !car.isAI && !car.isPoliceChaser;
      const speedSq = lv.x * lv.x + lv.y * lv.y + lv.z * lv.z;
      if (isIdleParked && distSqToPlayer > 78 * 78 && speedSq < 0.04) {
        car.root.visible = distSqToPlayer < 210 * 210;
        continue;
      }
      car.root.visible = true;

      const rot = body.rotation();
      const av = body.angvel();

      tmpQ.set(rot.x, rot.y, rot.z, rot.w);
      tmpFwd.set(0, 0, 1).applyQuaternion(tmpQ);
      tmpRight.set(1, 0, 0).applyQuaternion(tmpQ);
      tmpUp.set(0, 1, 0).applyQuaternion(tmpQ);
      tmpVel.set(lv.x, lv.y, lv.z);

      const forwardSpeed = tmpVel.dot(tmpFwd);
      const lateralSpeed = tmpVel.dot(tmpRight);
      car.currentSpeedKmh = forwardSpeed * 3.6;

      let throttle = 0;
      let steerTarget = 0;
      let handbrake = false;
      let nitro = false;
      let brakeInput = false;

      if (car === activeCar) {
        throttle = controls.forward;
        handbrake = controls.handbrake;
        nitro = controls.nitro && throttle > 0.1;
        car.hornActive = controls.horn;

        const speedNorm = Math.min(1, Math.abs(car.currentSpeedKmh) / 185);
        const maxSteerNow = THREE.MathUtils.lerp(spec.steerMax, spec.steerMax * 0.32, speedNorm);
        steerTarget = -controls.right * maxSteerNow;

        if (throttle < -0.1 && forwardSpeed > 1.8) brakeInput = true;
      } else if (car.isPoliceChaser) {
        const dx = playerPos.x - tr.x;
        const dz = playerPos.z - tr.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 195 && dist > 6) {
          const desiredYaw = Math.atan2(dx, dz);
          const curYaw = Math.atan2(tmpFwd.x, tmpFwd.z);
          const diff = ((desiredYaw - curYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
          steerTarget = THREE.MathUtils.clamp(diff * 0.9, -spec.steerMax, spec.steerMax);
          throttle = dist > 12 ? 0.92 : 0.4;
        }
      } else if (car.isAI) {
        const ai = this.computeTrafficAI(car, tr, tmpFwd, dt);
        throttle = ai.throttle;
        steerTarget = ai.steer;
        brakeInput = ai.brake;
      }

      const steerRate = car === activeCar ? 9.5 : 6.0;
      car.currentSteer += (steerTarget - car.currentSteer) * Math.min(1, dt * steerRate);

      const maxSpdMs = (nitro ? spec.maxSpeedKmh * 1.24 : spec.maxSpeedKmh) / 3.6;
      let engineF = 0;
      let frontBrake = 0;
      let rearBrake = 0;

      if (brakeInput) {
        frontBrake = spec.brakeForce;
        rearBrake = spec.brakeForce * 0.85;
      } else if (handbrake) {
        rearBrake = spec.handbrakeForce;
        engineF = throttle > 0 ? spec.engineForce * 0.35 : 0;
      } else if (Math.abs(throttle) > 0.04) {
        const goingForward = throttle > 0;
        const speedLimit = goingForward ? maxSpdMs : 16;
        const atLimit = goingForward ? forwardSpeed >= speedLimit : forwardSpeed <= -speedLimit;
        if (!atLimit) {
          engineF = throttle * spec.engineForce * (goingForward ? (nitro ? 1.52 : 1.0) : 0.65);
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

      ctrl.updateVehicle(dt);

      let grounded = 0;
      for (let i = 0; i < wheelCount; i++) {
        if (ctrl.wheelIsInContact(i)) grounded++;
      }
      car.groundedWheels = grounded;

      if (car === activeCar) {
        if (grounded >= 2 && Math.abs(forwardSpeed) > 10) {
          body.applyImpulse({ x: 0, y: -spec.mass * 0.06 * dt * Math.abs(forwardSpeed), z: 0 }, true);
        }
        if (nitro && grounded >= 2) {
          const push = spec.mass * 9.5 * dt;
          body.applyImpulse({ x: tmpFwd.x * push, y: 0, z: tmpFwd.z * push }, true);
          const tailPos = new THREE.Vector3(tr.x, tr.y, tr.z)
            .addScaledVector(tmpFwd, -2.2)
            .add(new THREE.Vector3(0, -0.15, 0));
          this.particles.emitNitroFlame(tailPos, tmpFwd.clone().negate());
        }
        if (grounded === 0) {
          const torqueStrength = spec.mass * 2.1 * dt;
          const pitchAxis = tmpRight.clone().multiplyScalar(controls.forward * torqueStrength);
          const rollAxis = tmpFwd.clone().multiplyScalar(-controls.right * torqueStrength * 1.15);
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
      }

      car.root.position.set(tr.x, tr.y, tr.z);
      car.root.quaternion.copy(tmpQ);

      for (let i = 0; i < Math.min(wheelCount, car.wheels.length); i++) {
        const w = car.wheels[i];
        const conn = ctrl.wheelChassisConnectionPointCs(i);
        const suspLen = ctrl.wheelSuspensionLength(i) ?? spec.suspensionRest;
        const steer = ctrl.wheelSteering(i) ?? 0;
        const rotAng = ctrl.wheelRotation(i) ?? 0;

        if (conn) {
          // Clamp visual wheel travel realistically inside the wheel well (zero lifted gap!)
          const rawY = conn.y - suspLen + spec.chassisOffsetY;
          w.steerPivot.position.y = THREE.MathUtils.clamp(
            rawY,
            w.restVisualY - 0.085,
            w.restVisualY + 0.075
          );
        }
        w.steerPivot.rotation.y = steer;
        w.spinPivot.rotation.x = rotAng;
      }

      const brakingGlow = brakeInput || handbrake ? 3.2 : 0.75;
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

      const absLat = Math.abs(lateralSpeed);
      const isDriftingNow =
        grounded >= 2 && Math.abs(forwardSpeed) > 6.5 && (absLat > 3.0 || (handbrake && Math.abs(forwardSpeed) > 9));
      car.isDrifting = isDriftingNow;
      car.driftIntensity = isDriftingNow ? Math.min(1, (absLat - 1.5) / 7.5 + (handbrake ? 0.35 : 0)) : 0;

      if (isDriftingNow && car === activeCar) {
        car.smokeAcc += dt * (12 + car.driftIntensity * 22);
        while (car.smokeAcc >= 1) {
          car.smokeAcc -= 1;
          for (const wi of [2, 3]) {
            const cp = ctrl.wheelContactPoint(wi);
            if (cp) {
              this.particles.emitTireSmoke(new THREE.Vector3(cp.x, cp.y + 0.1, cp.z), 0.7 + car.driftIntensity * 0.6);
            }
          }
        }
      }

      if (car.hp < 40 && Math.random() < dt * 8) {
        const hoodPos = new THREE.Vector3(tr.x, tr.y + 0.4, tr.z).addScaledVector(tmpFwd, 1.5);
        this.particles.emitEngineSmoke(hoodPos);
      }

      if (car === activeCar) {
        if (grounded === 0 && tr.y > 1.6) {
          if (car.airTime === 0) {
            car.airStartPos.set(tr.x, tr.y, tr.z);
            car.airTotalRoll = 0;
          }
          car.airTime += dt;
          car.airTotalRoll += Math.abs(av.x * tmpFwd.x + av.y * tmpFwd.y + av.z * tmpFwd.z) * dt;
        } else if (grounded >= 2 && car.airTime > 0) {
          const dist = Math.hypot(tr.x - car.airStartPos.x, tr.z - car.airStartPos.z);
          if (car.airTime > 0.72 && dist > 11) {
            const flips = Math.floor(car.airTotalRoll / (Math.PI * 1.45));
            callbacks.onStuntLanded(car, car.airTime, dist, flips);
          }
          car.airTime = 0;
          car.airTotalRoll = 0;
        }

        if (tmpUp.y < 0.25 && tmpVel.length() < 2.2) car.flippedTimer += dt;
        else car.flippedTimer = 0;
      }

      const prevV = this.prevVelMap.get(car.id)!;
      const deltaV = tmpVel.distanceTo(prevV);
      prevV.copy(tmpVel);
      if (deltaV > 6.5 && car === activeCar) {
        const dmg = Math.min(28, (deltaV - 5.5) * 1.35);
        car.hp = Math.max(10, car.hp - dmg);
        const impactPt = new THREE.Vector3(tr.x, tr.y + 0.3, tr.z).addScaledVector(tmpFwd, 1.8);
        this.particles.emitSparks(impactPt, Math.min(22, Math.floor(deltaV * 1.2)));
        callbacks.onImpact(car, deltaV, impactPt);
      }
    }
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
