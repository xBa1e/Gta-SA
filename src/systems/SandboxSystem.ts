import * as THREE from 'three';
import { LANDMARKS, type CityBuilder } from '../world/CityBuilder';
import { getSurfaceHeight } from '../world/TerrainHeight';
import type { ParticleSystem } from '../world/Particles';
import type { SoundEngine } from '../audio/SoundEngine';
import type { VehicleManager } from '../entities/VehicleManager';
import type { DestructibleProp, JobState, ShopZone, VehicleInstance } from '../types';

export interface SandboxBanner {
  title: string;
  subtitle: string;
  accent: string;
}

export class SandboxSystem {
  public money = 2500;
  public wantedLevel = 0; // 0..3 stars
  private heatScore = 0;
  private wantedCooldown = 0;

  // Live Drift Combo
  public activeDriftScore = 0;
  public driftMultiplier = 1;
  private driftHoldTimer = 0;
  private driftGraceTimer = 0;

  // Stats
  public totalStunts = 0;
  public bestJumpMeters = 0;
  public propsDestroyed = 0;

  // Optional side mission (Street Checkpoint Race OR Classic Taxi)
  public job: JobState | null = null;
  private beaconGroup: THREE.Group;
  private beaconRing: THREE.Mesh;
  private beaconArrow: THREE.Mesh;
  private garageCooldown = 0;

  constructor(
    private scene: THREE.Scene,
    private city: CityBuilder,
    private vehicles: VehicleManager,
    private particles: ParticleSystem,
    private audio: SoundEngine,
    private onBanner: (b: SandboxBanner) => void
  ) {
    // Glowing 3D waypoint beacon for optional checkpoint races / taxi jobs
    this.beaconGroup = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x3bf7d6,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    });
    this.beaconRing = new THREE.Mesh(new THREE.RingGeometry(4.8, 5.8, 48), ringMat);
    this.beaconRing.rotation.x = -Math.PI / 2;
    this.beaconRing.position.y = 0.25;

    const arrowMat = new THREE.MeshStandardMaterial({
      color: 0x3bf7d6,
      emissive: 0x22e8c8,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    this.beaconArrow = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.2, 6), arrowMat);
    this.beaconArrow.rotation.x = Math.PI;
    this.beaconArrow.position.y = 4.6;

    this.beaconGroup.add(this.beaconRing, this.beaconArrow);
    this.beaconGroup.visible = false;
    this.scene.add(this.beaconGroup);
  }

  public onPropSmashed(prop: DestructibleProp, pos: THREE.Vector3): void {
    this.propsDestroyed++;
    this.particles.emitSparks(pos, 10);
    this.audio.playImpact(8);

    const reward = prop.kind === 'lamp' ? 75 : prop.kind === 'hydrant' ? 100 : 35;
    this.money += reward;
    this.addHeat(prop.kind === 'lamp' || prop.kind === 'hydrant' ? 14 : 6);

    if (prop.kind === 'hydrant') {
      this.onBanner({
        title: '消防栓爆裂！',
        subtitle: `+$${reward} · 高压喷泉触发`,
        accent: '#38bdf8',
      });
    } else if (prop.kind === 'lamp') {
      this.onBanner({
        title: '撞断街灯！',
        subtitle: `+$${reward} · 物理破坏`,
        accent: '#fbbf24',
      });
    }
  }

  public onPedHit(pos: THREE.Vector3): void {
    this.particles.emitSparks(pos, 6);
    this.audio.playImpact(10);
    this.addHeat(45);
  }

  public onStuntLanded(_car: VehicleInstance, airTime: number, distance: number, flips: number): void {
    this.totalStunts++;
    const distM = Math.round(distance);
    this.bestJumpMeters = Math.max(this.bestJumpMeters, distM);
    const bonus = Math.round(distM * 12 + airTime * 150 + flips * 450);
    this.money += bonus;
    this.audio.playChime(true);

    const flipTag = flips > 0 ? ` · ${flips}× 空中翻滚！` : '';
    this.onBanner({
      title: flips > 0 ? '疯狂特技翻滚！' : '飞跃特技成功！',
      subtitle: `飞跃 ${distM}m · 滞空 ${airTime.toFixed(1)}s${flipTag}  +$${bonus}`,
      accent: '#ffbe3b',
    });
  }

  public addHeat(amount: number): void {
    this.heatScore = Math.min(180, this.heatScore + amount);
    const nextStars = this.heatScore >= 130 ? 3 : this.heatScore >= 75 ? 2 : this.heatScore >= 35 ? 1 : 0;
    if (nextStars > this.wantedLevel) {
      this.wantedLevel = nextStars;
      this.wantedCooldown = 26;
      this.onBanner({
        title: `★ 通缉等级 ${this.wantedLevel} 星`,
        subtitle: 'LSPD 警车正在拦截 · 前往 Pay \'n\' Spray 喷漆消除通缉',
        accent: '#f43f5e',
      });
    } else if (this.wantedLevel > 0) {
      this.wantedCooldown = 24;
    }
  }

  public toggleOptionalMission(activeCar: VehicleInstance | null): void {
    if (!activeCar) {
      this.onBanner({
        title: '请先上车',
        subtitle: '靠近任意车辆按 E 上车，或按 V 随时召唤超跑/警车/越野车',
        accent: '#94a3b8',
      });
      return;
    }
    if (this.job) {
      this.job = null;
      this.beaconGroup.visible = false;
      this.onBanner({
        title: '已取消可选任务',
        subtitle: '自由探索模式继续',
        accent: '#94a3b8',
      });
      return;
    }

    const mode: 'taxi' | 'checkpoint' = activeCar.spec.kind === 'taxi' ? 'taxi' : 'checkpoint';
    const tr = activeCar.chassisBody.translation();
    const candidates = LANDMARKS.filter((lm) => Math.hypot(lm.x - tr.x, lm.z - tr.z) > 65);
    const target = candidates[Math.floor(Math.random() * candidates.length)] ?? LANDMARKS[0];
    const dist = Math.hypot(target.x - tr.x, target.z - tr.z);

    this.job = {
      mode,
      pickup: mode === 'taxi',
      targetName: target.name,
      targetX: target.x,
      targetZ: target.z,
      timeLimit: Math.ceil(20 + dist / 8.5),
      timeLeft: Math.ceil(20 + dist / 8.5),
      basePay: Math.round(250 + dist * 2.2),
      damagePenalty: 0,
      checkpointsLeft: mode === 'checkpoint' ? 4 : 1,
    };
    this.syncBeaconVisual();
    this.onBanner({
      title: mode === 'checkpoint' ? '街头竞速检查点已开启' : '可选副业：出租车订单',
      subtitle:
        mode === 'checkpoint'
          ? `冲过青色光柱：${target.name}（共 4 个检查点）`
          : `前往 ${target.name} 光圈停稳接客`,
      accent: '#2dd4bf',
    });
  }

  private syncBeaconVisual(): void {
    if (!this.job) {
      this.beaconGroup.visible = false;
      return;
    }
    const hex = this.job.mode === 'checkpoint' ? 0x38bdf8 : this.job.pickup ? 0x2dd4bf : 0xffbe3b;
    (this.beaconRing.material as THREE.MeshBasicMaterial).color.setHex(hex);
    const am = this.beaconArrow.material as THREE.MeshStandardMaterial;
    am.color.setHex(hex);
    am.emissive.setHex(hex);
    const by = getSurfaceHeight(this.job.targetX, this.job.targetZ);
    this.beaconGroup.position.set(this.job.targetX, by, this.job.targetZ);
    this.beaconGroup.visible = true;
  }

  public findNearbyShop(pos: { x: number; z: number }): ShopZone | null {
    for (const shop of this.city.shops) {
      if (Math.hypot(pos.x - shop.x, pos.z - shop.z) <= shop.radius) {
        return shop;
      }
    }
    return null;
  }

  public interactWithShop(
    shop: ShopZone,
    activeCar: VehicleInstance | null,
    playerState: { hp: number; stamina: number; cycleOutfit: () => string; setHp: (v: number) => void; setStamina: (v: number) => void }
  ): boolean {
    if (shop.requiresVehicle && !activeCar) {
      this.onBanner({
        title: `${shop.name}`,
        subtitle: '请先驾驶车辆驶入光圈内进行改装 / 喷漆',
        accent: shop.color,
      });
      return false;
    }
    if (this.money < shop.cost) {
      this.onBanner({
        title: '余额不足',
        subtitle: `${shop.shortLabel}需要 $${shop.cost}（可通过漂移、特技飞跃或按 R 竞速赚取）`,
        accent: '#f43f5e',
      });
      return false;
    }

    this.money -= shop.cost;
    this.audio.playChime(true);

    if (shop.kind === 'respray' && activeCar) {
      this.vehicles.repairAndRespray(activeCar);
      this.wantedLevel = 0;
      this.heatScore = 0;
      this.onBanner({
        title: "PAY 'N' SPRAY 喷漆完成！",
        subtitle: '车辆满血修复 · 全新清漆改色 · 通缉警星已清空',
        accent: shop.color,
      });
      return true;
    }

    if (shop.kind === 'customs' && activeCar) {
      this.vehicles.tunePerformance(activeCar);
      this.onBanner({
        title: 'VICE AUTO CUSTOMS 改装升级！',
        subtitle: `${activeCar.spec.displayName} 马力+15% · 极速提升至 ${activeCar.spec.maxSpeedKmh} km/h (-$${shop.cost})`,
        accent: shop.color,
      });
      return true;
    }

    if (shop.kind === 'clothing') {
      const outfitName = playerState.cycleOutfit();
      this.onBanner({
        title: 'VICE THREADS 换装成功！',
        subtitle: `已切换造型：${outfitName} (-$${shop.cost})`,
        accent: shop.color,
      });
      return true;
    }

    if (shop.kind === 'food') {
      playerState.setHp(100);
      playerState.setStamina(100);
      this.onBanner({
        title: 'BURGER SHOT 能量补满！',
        subtitle: `生命值与体力已恢复至 100% (-$${shop.cost})`,
        accent: shop.color,
      });
      return true;
    }

    if (shop.kind === 'gear') {
      playerState.setHp(100);
      if (this.wantedLevel > 0) {
        this.wantedLevel = Math.max(0, this.wantedLevel - 1);
        this.heatScore = Math.max(0, this.heatScore - 50);
      }
      this.onBanner({
        title: 'LEONIDA GEAR 防具补给完成！',
        subtitle: `凯夫拉护甲已满血 · 降低通缉热度 (-$${shop.cost})`,
        accent: shop.color,
      });
      return true;
    }

    if (shop.kind === 'cafe') {
      playerState.setHp(100);
      playerState.setStamina(100);
      if (activeCar) this.vehicles.repairOnly(activeCar);
      this.onBanner({
        title: 'KEYS 滨海咖啡补给！',
        subtitle: `生命体力已恢复至 100%${activeCar ? ' · 爱车车损已完全修复' : ''} (-$${shop.cost})`,
        accent: shop.color,
      });
      return true;
    }

    return false;
  }

  public update(dt: number, activeCar: VehicleInstance | null): void {
    if (this.garageCooldown > 0) this.garageCooldown -= dt;

    // 1. Water geyser emitter on smashed hydrants
    for (const p of this.city.destructibles) {
      if (p.kind === 'hydrant' && p.sprayTimer > 0 && Math.random() < dt * 22) {
        this.particles.emitWaterGeyser(new THREE.Vector3(p.initialPos.x, 0.35, p.initialPos.z));
      }
    }

    // 2. Wanted cooldown decay when evading police
    if (this.wantedLevel > 0) {
      this.wantedCooldown -= dt;
      if (this.wantedCooldown <= 0) {
        this.wantedLevel = 0;
        this.heatScore = 0;
        this.onBanner({
          title: '成功摆脱警车！',
          subtitle: '通缉等级已清除',
          accent: '#34d399',
        });
      }
    }

    // 3. Drift Combo tracker
    if (activeCar && activeCar.isDrifting) {
      this.driftHoldTimer += dt;
      this.driftGraceTimer = 0.9;
      this.driftMultiplier = Math.min(5, 1 + Math.floor(this.driftHoldTimer / 1.4));
      this.activeDriftScore += Math.round((45 + Math.abs(activeCar.currentSpeedKmh) * 1.4) * dt * this.driftMultiplier);
    } else if (this.activeDriftScore > 0) {
      this.driftGraceTimer -= dt;
      if (this.driftGraceTimer <= 0) {
        if (this.activeDriftScore >= 120) {
          const payout = Math.round(this.activeDriftScore * 0.45);
          this.money += payout;
          this.audio.playChime(false);
          this.onBanner({
            title: `漂移连击 ×${this.driftMultiplier}`,
            subtitle: `漂移积分 ${this.activeDriftScore} · 奖励 +$${payout}`,
            accent: '#38f7d9',
          });
        }
        this.activeDriftScore = 0;
        this.driftHoldTimer = 0;
        this.driftMultiplier = 1;
      }
    }

    // 4. Pay 'n' Spray drive-through auto repair + metallic respray + wanted clear!
    if (activeCar && this.garageCooldown <= 0) {
      const tr = activeCar.chassisBody.translation();
      for (const g of this.city.garages) {
        if (Math.hypot(tr.x - g.x, tr.z - g.z) < g.radius) {
          this.garageCooldown = 8.0;
          this.vehicles.repairAndRespray(activeCar);
          const clearedWanted = this.wantedLevel > 0;
          this.wantedLevel = 0;
          this.heatScore = 0;
          this.particles.emitSparks(new THREE.Vector3(tr.x, tr.y + 0.8, tr.z), 18);
          this.audio.playChime(true);
          this.onBanner({
            title: "PAY 'N' SPRAY 改装完成！",
            subtitle: clearedWanted
              ? '车辆满血修复 · 金属车漆焕新 · 警星全部清除！'
              : '车辆满血修复 · 全新清漆涂装完成！',
            accent: '#38f7d9',
          });
        }
      }
    }

    // 5. Optional Side Mission update
    if (this.job) {
      this.job.timeLeft -= dt;
      const t = performance.now() * 0.004;
      this.beaconArrow.position.y = 4.5 + Math.sin(t) * 0.65;
      this.beaconArrow.rotation.y += dt * 2.2;

      if (this.job.timeLeft <= 0) {
        this.job = null;
        this.beaconGroup.visible = false;
        this.onBanner({ title: '任务超时', subtitle: '按 R 可随时开启新一轮街头竞速', accent: '#f87171' });
        return;
      }

      if (activeCar) {
        const tr = activeCar.chassisBody.translation();
        const dist = Math.hypot(tr.x - this.job.targetX, tr.z - this.job.targetZ);
        if (this.job.mode === 'checkpoint' && dist < 7.5) {
          this.job.checkpointsLeft--;
          this.audio.playChime(this.job.checkpointsLeft === 0);
          if (this.job.checkpointsLeft <= 0) {
            const reward = this.job.basePay + Math.round(this.job.timeLeft * 18);
            this.money += reward;
            this.job = null;
            this.beaconGroup.visible = false;
            this.onBanner({
              title: '街头竞速完成！',
              subtitle: `全速冲线奖励 +$${reward}`,
              accent: '#ffbe3b',
            });
          } else {
            const cands = LANDMARKS.filter((l) => Math.hypot(l.x - tr.x, l.z - tr.z) > 75);
            const next = cands[Math.floor(Math.random() * cands.length)] ?? LANDMARKS[0];
            this.job.targetName = next.name;
            this.job.targetX = next.x;
            this.job.targetZ = next.z;
            this.job.timeLeft += 18;
            this.syncBeaconVisual();
            this.onBanner({
              title: `检查点通过！剩余 ${this.job.checkpointsLeft} 个`,
              subtitle: `下一目标：${next.name} (+18s)`,
              accent: '#38bdf8',
            });
          }
        } else if (this.job.mode === 'taxi' && dist < 6.5 && Math.abs(activeCar.currentSpeedKmh) < 5) {
          if (this.job.pickup) {
            const cands = LANDMARKS.filter((l) => Math.hypot(l.x - tr.x, l.z - tr.z) > 85);
            const next = cands[Math.floor(Math.random() * cands.length)] ?? LANDMARKS[0];
            this.job.pickup = false;
            this.job.targetName = next.name;
            this.job.targetX = next.x;
            this.job.targetZ = next.z;
            this.job.timeLeft = 36;
            this.syncBeaconVisual();
            this.audio.playChime(false);
            this.onBanner({ title: '乘客上车', subtitle: `送往 ${next.name}`, accent: '#ffbe3b' });
          } else {
            const reward = this.job.basePay + Math.round(this.job.timeLeft * 12);
            this.money += reward;
            this.job = null;
            this.beaconGroup.visible = false;
            this.audio.playChime(true);
            this.onBanner({ title: '出租车送达', subtitle: `车费与小费 +$${reward}`, accent: '#2dd4bf' });
          }
        }
      }
    }
  }
}
