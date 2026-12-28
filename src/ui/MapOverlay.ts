import { LANDMARKS, ROAD_COORDS, type CityBuilder } from '../world/CityBuilder';
import {
  BOARDWALK_END_X,
  BOARDWALK_START_X,
  BOARDWALK_Z,
  CAUSEWAY_END_X,
  CAUSEWAY_START_X,
  CAUSEWAY_Z,
  MOUNTAIN_ROAD_SAMPLES,
} from '../world/TerrainHeight';
import type { NavigationSystem } from '../systems/NavigationSystem';
import type { VehicleInstance } from '../types';

export interface MapOverlayCallbacks {
  onClose: () => void;
  onWaypointSet: (label: string, distMeters: number) => void;
  onWaypointCleared: () => void;
  onFastTravel: (x: number, z: number, label: string) => void;
}

export class MapOverlay {
  private modal = document.getElementById('mapModal')!;
  private canvas = document.getElementById('worldMapCanvas') as HTMLCanvasElement;
  private ctx = this.canvas.getContext('2d')!;
  private shopListEl = document.getElementById('shopList')!;
  private listEl = document.getElementById('landmarkList')!;
  private gpsInfoEl = document.getElementById('mapGpsInfo')!;
  private clearBtn = document.getElementById('btnClearGps')!;

  private zoom = 1.0;
  private panX = 36; // Centered so Grassrivers (left) through Leonida Keys (right) all fit cleanly!
  private panZ = -6;
  private hoverWorld: { x: number; z: number } | null = null;
  private isOpen = false;

  private pointerDown = false;
  private lastX = 0;
  private lastY = 0;
  private movedDist = 0;

  private lastPlayerPos = { x: 36, z: 22 };
  private lastPlayerHeading = Math.PI;
  private lastVehicles: VehicleInstance[] = [];

  constructor(
    private city: CityBuilder,
    private nav: NavigationSystem,
    private cb: MapOverlayCallbacks
  ) {
    this.buildShopList();
    this.buildLandmarkList();
    this.bindEvents();
  }

  public get open(): boolean {
    return this.isOpen;
  }

  public setOpen(
    open: boolean,
    playerPos?: { x: number; z: number },
    playerHeading?: number,
    vehicles?: VehicleInstance[]
  ): void {
    this.isOpen = open;
    this.modal.classList.toggle('hidden', !open);
    if (open) {
      if (playerPos) this.lastPlayerPos = { ...playerPos };
      if (playerHeading !== undefined) this.lastPlayerHeading = playerHeading;
      if (vehicles) this.lastVehicles = vehicles;
      this.resizeCanvas();
      this.syncGpsPanel();
      this.render();
    }
  }

  private resizeCanvas(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(320, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(260, Math.round(rect.height * dpr));
  }

  private buildShopList(): void {
    if (!this.shopListEl) return;
    this.shopListEl.innerHTML = '';
    for (const shop of this.city.shops) {
      const row = document.createElement('div');
      row.className = 'lm-row';
      const btn = document.createElement('button');
      btn.className = 'lm-btn shop-btn';
      btn.innerHTML = `
        <span class="shop-row-head">
          <i class="shop-badge" style="background:${shop.color}">${shop.iconChar}</i>
          <span class="lm-name">${shop.name}</span>
        </span>
        <span class="lm-dist">${shop.description}</span>
      `;
      btn.addEventListener('click', () => {
        this.nav.setWaypoint(shop.x, shop.z, shop.name, this.lastPlayerPos);
        this.panX = shop.x * 0.45 + 32;
        this.panZ = shop.z * 0.45;
        this.syncGpsPanel();
        this.render();
        this.cb.onWaypointSet(shop.name, this.nav.waypoint.distanceMeters);
      });

      const tpBtn = document.createElement('button');
      tpBtn.className = 'lm-tp-btn';
      tpBtn.title = `传送到 ${shop.name}`;
      tpBtn.textContent = '传送';
      tpBtn.addEventListener('click', () => {
        this.cb.onFastTravel(shop.x, shop.z, shop.name);
      });

      row.append(btn, tpBtn);
      this.shopListEl.appendChild(row);
    }
  }

  private buildLandmarkList(): void {
    this.listEl.innerHTML = '';
    for (const lm of LANDMARKS) {
      const row = document.createElement('div');
      row.className = 'lm-row';
      const btn = document.createElement('button');
      btn.className = 'lm-btn';
      btn.innerHTML = `
        <span class="lm-name">${lm.name}</span>
        <span class="lm-dist">${lm.district}</span>
      `;
      btn.addEventListener('click', () => {
        this.nav.setWaypoint(lm.x, lm.z, lm.name, this.lastPlayerPos);
        this.panX = lm.x * 0.45 + 32;
        this.panZ = lm.z * 0.45;
        this.syncGpsPanel();
        this.render();
        this.cb.onWaypointSet(lm.name, this.nav.waypoint.distanceMeters);
      });

      const tpBtn = document.createElement('button');
      tpBtn.className = 'lm-tp-btn';
      tpBtn.title = `一键快速传送到 ${lm.name}`;
      tpBtn.textContent = '传送';
      tpBtn.addEventListener('click', () => {
        this.cb.onFastTravel(lm.x, lm.z, lm.name);
      });

      row.append(btn, tpBtn);
      this.listEl.appendChild(row);
    }
  }

  private bindEvents(): void {
    document.getElementById('closeMap')!.addEventListener('click', () => this.cb.onClose());
    this.clearBtn.addEventListener('click', () => {
      this.nav.clearWaypoint();
      this.syncGpsPanel();
      this.render();
      this.cb.onWaypointCleared();
    });

    window.addEventListener('resize', () => {
      if (this.isOpen) {
        this.resizeCanvas();
        this.render();
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.nav.waypoint.active) {
        this.nav.clearWaypoint();
        this.syncGpsPanel();
        this.render();
        this.cb.onWaypointCleared();
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return;
      this.pointerDown = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.movedDist = 0;
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.hoverWorld = this.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);

      if (this.pointerDown) {
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.movedDist += Math.hypot(dx, dy);
        if (this.movedDist > 6) {
          const pxPerMeter = this.pixelsPerMeterCss();
          this.panX = Math.max(-320, Math.min(430, this.panX - dx / pxPerMeter));
          this.panZ = Math.max(-320, Math.min(310, this.panZ - dy / pxPerMeter));
        }
      }
      if (this.isOpen) this.render();
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.pointerDown) return;
      this.pointerDown = false;
      if (this.movedDist <= 6 && e.button === 0) {
        const rect = this.canvas.getBoundingClientRect();
        const w = this.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        const district = this.city.getDistrictAt(w.x, w.z);
        const nearShop = this.city.shops.find((s) => Math.hypot(s.x - w.x, s.z - w.z) < 22);
        const nearLm = !nearShop ? LANDMARKS.find((lm) => Math.hypot(lm.x - w.x, lm.z - w.z) < 24) : null;
        const targetX = nearShop ? nearShop.x : nearLm ? nearLm.x : w.x;
        const targetZ = nearShop ? nearShop.z : nearLm ? nearLm.z : w.z;
        const label = nearShop
          ? nearShop.name
          : nearLm
            ? nearLm.name
            : `自选导航点 · ${district.split('·')[1]?.trim() || district}`;
        this.nav.setWaypoint(targetX, targetZ, label, this.lastPlayerPos);
        this.syncGpsPanel();
        this.render();
        this.cb.onWaypointSet(label, this.nav.waypoint.distanceMeters);
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.16 : 0.86;
        this.zoom = Math.max(0.65, Math.min(3.8, this.zoom * factor));
        this.render();
      },
      { passive: false }
    );
  }

  private pixelsPerMeterCss(): number {
    const rect = this.canvas.getBoundingClientRect();
    const minDim = Math.min(rect.width, rect.height);
    return (minDim / 920) * this.zoom;
  }

  private screenToWorld(sx: number, sy: number): { x: number; z: number } {
    const rect = this.canvas.getBoundingClientRect();
    const ppm = this.pixelsPerMeterCss();
    return {
      x: this.panX + (sx - rect.width / 2) / ppm,
      z: this.panZ + (sy - rect.height / 2) / ppm,
    };
  }

  private syncGpsPanel(): void {
    if (this.nav.waypoint.active) {
      this.gpsInfoEl.innerHTML = `
        <div class="gps-pin-title">${this.nav.waypoint.label}</div>
        <div class="gps-pin-meta">GPS 路径距离：<b>${this.nav.waypoint.distanceMeters} m</b></div>
      `;
      this.clearBtn.removeAttribute('disabled');
    } else {
      this.gpsInfoEl.innerHTML = `
        <div class="gps-pin-empty">左键点击任意地貌（山地/礁岛/湿地/港口/城区）设定 GPS<br>右键清除 · 滚轮缩放 · 拖动平移</div>
      `;
      this.clearBtn.setAttribute('disabled', 'true');
    }
  }

  public render(
    playerPos = this.lastPlayerPos,
    playerHeading = this.lastPlayerHeading,
    vehicles = this.lastVehicles
  ): void {
    if (!this.isOpen) return;
    this.lastPlayerPos = playerPos;
    this.lastPlayerHeading = playerHeading;
    this.lastVehicles = vehicles;

    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const dpr = W / Math.max(1, this.canvas.getBoundingClientRect().width);
    const ppm = this.pixelsPerMeterCss() * dpr;

    const toX = (wx: number) => W / 2 + (wx - this.panX) * ppm;
    const toY = (wz: number) => H / 2 + (wz - this.panZ) * ppm;

    ctx.clearRect(0, 0, W, H);
    // Deep cobalt Leonida Bay background
    ctx.fillStyle = '#082a45';
    ctx.fillRect(0, 0, W, H);

    // Translucent turquoise coastal shelf along Vice Beach & Leonida Keys
    const shelfGrad = ctx.createLinearGradient(toX(200), 0, toX(380), 0);
    shelfGrad.addColorStop(0, 'rgba(34,211,222,0.34)');
    shelfGrad.addColorStop(0.55, 'rgba(20,148,184,0.22)');
    shelfGrad.addColorStop(1, 'rgba(34,211,222,0.28)');
    ctx.fillStyle = shelfGrad;
    ctx.fillRect(toX(195), toY(-360), 310 * ppm, 710 * ppm);

    // Subtle coordinate grid
    ctx.strokeStyle = 'rgba(148,163,184,0.08)';
    ctx.lineWidth = 1;
    for (let g = -360; g <= 460; g += 72) {
      ctx.beginPath();
      ctx.moveTo(toX(g), 0);
      ctx.lineTo(toX(g), H);
      ctx.moveTo(0, toY(g));
      ctx.lineTo(W, toY(g));
      ctx.stroke();
    }

    // BIOME 1: Mount Kalaga National Park (North & NW layered topographic contours!)
    ctx.fillStyle = '#1b3b24';
    ctx.beginPath();
    ctx.ellipse(toX(-40), toY(-265), 275 * ppm, 108 * ppm, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#244d2e';
    ctx.beginPath();
    ctx.ellipse(toX(-145), toY(-298), 110 * ppm, 64 * ppm, 0, 0, Math.PI * 2);
    ctx.ellipse(toX(64), toY(-272), 92 * ppm, 52 * ppm, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#336139';
    ctx.beginPath();
    ctx.ellipse(toX(-152), toY(-304), 56 * ppm, 34 * ppm, 0, 0, Math.PI * 2);
    ctx.ellipse(toX(62), toY(-270), 44 * ppm, 24 * ppm, 0, 0, Math.PI * 2);
    ctx.fill();

    // BIOME 2: Grassrivers Wetlands & Swamp Marsh (West/SW)
    ctx.fillStyle = '#143026';
    ctx.fillRect(toX(-345), toY(-60), 152 * ppm, 285 * ppm);
    ctx.fillStyle = '#254a32';
    for (const [hx, hz, rx, rz] of [
      [-255, 22, 30, 22],
      [-305, 108, 28, 24],
      [-245, 165, 36, 26],
      [-310, 185, 25, 20],
    ]) {
      ctx.beginPath();
      ctx.ellipse(toX(hx), toY(hz), rx * ppm, rz * ppm, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // BIOME 3: Port Gellhorn Industrial Concrete Harbor Quay (South)
    ctx.fillStyle = '#2a3340';
    ctx.fillRect(toX(-200), toY(196), 398 * ppm, 82 * ppm);
    // Moored Coastal Cargo Ship in harbor
    ctx.fillStyle = '#475569';
    ctx.fillRect(toX(21), toY(287), 82 * ppm, 18 * ppm);

    // BIOME 4: Vice Beach Golden Ivory Sand Strip (East)
    ctx.fillStyle = '#8b7959';
    ctx.fillRect(toX(192), toY(-205), 48 * ppm, 412 * ppm);
    // Vice Beach Pier
    ctx.fillStyle = '#92704f';
    ctx.fillRect(toX(193), toY(100), 62 * ppm, 16 * ppm);

    // BIOME 5: Leonida Key Offshore Tropical Island & Islets!
    const drawIsland = (cx: number, cz: number, rx: number, rz: number) => {
      ctx.fillStyle = '#9c8b68'; // Beach rim
      ctx.beginPath();
      ctx.ellipse(toX(cx), toY(cz), rx * ppm, rz * ppm, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22543d'; // Lush palm interior
      ctx.beginPath();
      ctx.ellipse(toX(cx), toY(cz), rx * 0.74 * ppm, rz * 0.76 * ppm, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    drawIsland(392, 36, 68, 94);
    drawIsland(322, -125, 32, 39);
    drawIsland(338, 178, 26, 32);

    // Leonida Key Boat Dock
    ctx.fillStyle = '#8f7254';
    ctx.fillRect(toX(344), toY(95), 32 * ppm, 6 * ppm);

    // BIOME 6: Urban Vice City Core Landmass
    ctx.fillStyle = '#152032';
    ctx.fillRect(toX(-196), toY(-196), 392 * ppm, 392 * ppm);
    // Grove Park & Stunt Arena
    ctx.fillStyle = '#1f4430';
    ctx.fillRect(toX(-95), toY(49), 46 * ppm, 46 * ppm);
    ctx.fillStyle = '#242b3b';
    ctx.fillRect(toX(-172), toY(-100), 56 * ppm, 56 * ppm);

    // Main Vice City Roads + Port Gellhorn extensions
    ctx.strokeStyle = '#384b64';
    ctx.lineWidth = Math.max(3.5, 15 * ppm);
    ctx.lineCap = 'square';
    ctx.beginPath();
    for (const r of ROAD_COORDS) {
      ctx.moveTo(toX(r), toY(-194));
      ctx.lineTo(toX(r), toY(194));
      ctx.moveTo(toX(-194), toY(r));
      ctx.lineTo(toX(194), toY(r));
    }
    for (const r of [-108, -36, 36, 108]) {
      ctx.moveTo(toX(r), toY(194));
      ctx.lineTo(toX(r), toY(248));
    }
    ctx.moveTo(toX(-178), toY(248));
    ctx.lineTo(toX(178), toY(248));
    ctx.stroke();

    // Winding Mount Kalaga Mountain Overlook Highway
    ctx.strokeStyle = '#5a697c';
    ctx.lineWidth = Math.max(3, 12 * ppm);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    MOUNTAIN_ROAD_SAMPLES.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
      else ctx.lineTo(toX(pt.x), toY(pt.z));
    });
    ctx.stroke();

    // Grassrivers Timber Boardwalk Causeway
    ctx.strokeStyle = '#a37e58';
    ctx.lineWidth = Math.max(3, 10 * ppm);
    ctx.beginPath();
    ctx.moveTo(toX(BOARDWALK_START_X), toY(BOARDWALK_Z));
    ctx.lineTo(toX(BOARDWALK_END_X), toY(BOARDWALK_Z));
    ctx.stroke();

    // Glowing Hot-Magenta Neon-Underlit Leonida Keys Causeway Bridge!
    ctx.save();
    ctx.strokeStyle = '#ff38d6';
    ctx.shadowColor = '#ff38d6';
    ctx.shadowBlur = 10 * dpr;
    ctx.lineWidth = Math.max(4, 15 * ppm);
    ctx.beginPath();
    ctx.moveTo(toX(CAUSEWAY_START_X), toY(CAUSEWAY_Z));
    ctx.lineTo(toX(CAUSEWAY_END_X), toY(CAUSEWAY_Z));
    ctx.stroke();
    ctx.strokeStyle = '#475569';
    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(2.5, 11 * ppm);
    ctx.stroke();
    ctx.restore();

    // Elevated North Freeway highlight
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = Math.max(2.5, 12 * ppm);
    ctx.beginPath();
    ctx.moveTo(toX(-120), toY(-108));
    ctx.lineTo(toX(50), toY(-108));
    ctx.stroke();

    // Building footprints
    for (const b of this.city.footprints) {
      ctx.fillStyle = b.color;
      ctx.fillRect(toX(b.x - b.w / 2), toY(b.z - b.d / 2), b.w * ppm, b.d * ppm);
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 1;
      ctx.strokeRect(toX(b.x - b.w / 2), toY(b.z - b.d / 2), b.w * ppm, b.d * ppm);
    }

    // Glowing GTA Magenta GPS Route Polyline
    if (this.nav.waypoint.active && this.nav.waypoint.route.length >= 2) {
      ctx.save();
      ctx.strokeStyle = '#e84cff';
      ctx.shadowColor = '#e84cff';
      ctx.shadowBlur = 12 * dpr;
      ctx.lineWidth = Math.max(3.5, 5.2 * dpr);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      this.nav.waypoint.route.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
        else ctx.lineTo(toX(pt.x), toY(pt.z));
      });
      ctx.stroke();
      ctx.restore();
    }

    // Stunt Jumps (orange triangles)
    for (const r of this.city.stuntRamps) {
      const rx = toX(r.x);
      const ry = toY(r.z);
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.moveTo(rx, ry - 5.5 * dpr);
      ctx.lineTo(rx + 5.5 * dpr, ry + 4.5 * dpr);
      ctx.lineTo(rx - 5.5 * dpr, ry + 4.5 * dpr);
      ctx.closePath();
      ctx.fill();
    }

    // Interactive Shop Markers (Color-coded rounded icon badges + readable store pills!)
    for (const shop of this.city.shops) {
      const sx = toX(shop.x);
      const sy = toY(shop.z);
      const r = 9.5 * dpr;

      ctx.save();
      ctx.shadowColor = shop.color;
      ctx.shadowBlur = 9 * dpr;
      ctx.fillStyle = shop.color;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2 * dpr;
      ctx.stroke();

      ctx.fillStyle = '#08101c';
      ctx.font = `900 ${Math.round(10.5 * dpr)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(shop.iconChar, sx, sy + 0.5 * dpr);

      // Clean floating label pill right below each shop pin!
      const tag = shop.shortLabel;
      ctx.font = `800 ${Math.round(9.5 * dpr)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      const tw = ctx.measureText(tag).width + 10 * dpr;
      const th = 15 * dpr;
      const ty = sy + r + 3 * dpr;
      ctx.fillStyle = 'rgba(8, 14, 26, 0.88)';
      ctx.fillRect(sx - tw / 2, ty, tw, th);
      ctx.strokeStyle = shop.color;
      ctx.lineWidth = 1.2 * dpr;
      ctx.strokeRect(sx - tw / 2, ty, tw, th);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(tag, sx, ty + th / 2 + 0.5 * dpr);
      ctx.restore();
    }

    // VICE CITY Hillside Sign Star Marker
    const sx = toX(58);
    const sy = toY(-258);
    ctx.fillStyle = '#ffbe3b';
    ctx.font = `900 ${Math.round(10 * dpr)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('★ VICE CITY SIGN', sx, sy - 6 * dpr);

    // Rich Leonida Biome Labels
    ctx.fillStyle = 'rgba(241,245,249,0.78)';
    ctx.font = `800 ${Math.round(10.5 * dpr)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const labels: Array<[string, number, number]> = [
      ['MOUNT KALAGA NATIONAL PARK', -85, -318],
      ['DOWNTOWN VICE', -2, -62],
      ['OCEAN DRIVE', 150, 96],
      ['VICE BEACH', 220, -48],
      ['LEONIDA KEYS', 394, 92],
      ['GRASSRIVERS', -272, 64],
      ['PORT GELLHORN HARBOR', 10, 268],
      ['STARLET MOTEL', -142, 212],
      ['GROVE PARK', -54, 72],
      ['STUNT ARENA', -144, -72],
    ];
    for (const [text, lx, lz] of labels) {
      ctx.fillText(text, toX(lx), toY(lz));
    }

    // Vehicles dots
    for (const v of vehicles) {
      const tr = v.chassisBody.translation();
      ctx.fillStyle = v.isPoliceChaser ? '#ef4444' : v.spec.kind === 'ferrari' ? '#facc15' : '#94a3b8';
      ctx.beginPath();
      ctx.arc(toX(tr.x), toY(tr.z), 3.3 * dpr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active Waypoint Pin
    if (this.nav.waypoint.active) {
      const wx = toX(this.nav.waypoint.x);
      const wy = toY(this.nav.waypoint.z);
      ctx.strokeStyle = '#f466ff';
      ctx.lineWidth = 3 * dpr;
      ctx.beginPath();
      ctx.arc(wx, wy, 10 * dpr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#e84cff';
      ctx.beginPath();
      ctx.arc(wx, wy, 4.5 * dpr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player directional arrow
    ctx.save();
    ctx.translate(toX(playerPos.x), toY(playerPos.z));
    ctx.rotate(Math.PI - playerHeading);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#091322';
    ctx.lineWidth = 2.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, -10 * dpr);
    ctx.lineTo(7 * dpr, 8 * dpr);
    ctx.lineTo(0, 4 * dpr);
    ctx.lineTo(-7 * dpr, 8 * dpr);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Hover crosshair + live biome & coordinates
    if (this.hoverWorld) {
      const hx = toX(this.hoverWorld.x);
      const hy = toY(this.hoverWorld.z);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(hx - 10 * dpr, hy);
      ctx.lineTo(hx + 10 * dpr, hy);
      ctx.moveTo(hx, hy - 10 * dpr);
      ctx.lineTo(hx, hy + 10 * dpr);
      ctx.stroke();

      const nearHoverShop = this.city.shops.find(
        (s) => Math.hypot(s.x - this.hoverWorld!.x, s.z - this.hoverWorld!.z) < 22
      );
      const dName = nearHoverShop
        ? `商店 · ${nearHoverShop.name} (${nearHoverShop.cost > 0 ? '$' + nearHoverShop.cost : '免费'})`
        : this.city.getDistrictAt(this.hoverWorld.x, this.hoverWorld.z);
      ctx.fillStyle = 'rgba(9,15,26,0.92)';
      ctx.fillRect(14 * dpr, H - 38 * dpr, 410 * dpr, 26 * dpr);
      ctx.fillStyle = nearHoverShop ? nearHoverShop.color : '#f8fafc';
      ctx.font = `700 ${Math.round(11.5 * dpr)}px system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(
        `${dName}  (${Math.round(this.hoverWorld.x)}, ${Math.round(this.hoverWorld.z)})`,
        22 * dpr,
        H - 21 * dpr
      );
    }
  }
}
