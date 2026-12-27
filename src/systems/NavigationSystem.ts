import * as THREE from 'three';
import { ROAD_COORDS } from '../world/CityBuilder';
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

  constructor(private scene: THREE.Scene) {
    // Tall pulsing GTA Magenta GPS Sky-Beam + Ground Target Ring
    this.beaconGroup = new THREE.Group();

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xe84cff,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beamMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.2, 160, 20, 1, true), beamMat);
    this.beamMesh.position.y = 80;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf466ff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    this.ringMesh = new THREE.Mesh(new THREE.RingGeometry(3.8, 5.2, 48), ringMat);
    this.ringMesh.rotation.x = -Math.PI / 2;
    this.ringMesh.position.y = 0.24;

    this.beaconGroup.add(this.beamMesh, this.ringMesh);
    this.beaconGroup.visible = false;
    this.scene.add(this.beaconGroup);

    // 14 animated 3D road-surface GPS chevron guide arrows
    const shape = new THREE.Shape();
    shape.moveTo(-1.1, -0.65);
    shape.lineTo(0, 0.55);
    shape.lineTo(1.1, -0.65);
    shape.lineTo(1.1, -0.05);
    shape.lineTo(0, 1.15);
    shape.lineTo(-1.1, -0.05);
    shape.closePath();

    const chevGeo = new THREE.ShapeGeometry(shape);
    chevGeo.rotateX(Math.PI / 2);
    const chevMat = new THREE.MeshBasicMaterial({
      color: 0xe84cff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(chevGeo, chevMat);
      m.visible = false;
      m.renderOrder = 5;
      this.scene.add(m);
      this.chevrons.push(m);
    }
  }

  public setWaypoint(x: number, z: number, label: string, fromPos: { x: number; z: number }): void {
    this.waypoint.active = true;
    this.waypoint.x = THREE.MathUtils.clamp(x, -215, 240);
    this.waypoint.z = THREE.MathUtils.clamp(z, -215, 215);
    this.waypoint.label = label;
    this.recomputeRoute(fromPos);

    this.beaconGroup.position.set(this.waypoint.x, 0, this.waypoint.z);
    this.beaconGroup.visible = true;
  }

  public clearWaypoint(): void {
    this.waypoint.active = false;
    this.waypoint.route = [];
    this.waypoint.distanceMeters = 0;
    this.beaconGroup.visible = false;
    for (const c of this.chevrons) c.visible = false;
  }

  /**
   * Computes a street-aligned shortest path along the orthogonal Vice City road network
   * so GPS guidance follows actual roads cleanly instead of cutting through skyscrapers.
   */
  public recomputeRoute(from: { x: number; z: number }): void {
    if (!this.waypoint.active) return;

    const to = { x: this.waypoint.x, z: this.waypoint.z };
    const straightDist = Math.hypot(to.x - from.x, to.z - from.z);

    if (straightDist < 38) {
      this.waypoint.route = [
        { x: from.x, z: from.z },
        { x: to.x, z: to.z },
      ];
      this.waypoint.distanceMeters = Math.round(straightDist);
      return;
    }

    const nearestRoad = (v: number) =>
      ROAD_COORDS.reduce((best, r) => (Math.abs(r - v) < Math.abs(best - v) ? r : best), ROAD_COORDS[0]);

    const sx = nearestRoad(from.x);
    const sz = nearestRoad(from.z);
    const ex = nearestRoad(to.x);
    const ez = nearestRoad(to.z);

    // Evaluate both L-shaped street corridors and pick the shorter clean road path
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
      let sum = 0;
      for (let i = 1; i < pts.length; i++) {
        sum += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      }
      return sum;
    };

    const raw = lenOf(candA) <= lenOf(candB) ? candA : candB;

    // Deduplicate near-zero segments
    const clean: Array<{ x: number; z: number }> = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
      const prev = clean[clean.length - 1];
      if (Math.hypot(raw[i].x - prev.x, raw[i].z - prev.z) > 2.5) {
        clean.push(raw[i]);
      }
    }
    if (clean.length < 2) clean.push(to);

    this.waypoint.route = clean;
    this.waypoint.distanceMeters = Math.round(lenOf(clean));
  }

  public update(playerPos: { x: number; z: number }, onArrived: (label: string) => void): void {
    if (!this.waypoint.active) return;

    const directDist = Math.hypot(this.waypoint.x - playerPos.x, this.waypoint.z - playerPos.z);
    if (directDist < 11) {
      const arrivedLabel = this.waypoint.label;
      this.clearWaypoint();
      onArrived(arrivedLabel);
      return;
    }

    this.recomputeRoute(playerPos);

    // Pulse beacon ring
    const t = performance.now() * 0.004;
    const sc = 1 + Math.sin(t) * 0.12;
    this.ringMesh.scale.set(sc, sc, 1);

    // Place 3D road chevron arrows ahead along the street route
    const route = this.waypoint.route;
    let used = 0;
    let offset = 7 + ((performance.now() * 0.012) % 9);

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
        if (Math.hypot(cx - this.waypoint.x, cz - this.waypoint.z) > 6.5) {
          const m = this.chevrons[used++];
          m.position.set(cx, 0.22, cz);
          m.rotation.y = heading;
          m.visible = true;
        }
        offset += 11;
      }
      offset -= segLen;
    }

    for (; used < this.chevrons.length; used++) {
      this.chevrons[used].visible = false;
    }
  }
}
