import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { AssetLoader } from './assets/AssetLoader';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { CityBuilder } from './world/CityBuilder';
import { installPixelPalette, pixelResolution } from './world/PixelArt';
import { weatherLabels, weatherModes, type WeatherMode } from './world/WeatherCycle';
import { getSurfaceHeight } from './world/TerrainHeight';
import { ParticleSystem } from './world/Particles';
import { SoundEngine } from './audio/SoundEngine';
import { VehicleManager } from './entities/VehicleManager';
import { CharacterManager } from './entities/CharacterManager';
import { SandboxSystem } from './systems/SandboxSystem';
import { NavigationSystem } from './systems/NavigationSystem';
import { MapOverlay } from './ui/MapOverlay';
import { HUD } from './ui/HUD';
import type {
  CameraMode,
  ControlsState,
  QualityPreset,
  VehicleInstance,
  VehicleKind,
} from './types';

function angLerp(a: number, b: number, t: number): number {
  const d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + d * t;
}

class VicePalmasGame {
  private canvas = document.getElementById('canvas') as HTMLCanvasElement;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private composer!: EffectComposer;
  private bloomPass!: UnrealBloomPass;

  private assets = new AssetLoader();
  private physics = new PhysicsWorld();
  private city!: CityBuilder;
  private particles!: ParticleSystem;
  private audio = new SoundEngine();
  private vehicleMgr!: VehicleManager;
  private charMgr!: CharacterManager;
  private sandbox!: SandboxSystem;
  private nav!: NavigationSystem;
  private mapOverlay!: MapOverlay;
  private hud!: HUD;

  private running = false;
  private paused = false;
  private weatherAudioPaused = false;
  private quality: QualityPreset = 'high';
  private useBloom = false;
  private shadowFrameTick = 0;

  private activeCar: VehicleInstance | null = null;
  private cameraMode: CameraMode = 'chase_far';
  private camYaw = 0;
  private camPitch = 0.22;
  private camZoom = 1.0;
  private camDistSmooth = 8.8;
  private camHeightSmooth = 2.6;
  private camPos = new THREE.Vector3(36, 5, 32);
  private camLook = new THREE.Vector3(36, 1.5, 20);
  private camShake = 0;
  private lastMouseMoveTime = -10;
  private bootOrbitAngle = 0;
  private physicsAcc = 0;
  private readonly FIXED_DT = 1 / 60;

  // Input state
  private keys = new Set<string>();
  private jumpQueued = false;
  private touchAxis = { x: 0, y: 0 };
  private touchBoost = false;
  private touchJump = false;

  // Free mouse-look state (Pointer Lock + seamless hover fallback when unlocked)
  private lastFreeMouseX: number | null = null;
  private lastFreeMouseY: number | null = null;

  private lastFrameTime = 0;
  private hudAcc = 0;
  private renderScale = 1.0;
  private perfTime = 0;
  private perfFrames = 0;

  public async boot(): Promise<void> {
    this.hud = new HUD({
      onStart: () => this.startPlaying(),
      onSpawnVehicle: (kind) => {
        this.spawnVehicleForPlayer(kind);
        this.requestMouseLock();
      },
      onSetQuality: (q) => this.applyQuality(q),
      onWeather: (mode) => this.setWeather(mode),
      onFlashes: (enabled) => { this.city.weather.flashesEnabled = enabled; },
      onSetTime: (t) => {
        this.city.setTimePreset(t);
        this.hud.showBanner({ title: '时间已切换', subtitle: `迈阿密时段：${t.toUpperCase()}`, accent: '#ffbe3b' });
      },
      onSetGravity: (g) => {
        this.physics.setGravity(g);
        this.hud.showBanner({
          title: g > -10 ? '低重力特技模式开启！' : '真实物理重力已恢复',
          subtitle: `Rapier3D Gravity = ${g} m/s²`,
          accent: '#38f7d9',
        });
      },
      onToggleMute: () => {
        this.audio.setMuted(!this.audio.muted);
        return this.audio.muted;
      },
      onRespawnCenter: () => this.respawnCenter(),
      onQuickAction: (action) => this.handleQuickAction(action),
      onSelectElevatorFloor: (floorIndex) => {
        if (this.city.interiors.selectElevatorFloor(floorIndex)) {
          this.audio.playChime(false);
        }
      },
      onResume: () => this.setPaused(false),
    });

    this.setupRenderer();

    this.hud.setLoading(0.06, '正在初始化 Rapier3D 物理引擎 (WASM)…', false);
    await this.physics.init();

    this.hud.setLoading(0.14, '正在加载真人骨骼角色、动作库与高精度 PBR 实车…', false);
    await this.assets.loadAll(this.renderer, (ratio, label) => {
      this.hud.setLoading(0.14 + ratio * 0.78, label, false);
    });

    this.hud.setLoading(0.94, '正在构建 Vice Palmas 霓虹海湾城市与物理刚体…', false);
    this.particles = new ParticleSystem(this.scene, 260);
    this.city = new CityBuilder(this.scene, this.renderer, this.assets.envMap, this.physics);
    this.city.build();
    this.city.weather.flashesEnabled = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.hud.syncWeather(this.city);

    this.vehicleMgr = new VehicleManager(this.scene, this.assets, this.physics, this.particles);
    this.vehicleMgr.spawnInitialFleet();

    this.charMgr = new CharacterManager(this.scene, this.assets, this.physics, this.city.interiors);
    this.charMgr.init();

    this.nav = new NavigationSystem(this.scene);
    this.sandbox = new SandboxSystem(
      this.scene,
      this.city,
      this.vehicleMgr,
      this.particles,
      this.audio,
      (banner) => this.hud.showBanner(banner)
    );

    this.mapOverlay = new MapOverlay(this.city, this.nav, {
      onClose: () => this.toggleMap(false),
      onWaypointSet: (label, dist) => {
        this.audio.playChime(false);
        this.hud.showBanner({
          title: 'GPS 导航已设定',
          subtitle: `${label} · 距离 ${dist}m · 沿地面紫色箭头行驶`,
          accent: '#e84cff',
        });
      },
      onWaypointCleared: () => {
        this.hud.showBanner({ title: '已清除 GPS 导航', subtitle: '按 M 随时打开全城地图', accent: '#94a3b8' });
      },
      onFastTravel: (x, z, label) => {
        this.fastTravelTo(x, z, label);
      },
    });

    this.bindInputs();
    // Integer texels are upscaled only on the world canvas. HUD and map remain full resolution.
    this.applyQuality(matchMedia('(pointer: coarse)').matches ? 'fast' : 'high');

    // Settle all parked vehicles & destructible props cleanly before gameplay starts
    for (let i = 0; i < 36; i++) {
      this.vehicleMgr.stepPhysics(this.FIXED_DT, null, this.emptyControls(), this.charMgr.playerPos, 0);
      this.physics.step(this.FIXED_DT);
    }
    for (const v of this.vehicleMgr.vehicles) {
      this.vehicleMgr.snapInterpolation(v);
    }
    this.vehicleMgr.syncVisuals(1, this.FIXED_DT, null, this.emptyControls(), this.charMgr.playerPos);
    for (const p of this.city.destructibles) {
      const tr = p.body.translation();
      const rot = p.body.rotation();
      p.initialPos.set(tr.x, tr.y, tr.z);
      p.initialQuat.set(rot.x, rot.y, rot.z, rot.w);
      p.mesh.position.copy(p.initialPos);
      p.mesh.quaternion.copy(p.initialQuat);
      p.smashed = false;
    }

    this.hud.setLoading(1.0, '全部写实资产就绪 · 进入后直接移动鼠标即可转视角', true);
    this.exposeDebugHook();

    this.lastFrameTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  private setupRenderer(): void {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 920);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.2,
      0.38,
      1.15
    );
    this.composer.addPass(this.bloomPass);
    const output = new OutputPass();
    installPixelPalette(output);
    this.composer.addPass(output);

    window.addEventListener('resize', () => this.onResize());
    this.onResize();
  }

  private onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const [px, py] = pixelResolution(w, h, this.quality, this.renderScale);
    this.renderer.setSize(px, py, false);
    this.composer.setSize(px, py);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private applyQuality(q: QualityPreset): void {
    this.quality = q;
    this.city.storm.setQuality(q);
    this.renderScale = 1.0;
    this.perfTime = 0;
    this.perfFrames = 0;
    if (q === 'ultra') {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.needsUpdate = true;
      this.useBloom = true;
    } else if (q === 'high') {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.needsUpdate = true;
      this.useBloom = false;
    } else {
      this.renderer.shadowMap.enabled = false;
      this.useBloom = false;
    }
    this.onResize();
  }

  private tuneResolution(dt: number): void {
    if (dt <= 0 || dt > 0.25) return;
    this.perfTime += dt;
    this.perfFrames++;
    if (this.perfTime < 2.6) return;
    const fps = this.perfFrames / this.perfTime;
    const next = THREE.MathUtils.clamp(this.renderScale + (fps < 30 ? -0.1 : fps > 54 ? 0.05 : 0), 0.72, 1.0);
    if (Math.abs(next - this.renderScale) > 0.01) {
      this.renderScale = next;
      this.onResize();
    }
    this.perfTime = 0;
    this.perfFrames = 0;
  }

  private isAnyModalOpen(): boolean {
    return this.paused || this.mapOverlay.open || this.hud.isSpawnerOpen();
  }

  private requestMouseLock(): void {
    if (!this.running || this.isAnyModalOpen()) return;
    if (matchMedia('(pointer: coarse)').matches) return;
    try {
      if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
        const res = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
    } catch {
      /* Fallback free-mouse hover still works seamlessly */
    }
  }

  private releaseMouseLock(): void {
    try {
      if (document.pointerLockElement && document.exitPointerLock) {
        document.exitPointerLock();
      }
    } catch {
      /* ignore */
    }
  }

  private startPlaying(): void {
    this.audio.unlock();
    this.running = true;
    this.paused = false;
    this.camYaw = this.charMgr.playerHeading + Math.PI;
    this.camPos.set(this.charMgr.playerPos.x, this.charMgr.playerPos.y + 3.0, this.charMgr.playerPos.z + 6.4);
    this.requestMouseLock();
    this.hud.showBanner({
      title: '欢迎来到 VICE PALMAS',
      subtitle: '直接移动鼠标转视角 · 按 M 切出大地图定点导航 · 按 E 驾驶超跑 · 按 G 切换男女主角',
      accent: '#ff4b9a',
    });
  }

  private toggleMap(forceState?: boolean): void {
    if (!this.running) return;
    const next = forceState !== undefined ? forceState : !this.mapOverlay.open;
    if (next) {
      this.hud.setSpawnerOpen(false);
      this.paused = false;
      this.hud.setPauseOpen(false);
      this.keys.clear();
      this.releaseMouseLock();
      this.mapOverlay.setOpen(true, this.charMgr.playerPos, this.charMgr.playerHeading, this.vehicleMgr.vehicles);
    } else {
      this.mapOverlay.setOpen(false);
      this.requestMouseLock();
    }
  }

  private toggleSpawner(forceState?: boolean): void {
    if (!this.running) return;
    const next = forceState !== undefined ? forceState : !this.hud.isSpawnerOpen();
    if (next) {
      this.mapOverlay.setOpen(false);
      this.paused = false;
      this.hud.setPauseOpen(false);
      this.keys.clear();
      this.releaseMouseLock();
      this.hud.setSpawnerOpen(true);
    } else {
      this.hud.setSpawnerOpen(false);
      this.requestMouseLock();
    }
  }

  private setPaused(p: boolean): void {
    if (!this.running) return;
    this.paused = p;
    this.keys.clear();
    this.hud.setPauseOpen(p);
    if (p) {
      this.hud.setSpawnerOpen(false);
      this.mapOverlay.setOpen(false);
      this.releaseMouseLock();
    } else {
      this.requestMouseLock();
    }
  }

  private fastTravelTo(x: number, z: number, label: string): void {
    const gy = getSurfaceHeight(x, z);
    // Orient camera gracefully toward each biome's signature landmark!
    let viewYaw = Math.PI;
    if (z < -200 && x > 0) viewYaw = -0.35; // Facing NE straight at illuminated VICE CITY hillside sign!
    else if (z < -200) viewYaw = Math.PI + 0.12; // Looking South from Mount Kalaga summit over Vice City!
    else if (x > 300) viewYaw = -0.58; // Facing NE at Leonida Key Turquoise Stilt Safehouse & Cove!
    else if (x > 195) viewYaw = -1.25; // Looking East-NE past Lifeguard Tower across Turquoise Bay & Neon Bridge!
    else if (x < -200) viewYaw = 1.52; // Looking West along Boardwalk at Grassrivers Airboat Shack & Wetlands!
    else if (z > 200 && x < -40) viewYaw = 0.14; // Facing North at Port Gellhorn Starlet Motel & Neon Sign!
    else if (z > 200) viewYaw = Math.PI - 0.35; // Facing South-East at Port Gellhorn Cranes, Containers & Ship!
    else if (x > 125) viewYaw = 0.04; // Facing North at Ocean View Hotel marquee!
    else if (x > 70) viewYaw = 0.36; // Facing NW at Pegassi Residences Rotunda & White Supercar!

    if (this.activeCar) {
      this.activeCar.chassisBody.setTranslation({ x, y: gy + 1.25, z }, true);
      this.activeCar.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.activeCar.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), viewYaw + Math.PI);
      this.activeCar.chassisBody.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      this.vehicleMgr.snapInterpolation(this.activeCar);
    } else {
      this.charMgr.teleportPlayer(new THREE.Vector3(x, gy + 1.25, z), viewYaw + Math.PI);
    }

    this.camYaw = viewYaw;
    this.camPitch = 0.17;
    this.lastMouseMoveTime = performance.now() / 1000;
    const dist = this.activeCar ? 8.8 : 4.8;
    this.camPos.set(
      x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist,
      gy + 2.2 + Math.sin(this.camPitch) * dist,
      z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist
    );
    this.camLook.set(x, gy + 1.4, z);
    this.toggleMap(false);
    this.audio.playChime(false);
    this.hud.showBanner({
      title: `已传送 · ${label}`,
      subtitle: `${this.city.getDistrictAt(x, z)} · 按 T 可切换昼夜光影`,
      accent: '#38f7d9',
    });
  }

  private respawnCenter(): void {
    if (this.activeCar) {
      this.activeCar.chassisBody.setTranslation({ x: 32, y: 1.5, z: 16 }, true);
      this.activeCar.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.activeCar.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.vehicleMgr.flipUpright(this.activeCar);
    } else {
      this.charMgr.teleportPlayer(new THREE.Vector3(36, 1.5, 22), Math.PI);
    }
  }

  private spawnVehicleForPlayer(kind: VehicleKind): void {
    this.audio.unlock();
    const pos = this.activeCar
      ? new THREE.Vector3(
          this.activeCar.chassisBody.translation().x,
          this.activeCar.chassisBody.translation().y,
          this.activeCar.chassisBody.translation().z
        )
      : this.charMgr.playerPos.clone();
    const heading = this.activeCar ? this.getCarYaw(this.activeCar) : this.charMgr.playerHeading;
    const spawned = this.vehicleMgr.spawnNearPlayer(kind, pos, heading);
    this.audio.playChime(false);
    this.hud.showBanner({
      title: `已召唤 ${spawned.spec.displayName}`,
      subtitle: `${spawned.spec.category} · 走近按 E 驾驶`,
      accent: '#38f7d9',
    });
  }

  private tryInteractShop(): boolean {
    const nearShop = this.sandbox.findNearbyShop(this.charMgr.playerPos);
    if (!nearShop) return false;
    this.sandbox.interactWithShop(nearShop, this.activeCar, {
      hp: this.charMgr.hp,
      stamina: this.charMgr.stamina,
      cycleOutfit: () => this.charMgr.cycleProtagonistOutfit(),
      setHp: (v) => {
        this.charMgr.hp = v;
      },
      setStamina: (v) => {
        this.charMgr.stamina = v;
      },
    });
    return true;
  }

  private toggleEnterExit(): void {
    this.audio.unlock();
    if (this.activeCar) {
      const car = this.activeCar;
      const tr = car.chassisBody.translation();
      const rot = car.chassisBody.rotation();
      const q = new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      const exitPos = new THREE.Vector3(tr.x, Math.max(1.2, tr.y + 0.6), tr.z).addScaledVector(right, 2.5);

      car.isPlayerControlled = false;
      this.activeCar = null;
      this.city.interiors.setDriving(false);
      this.charMgr.setPlayerVisible(true);
      this.charMgr.teleportPlayer(exitPos, this.getCarYaw(car));
      return;
    }

    // If standing near or inside an elevator, pressing E calls/operates the elevator!
    if (this.city.interiors.interactElevator()) {
      this.audio.playChime(false);
      return;
    }

    // If standing inside an on-foot interactive shop marker, pressing E interacts with the shop!
    const nearShop = this.sandbox.findNearbyShop(this.charMgr.playerPos);
    if (nearShop && !nearShop.requiresVehicle) {
      this.tryInteractShop();
      return;
    }

    const nearest = this.vehicleMgr.findNearest(this.charMgr.playerPos, 5.6);
    if (!nearest) {
      if (nearShop) this.tryInteractShop();
      return;
    }

    this.activeCar = nearest;
    nearest.isPlayerControlled = true;
    nearest.isAI = false;
    nearest.isPoliceChaser = false;
    this.city.interiors.setDriving(true);
    this.charMgr.setPlayerVisible(false);
    this.camYaw = this.getCarYaw(nearest) + Math.PI;
    this.hud.showBanner({
      title: nearest.spec.displayName,
      subtitle: `${nearest.spec.category} · Space 手刹漂移 · Shift 氮气加速`,
      accent: '#ffbe3b',
    });
  }

  private handleQuickAction(action: string): void {
    this.audio.unlock();
    if (!this.running) return;
    if (action === 'enter') this.toggleEnterExit();
    else if (action === 'map') this.toggleMap();
    else if (action === 'spawner') this.toggleSpawner();
    else if (action === 'close_spawner') this.toggleSpawner(false);
    else if (action === 'protag') {
      const name = this.charMgr.switchProtagonist();
      this.hud.showBanner({ title: `切换主角：${name}`, subtitle: '按 G 随时在 Jason 与 Lucia 间切换', accent: '#ff4b9a' });
    } else if (action === 'time') {
      const preset = this.city.cycleTimePreset();
      this.hud.showBanner({ title: '迈阿密时间切换', subtitle: `当前时段：${preset.toUpperCase()}`, accent: '#ffbe3b' });
    } else if (action === 'cam') {
      this.cycleCameraMode();
    } else if (action === 'flip' && this.activeCar) {
      this.vehicleMgr.flipUpright(this.activeCar);
    } else if (action === 'mission') {
      this.sandbox.toggleOptionalMission(this.activeCar);
    } else if (action === 'pause') {
      this.setPaused(!this.paused);
    }
  }

  private setWeather(mode?: WeatherMode): void {
    const weather = this.city.weather;
    const next = mode ?? weatherModes[(weatherModes.indexOf(weather.mode) + 1) % weatherModes.length];
    weather.select(next);
    this.hud.syncWeather(this.city);
    if (!this.isAnyModalOpen()) {
      this.hud.showBanner({
        title: weatherLabels[next],
        subtitle: next === 'auto' ? '海湾天气将随时间变化' : 'Y 切换天气 · Esc 可关闭闪电亮光',
        accent: '#7adfff',
      });
    }
  }

  private cycleCameraMode(): void {
    const order: CameraMode[] = ['chase_far', 'chase_close', 'hood', 'orbit'];
    const labels: Record<CameraMode, string> = {
      chase_far: '标准追尾视角',
      chase_close: '近距电影视角',
      hood: '引擎盖第一人称',
      orbit: '自由环绕视角',
    };
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    this.hud.showBanner({ title: labels[next], subtitle: '按 C 键继续切换', accent: '#38bdf8' });
  }

  private bindInputs(): void {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (!this.running) return;

      if (e.code === 'KeyM' && !e.repeat) {
        this.toggleMap();
        return;
      }
      if (e.code === 'Escape') {
        if (this.mapOverlay.open) this.toggleMap(false);
        else if (this.hud.isSpawnerOpen()) this.toggleSpawner(false);
        else this.setPaused(!this.paused);
        return;
      }
      if (e.code === 'KeyX' && !e.repeat && this.nav.waypoint.active) {
        this.nav.clearWaypoint();
        if (this.mapOverlay.open) this.mapOverlay.render();
        this.hud.showBanner({ title: '已清除 GPS 导航', subtitle: '按 M 随时重设终点', accent: '#94a3b8' });
        return;
      }

      if (this.isAnyModalOpen()) return;
      if (e.repeat) return;

      this.keys.add(e.code);
      if (e.code === 'Space') this.jumpQueued = true;
      if (e.code === 'KeyE' || e.code === 'KeyF') this.toggleEnterExit();
      if (!this.activeCar) {
        if (e.code === 'KeyQ' && this.city.interiors.stepElevatorFloor(-1)) {
          this.audio.playChime(false);
        } else if (e.code.startsWith('Digit')) {
          const d = Number(e.code.slice(5));
          const elState = this.city.interiors.getElevatorHUDState();
          if (elState && Number.isInteger(d)) {
            const target = d === 0 ? elState.floorCount - 1 : d - 1;
            if (target < elState.floorCount && this.city.interiors.selectElevatorFloor(target)) {
              this.audio.playChime(false);
            }
          }
        }
      }
      if (e.code === 'KeyB') this.tryInteractShop();
      if (e.code === 'KeyV') this.toggleSpawner();
      if (e.code === 'KeyG' && !this.activeCar) {
        const name = this.charMgr.switchProtagonist();
        this.hud.showBanner({ title: `切换主角：${name}`, subtitle: 'GTA 6 双主角切换', accent: '#ff4b9a' });
      }
      if (e.code === 'KeyC') this.cycleCameraMode();
      if (e.code === 'KeyY') this.setWeather();
      if (e.code === 'KeyT') {
        const p = this.city.cycleTimePreset();
        this.hud.showBanner({ title: '迈阿密时间切换', subtitle: `当前时段：${p.toUpperCase()}`, accent: '#ffbe3b' });
      }
      if (e.code === 'KeyU' && this.activeCar) this.vehicleMgr.flipUpright(this.activeCar);
      if (e.code === 'KeyH' && this.activeCar?.sirenBar) {
        const on = this.vehicleMgr.toggleSiren(this.activeCar);
        this.hud.showBanner({
          title: on ? '警笛已开启' : '警笛已关闭',
          subtitle: 'VCPD 顶灯与警笛联动',
          accent: '#60a5fa',
        });
      }
      if (e.code === 'KeyR') this.sandbox.toggleOptionalMission(this.activeCar);
    });

    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    document.addEventListener('visibilitychange', () => {
      this.lastFrameTime = performance.now();
      this.weatherAudioPaused = document.hidden || this.isAnyModalOpen();
      this.audio.pauseWeather(this.weatherAudioPaused);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.lastFreeMouseX = null;
      this.lastFreeMouseY = null;
    });

    // Pointer Lock state sync
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      this.hud.setPointerLocked(locked);
      this.lastFreeMouseX = null;
      this.lastFreeMouseY = null;
    });

    // Click canvas anytime while playing to lock mouse for 360° infinite look
    this.canvas.addEventListener('click', () => {
      this.audio.unlock();
      if (this.running && !this.isAnyModalOpen()) {
        this.requestMouseLock();
      }
    });

    // Free Mouse-Look Camera: works via Pointer Lock (360° infinite) AND smoothly on mousemove even without holding left button!
    window.addEventListener('mousemove', (e) => {
      if (!this.running || this.isAnyModalOpen()) {
        this.lastFreeMouseX = null;
        this.lastFreeMouseY = null;
        return;
      }

      let dx = 0;
      let dy = 0;
      if (document.pointerLockElement === this.canvas) {
        dx = e.movementX;
        dy = e.movementY;
      } else if (e.target === this.canvas) {
        // Even if browser hasn't engaged pointer lock yet, moving mouse directly moves camera without holding left click!
        if (this.lastFreeMouseX !== null && this.lastFreeMouseY !== null) {
          dx = e.clientX - this.lastFreeMouseX;
          dy = e.clientY - this.lastFreeMouseY;
        }
        this.lastFreeMouseX = e.clientX;
        this.lastFreeMouseY = e.clientY;
      } else {
        this.lastFreeMouseX = null;
        this.lastFreeMouseY = null;
        return;
      }

      if (Math.abs(dx) > 0 || Math.abs(dy) > 0) {
        this.camYaw -= dx * 0.0032;
        this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0026, 0.04, 1.15);
        this.lastMouseMoveTime = performance.now() / 1000;
      }
    });

    // Touch drag camera fallback for coarse touchscreens only
    let touchLookId: number | null = null;
    let tlx = 0;
    let tly = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      this.audio.unlock();
      if (touchLookId !== null) return;
      touchLookId = e.pointerId;
      tlx = e.clientX;
      tly = e.clientY;
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== touchLookId) return;
      const dx = e.clientX - tlx;
      const dy = e.clientY - tly;
      tlx = e.clientX;
      tly = e.clientY;
      this.camYaw -= dx * 0.0055;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0045, 0.04, 1.15);
      this.lastMouseMoveTime = performance.now() / 1000;
    });
    const endTouchLook = (e: PointerEvent) => {
      if (e.pointerId === touchLookId) touchLookId = null;
    };
    this.canvas.addEventListener('pointerup', endTouchLook);
    this.canvas.addEventListener('pointercancel', endTouchLook);

    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.running || this.isAnyModalOpen()) return;
        this.camZoom = THREE.MathUtils.clamp(this.camZoom + e.deltaY * 0.0008, 0.65, 1.65);
      },
      { passive: true }
    );

    // Touch virtual joystick
    const stick = document.getElementById('touchStick')!;
    const knob = document.getElementById('touchKnob')!;
    let stickId: number | null = null;
    const updateStick = (e: PointerEvent) => {
      const r = stick.getBoundingClientRect();
      let dx = e.clientX - (r.left + r.width / 2);
      let dy = e.clientY - (r.top + r.height / 2);
      const max = r.width * 0.36;
      const d = Math.hypot(dx, dy);
      if (d > max) {
        dx = (dx / d) * max;
        dy = (dy / d) * max;
      }
      this.touchAxis.x = dx / max;
      this.touchAxis.y = dy / max;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    stick.addEventListener('pointerdown', (e) => {
      stickId = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      updateStick(e);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId === stickId) updateStick(e);
    });
    const stopStick = (e: PointerEvent) => {
      if (e.pointerId !== stickId) return;
      stickId = null;
      this.touchAxis.x = 0;
      this.touchAxis.y = 0;
      knob.style.transform = '';
    };
    stick.addEventListener('pointerup', stopStick);
    stick.addEventListener('pointercancel', stopStick);

    document.getElementById('tEnter')!.addEventListener('pointerdown', () => this.toggleEnterExit());
    const tJump = document.getElementById('tJump')!;
    tJump.addEventListener('pointerdown', () => {
      this.touchJump = true;
      this.jumpQueued = true;
    });
    tJump.addEventListener('pointerup', () => (this.touchJump = false));
    tJump.addEventListener('pointercancel', () => (this.touchJump = false));

    const tBoost = document.getElementById('tBoost')!;
    tBoost.addEventListener('pointerdown', () => (this.touchBoost = true));
    tBoost.addEventListener('pointerup', () => (this.touchBoost = false));
    tBoost.addEventListener('pointercancel', () => (this.touchBoost = false));
  }

  private emptyControls(): ControlsState {
    return { forward: 0, right: 0, sprint: false, handbrake: false, jump: false, nitro: false, horn: false };
  }

  private readControls(): ControlsState {
    let forward = -this.touchAxis.y;
    let right = this.touchAxis.x;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) right += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) right -= 1;

    forward = THREE.MathUtils.clamp(forward, -1, 1);
    right = THREE.MathUtils.clamp(right, -1, 1);

    const shift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchBoost;
    const space = this.keys.has('Space') || this.touchJump;
    const jump = this.jumpQueued; // Consumed once on the next physics tick.

    return {
      forward,
      right,
      sprint: shift,
      handbrake: space,
      jump,
      nitro: shift,
      horn: this.keys.has('KeyH'),
    };
  }

  private getCarYaw(car: VehicleInstance): number {
    const rot = car.chassisBody.rotation();
    const q = new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    return Math.atan2(fwd.x, fwd.z);
  }

  private stepSimulation(dt: number): void {
    const controls = this.readControls();

    const vehicleCallbacks = {
      onImpact: (
        car: VehicleInstance,
        deltaV: number,
        _pt: THREE.Vector3,
        report: import('./entities/VehicleDamage').DamageReport
      ) => {
        this.audio.playImpact(deltaV);
        this.camShake = Math.min(0.45, this.camShake + deltaV * 0.018);
        if (deltaV > 13) {
          this.hud.flashDamage();
          this.sandbox.addHeat(10);
        }
        if (report.newlyWrecked) {
          this.hud.showBanner({
            title: '车辆报废！',
            subtitle: `${car.spec.displayName} 引擎彻底损毁 · 按 E 下车或按 V 召唤新车`,
            accent: '#f43f5e',
          });
        } else if (report.newlyBurning) {
          this.hud.showBanner({
            title: '⚠ 引擎起火！',
            subtitle: '车损严重 · 立即前往 Pay \'n\' Spray 修车或按 E 跳车',
            accent: '#ff6b2b',
          });
        } else if (report.partLabel) {
          this.hud.showBanner({
            title: `车损部位：${report.partLabel}`,
            subtitle: `车身完整度 ${Math.round(car.hp)}% · 前往 Pay 'n' Spray 可免费修复`,
            accent: '#fbbf24',
          });
        }
      },
      onStuntLanded: (car: VehicleInstance, airTime: number, distance: number, flips: number) => {
        this.sandbox.onStuntLanded(car, airTime, distance, flips);
      },
    };

    const onHit = () => {
      this.hud.flashDamage();
      this.audio.playImpact(12);
      if (this.charMgr.hp <= 0) {
        this.charMgr.hp = 100;
        this.sandbox.money = Math.max(0, this.sandbox.money - 250);
        this.charMgr.teleportPlayer(new THREE.Vector3(36, 1.5, 22), Math.PI);
        this.hud.showBanner({
          title: 'WASTED · 医疗急救',
          subtitle: '医疗费 -$250 · 已送回海洋大道',
          accent: '#f43f5e',
        });
      }
    };
    // Fixed 60Hz Rapier3D physics accumulator (max 3 substeps/frame) -> rock-solid high-speed stability!
    this.physicsAcc = Math.min(this.FIXED_DT * 3, this.physicsAcc + dt);
    while (this.physicsAcc >= this.FIXED_DT) {
      this.vehicleMgr.stepPhysics(
        this.FIXED_DT,
        this.activeCar,
        controls,
        this.charMgr.playerPos,
        this.sandbox.wantedLevel
      );
      if (this.activeCar) this.city.interiors.step(this.FIXED_DT, null);
      else this.charMgr.updatePlayerOnFoot(this.FIXED_DT, controls, this.camYaw, this.vehicleMgr.vehicles, onHit);
      this.jumpQueued = controls.jump = false;
      this.physics.step(this.FIXED_DT);
      this.vehicleMgr.postPhysicsStep(this.activeCar, vehicleCallbacks);
      this.physicsAcc -= this.FIXED_DT;
    }

    // Smooth visual interpolation between previous and current fixed physics poses (ZERO high-speed jitter!)
    const alpha = THREE.MathUtils.clamp(this.physicsAcc / this.FIXED_DT, 0, 1);
    this.vehicleMgr.syncVisuals(alpha, dt, this.activeCar, controls, this.charMgr.playerPos);

    if (this.activeCar) {
      // Anchor playerPos & heading to the EXACT interpolated car.root transform!
      this.charMgr.playerPos.copy(this.activeCar.root.position);
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.activeCar.root.quaternion);
      this.charMgr.playerHeading = Math.atan2(fwd.x, fwd.z);
      this.audio.updateVehicleAudio(
        this.activeCar.hp > 0,
        this.activeCar.currentSpeedKmh,
        controls.forward,
        this.activeCar.spec.enginePitchBase,
        this.activeCar.driftIntensity,
        controls.horn,
        !!this.activeCar.sirenBar?.active
      );
    } else {
      const walkSpeed = this.charMgr.syncPlayer(dt, alpha);
      this.audio.updateVehicleAudio(false, 0, 0, 60, 0, false, false);
      this.audio.updateFootsteps(dt, walkSpeed, this.charMgr.playerGrounded);
    }

    if (this.city.interiors.elevatorArrived) {
      this.city.interiors.elevatorArrived = false;
      this.audio.playChime(true);
    }

    this.city.syncDestructibles(dt, (prop, pos) => this.sandbox.onPropSmashed(prop, pos));
    this.charMgr.updatePedestrians(dt, this.activeCar, controls.horn, (pos) => this.sandbox.onPedHit(pos));
    this.sandbox.update(dt, this.activeCar);
    this.nav.update(this.charMgr.playerPos, (arrivedLabel) => {
      this.audio.playChime(true);
      this.hud.showBanner({
        title: 'GPS 导航已抵达！',
        subtitle: `已到达 ${arrivedLabel}`,
        accent: '#e84cff',
      });
    });
    this.particles.update(dt);

    this.updateCamera(dt, controls.nitro);

    let carLightTransform: {
      pos: THREE.Vector3;
      forward: THREE.Vector3;
      right: THREE.Vector3;
      headlightsBroken?: boolean;
    } | null = null;
    if (this.activeCar) {
      const q = this.activeCar.root.quaternion;
      carLightTransform = {
        pos: this.activeCar.root.position.clone(),
        forward: new THREE.Vector3(0, 0, 1).applyQuaternion(q),
        right: new THREE.Vector3(1, 0, 0).applyQuaternion(q),
        headlightsBroken: this.activeCar.damage.headlightsBroken,
      };
    }
    this.city.updateAtmosphere(dt, this.charMgr.playerPos, this.camera.position, carLightTransform);

    this.hudAcc += dt;
    if (this.hudAcc >= 0.05) {
      this.hudAcc = 0;
      const near = this.activeCar ? null : this.vehicleMgr.findNearest(this.charMgr.playerPos, 5.6);
      const nearShop = this.sandbox.findNearbyShop(this.charMgr.playerPos);
      const locationInfo = this.activeCar ? null : this.city.interiors.getLocationInfo(this.charMgr.playerPos);
      const elevatorHud = this.activeCar ? null : this.city.interiors.getElevatorHUDState();
      this.hud.update(
        this.city,
        this.sandbox,
        this.nav,
        this.activeCar,
        near,
        nearShop,
        this.charMgr.playerPos,
        this.charMgr.playerHeading,
        this.charMgr.hp,
        this.charMgr.stamina,
        this.vehicleMgr.vehicles,
        controls.nitro && controls.forward > 0.1,
        locationInfo,
        elevatorHud
      );
    }
  }

  private updateCamera(dt: number, nitroOn: boolean): void {
    const nowS = performance.now() / 1000;
    const speedKmh = this.activeCar ? Math.abs(this.activeCar.currentSpeedKmh) : 0;

    const targetFov = this.activeCar
      ? THREE.MathUtils.clamp(62 + speedKmh * 0.08 + (nitroOn ? 8 : 0), 62, 84)
      : 60;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
    this.camera.updateProjectionMatrix();

    if (this.activeCar && this.cameraMode === 'hood') {
      const pos = this.activeCar.root.position;
      const q = this.activeCar.root.quaternion;
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      this.camera.position
        .copy(pos)
        .addScaledVector(fwd, 0.55)
        .addScaledVector(up, 1.05);
      this.camera.lookAt(
        this.camera.position.clone().addScaledVector(fwd, 25).addScaledVector(up, -0.3)
      );
      return;
    }

    const focus = (this.activeCar ? this.charMgr.playerPos : this.charMgr.renderPos).clone();
    focus.y += this.activeCar ? 1.12 : 0.78;

    // Only auto-align behind moving car if the player hasn't moved the mouse recently
    if (this.activeCar && this.cameraMode !== 'orbit' && speedKmh > 6 && nowS - this.lastMouseMoveTime > 2.2) {
      const carYaw = this.charMgr.playerHeading;
      const followYaw = this.activeCar.currentSpeedKmh < -8 ? carYaw : carYaw + Math.PI;
      this.camYaw = angLerp(this.camYaw, followYaw, 1 - Math.exp(-dt * 2.8));
    }

    const targetDist =
      (this.activeCar
        ? this.cameraMode === 'chase_close'
          ? 6.4
          : 8.6 + Math.min(2.4, speedKmh * 0.011)
        : 4.6) * this.camZoom;
    this.camDistSmooth += (targetDist - this.camDistSmooth) * (1 - Math.exp(-dt * 7));

    const cp = Math.cos(this.camPitch);
    const sp = Math.sin(this.camPitch);
    const targetHeightOffset = sp * this.camDistSmooth + (this.activeCar ? 0.62 : 0.32);
    this.camHeightSmooth += (targetHeightOffset - this.camHeightSmooth) * (1 - Math.exp(-dt * 12));

    const desiredPos = new THREE.Vector3(
      focus.x + Math.sin(this.camYaw) * cp * this.camDistSmooth,
      focus.y + this.camHeightSmooth,
      focus.z + Math.cos(this.camYaw) * cp * this.camDistSmooth
    );
    const camGround = getSurfaceHeight(desiredPos.x, desiredPos.z);
    desiredPos.y = Math.max(camGround + 1.1, desiredPos.y);

    if (this.activeCar) {
      // Lock chase camera X/Z directly to the interpolated vehicle offset so high-speed driving
      // at 250 km/h NEVER rubber-bands or twitches, while smoothing vertical bump absorption!
      this.camPos.x = desiredPos.x;
      this.camPos.z = desiredPos.z;
      this.camPos.y += (desiredPos.y - this.camPos.y) * (1 - Math.exp(-dt * 16));
      this.camLook.copy(focus);
    } else {
      const smooth = 1 - Math.exp(-dt * 12);
      this.camPos.lerp(desiredPos, smooth);
      this.camLook.lerp(focus, 1 - Math.exp(-dt * 15));
    }

    this.camShake = Math.max(0, this.camShake - dt * 2.2);
    const shakePhase = nowS * 48;
    const sx = Math.sin(shakePhase) * this.camShake * 0.45;
    const sy = Math.cos(shakePhase * 1.3) * this.camShake * 0.35;

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    if (!this.activeCar) this.city.interiors.clipCamera(focus, this.camera.position, dt);
    this.camera.lookAt(this.camLook);
  }

  private loop(now: number): void {
    requestAnimationFrame((t) => this.loop(t));
    const elapsed = Math.max(0, (now - this.lastFrameTime) / 1000);
    const dt = Math.min(0.033, Math.max(0.001, elapsed));
    this.lastFrameTime = now;
    const freezeWeather = this.isAnyModalOpen() || document.hidden;
    if (freezeWeather !== this.weatherAudioPaused) {
      this.weatherAudioPaused = freezeWeather;
      this.audio.pauseWeather(freezeWeather);
    }

    if (!this.running) {
      this.bootOrbitAngle += dt * 0.14;
      const cx = 34 + Math.cos(this.bootOrbitAngle) * 16;
      const cz = 14 + Math.sin(this.bootOrbitAngle) * 16;
      this.camera.position.set(cx, 5.2, cz);
      this.camera.lookAt(34, 2.2, 14);
      this.city.updateAtmosphere(dt * 0.08, new THREE.Vector3(34, 0, 14), this.camera.position, null);
      if (++this.shadowFrameTick % 4 === 0 && this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    } else if (!this.isAnyModalOpen()) {
      if (!freezeWeather) {
        const weather = this.city.weather;
        weather.step(Math.min(elapsed, .25));
        this.audio.updateWeather(weather.rain, weather.thunder);
      }
      this.stepSimulation(dt);
      this.tuneResolution(dt);
      // Throttle shadow map rebuild to 20Hz while rendering main pass at full 60Hz!
      if (++this.shadowFrameTick % 3 === 0 && this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    if (this.useBloom) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  private exposeDebugHook(): void {
    (window as unknown as { __GTA__: unknown }).__GTA__ = {
      getState: () => ({
        running: this.running,
        protagonist: this.charMgr.activeProtagonistName,
        pos: {
          x: +this.charMgr.playerPos.x.toFixed(1),
          y: +this.charMgr.playerPos.y.toFixed(1),
          z: +this.charMgr.playerPos.z.toFixed(1),
        },
        district: this.city.getDistrictAt(this.charMgr.playerPos.x, this.charMgr.playerPos.z),
        hour: +this.city.hour.toFixed(2),
        building: this.city.interiors.inside(this.charMgr.playerPos)?.name ?? null,
        location: this.city.interiors.getLocationInfo(this.charMgr.playerPos),
        elevator: this.city.interiors.getElevatorHUDState(),
        streaming: this.city.interiors.getStreamingStats(),
        pushing: this.city.interiors.pushing,
        grounded: this.charMgr.playerGrounded,
        weather: {
          mode: this.city.weather.mode, rain: this.city.weather.rain, wetness: this.city.weather.wetness,
          cloud: this.city.weather.cloud, flash: this.city.weather.flash,
          strikes: this.city.weather.strikes, flashesEnabled: this.city.weather.flashesEnabled,
        },
        camYaw: +this.camYaw.toFixed(3),
        camPitch: +this.camPitch.toFixed(3),
        mapOpen: this.mapOverlay.open,
        waypoint: this.nav.waypoint,
        driving: this.activeCar?.spec.displayName ?? null,
        speedKmh: this.activeCar ? Math.round(this.activeCar.currentSpeedKmh) : 0,
      }),
      setTime: (preset: 'sunset' | 'noon' | 'night' | 'dawn') => {
        this.city.autoCycleTime = false;
        this.city.setTimePreset(preset);
      },
      getTowerInfo: (nameOrIndex: string | number) => this.city.interiors.getTowerInfo(nameOrIndex),
      selectElevatorFloor: (floorIndex: number) => this.city.interiors.selectElevatorFloor(floorIndex),
      teleportTo: (x: number, z: number, camYaw?: number, camPitch = 0.2, yOverride?: number) => {
        const gy = yOverride !== undefined ? yOverride : getSurfaceHeight(x, z) + 1.15;
        if (this.activeCar) {
          this.activeCar.chassisBody.setTranslation({ x, y: gy, z }, true);
          this.activeCar.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
          this.activeCar.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
          this.vehicleMgr.snapInterpolation(this.activeCar);
        } else {
          this.charMgr.teleportPlayer(new THREE.Vector3(x, gy, z), (camYaw ?? 0) + Math.PI);
        }
        if (camYaw !== undefined) this.camYaw = camYaw;
        this.camPitch = camPitch;
        this.lastMouseMoveTime = performance.now() / 1000;
        this.camPos.set(
          x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * 4.5,
          gy + 1.4 + Math.sin(this.camPitch) * 3.0,
          z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * 4.5
        );
      },
    };
  }
}

const game = new VicePalmasGame();
game.boot().catch((err) => {
  console.error('Failed to boot Vice Palmas:', err);
  const el = document.getElementById('bootStatus');
  if (el) el.textContent = `加载出错：${String(err)}`;
});
