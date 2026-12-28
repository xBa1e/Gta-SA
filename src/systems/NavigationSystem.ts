import * as THREE from 'three';
import { ROAD_COORDS } from '../world/CityBuilder';
import {
  BOARDWALK_END_X,
  BOARDWALK_START_X,
  BOARDWALK_Z,
  CAUSEWAY_END_X,
  CAUSEWAY_START_X,
  CAUSEWAY_Z,
  MOUNTAIN_ROAD_SAMPLES,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  getSurfaceHeight,
  queryMountainRoad,
} from '../world/TerrainHeight';
import type { WaypointState } from '../types';

export class NavigationSystem {
  public waypoint: WaypointState = {
    active: false,
    x: 0,
    z: 0,
    label: '',
    route: [],
    distanceMeters: 0,
  };

  private beaconGroup: THREE.Group;
  private beamMesh: THREE.Mesh;
  private ringMesh: THREE.Mesh;
  private chevrons: THREE.Mesh[] = [];
  private lastRouteCalcPos = { x: 1e9, z: 1e9 };
  private lastRouteCalcTime = 0;

  constructor(private scene: THREE.Scene) {
    this.beaconGroup = new THREE.Group();

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xe84cff,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beamMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.2, 180, 20, 1, true), beamMat);
    this.beamMesh.position.y = 90;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf466ff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    this.ringMesh = new THREE.Mesh(new THREE.RingGeometry(3.8, 5.2, 48), ringMat);
    this.ringMesh.rotation.x = -Math.PI / 2;
    this.ringMesh.position.y = 0.28;

    this.beaconGroup.add(this.beamMesh, this.ringMesh);
    this.beaconGroup.visible = false;
    this.scene.add(this.beaconGroup);

    const shape = new THREE.Shape();
    shape.moveTo(-1.15, -0.65);
    shape.lineTo(0, 0.58);
    shape.lineTo(1.15, -0.65);
    shape.lineTo(1.15, -0.05);
    shape.lineTo(0, 1.18);
    shape.lineTo(-1.15, -0.05);
    shape.closePath();

    const chevGeo = new THREE.ShapeGeometry(shape);
    chevGeo.rotateX(Math.PI / 2);
    const chevMat = new THREE.MeshBasicMaterial({
      color: 0xe84cff,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(chevGeo, chevMat);
      m.visible = false;
      m.renderOrder = 6;
      this.scene.add(m);
      this.chevrons.push(m);
    }
  }

  public setWaypoint(x: number, z: number, label: string, fromPos: { x: number; z: number }): void {
    this.waypoint.active = true;
    this.waypoint.x = THREE.MathUtils.clamp(x, WORLD_MIN_X + 16, WORLD_MAX_X - 16);
    this.waypoint.z = THREE.MathUtils.clamp(z, WORLD_MIN_Z + 16, WORLD_MAX_Z - 16);
    this.waypoint.label = label;
    this.recomputeRoute(fromPos);

    const gy = getSurfaceHeight(this.waypoint.x, this.waypoint.z);
    this.beaconGroup.position.set(this.waypoint.x, gy, this.waypoint.z);
    this.beaconGroup.visible = true;
  }

  public clearWaypoint(): void {
    this.waypoint.active = false;
    this.waypoint.route = [];
    this.waypoint.distanceMeters = 0;
    this.beaconGroup.visible = false;
    for (const c of this.chevrons) c.visible = false;
  }

  private nearestRoad(v: number): number {
    return ROAD_COORDS.reduce((best, r) => (Math.abs(r - v) < Math.abs(best - v) ? r : best), ROAD_COORDS[0]);
  }

  private cityCorridor(from: { x: number; z: number }, to: { x: number; z: number }): Array<{ x: number; z: number }> {
    const sx = this.nearestRoad(from.x);
    const sz = this.nearestRoad(from.z);
    const ex = this.nearestRoad(to.x);
    const ez = this.nearestRoad(to.z);

    const candA = [
      { x: from.x, z: from.z },
      { x: sx, z: from.z },
      { x: sx, z: ez },
      { x: ex, z: ez },
      { x: to.x, z: to.z },
    ];
    const candB = [
      { x: from.x, z: from.z },
      { x: from.x, z: sz },
      { x: ex, z: sz },
      { x: ex, z: ez },
      { x: to.x, z: to.z },
    ];
    const lenOf = (pts: Array<{ x: number; z: number }>) => {
      let s = 0;
      for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      return s;
    };
    return lenOf(candA) <= lenOf(candB) ? candA : candB;
  }

  /**
   * Multi-biome Leonida GPS Pathfinding:
   * - Routes onto the Neon Causeway Bridge (z=36) whenever crossing to/from Leonida Keys!
   * - Routes along the winding Mount Kalaga Mountain Highway whenever visiting the northern mountains!
   * - Routes along the Grassrivers Timber Boardwalk (z=108) for wetlands waypoints!
   * - Routes onto Port Gellhorn Harbor Boulevard (z=248) for southern harbor waypoints!
   */
  public recomputeRoute(from: { x: number; z: number }): void {
    if (!this.waypoint.active) return;
    const to = { x: this.waypoint.x, z: this.waypoint.z };
    const straightDist = Math.hypot(to.x - from.x, to.z - from.z);

    if (straightDist < 36) {
      this.waypoint.route = [from, to];
      this.waypoint.distanceMeters = Math.round(straightDist);
      return;
    }

    const fromKey = from.x > 255;
    const toKey = to.x > 255;
    const fromMtn = from.z < -198;
    const toMtn = to.z < -198;
    const toSwamp = to.x < -198 && to.z > 10 && to.z < 220;
    const toPort = to.z > 198 && to.x > -205 && to.x < 205;

    let raw: Array<{ x: number; z: number }> = [];

    if (fromKey !== toKey) {
      // Cross the Neon Causeway Bridge cleanly!
      if (!fromKey && toKey) {
        raw = [
          ...this.cityCorridor(from, { x: CAUSEWAY_START_X, z: CAUSEWAY_Z }),
          { x: 265, z: CAUSEWAY_Z },
          { x: CAUSEWAY_END_X, z: CAUSEWAY_Z },
          to,
        ];
      } else {
        raw = [
          from,
          { x: CAUSEWAY_END_X, z: CAUSEWAY_Z },
          { x: 265, z: CAUSEWAY_Z },
          ...this.cityCorridor({ x: CAUSEWAY_START_X, z: CAUSEWAY_Z }, to),
        ];
      }
    } else if (toMtn && !fromMtn) {
      // Route to Mount Kalaga highway ramp (pick west -36 or east +36 based on target X)
      const q = queryMountainRoad(to.x, to.z);
      const targetIdx = Math.max(2, Math.min(MOUNTAIN_ROAD_SAMPLES.length - 3, q.index));
      const useWestEntry = targetIdx <= MOUNTAIN_ROAD_SAMPLES.length / 2;
      const entry = useWestEntry ? { x: -36, z: -186 } : { x: 36, z: -186 };
      raw = [...this.cityCorridor(from, entry)];
      if (useWestEntry) {
        for (let i = 0; i <= targetIdx; i += 4) {
          raw.push({ x: MOUNTAIN_ROAD_SAMPLES[i].x, z: MOUNTAIN_ROAD_SAMPLES[i].z });
        }
      } else {
        for (let i = MOUNTAIN_ROAD_SAMPLES.length - 1; i >= targetIdx; i -= 4) {
          raw.push({ x: MOUNTAIN_ROAD_SAMPLES[i].x, z: MOUNTAIN_ROAD_SAMPLES[i].z });
        }
      }
      raw.push(to);
    } else if (toSwamp && from.x >= -198) {
      raw = [
        ...this.cityCorridor(from, { x: BOARDWALK_START_X, z: BOARDWALK_Z }),
        { x: BOARDWALK_END_X, z: BOARDWALK_Z },
        to,
      ];
    } else if (toPort && from.z <= 198) {
      const portAv = [-108, -36, 36, 108].reduce((best, r) =>
        Math.abs(r - to.x) < Math.abs(best - to.x) ? r : best
      );
      raw = [
        ...this.cityCorridor(from, { x: portAv, z: 180 }),
        { x: portAv, z: 248 },
        { x: to.x, z: 248 },
        to,
      ];
    } else {
      raw = this.cityCorridor(from, to);
    }

    const clean: Array<{ x: number; z: number }> = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
      const prev = clean[clean.length - 1];
      if (Math.hypot(raw[i].x - prev.x, raw[i].z - prev.z) > 2.5) {
        clean.push(raw[i]);
      }
    }
    if (clean.length < 2) clean.push(to);

    let totalLen = 0;
    for (let i = 1; i < clean.length; i++) {
      totalLen += Math.hypot(clean[i].x - clean[i - 1].x, clean[i].z - clean[i - 1].z);
    }
    this.waypoint.route = clean;
    this.waypoint.distanceMeters = Math.round(totalLen);
  }

  public update(playerPos: { x: number; z: number }, onArrived: (label: string) => void): void {
    if (!this.waypoint.active) return;

    const directDist = Math.hypot(this.waypoint.x - playerPos.x, this.waypoint.z - playerPos.z);
    if (directDist < 12) {
      const arrivedLabel = this.waypoint.label;
      this.clearWaypoint();
      onArrived(arrivedLabel);
      return;
    }

    const nowMs = performance.now();
    const movedSinceCalc = Math.hypot(
      playerPos.x - this.lastRouteCalcPos.x,
      playerPos.z - this.lastRouteCalcPos.z
    );
    if (movedSinceCalc > 3.5 || nowMs - this.lastRouteCalcTime > 320) {
      this.lastRouteCalcPos.x = playerPos.x;
      this.lastRouteCalcPos.z = playerPos.z;
      this.lastRouteCalcTime = nowMs;
      this.recomputeRoute(playerPos);
    }

    const t = nowMs * 0.004;
    const sc = 1 + Math.sin(t) * 0.12;
    this.ringMesh.scale.set(sc, sc, 1);

    // Place 3D purple GPS chevrons hugging 3D mountains, Causeway Bridge & city streets!
    const route = this.waypoint.route;
    let used = 0;
    let offset = 7 + ((performance.now() * 0.012) % 10);

    for (let i = 1; i < route.length && used < this.chevrons.length; i++) {
      const a = route[i - 1];
      const b = route[i];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (segLen < 0.5) continue;
      const heading = Math.atan2(b.x - a.x, b.z - a.z);
      const dirX = (b.x - a.x) / segLen;
      const dirZ = (b.z - a.z) / segLen;

      while (offset < segLen && used < this.chevrons.length) {
        const cx = a.x + dirX * offset;
        const cz = a.z + dirZ * offset;
        if (Math.hypot(cx - this.waypoint.x, cz - this.waypoint.z) > 7.0) {
          const m = this.chevrons[used++];
          const cy = getSurfaceHeight(cx, cz) + 0.3;
          m.position.set(cx, cy, cz);
          m.rotation.y = heading;
          m.visible = true;
        }
        offset += 12;
      }
      offset -= segLen;
    }

    for (; used < this.chevrons.length; used++) {
      this.chevrons[used].visible = false;
    }
  }
}
