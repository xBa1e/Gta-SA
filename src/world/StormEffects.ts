import * as THREE from 'three';
import type { QualityPreset } from '../types';
import type { WeatherCycle } from './WeatherCycle';

const density = { fast: 1600, high: 3900, ultra: 6000 };

/** One camera-local volume. Only the draw count and uniforms change per frame. */
export class StormEffects {
  private drops: THREE.InstancedMesh;
  private budget = density.high;
  private lastStrike = 0;
  private bolt = document.createElement('canvas');
  readonly uniforms = {
    uRain: { value: 0 },
    uStorm: { value: 0 },
    uFlash: { value: 0 },
    uWetness: { value: 0 },
    uWeatherTime: { value: 0 },
    uBoltDir: { value: new THREE.Vector2(0, -1) },
    uBolt: { value: new THREE.CanvasTexture(this.bolt) },
  };

  constructor(scene: THREE.Scene) {
    this.bolt.width = 256;
    this.bolt.height = 512;
    const geometry = new THREE.PlaneGeometry(1, 1);
    const seeds = new Float32Array(density.ultra * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, uniforms: this.uniforms,
      vertexShader: `
        attribute vec4 seed;
        uniform float uWeatherTime, uRain;
        varying vec2 vUv;
        varying float vOpacity;
        void main() {
          const vec3 box = vec3(36., 22., 36.);
          vec3 velocity = vec3(3.6, -15. - seed.w * 8., 1.2);
          // World-space seeds wrap at the edge of the moving volume, including after teleport.
          vec3 delta = mod(seed.xyz * box + velocity * uWeatherTime - cameraPosition + box*.5, box) - box*.5;
          float range = length(delta);
          vUv = uv;
          vOpacity = smoothstep(1., 3., range) * (1. - smoothstep(12., 18., range));
          vOpacity *= (.28 + .72 * seed.w) * (.32 + .68 * uRain);
          vec3 eye = mat3(viewMatrix) * (delta + velocity * position.y * .021);
          eye.x += position.x * (.016 + range * .0021);
          gl_Position = projectionMatrix * vec4(eye, 1.);
        }`,
      fragmentShader: `
        varying vec2 vUv;
        varying float vOpacity;
        uniform float uFlash;
        void main() {
          float fade = (1. - abs(2.*vUv.x - 1.)) * (1. - abs(2.*vUv.y - 1.));
          gl_FragColor = vec4(.65, .82, 1., fade * vOpacity * (.52 + .22*uFlash));
          #include <colorspace_fragment>
        }`,
    });
    mat.forceSinglePass = true;
    this.drops = new THREE.InstancedMesh(geometry, mat, density.ultra);
    this.drops.frustumCulled = false;
    this.drops.visible = false;
    this.drops.renderOrder = 5;
    scene.add(this.drops);
  }

  setQuality(q: QualityPreset): void {
    this.budget = density[q];
  }

  hideRain(): void {
    this.drops.visible = false;
  }

  update(weather: WeatherCycle, camera: THREE.Vector3, focus: THREE.Vector3): void {
    const u = this.uniforms;
    u.uWeatherTime.value = weather.elapsed;
    u.uRain.value = weather.rain;
    u.uWetness.value = weather.wetness;
    u.uStorm.value = weather.cloud;
    u.uFlash.value = weather.flash;
    this.drops.count = Math.floor(this.budget * weather.rain);
    this.drops.visible = this.drops.count > 0;
    if (this.lastStrike !== weather.strikes) {
      this.lastStrike = weather.strikes;
      if (!weather.flash) return;
      const angle = Math.atan2(focus.x-camera.x, focus.z-camera.z) + (Math.random()-.5)*.3;
      u.uBoltDir.value.set(Math.sin(angle), Math.cos(angle));
      this.drawBolt();
    }
  }

  // Generate a new forked silhouette only on a strike. Project it behind the skyline.
  private drawBolt(): void {
    const ctx = this.bolt.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 512);
    ctx.strokeStyle = '#f4faff';
    ctx.shadowColor = '#8daeff';
    ctx.shadowBlur = 9;
    const branch = (x: number, y: number, dx: number, length: number, main: boolean) => {
      const points = [];
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let i = 1; i <= length; i++) {
        x = THREE.MathUtils.clamp(x + dx + (Math.random()-.5)*18, 5, 251);
        y += 8;
        ctx.lineTo(x, y);
        if (main && i % 9 === 4) points.push({ x, y });
      }
      ctx.lineWidth = main ? 2.8 : 1.3;
      ctx.globalAlpha = main ? 1 : .57;
      ctx.stroke();
      points.forEach((p, i) => branch(p.x, p.y, i%2 ? -4 : 4, 8+Math.random()*10, false));
    };
    branch(128, 0, 0, 64, true);
    this.uniforms.uBolt.value.needsUpdate = true;
  }
}
