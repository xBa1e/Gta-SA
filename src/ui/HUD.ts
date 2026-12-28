import { VEHICLE_SPECS } from '../entities/VehicleManager';
import { ROAD_COORDS, type CityBuilder } from '../world/CityBuilder';
import {
  BOARDWALK_END_X,
  BOARDWALK_START_X,
  BOARDWALK_Z,
  CAUSEWAY_END_X,
  CAUSEWAY_START_X,
  CAUSEWAY_Z,
  MOUNTAIN_ROAD_SAMPLES,
} from '../world/TerrainHeight';
import type { SandboxBanner, SandboxSystem } from '../systems/SandboxSystem';
import type { NavigationSystem } from '../systems/NavigationSystem';
import type { WeatherMode } from '../world/WeatherCycle';
import type { LocationInfo } from '../world/BuildingInteriors';
import type { ElevatorHUDState } from '../world/ElevatorSystem';
import type {
  QualityPreset,
  ShopZone,
  TimePreset,
  VehicleInstance,
  VehicleKind,
} from '../types';

export interface HUDCallbacks {
  onStart: () => void;
  onSpawnVehicle: (kind: VehicleKind) => void;
  onSetQuality: (q: QualityPreset) => void;
  onSetTime: (t: TimePreset) => void;
  onWeather: (mode?: WeatherMode) => void;
  onFlashes: (enabled: boolean) => void;
  onSetGravity: (g: number) => void;
  onToggleMute: () => boolean;
  onRespawnCenter: () => void;
  onQuickAction: (action: string) => void;
  onSelectElevatorFloor: (floorIndex: number) => void;
  onResume: () => void;
}

export class HUD {
  private bootOverlay = document.getElementById('bootOverlay')!;
  private loadFill = document.getElementById('loadFill')!;
  private bootStatus = document.getElementById('bootStatus')!;
  private startBtn = document.getElementById('startBtn') as HTMLButtonElement;

  private cashEl = document.getElementById('cash')!;
  private clockEl = document.getElementById('clock')!;
  private weatherLabel = document.getElementById('weatherLabel')!;
  private weatherBadge = document.getElementById('weatherBadge')!;
  private lightning = document.getElementById('lightningEnabled') as HTMLInputElement;
  private weatherButtons = document.querySelectorAll<HTMLButtonElement>('#weatherSeg button');
  private weatherMode?: WeatherMode;
  private starsEls = Array.from(document.querySelectorAll('#starsRow .star'));
  private districtEl = document.getElementById('districtBadge')!;
  private vehicleBadgeEl = document.getElementById('vehicleBadge')!;
  private gpsBadgeEl = document.getElementById('gpsBadge')!;

  private missionCard = document.getElementById('missionCard')!;
  private missionTitle = document.getElementById('missionTitle')!;
  private missionTimer = document.getElementById('missionTimer')!;
  private missionSub = document.getElementById('missionSub')!;

  private bannerEl = document.getElementById('banner')!;
  private bannerTitle = document.getElementById('bannerTitle')!;
  private bannerSub = document.getElementById('bannerSub')!;
  private bannerTimer = 0;

  private liveMeterEl = document.getElementById('liveMeter')!;
  private liveMeterLabel = document.getElementById('liveMeterLabel')!;
  private liveMeterValue = document.getElementById('liveMeterValue')!;

  private radarCanvas = document.getElementById('radar') as HTMLCanvasElement;
  private rctx = this.radarCanvas.getContext('2d')!;
  private barHp = document.getElementById('barHp')!;
  private barSub = document.getElementById('barSub')!;

  private speedoEl = document.getElementById('speedo')!;
  private spdValEl = document.getElementById('spdVal')!;
  private spdGearEl = document.getElementById('spdGear')!;
  private rpmFillEl = document.getElementById('rpmFill')!;
  private flagNitro = document.getElementById('flagNitro')!;
  private flagDrift = document.getElementById('flagDrift')!;
  private dmgTextEl = document.getElementById('carDmgText')!;
  private dmgFrontEl = document.getElementById('dmgZoneFront')!;
  private dmgRearEl = document.getElementById('dmgZoneRear')!;
  private dmgLeftEl = document.getElementById('dmgZoneLeft')!;
  private dmgRightEl = document.getElementById('dmgZoneRight')!;

  private interactPrompt = document.getElementById('interactPrompt')!;
  private elevatorPanel = document.getElementById('elevatorPanel')!;
  private elevTitleEl = document.getElementById('elevTitle')!;
  private elevFloorEl = document.getElementById('elevFloor')!;
  private elevGridEl = document.getElementById('elevGrid')!;
  private elevBuiltKey = '';
  private lockHintEl = document.getElementById('lockHint')!;
  private btnEnter = document.getElementById('btnEnter')!;
  private btnFlip = document.getElementById('btnFlip')!;
  private dmgFlashEl = document.getElementById('dmgFlash')!;
  private dmgTimer = 0;

  private spawnerModal = document.getElementById('spawnerModal')!;
  private pauseModal = document.getElementById('pauseModal')!;

  constructor(private cb: HUDCallbacks) {
    this.buildSpawnerGrid();
    this.bindEvents();
  }

  private buildSpawnerGrid(): void {
    const grid = document.getElementById('vehicleGrid')!;
    grid.innerHTML = '';
    for (const spec of Object.values(VEHICLE_SPECS)) {
      const btn = document.createElement('button');
      btn.className = 'veh-btn';
      btn.innerHTML = `
        <div class="veh-name">${spec.displayName}</div>
        <div class="veh-cat">${spec.category}</div>
        <div class="veh-stat">极速 ${spec.maxSpeedKmh} km/h · ${spec.awd ? 'AWD 四驱' : 'RWD 后驱'} · ${spec.mass} kg</div>
      `;
      btn.addEventListener('click', () => {
        this.setSpawnerOpen(false);
        this.cb.onSpawnVehicle(spec.kind);
      });
      grid.appendChild(btn);
    }
  }

  private bindEvents(): void {
    this.startBtn.addEventListener('click', () => {
      this.bootOverlay.classList.add('hidden');
      document.body.classList.add('playing');
      this.cb.onStart();
    });

    document.getElementById('closeSpawner')!.addEventListener('click', () => this.cb.onQuickAction('close_spawner'));
    document.getElementById('btnResume')!.addEventListener('click', () => this.cb.onResume());
    document.getElementById('btnRespawn')!.addEventListener('click', () => {
      this.cb.onRespawnCenter();
      this.cb.onResume();
    });

    const muteBtn = document.getElementById('btnMute')!;
    muteBtn.addEventListener('click', () => {
      const muted = this.cb.onToggleMute();
      muteBtn.textContent = muted ? '音效：已静音' : '音效：开启';
    });

    document.querySelectorAll('#quickKeys button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = (btn as HTMLElement).dataset.action;
        if (action) this.cb.onQuickAction(action);
      });
    });

    this.bindSeg('qualitySeg', (el) => {
      const q = el.dataset.q as QualityPreset;
      if (q) this.cb.onSetQuality(q);
    });
    this.bindSeg('timeSeg', (el) => {
      const t = el.dataset.t as TimePreset;
      if (t) this.cb.onSetTime(t);
    });
    this.weatherBadge.addEventListener('click', () => this.cb.onWeather());
    this.bindSeg('weatherSeg', (el) => this.cb.onWeather(el.dataset.weather as WeatherMode));
    this.lightning.addEventListener('change', () => this.cb.onFlashes(this.lightning.checked));
    this.bindSeg('gravitySeg', (el) => {
      const g = Number(el.dataset.g);
      if (Number.isFinite(g)) this.cb.onSetGravity(g);
    });
  }

  private bindSeg(id: string, onPick: (el: HTMLElement) => void): void {
    const root = document.getElementById(id)!;
    const buttons = Array.from(root.querySelectorAll('button'));
    buttons.forEach((b) => {
      b.addEventListener('click', () => {
        buttons.forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        onPick(b);
      });
    });
  }

  public syncWeather({ weather }: CityBuilder): void {
    if (this.weatherMode !== weather.mode) {
      this.weatherMode = weather.mode;
      for (const btn of this.weatherButtons) {
        const selected = btn.dataset.weather === weather.mode;
        btn.classList.toggle('active', selected);
        btn.setAttribute('aria-pressed', String(selected));
      }
    }
    this.lightning.checked = weather.flashesEnabled;
    if (this.weatherLabel.textContent !== weather.label) {
      this.weatherLabel.textContent = weather.label;
      this.weatherBadge.dataset.wet = String(weather.wetness > .05 || weather.rain > .08);
    }
  }

  public setLoading(ratio: number, status: string, ready = false): void {
    this.loadFill.style.width = `${Math.round(Math.max(5, Math.min(100, ratio * 100)))}%`;
    this.bootStatus.textContent = status;
    this.startBtn.disabled = !ready;
  }

  public setSpawnerOpen(open: boolean): void {
    this.spawnerModal.classList.toggle('hidden', !open);
  }

  public isSpawnerOpen(): boolean {
    return !this.spawnerModal.classList.contains('hidden');
  }

  public setPauseOpen(open: boolean): void {
    this.pauseModal.classList.toggle('hidden', !open);
  }

  public setPointerLocked(locked: boolean): void {
    this.lockHintEl.hidden = locked;
  }

  public showBanner(b: SandboxBanner): void {
    this.bannerTitle.textContent = b.title;
    this.bannerTitle.style.color = b.accent;
    this.bannerSub.textContent = b.subtitle;
    this.bannerEl.style.borderBottomColor = b.accent;
    this.bannerEl.classList.add('show');
    window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => {
      this.bannerEl.classList.remove('show');
    }, 2800);
  }

  public flashDamage(): void {
    this.dmgFlashEl.classList.add('on');
    window.clearTimeout(this.dmgTimer);
    this.dmgTimer = window.setTimeout(() => {
      this.dmgFlashEl.classList.remove('on');
    }, 180);
  }

  public update(
    city: CityBuilder,
    sandbox: SandboxSystem,
    nav: NavigationSystem,
    activeCar: VehicleInstance | null,
    nearestCar: VehicleInstance | null,
    nearbyShop: ShopZone | null,
    playerPos: { x: number; z: number },
    playerHeading: number,
    playerHp: number,
    playerStamina: number,
    vehicles: VehicleInstance[],
    nitroOn: boolean,
    locationInfo: LocationInfo | null = null,
    elevatorHud: ElevatorHUDState | null = null
  ): void {
    this.cashEl.textContent = '$' + sandbox.money.toLocaleString();

    const hh = String(Math.floor(city.hour)).padStart(2, '0');
    const mm = String(Math.floor((city.hour % 1) * 60)).padStart(2, '0');
    this.clockEl.textContent = `${hh}:${mm}`;
    this.syncWeather(city);

    this.starsEls.forEach((el, idx) => el.classList.toggle('on', idx < sandbox.wantedLevel));
    if (locationInfo) {
      const fl = `${locationInfo.floorIndex + 1}F/${locationInfo.floorCount}F`;
      this.districtEl.textContent = locationInfo.roomLabel
        ? `${locationInfo.buildingName} · ${fl} · ${locationInfo.roomLabel}`
        : `${locationInfo.buildingName} · ${fl}`;
    } else {
      this.districtEl.textContent = city.getDistrictAt(playerPos.x, playerPos.z);
    }

    // GPS Waypoint status badge
    if (nav.waypoint.active) {
      this.gpsBadgeEl.hidden = false;
      this.gpsBadgeEl.textContent = `GPS · ${nav.waypoint.label} (${nav.waypoint.distanceMeters} m)`;
    } else {
      this.gpsBadgeEl.hidden = true;
    }

    if (activeCar) {
      this.elevatorPanel.hidden = true;
      this.vehicleBadgeEl.hidden = false;
      this.vehicleBadgeEl.textContent = `${activeCar.spec.displayName} · ${activeCar.spec.category}`;
      this.speedoEl.hidden = false;
      const absKmh = Math.round(Math.abs(activeCar.currentSpeedKmh));
      this.spdValEl.textContent = String(absKmh);
      const gear =
        activeCar.currentSpeedKmh < -2
          ? 'R'
          : absKmh < 4
            ? 'N'
            : String(Math.min(6, 1 + Math.floor(absKmh / 42)));
      this.spdGearEl.textContent = gear;
      const rpmPct = absKmh < 3 ? 14 : Math.min(100, 22 + ((absKmh % 42) / 42) * 78);
      this.rpmFillEl.style.width = `${rpmPct}%`;
      this.flagNitro.classList.toggle('hot', nitroOn);
      this.flagDrift.classList.toggle('hot', activeCar.isDrifting);

      // Update live 4-Zone Vehicle Damage Schematic & Status Pill!
      const stageLabels: Record<string, string> = {
        pristine: '车体完好',
        scratched: '轻微擦挂',
        damaged: '钣金变形',
        smoking: '引擎冒烟',
        burning: '引擎起火！',
        wrecked: '车辆报废',
      };
      const hpPct = Math.round(activeCar.hp);
      const st = activeCar.damage.stage;
      this.dmgTextEl.textContent = `${stageLabels[st] ?? '完好'} ${hpPct}%`;
      this.dmgTextEl.dataset.stage = st;

      const applyZone = (el: HTMLElement, val: number) => {
        el.dataset.lvl = val > 0.65 ? 'crit' : val > 0.25 ? 'warn' : 'ok';
      };
      applyZone(this.dmgFrontEl, activeCar.damage.zones.front);
      applyZone(this.dmgRearEl, activeCar.damage.zones.rear);
      applyZone(this.dmgLeftEl, activeCar.damage.zones.left);
      applyZone(this.dmgRightEl, activeCar.damage.zones.right);

      this.barSub.style.background =
        hpPct < 25
          ? 'linear-gradient(90deg, #ef4444, #f97316)'
          : hpPct < 55
            ? 'linear-gradient(90deg, #f59e0b, #fde047)'
            : 'linear-gradient(90deg, #38bdf8, #38f7d9)';

      this.btnEnter.innerHTML = '<kbd>E</kbd> 下车';
      this.btnFlip.hidden = false;
      if (activeCar.flippedTimer >= 1.2) {
        this.interactPrompt.hidden = false;
        this.interactPrompt.innerHTML = '车辆翻覆 · 按 <kbd>U</kbd> 一键扶正';
      } else if (nearbyShop && nearbyShop.id !== 'pay_n_spray') {
        this.interactPrompt.hidden = false;
        const priceTag = nearbyShop.cost > 0 ? `$${nearbyShop.cost}` : '免费';
        this.interactPrompt.innerHTML = `按 <kbd>B</kbd> ${nearbyShop.shortLabel} · ${nearbyShop.name} (${priceTag})`;
      } else {
        this.interactPrompt.hidden = true;
      }

      this.barHp.style.width = `${Math.max(0, playerHp)}%`;
      this.barSub.style.width = `${Math.max(0, activeCar.hp)}%`;
    } else {
      this.vehicleBadgeEl.hidden = true;
      this.speedoEl.hidden = true;
      this.btnFlip.hidden = true;
      this.btnEnter.innerHTML = '<kbd>E</kbd> 上车';
      if (elevatorHud && elevatorHud.playerInside) {
        this.elevatorPanel.hidden = false;
        this.elevTitleEl.textContent = `${elevatorHud.buildingName} · 电梯`;
        const arrow =
          elevatorHud.phase === 'moving'
            ? elevatorHud.targetFloor > elevatorHud.displayFloor
              ? ' ▲'
              : ' ▼'
            : '';
        this.elevFloorEl.textContent = `${elevatorHud.displayFloor + 1}F/${elevatorHud.floorCount}F${arrow}`;
        const key = `${elevatorHud.buildingName}:${elevatorHud.floorCount}`;
        if (this.elevBuiltKey !== key) {
          this.elevBuiltKey = key;
          this.elevGridEl.innerHTML = '';
          for (let f = 0; f < elevatorHud.floorCount; f++) {
            const btn = document.createElement('button');
            btn.className = 'elev-btn';
            btn.dataset.floor = String(f);
            btn.textContent = f === elevatorHud.floorCount - 1 ? `${f + 1}F顶` : `${f + 1}F`;
            btn.addEventListener('click', () => this.cb.onSelectElevatorFloor(f));
            this.elevGridEl.appendChild(btn);
          }
        }
        for (const child of Array.from(this.elevGridEl.children)) {
          const b = child as HTMLButtonElement;
          const f = Number(b.dataset.floor);
          b.classList.toggle('here', f === elevatorHud.displayFloor);
          b.classList.toggle('target', elevatorHud.phase === 'moving' && f === elevatorHud.targetFloor);
        }
      } else {
        this.elevatorPanel.hidden = true;
      }

      if (elevatorHud && elevatorHud.playerInside) {
        this.interactPrompt.hidden = false;
        this.interactPrompt.innerHTML =
          elevatorHud.phase === 'moving'
            ? `电梯运行中 · ${elevatorHud.displayFloor + 1}F → ${elevatorHud.targetFloor + 1}F`
            : `电梯内 (${elevatorHud.currentFloor + 1}F) · <kbd>E</kbd> 上楼 · <kbd>Q</kbd> 下楼 · <kbd>1-9</kbd>/<kbd>0</kbd> 直达`;
      } else if (elevatorHud && elevatorHud.playerNearOutside) {
        this.interactPrompt.hidden = false;
        this.interactPrompt.innerHTML =
          elevatorHud.phase === 'moving'
            ? `电梯正在赶来… (${elevatorHud.displayFloor + 1}F → ${elevatorHud.playerFloor + 1}F)`
            : elevatorHud.currentFloor === elevatorHud.playerFloor && elevatorHud.phase === 'open'
              ? `电梯门已开 (${elevatorHud.playerFloor + 1}F) · 直接走入轿厢`
              : `按 <kbd>E</kbd> 呼叫电梯（当前在 ${elevatorHud.currentFloor + 1}F）`;
      } else if (nearbyShop) {
        this.interactPrompt.hidden = false;
        const priceTag = nearbyShop.cost > 0 ? `$${nearbyShop.cost}` : '免费';
        this.interactPrompt.innerHTML = nearbyShop.requiresVehicle
          ? `${nearbyShop.name}（请驾车驶入）`
          : `按 <kbd>E</kbd> 进入 ${nearbyShop.name} (${priceTag})`;
      } else if (nearestCar) {
        this.interactPrompt.hidden = false;
        this.interactPrompt.innerHTML = `按 <kbd>E</kbd> 驾驶 ${nearestCar.spec.displayName}`;
      } else {
        this.interactPrompt.hidden = true;
      }
      this.barHp.style.width = `${Math.max(0, playerHp)}%`;
      this.barSub.style.width = `${Math.max(0, playerStamina)}%`;
      this.barSub.style.background = 'linear-gradient(90deg, #38bdf8, #38f7d9)';
    }

    if (activeCar && activeCar.airTime > 0.3) {
      this.liveMeterEl.hidden = false;
      this.liveMeterLabel.textContent = 'AIRTIME · 空中滞空';
      this.liveMeterValue.textContent = `${activeCar.airTime.toFixed(1)}s`;
    } else if (sandbox.activeDriftScore > 25) {
      this.liveMeterEl.hidden = false;
      this.liveMeterLabel.textContent = `DRIFT ×${sandbox.driftMultiplier}`;
      this.liveMeterValue.textContent = String(sandbox.activeDriftScore);
    } else {
      this.liveMeterEl.hidden = true;
    }

    if (sandbox.job) {
      this.missionCard.hidden = false;
      this.missionTitle.textContent =
        sandbox.job.mode === 'checkpoint'
          ? `竞速 · ${sandbox.job.targetName}`
          : `${sandbox.job.pickup ? '接客' : '送达'} · ${sandbox.job.targetName}`;
      this.missionTimer.textContent = `${Math.ceil(sandbox.job.timeLeft)}s`;
      const dist = Math.round(Math.hypot(sandbox.job.targetX - playerPos.x, sandbox.job.targetZ - playerPos.z));
      this.missionSub.textContent =
        sandbox.job.mode === 'checkpoint'
          ? `距离 ${dist}m · 剩余 ${sandbox.job.checkpointsLeft} 个检查点`
          : `距离 ${dist}m · 光圈内刹停`;
    } else {
      this.missionCard.hidden = true;
    }

    this.drawRadar(city, sandbox, nav, activeCar, playerPos, playerHeading, vehicles);
  }

  private drawRadar(
    city: CityBuilder,
    sandbox: SandboxSystem,
    nav: NavigationSystem,
    activeCar: VehicleInstance | null,
    playerPos: { x: number; z: number },
    playerHeading: number,
    vehicles: VehicleInstance[]
  ): void {
    const ctx = this.rctx;
    const W = this.radarCanvas.width;
    const H = this.radarCanvas.height;
    const scale = 1.05;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#082640';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(playerHeading - Math.PI);
    ctx.translate(-playerPos.x * scale, -playerPos.z * scale);

    // Mount Kalaga Mountains (North)
    ctx.fillStyle = '#1e4228';
    ctx.beginPath();
    ctx.ellipse(-40 * scale, -265 * scale, 275 * scale, 108 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    // Grassrivers Wetlands (West)
    ctx.fillStyle = '#163326';
    ctx.fillRect(-345 * scale, -60 * scale, 152 * scale, 285 * scale);
    // Port Gellhorn Concrete Harbor (South)
    ctx.fillStyle = '#2a3340';
    ctx.fillRect(-200 * scale, 196 * scale, 398 * scale, 82 * scale);
    // Vice Beach Sand + Leonida Key Island (East)
    ctx.fillStyle = '#8b7959';
    ctx.fillRect(192 * scale, -205 * scale, 48 * scale, 412 * scale);
    ctx.beginPath();
    ctx.ellipse(392 * scale, 36 * scale, 68 * scale, 94 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#21523c';
    ctx.beginPath();
    ctx.ellipse(392 * scale, 36 * scale, 50 * scale, 70 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    // Urban Core Landmass
    ctx.fillStyle = '#131d2d';
    ctx.fillRect(-196 * scale, -196 * scale, 392 * scale, 392 * scale);

    ctx.strokeStyle = '#33465e';
    ctx.lineWidth = 15 * scale;
    ctx.beginPath();
    for (const r of ROAD_COORDS) {
      ctx.moveTo(r * scale, -194 * scale);
      ctx.lineTo(r * scale, 194 * scale);
      ctx.moveTo(-194 * scale, r * scale);
      ctx.lineTo(194 * scale, r * scale);
    }
    for (const r of [-108, -36, 36, 108]) {
      ctx.moveTo(r * scale, 194 * scale);
      ctx.lineTo(r * scale, 248 * scale);
    }
    ctx.moveTo(-178 * scale, 248 * scale);
    ctx.lineTo(178 * scale, 248 * scale);
    ctx.stroke();

    // Winding Mountain Road, Grassrivers Boardwalk & Neon Causeway Bridge
    ctx.strokeStyle = '#5a697c';
    ctx.lineWidth = 11 * scale;
    ctx.beginPath();
    MOUNTAIN_ROAD_SAMPLES.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x * scale, pt.z * scale);
      else ctx.lineTo(pt.x * scale, pt.z * scale);
    });
    ctx.stroke();

    ctx.strokeStyle = '#a37e58';
    ctx.lineWidth = 9 * scale;
    ctx.beginPath();
    ctx.moveTo(BOARDWALK_START_X * scale, BOARDWALK_Z * scale);
    ctx.lineTo(BOARDWALK_END_X * scale, BOARDWALK_Z * scale);
    ctx.stroke();

    ctx.strokeStyle = '#ff38d6';
    ctx.lineWidth = 13 * scale;
    ctx.beginPath();
    ctx.moveTo(CAUSEWAY_START_X * scale, CAUSEWAY_Z * scale);
    ctx.lineTo(CAUSEWAY_END_X * scale, CAUSEWAY_Z * scale);
    ctx.stroke();

    for (const b of city.footprints) {
      ctx.fillStyle = b.color;
      ctx.fillRect((b.x - b.w / 2) * scale, (b.z - b.d / 2) * scale, b.w * scale, b.d * scale);
    }

    // Glowing Magenta GPS Route on Corner Radar!
    if (nav.waypoint.active && nav.waypoint.route.length >= 2) {
      ctx.strokeStyle = '#e84cff';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      nav.waypoint.route.forEach((pt, i) => {
        if (i === 0) ctx.moveTo(pt.x * scale, pt.z * scale);
        else ctx.lineTo(pt.x * scale, pt.z * scale);
      });
      ctx.stroke();

      ctx.fillStyle = '#f466ff';
      ctx.beginPath();
      ctx.arc(nav.waypoint.x * scale, nav.waypoint.z * scale, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#fb923c';
    for (const r of city.stuntRamps) {
      ctx.beginPath();
      ctx.arc(r.x * scale, r.z * scale, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Interactive Shops on Corner Radar (color-coded upright icon circles!)
    for (const shop of city.shops) {
      ctx.save();
      ctx.translate(shop.x * scale, shop.z * scale);
      ctx.rotate(Math.PI - playerHeading);
      ctx.fillStyle = shop.color;
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#08101c';
      ctx.font = '900 10px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(shop.iconChar, 0, 0.5);
      ctx.restore();
    }

    for (const v of vehicles) {
      if (v === activeCar) continue;
      const tr = v.chassisBody.translation();
      ctx.fillStyle = v.isPoliceChaser ? '#ef4444' : v.spec.kind === 'ferrari' ? '#facc15' : '#94a3b8';
      ctx.beginPath();
      ctx.arc(tr.x * scale, tr.z * scale, v.isPoliceChaser ? 5.5 : 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    if (sandbox.job) {
      ctx.strokeStyle = '#38f7d9';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sandbox.job.targetX * scale, sandbox.job.targetZ * scale, 9, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#090f1a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 9);
    ctx.lineTo(0, 4);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
