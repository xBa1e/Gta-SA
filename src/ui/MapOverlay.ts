import { LANDMARKS, ROAD_COORDS, type CityBuilder } from '../world/CityBuilder';
import type { NavigationSystem } from '../systems/NavigationSystem';
import type { VehicleInstance } from '../types';

export interface MapOverlayCallbacks {
  onClose: () => void;
  onWaypointSet: (label: string, distMeters: number) => void;
  onWaypointCleared: () => void;
}

export class MapOverlay {
  private modal = document.getElementById('mapModal')!;
  private canvas = document.getElementById('worldMapCanvas') as HTMLCanvasElement;
  private ctx = this.canvas.getContext('2d')!;
  private listEl = document.getElementById('landmarkList')!;
  private gpsInfoEl = document.getElementById('mapGpsInfo')!;
  private clearBtn = document.getElementById('btnClearGps')!;

  private zoom = 1.0;
  private panX = 12; // world center X
  private panZ = 0; // world center Z
  private hoverWorld: { x: number; z: number } | null = null;
  private isOpen = false;

  // Pointer drag vs click state
  private pointerDown = false;
  private downX = 0;
  private downY = 0;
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

  private buildLandmarkList(): void {
    this.listEl.innerHTML = '';
    for (const lm of LANDMARKS) {
      const btn = document.createElement('button');
      btn.className = 'lm-btn';
      btn.innerHTML = `
        <span class="lm-name">${lm.name}</span>
        <span class="lm-dist">${lm.district}</span>
      `;
      btn.addEventListener('click', () => {
        this.nav.setWaypoint(lm.x, lm.z, lm.name, this.lastPlayerPos);
        this.panX = lm.x * 0.45;
        this.panZ = lm.z * 0.45;
        this.syncGpsPanel();
        this.render();
        this.cb.onWaypointSet(lm.name, this.nav.waypoint.distanceMeters);
      });
      this.listEl.appendChild(btn);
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
      this.downX = this.lastX = e.clientX;
      this.downY = this.lastY = e.clientY;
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
          this.panX = Math.max(-220, Math.min(260, this.panX - dx / pxPerMeter));
          this.panZ = Math.max(-220, Math.min(220, this.panZ - dy / pxPerMeter));
        }
      }
      if (this.isOpen) this.render();
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.pointerDown) return;
      this.pointerDown = false;
      // Clean click (<= 6px movement) drops a GTA GPS Waypoint Pin right under cursor!
      if (this.movedDist <= 6 && e.button === 0) {
        const rect = this.canvas.getBoundingClientRect();
        const w = this.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        const district = this.city.getDistrictAt(w.x, w.z);
        // Snap label to nearby landmark if clicked close to one
        const nearLm = LANDMARKS.find((lm) => Math.hypot(lm.x - w.x, lm.z - w.z) < 22);
        const label = nearLm ? nearLm.name : `自选导航点 · ${district.split('·')[1]?.trim() || district}`;
        this.nav.setWaypoint(nearLm ? nearLm.x : w.x, nearLm ? nearLm.z : w.z, label, this.lastPlayerPos);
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
        this.zoom = Math.max(0.7, Math.min(3.4, this.zoom * factor));
        this.render();
      },
      { passive: false }
    );
  }

  private pixelsPerMeterCss(): number {
    const rect = this.canvas.getBoundingClientRect();
    const minDim = Math.min(rect.width, rect.height);
    return (minDim / 520) * this.zoom;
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
        <div class="gps-pin-empty">左键点击地图任意位置设置 GPS 导航终点<br>右键清除导航 · 滚轮缩放 · 拖动平移</div>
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
    ctx.fillStyle = '#091322';
    ctx.fillRect(0, 0, W, H);

    // Subtle coordinate grid
    ctx.strokeStyle = 'rgba(148,163,184,0.08)';
    ctx.lineWidth = 1;
    for (let g = -240; g <= 300; g += 72) {
      ctx.beginPath();
      ctx.moveTo(toX(g), 0);
      ctx.lineTo(toX(g), H);
      ctx.moveTo(0, toY(g));
      ctx.lineTo(W, toY(g));
      ctx.stroke();
    }

    // Coastal Ocean (East)
    ctx.fillStyle = '#0b3d5c';
    ctx.fillRect(toX(245), toY(-290), 260 * ppm, 580 * ppm);
    // Vice Beach Golden Sand
    ctx.fillStyle = '#6f5f43';
    ctx.fillRect(toX(190), toY(-240), 58 * ppm, 480 * ppm);
    // Beach Harbor Pier
    ctx.fillStyle = '#92704f';
    ctx.fillRect(toX(193), toY(100), 62 * ppm, 16 * ppm);

    // City landmass
    ctx.fillStyle = '#141f30';
    ctx.fillRect(toX(-228), toY(-228), 420 * ppm, 456 * ppm);

    // Park green zone & Stunt Arena
    ctx.fillStyle = '#1f4430';
    ctx.fillRect(toX(-95), toY(49), 46 * ppm, 46 * ppm);
    ctx.fillStyle = '#242b3b';
    ctx.fillRect(toX(-172), toY(-100), 56 * ppm, 56 * ppm);

    // Roads network
    ctx.strokeStyle = '#364860';
    ctx.lineWidth = Math.max(4, 16 * ppm);
    ctx.lineCap = 'square';
    ctx.beginPath();
    for (const r of ROAD_COORDS) {
      ctx.moveTo(toX(r), toY(-225));
      ctx.lineTo(toX(r), toY(225));
      ctx.moveTo(toX(-225), toY(r));
      ctx.lineTo(toX(192), toY(r));
    }
    ctx.stroke();

    // Elevated Freeway highlight
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = Math.max(3, 12 * ppm);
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

    // Glowing GTA Magenta GPS Route Polyline!
    if (this.nav.waypoint.active && this.nav.waypoint.route.length >= 2) {
      ctx.save();
      ctx.strokeStyle = '#e84cff';
      ctx.shadowColor = '#e84cff';
      ctx.shadowBlur = 12 * dpr;
      ctx.lineWidth = Math.max(4, 5.5 * dpr);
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
      ctx.moveTo(rx, ry - 6 * dpr);
      ctx.lineTo(rx + 6 * dpr, ry + 5 * dpr);
      ctx.lineTo(rx - 6 * dpr, ry + 5 * dpr);
      ctx.closePath();
      ctx.fill();
    }

    // Pay 'n' Spray Garage (cyan icon)
    for (const g of this.city.garages) {
      const gx = toX(g.x);
      const gy = toY(g.z);
      ctx.fillStyle = '#38f7d9';
      ctx.fillRect(gx - 6 * dpr, gy - 6 * dpr, 12 * dpr, 12 * dpr);
      ctx.fillStyle = '#091322';
      ctx.font = `900 ${Math.round(9 * dpr)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('P', gx, gy + 3.5 * dpr);
    }

    // District labels
    ctx.fillStyle = 'rgba(226,232,240,0.68)';
    ctx.font = `800 ${Math.round(11 * dpr)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const labels: Array<[string, number, number]> = [
      ['DOWNTOWN VICE', 0, -52],
      ['OCEAN DRIVE', 142, 4],
      ['VICE BEACH', 222, 20],
      ['GROVE PARK', -72, 74],
      ['STUNT ARENA', -144, -72],
      ['NORTH FREEWAY', -36, -124],
    ];
    for (const [text, lx, lz] of labels) {
      ctx.fillText(text, toX(lx), toY(lz));
    }

    // Vehicles dots
    for (const v of vehicles) {
      const tr = v.chassisBody.translation();
      ctx.fillStyle = v.isPoliceChaser ? '#ef4444' : v.spec.kind === 'ferrari' ? '#facc15' : '#94a3b8';
      ctx.beginPath();
      ctx.arc(toX(tr.x), toY(tr.z), 3.6 * dpr, 0, Math.PI * 2);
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

    // Hover crosshair + live district coordinates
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

      const dName = this.city.getDistrictAt(this.hoverWorld.x, this.hoverWorld.z);
      ctx.fillStyle = 'rgba(9,15,26,0.88)';
      ctx.fillRect(14 * dpr, H - 38 * dpr, 300 * dpr, 26 * dpr);
      ctx.fillStyle = '#f8fafc';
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
