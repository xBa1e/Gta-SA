import * as THREE from 'three';
import { createSoftGlowTexture } from './ProceduralTextures';

interface Particle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  gravity: number;
  baseOpacity: number;
  mat: THREE.SpriteMaterial;
}

/**
 * Soft billboard sprite particle system for billowing tire smoke, radiator steam,
 * thick black engine smoke, glowing engine bay fire, water geysers, sparks & glass shards.
 */
export class ParticleSystem {
  private pool: Particle[] = [];
  private active: Particle[] = [];
  private softTex: THREE.CanvasTexture;

  constructor(private scene: THREE.Scene, maxParticles = 260) {
    this.softTex = createSoftGlowTexture();

    for (let i = 0; i < maxParticles; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.softTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.pool.push({
        sprite,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        startScale: 1,
        endScale: 2,
        gravity: 0,
        baseOpacity: 0.6,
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
    opacity = 0.65,
    additive = false
  ): void {
    const p = this.pool.pop() ?? this.active.shift();
    if (!p) return;
    p.sprite.position.copy(pos);
    p.sprite.scale.setScalar(startScale);
    p.sprite.visible = true;
    p.vel.copy(vel);
    p.life = life;
    p.maxLife = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.gravity = gravity;
    p.baseOpacity = opacity;
    p.mat.color.setHex(color);
    p.mat.opacity = opacity;
    p.mat.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.active.push(p);
  }

  public emitTireSmoke(pos: THREE.Vector3, intensity = 1): void {
    const v = new THREE.Vector3(
      (Math.random() - 0.5) * 1.4,
      0.85 + Math.random() * 0.9,
      (Math.random() - 0.5) * 1.4
    );
    this.spawn(pos, v, 0xd8dee6, 0.6 + Math.random() * 0.25, 0.85, 2.8 * intensity, -0.35, 0.42, false);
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
        0.32,
        0.06,
        18,
        0.95,
        true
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
      this.spawn(pos, v, 0xc7f4ff, 0.85 + Math.random() * 0.3, 0.7, 1.9, 13.5, 0.62, false);
    }
  }

  public emitNitroFlame(pos: THREE.Vector3, backDir: THREE.Vector3): void {
    const v = backDir
      .clone()
      .multiplyScalar(7 + Math.random() * 4)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6));
    this.spawn(
      pos,
      v,
      Math.random() < 0.6 ? 0x3ec6ff : 0xff9238,
      0.16 + Math.random() * 0.08,
      0.65,
      0.14,
      -0.8,
      0.88,
      true
    );
  }

  public emitEngineSmoke(pos: THREE.Vector3): void {
    const v = new THREE.Vector3(
      (Math.random() - 0.5) * 1.1,
      2.3 + Math.random() * 1.3,
      (Math.random() - 0.5) * 1.1
    );
    this.spawn(pos, v, 0x1e2128, 0.95, 0.95, 3.4, -0.45, 0.65, false);
  }

  public emitRadiatorSteam(pos: THREE.Vector3): void {
    const v = new THREE.Vector3(
      (Math.random() - 0.5) * 0.9,
      1.9 + Math.random() * 1.1,
      (Math.random() - 0.5) * 0.9
    );
    this.spawn(pos, v, 0xd8e2ec, 0.75, 0.65, 2.3, -0.35, 0.42, false);
  }

  public emitEngineFire(pos: THREE.Vector3): void {
    const v = new THREE.Vector3(
      (Math.random() - 0.5) * 1.1,
      2.7 + Math.random() * 1.8,
      (Math.random() - 0.5) * 1.1
    );
    const col = Math.random() < 0.45 ? 0xff4514 : Math.random() < 0.78 ? 0xff941a : 0xffe45c;
    this.spawn(pos, v, col, 0.36 + Math.random() * 0.16, 0.95, 1.95, -1.5, 0.92, true);
    if (Math.random() < 0.6) {
      this.emitEngineSmoke(pos.clone().add(new THREE.Vector3(0, 0.45, 0)));
    }
  }

  public emitGlassShatter(pos: THREE.Vector3, count = 10): void {
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 8.5,
        2.0 + Math.random() * 4.5,
        (Math.random() - 0.5) * 8.5
      );
      this.spawn(pos, v, 0xe0f4ff, 0.45 + Math.random() * 0.25, 0.24, 0.12, 16, 0.88, true);
    }
  }

  public emitExplosion(pos: THREE.Vector3): void {
    for (let i = 0; i < 20; i++) {
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 13,
        3.5 + Math.random() * 7.5,
        (Math.random() - 0.5) * 13
      );
      const isFire = i % 3 !== 2;
      this.spawn(
        pos,
        v,
        i % 3 === 0 ? 0xff4500 : i % 3 === 1 ? 0xffc400 : 0x20232a,
        0.55 + Math.random() * 0.4,
        1.4,
        3.8,
        4.5,
        0.92,
        isFire
      );
    }
  }

  public update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        this.active.splice(i, 1);
        this.pool.push(p);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      const t = 1 - p.life / p.maxLife;
      const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
      p.sprite.scale.setScalar(sc);
      p.mat.opacity = Math.max(0, (1 - t) * p.baseOpacity);
    }
  }
}
