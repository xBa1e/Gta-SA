import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { ParticleSystem } from '../world/Particles';
import { createCrackedGlassTexture } from '../world/ProceduralTextures';
import type { DamageStage, VehicleDamageState, VehicleInstance } from '../types';

interface FlyingDebris {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  life: number;
}

export interface DamageReport {
  zone: 'front' | 'rear' | 'left' | 'right';
  damageDealt: number;
  stageChanged: boolean;
  newStage: DamageStage;
  newlyWrecked: boolean;
  newlyBurning: boolean;
  partLabel?: string;
}

export function createInitialDamageState(): VehicleDamageState {
  return {
    zones: { front: 0, rear: 0, left: 0, right: 0 },
    stage: 'pristine',
    headlightsBroken: false,
    taillightsBroken: false,
    windshieldCracked: false,
    bumperDetached: false,
    dentCount: 0,
    smokeAcc: 0,
    wreckNotified: false,
    fireNotified: false,
  };
}

export function computeDamageStage(hp: number): DamageStage {
  if (hp <= 0) return 'wrecked';
  if (hp < 20) return 'burning';
  if (hp < 44) return 'smoking';
  if (hp < 72) return 'damaged';
  if (hp < 94) return 'scratched';
  return 'pristine';
}

export class VehicleDamageSystem {
  private debris: FlyingDebris[] = [];
  private readonly maxDebris = 14;
  private crackedGlassTex: THREE.CanvasTexture | null = null;
  private debrisBoxGeo = new THREE.BoxGeometry(1, 1, 1);

  private tmpInvQ = new THREE.Quaternion();
  private tmpLocalHit = new THREE.Vector3();
  private tmpLocalDir = new THREE.Vector3();
  private tmpV = new THREE.Vector3();
  private tmpChassisV = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();

  constructor(
    private scene: THREE.Scene,
    private physics: PhysicsWorld,
    private particles: ParticleSystem
  ) {}

  private getCrackedGlassTexture(): THREE.CanvasTexture {
    if (!this.crackedGlassTex) {
      this.crackedGlassTex = createCrackedGlassTexture();
    }
    return this.crackedGlassTex;
  }

  /**
   * Applies directional 3D mesh crumple deformation, paint scuffing, headlight/taillight
   * shattering, windshield cracking, and Rapier3D flying car-debris shards on impact!
   */
  public applyCollisionDamage(
    car: VehicleInstance,
    deltaV: number,
    worldDeltaVel: THREE.Vector3,
    bodyMaterials: THREE.MeshPhysicalMaterial[]
  ): DamageReport {
    const tr = car.chassisBody.translation();
    const rot = car.chassisBody.rotation();
    this.tmpQ.set(rot.x, rot.y, rot.z, rot.w);
    this.tmpInvQ.copy(this.tmpQ).invert();

    // Impact push direction in chassis-local space (points FROM obstacle INTO car)
    this.tmpLocalDir.copy(worldDeltaVel).applyQuaternion(this.tmpInvQ);
    if (this.tmpLocalDir.lengthSq() < 1e-4) {
      this.tmpLocalDir.set(0, 0, -1);
    } else {
      this.tmpLocalDir.normalize();
    }

    // Determine which side of the vehicle took the hit (opposite of rebound velocity vector!)
    const hitSideX = -this.tmpLocalDir.x;
    const hitSideZ = -this.tmpLocalDir.z;
    const [hx, hy, hz] = car.spec.chassisHalfExtents;

    let zone: 'front' | 'rear' | 'left' | 'right';
    if (Math.abs(hitSideZ) >= Math.abs(hitSideX) * 0.85) {
      zone = hitSideZ >= 0 ? 'front' : 'rear';
    } else {
      zone = hitSideX >= 0 ? 'left' : 'right';
    }

    // Local contact point on the car's outer shell
    this.tmpLocalHit.set(
      THREE.MathUtils.clamp(hitSideX * hx * 1.18, -hx * 1.05, hx * 1.05),
      0.08,
      THREE.MathUtils.clamp(hitSideZ * hz * 1.12, -hz * 1.05, hz * 1.05)
    );

    // Damage scaled cleanly by impact delta-V (m/s)
    const severity = THREE.MathUtils.clamp((deltaV - 5.5) / 22, 0.08, 1.0);
    const damageDealt = Math.min(34, Math.round((deltaV - 5.2) * 1.65));
    const prevStage = car.damage.stage;

    car.hp = Math.max(0, car.hp - damageDealt);
    car.damage.zones[zone] = Math.min(1, car.damage.zones[zone] + severity * 0.58 + 0.14);
    car.damage.stage = computeDamageStage(car.hp);
    car.damage.dentCount++;

    // 1. Real 3D Chassis Vertex Crumple Deformation right around the impact point!
    this.deformChassisMeshes(car, this.tmpLocalHit, this.tmpLocalDir, severity);

    // 2. Progressive Paint Wear & Scuffing (rougher clearcoat + scorched darkening as HP drops)
    const wear = 1 - car.hp / car.maxHp;
    for (const mat of bodyMaterials) {
      mat.roughness = THREE.MathUtils.lerp(0.13, 0.42, wear);
      mat.clearcoat = THREE.MathUtils.lerp(1.0, 0.3, wear);
      mat.clearcoatRoughness = THREE.MathUtils.lerp(0.035, 0.28, wear);
      const baseCol = new THREE.Color(car.paintColor);
      baseCol.lerp(new THREE.Color(0x1f2228), wear * 0.34);
      mat.color.copy(baseCol);
    }

    let partLabel: string | undefined;

    // 3. Shatter Headlights / Crack Windshield / Break Taillights!
    const worldHitPos = this.tmpLocalHit
      .clone()
      .applyQuaternion(this.tmpQ)
      .add(new THREE.Vector3(tr.x, tr.y, tr.z));

    if (zone === 'front' && car.damage.zones.front > 0.42 && !car.damage.headlightsBroken) {
      car.damage.headlightsBroken = true;
      for (const hm of car.headlightMaterials) {
        hm.emissiveIntensity = 0.08;
        hm.color.setHex(0x3a404a);
      }
      this.particles.emitGlassShatter(worldHitPos, 10);
      partLabel = '前大灯碎裂';
    }

    if ((car.damage.zones.front > 0.54 || car.hp < 48) && !car.damage.windshieldCracked) {
      car.damage.windshieldCracked = true;
      const crackTex = this.getCrackedGlassTexture();
      for (const gm of car.glassMaterials) {
        gm.map = crackTex;
        gm.roughness = 0.26;
        gm.opacity = 0.92;
        gm.needsUpdate = true;
      }
      this.particles.emitGlassShatter(
        new THREE.Vector3(tr.x, tr.y + hy + 0.35, tr.z),
        12
      );
      partLabel = partLabel ? `${partLabel} · 挡风玻璃龟裂` : '挡风玻璃龟裂';
    }

    if (zone === 'rear' && car.damage.zones.rear > 0.45 && !car.damage.taillightsBroken) {
      car.damage.taillightsBroken = true;
      for (const tm of car.tailMaterials) {
        tm.emissiveIntensity = 0.1;
        tm.color.setHex(0x3b1818);
      }
      this.particles.emitGlassShatter(worldHitPos, 8);
      partLabel = '尾灯组件损毁';
    }

    // 4. Spawn Real Rapier3D Flying Car Debris Shards (painted body chunks + dark bumper piece!)
    const debrisCount = deltaV > 14 ? 4 : deltaV > 9 ? 2 : 1;
    const detachBumper = zone === 'front' && car.damage.zones.front > 0.65 && !car.damage.bumperDetached;
    if (detachBumper) {
      car.damage.bumperDetached = true;
      const scorchedPaint = new THREE.Color(car.paintColor).lerp(new THREE.Color(0x1b1e24), 0.35).getHex();
      this.spawnDebrisPiece(
        worldHitPos,
        new THREE.Vector3(1.18, 0.16, 0.22),
        scorchedPaint,
        worldDeltaVel,
        14
      );
      partLabel = '前保险杠脱落！';
    }
    for (let i = 0; i < debrisCount; i++) {
      const isPainted = i % 2 === 0;
      const scorched = new THREE.Color(car.paintColor).lerp(new THREE.Color(0x20242c), 0.32).getHex();
      const pieceSize = new THREE.Vector3(
        0.16 + Math.random() * 0.24,
        0.05 + Math.random() * 0.08,
        0.18 + Math.random() * 0.32
      );
      this.spawnDebrisPiece(
        worldHitPos,
        pieceSize,
        isPainted ? scorched : 0x1a1e26,
        worldDeltaVel,
        4 + Math.random() * 4
      );
    }

    // Sparks burst at exact impact point
    this.particles.emitSparks(worldHitPos, Math.min(26, Math.floor(deltaV * 1.4)));

    const newlyBurning = car.damage.stage === 'burning' && !car.damage.fireNotified;
    if (newlyBurning) car.damage.fireNotified = true;

    const newlyWrecked = car.damage.stage === 'wrecked' && !car.damage.wreckNotified;
    if (newlyWrecked) {
      car.damage.wreckNotified = true;
      this.particles.emitExplosion(new THREE.Vector3(tr.x, tr.y + 0.5, tr.z));
      // Pop scorched metallic fender/hood shard on catastrophic wreck
      const charred = new THREE.Color(car.paintColor).lerp(new THREE.Color(0x181a20), 0.55).getHex();
      this.spawnDebrisPiece(
        new THREE.Vector3(tr.x, tr.y + 0.85, tr.z),
        new THREE.Vector3(0.72, 0.07, 0.44),
        charred,
        new THREE.Vector3((Math.random() - 0.5) * 6, 8.5, (Math.random() - 0.5) * 6),
        12
      );
    }

    return {
      zone,
      damageDealt,
      stageChanged: car.damage.stage !== prevStage,
      newStage: car.damage.stage,
      newlyWrecked,
      newlyBurning,
      partLabel,
    };
  }

  private deformChassisMeshes(
    car: VehicleInstance,
    chassisHit: THREE.Vector3,
    chassisInwardDir: THREE.Vector3,
    severity: number
  ): void {
    const radius = 0.85 + severity * 0.65;
    const pushDepth = 0.09 + severity * 0.14;
    const maxTotalDent = 0.24;

    for (const target of car.deformTargets) {
      const posAttr = target.mesh.geometry.attributes.position as THREE.BufferAttribute;
      if (!posAttr) continue;
      const arr = posAttr.array as Float32Array;
      const orig = target.origPos;
      let modified = false;

      for (let i = 0; i < posAttr.count; i++) {
        const i3 = i * 3;
        this.tmpV.set(arr[i3], arr[i3 + 1], arr[i3 + 2]);
        // Transform current vertex into chassis local space
        this.tmpChassisV.copy(this.tmpV).applyMatrix4(target.toChassis);

        // Keep bottom rocker sill and cabin roof structure readable
        const dist = this.tmpChassisV.distanceTo(chassisHit);
        if (dist >= radius) continue;

        const falloff = Math.pow(1 - dist / radius, 1.65);
        // Subtle organic sheet-metal crinkle buckle
        const crinkle =
          Math.sin(this.tmpChassisV.x * 19 + this.tmpChassisV.z * 17) * 0.025 * severity * falloff;

        this.tmpChassisV.addScaledVector(chassisInwardDir, pushDepth * falloff);
        this.tmpChassisV.y += crinkle + falloff * 0.03 * severity;

        // Transform deformed point back to mesh-local space
        this.tmpV.copy(this.tmpChassisV).applyMatrix4(target.invToChassis);

        // Clamp total displacement from pristine vertex so geometry never turns inside-out!
        const dx = this.tmpV.x - orig[i3];
        const dy = this.tmpV.y - orig[i3 + 1];
        const dz = this.tmpV.z - orig[i3 + 2];
        const totalDisp = Math.hypot(dx, dy, dz);
        if (totalDisp > maxTotalDent) {
          const s = maxTotalDent / totalDisp;
          arr[i3] = orig[i3] + dx * s;
          arr[i3 + 1] = orig[i3 + 1] + dy * s;
          arr[i3 + 2] = orig[i3 + 2] + dz * s;
        } else {
          arr[i3] = this.tmpV.x;
          arr[i3 + 1] = this.tmpV.y;
          arr[i3 + 2] = this.tmpV.z;
        }
        modified = true;
      }

      if (modified) {
        posAttr.needsUpdate = true;
        target.mesh.geometry.computeVertexNormals();
      }
    }
  }

  private spawnDebrisPiece(
    origin: THREE.Vector3,
    size: THREE.Vector3,
    colorHex: number,
    impulseHint: THREE.Vector3,
    mass: number
  ): void {
    // Ring-buffer cap keeps debris physics O(1) and leak-free!
    if (this.debris.length >= this.maxDebris) {
      const oldest = this.debris.shift()!;
      this.scene.remove(oldest.mesh);
      (oldest.mesh.material as THREE.Material).dispose();
      this.physics.world.removeRigidBody(oldest.body);
    }

    const pos = origin.clone().add(
      new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.25 + Math.random() * 0.3, (Math.random() - 0.5) * 0.5)
    );
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.36,
      metalness: 0.55,
    });
    const mesh = new THREE.Mesh(this.debrisBoxGeo, mat);
    mesh.scale.copy(size);
    mesh.position.copy(pos);
    mesh.castShadow = false;
    this.scene.add(mesh);

    const { body, collider } = this.physics.createDynamicBox(
      pos,
      [size.x * 0.5, size.y * 0.5, size.z * 0.5],
      mass,
      0.65,
      0.32,
      Math.random() * Math.PI
    );
    body.setLinvel(
      {
        x: THREE.MathUtils.clamp(impulseHint.x * 0.45 + (Math.random() - 0.5) * 7, -14, 14),
        y: 3.0 + Math.random() * 5.2,
        z: THREE.MathUtils.clamp(impulseHint.z * 0.45 + (Math.random() - 0.5) * 7, -14, 14),
      },
      true
    );
    body.setAngvel(
      {
        x: (Math.random() - 0.5) * 12,
        y: (Math.random() - 0.5) * 12,
        z: (Math.random() - 0.5) * 12,
      },
      true
    );

    this.debris.push({ mesh, body, collider, life: 8.5 });
  }

  public repairVehicle(car: VehicleInstance, bodyMaterials: THREE.MeshPhysicalMaterial[]): void {
    car.hp = car.maxHp;
    car.damage = createInitialDamageState();

    // Restore pristine undeformed 3D chassis vertices & normals!
    for (const target of car.deformTargets) {
      const posAttr = target.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const normAttr = target.mesh.geometry.attributes.normal as THREE.BufferAttribute | undefined;
      if (posAttr) {
        (posAttr.array as Float32Array).set(target.origPos);
        posAttr.needsUpdate = true;
      }
      if (normAttr && target.origNorm.length === normAttr.array.length) {
        (normAttr.array as Float32Array).set(target.origNorm);
        normAttr.needsUpdate = true;
      } else {
        target.mesh.geometry.computeVertexNormals();
      }
    }

    // Restore factory glossy clearcoat paint
    for (const mat of bodyMaterials) {
      mat.roughness = 0.13;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.035;
      mat.color.setHex(car.paintColor);
    }

    // Restore crystal-clear uncracked windshield & working headlights/taillights
    for (const gm of car.glassMaterials) {
      gm.map = null;
      gm.roughness = 0.03;
      gm.opacity = 0.84;
      gm.needsUpdate = true;
    }
    for (const hm of car.headlightMaterials) {
      hm.color.setHex(0xfff8eb);
      hm.emissiveIntensity = 1.1;
    }
    for (const tm of car.tailMaterials) {
      tm.color.setHex(0xcc1818);
      tm.emissiveIntensity = 0.85;
    }
  }

  public updateVisualEffects(dt: number, vehicles: VehicleInstance[]): void {
    // 1. Sync & expire Rapier3D flying car debris
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        (d.mesh.material as THREE.Material).dispose();
        this.physics.world.removeRigidBody(d.body);
        this.debris.splice(i, 1);
        continue;
      }
      const tr = d.body.translation();
      const rot = d.body.rotation();
      d.mesh.position.set(tr.x, tr.y, tr.z);
      d.mesh.quaternion.set(rot.x, rot.y, rot.z, rot.w);
    }

    // 2. Emit progressive hood radiator steam -> dark smoke -> engine fire flames!
    const tmpFwd = new THREE.Vector3();
    for (const car of vehicles) {
      if (!car.root.visible || car.hp >= 68) continue;

      car.damage.smokeAcc += dt;
      const rate = car.hp <= 0 ? 0.075 : car.hp < 20 ? 0.065 : car.hp < 44 ? 0.11 : 0.18;
      if (car.damage.smokeAcc < rate) continue;
      car.damage.smokeAcc = 0;

      tmpFwd.set(0, 0, 1).applyQuaternion(car.root.quaternion);
      const hoodPos = car.root.position
        .clone()
        .addScaledVector(tmpFwd, car.spec.chassisHalfExtents[2] * 0.62);
      hoodPos.y += 0.35;

      if (car.hp < 20) {
        this.particles.emitEngineFire(hoodPos);
      } else if (car.hp < 44) {
        this.particles.emitEngineSmoke(hoodPos);
      } else {
        this.particles.emitRadiatorSteam(hoodPos);
      }
    }
  }
}
