import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  gravity: number;
  mat: THREE.MeshBasicMaterial;
}

export class ParticleSystem {
  private pool: Particle[] = [];
  private active: Particle[] = [];
  private sphereGeo = new THREE.IcosahedronGeometry(0.32, 1);

  constructor(private scene: THREE.Scene, maxParticles = 240) {
    for (let i = 0; i < maxParticles; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sphereGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.pool.push({
        mesh,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        startScale: 1,
        endScale: 2,
        gravity: 0,
        mat,
      });
    }
  }

  private spawn(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    color: number,
    life: number,
    startScale: number,
    endScale: number,
    gravity: number,
    opacity = 0.65
  ): void {
    const p = this.pool.pop() ?? this.active.shift();
    if (!p) return;
    p.mesh.position.copy(pos);
    p.mesh.scale.setScalar(startScale);
    p.mesh.visible = true;
    p.vel.copy(vel);
    p.life = life;
    p.maxLife = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.gravity = gravity;
    p.mat.color.setHex(color);
    p.mat.opacity = opacity;
    this.active.push(p);
  }

  public emitTireSmoke(pos: THREE.Vector3, intensity = 1): void {
    const v = new THREE.Vector3(
      (Math.random() - 0.5) * 1.4,
      0.8 + Math.random() * 0.9,
      (Math.random() - 0.5) * 1.4
    );
    this.spawn(pos, v, 0xd8dce4, 0.55 + Math.random() * 0.25, 0.55, 2.2 * intensity, -0.4, 0.42);
  }

  public emitSparks(pos: THREE.Vector3, count = 12): void {
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 11,
        2.5 + Math.random() * 6.5,
        (Math.random() - 0.5) * 11
      );
      this.spawn(
        pos,
        v,
        Math.random() < 0.5 ? 0xffaa2b : 0xfff0a0,
        0.3 + Math.random() * 0.25,
        0.22,
        0.04,
        18,
        0.95
      );
    }
  }

  public emitWaterGeyser(pos: THREE.Vector3): void {
    for (let i = 0; i < 3; i++) {
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 2.2,
        8.5 + Math.random() * 3.8,
        (Math.random() - 0.5) * 2.2
      );
      this.spawn(pos, v, 0xc7f4ff, 0.85 + Math.random() * 0.3, 0.45, 1.35, 13.5, 0.65);
    }
  }

  public emitNitroFlame(pos: THREE.Vector3, backDir: THREE.Vector3): void {
    const v = backDir
      .clone()
      .multiplyScalar(7 + Math.random() * 4)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8));
    this.spawn(
      pos,
      v,
      Math.random() < 0.6 ? 0x3ec6ff : 0xff9238,
      0.16 + Math.random() * 0.08,
      0.42,
      0.08,
      -1,
      0.85
    );
  }

  public emitEngineSmoke(pos: THREE.Vector3): void {
    const v = new THREE.Vector3((Math.random() - 0.5) * 1.1, 2.2 + Math.random() * 1.3, (Math.random() - 0.5) * 1.1);
    this.spawn(pos, v, 0x25282e, 0.9, 0.55, 2.4, -0.5, 0.55);
  }

  public update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        this.active.splice(i, 1);
        this.pool.push(p);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const t = 1 - p.life / p.maxLife;
      const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
      p.mesh.scale.setScalar(sc);
      p.mat.opacity = Math.max(0, (1 - t) * 0.6);
    }
  }
}
