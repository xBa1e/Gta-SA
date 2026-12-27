import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type {
  BuildingFootprint,
  DestructibleProp,
  GarageZone,
  StuntRampInfo,
  TimePreset,
} from '../types';
import {
  createArtDecoFacadePBR,
  createAsphaltPBR,
  createBillboardTexture,
  createNeonSignTexture,
  createPalmFrondTexture,
  createRampStripeTexture,
  createSidewalkPBR,
  createSkyscraperFacadePBR,
  createSoftGlowTexture,
  createStorefrontPBR,
} from './ProceduralTextures';

export const ROAD_COORDS = [-180, -108, -36, 36, 108, 180];
export const BLOCK_SIZE = 72;
export const WORLD_HALF = 250;

export interface LandmarkStop {
  name: string;
  district: string;
  x: number;
  z: number;
  icon: 'hotel' | 'downtown' | 'beach' | 'garage' | 'stunt' | 'park';
}

export const LANDMARKS: LandmarkStop[] = [
  { name: '海洋大道 · Ocean View 酒店', district: 'Ocean Drive', x: 108, z: 36, icon: 'hotel' },
  { name: '市中心摩天金融区', district: 'Downtown Vice', x: 36, z: -36, icon: 'downtown' },
  { name: "Pay 'n' Spray 喷漆改装店", district: 'Palm Strip', x: 10, z: 14, icon: 'garage' },
  { name: '棕榈湾霓虹影院街', district: 'Starlight Strip', x: -36, z: 36, icon: 'hotel' },
  { name: '莱奥尼达海滩栈桥', district: 'Vice Beach', x: 180, z: 108, icon: 'beach' },
  { name: '西岸特技竞技场', district: 'Stunt Arena', x: -144, z: -72, icon: 'stunt' },
  { name: '格罗夫棕榈公园', district: 'Grove Park', x: -72, z: 72, icon: 'park' },
  { name: '北环高架高速入口', district: 'North Freeway', x: 36, z: -108, icon: 'stunt' },
];

export class CityBuilder {
  public footprints: BuildingFootprint[] = [];
  public destructibles: DestructibleProp[] = [];
  public stuntRamps: StuntRampInfo[] = [];
  public garages: GarageZone[] = [];
  public roadNodes: number[] = ROAD_COORDS;

  public sunLight!: THREE.DirectionalLight;
  public hemiLight!: THREE.HemisphereLight;
  public skyMesh!: THREE.Mesh;
  public oceanMesh!: THREE.Mesh;
  public headlightLeft!: THREE.SpotLight;
  public headlightRight!: THREE.SpotLight;

  private emissiveFacades: THREE.MeshStandardMaterial[] = [];
  private neonMaterials: THREE.MeshStandardMaterial[] = [];
  private neonLights: THREE.PointLight[] = [];
  private lampGlowMat!: THREE.MeshBasicMaterial;
  private beaconMat!: THREE.MeshStandardMaterial;
  private garageRingMat!: THREE.MeshBasicMaterial;
  private palmFrondMat!: THREE.MeshStandardMaterial;
  private palmFrondGeo!: THREE.BufferGeometry;
  private palmTrunkMat!: THREE.MeshStandardMaterial;
  private trafficGreenMat!: THREE.MeshStandardMaterial;
  private trafficRedMat!: THREE.MeshStandardMaterial;

  public hour = 17.65; // Signature GTA 6 Golden-Magenta Vice City sunset!
  public nightFactor = 0;
  public autoCycleTime = true;

  private nextPropId = 1;
  private rand: () => number;

  constructor(
    private scene: THREE.Scene,
    private renderer: THREE.WebGLRenderer,
    private envMap: THREE.Texture | null,
    private physics: PhysicsWorld
  ) {
    let s = 6062026;
    this.rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  public build(): void {
    this.setupAtmosphere();
    this.prepareFoliageAssets();
    this.buildTerrainAndRoads();
    this.buildTrafficSignals();
    this.buildDistricts();
    this.buildBeachAndHarbor();
    this.buildFreewayAndStuntPark();
    this.buildPayNSprayGarage();
    this.buildDestructibleProps();
    this.updateAtmosphere(0, new THREE.Vector3(36, 0, 16), new THREE.Vector3(36, 5, 28), null);
  }

  private setupAtmosphere(): void {
    if (this.envMap) {
      this.scene.environment = this.envMap;
    }

    // Humid South Florida coastal atmospheric fog
    this.scene.fog = new THREE.FogExp2(0xe38f82, 0.002);

    this.hemiLight = new THREE.HemisphereLight(0xffd0b8, 0x3b4466, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffb878, 2.9);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -95;
    this.sunLight.shadow.camera.right = 95;
    this.sunLight.shadow.camera.top = 95;
    this.sunLight.shadow.camera.bottom = -95;
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 360;
    this.sunLight.shadow.bias = -0.00025;
    this.sunLight.shadow.normalBias = 0.038;
    this.scene.add(this.sunLight, this.sunLight.target);

    this.headlightLeft = new THREE.SpotLight(0xfff1d2, 0, 52, 0.5, 0.68, 1.5);
    this.headlightRight = new THREE.SpotLight(0xfff1d2, 0, 52, 0.5, 0.68, 1.5);
    this.scene.add(
      this.headlightLeft,
      this.headlightLeft.target,
      this.headlightRight,
      this.headlightRight.target
    );

    // GTA 6 Leonida / Miami volumetric atmospheric gradient sky with clouds & distant skyline haze
    const skyGeo = new THREE.SphereGeometry(720, 48, 28);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x1b4c8f) },
        uMidColor: { value: new THREE.Color(0xd86b82) },
        uHorizonColor: { value: new THREE.Color(0xffb074) },
        uSunDir: { value: new THREE.Vector3(0.45, 0.18, -0.88).normalize() },
        uSunIntensity: { value: 1.0 },
        uNight: { value: 0.0 },
        uTime: { value: 0.0 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform float uSunIntensity;
        uniform float uNight;
        uniform float uTime;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.24, h));
          col = mix(col, uTopColor, smoothstep(0.18, 0.82, h));

          // Subtle Florida coastal cumulus clouds catching sunset gold/pink light
          if (d.y > 0.03) {
            vec2 cuv = d.xz / (d.y + 0.18) * 1.45 + vec2(uTime * 0.008, 0.0);
            float n = noise(cuv) * 0.55 + noise(cuv * 2.3 + 4.1) * 0.3 + noise(cuv * 5.2 - 1.7) * 0.15;
            float cloudMask = smoothstep(0.56, 0.84, n) * smoothstep(0.03, 0.24, d.y) * (1.0 - smoothstep(0.55, 0.92, d.y));
            vec3 cloudCol = mix(uHorizonColor * 1.15, vec3(1.0, 0.86, 0.78), uSunIntensity * 0.65);
            cloudCol = mix(cloudCol, vec3(0.14, 0.19, 0.32), uNight);
            col = mix(col, cloudCol, cloudMask * 0.52);
          }

          // Volumetric sun disc & humid Miami atmospheric glow
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          col += vec3(1.0, 0.42, 0.28) * pow(sunDot, 7.0) * 0.48 * uSunIntensity;
          col += vec3(1.0, 0.9, 0.68) * (pow(sunDot, 180.0) * 1.2 + smoothstep(0.9985, 0.9993, sunDot) * 2.0) * uSunIntensity;

          // Clear night stars
          if (uNight > 0.18 && d.y > 0.08) {
            vec2 starUv = floor(d.xz / (d.y + 0.1) * 175.0);
            float st = step(0.9968, hash(starUv));
            col += vec3(0.85, 0.93, 1.0) * st * uNight * smoothstep(0.08, 0.38, d.y);
          }

          // Distant bay islands / coastal horizon silhouette
          float ridge = 0.022 + 0.011 * sin(d.x * 13.0 + d.z * 7.0) + 0.005 * cos(d.x * 34.0 - d.z * 21.0);
          vec3 ridgeCol = mix(uHorizonColor * 0.55, uTopColor * 0.42, 0.45);
          float ridgeMask = (1.0 - smoothstep(ridge - 0.002, ridge + 0.002, d.y)) * smoothstep(-0.02, 0.01, d.y);
          col = mix(col, ridgeCol, ridgeMask * 0.82);

          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.renderOrder = -100;
    this.scene.add(this.skyMesh);
  }

  private prepareFoliageAssets(): void {
    const frondTex = createPalmFrondTexture();
    this.palmFrondMat = new THREE.MeshStandardMaterial({
      map: frondTex,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.68,
      metalness: 0.02,
      envMapIntensity: 0.7,
    });
    this.palmTrunkMat = new THREE.MeshStandardMaterial({
      color: 0x6b5644,
      roughness: 0.94,
    });

    // Arched realistic palm frond geometry (curves gracefully upward then droops at tip!)
    const geo = new THREE.PlaneGeometry(1.75, 4.3, 2, 8);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const yOrig = pos.getY(i); // -2.15 .. +2.15
      const t = (yOrig + 2.15) / 4.3; // 0 at trunk base, 1 at frond tip
      const archY = Math.sin(t * Math.PI * 0.85) * 1.15 - t * t * 1.25;
      const forwardZ = t * 3.95;
      const vFold = -Math.abs(x) * 0.16;
      pos.setXYZ(i, x, archY + vFold, forwardZ);
    }
    geo.computeVertexNormals();
    this.palmFrondGeo = geo;
  }

  private buildTerrainAndRoads(): void {
    this.physics.createGroundPlane(360);

    const baseGround = new THREE.Mesh(
      new THREE.PlaneGeometry(720, 720),
      new THREE.MeshStandardMaterial({ color: 0x454e43, roughness: 0.94 })
    );
    baseGround.rotation.x = -Math.PI / 2;
    baseGround.position.y = -0.02;
    baseGround.receiveShadow = true;
    this.scene.add(baseGround);

    // GTA 6 Post-Rain Puddle Asphalt PBR!
    const roadPBR = createAsphaltPBR(this.renderer, 26);
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadPBR.map,
      roughnessMap: roadPBR.roughnessMap,
      bumpMap: roadPBR.bumpMap,
      bumpScale: 0.04,
      roughness: 1.0, // Driven strictly by roughnessMap: dry=0.88 matte, puddles=0.06 glossy reflection!
      metalness: 0.04,
      envMapIntensity: 0.95,
    });

    const roadW = 16;
    const roadLen = 432;
    const roadGeoNS = new THREE.PlaneGeometry(roadW, roadLen);
    roadGeoNS.rotateX(-Math.PI / 2);

    const interMat = new THREE.MeshStandardMaterial({
      color: 0x24272f,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.45,
    });
    const interGeo = new THREE.PlaneGeometry(roadW, roadW);
    interGeo.rotateX(-Math.PI / 2);
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xe6e1d3, roughness: 0.8 });
    const stripeGeo = new THREE.BoxGeometry(0.76, 0.02, 2.3);

    for (const r of ROAD_COORDS) {
      const ns = new THREE.Mesh(roadGeoNS, roadMat);
      ns.position.set(r, 0.015, 0);
      ns.receiveShadow = true;
      this.scene.add(ns);

      const ew = new THREE.Mesh(roadGeoNS, roadMat);
      ew.rotation.y = Math.PI / 2;
      ew.position.set(0, 0.022, r);
      ew.receiveShadow = true;
      this.scene.add(ew);

      for (const z of ROAD_COORDS) {
        const inter = new THREE.Mesh(interGeo, interMat);
        inter.position.set(r, 0.032, z);
        inter.receiveShadow = true;
        this.scene.add(inter);

        for (let k = -6; k <= 6; k += 1.75) {
          for (const side of [-1, 1]) {
            const s1 = new THREE.Mesh(stripeGeo, stripeMat);
            s1.position.set(r + k, 0.04, z + side * 7.6);
            s1.receiveShadow = true;
            this.scene.add(s1);

            const s2 = new THREE.Mesh(stripeGeo, stripeMat);
            s2.rotation.y = Math.PI / 2;
            s2.position.set(r + side * 7.6, 0.04, z + k);
            s2.receiveShadow = true;
            this.scene.add(s2);
          }
        }
      }
    }

    // Perimeter concrete highway seawalls
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.88 });
    const wallBounds: Array<[number, number, number, number, number]> = [
      [0, -228, 460, 1.8, 1.4],
      [0, 228, 460, 1.8, 1.4],
      [-228, 0, 1.4, 1.8, 460],
      [285, 0, 1.4, 6.0, 560],
    ];
    for (let i = 0; i < wallBounds.length; i++) {
      const [wx, wz, ww, wh, wd] = wallBounds[i];
      if (i < 3) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, wd), wallMat);
        mesh.position.set(wx, wh / 2, wz);
        mesh.castShadow = mesh.receiveShadow = true;
        this.scene.add(mesh);
      }
      this.physics.createStaticBox(wx, wh / 2, wz, ww / 2, wh / 2, wd / 2);
    }
  }

  private buildTrafficSignals(): void {
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x2c323d, roughness: 0.42, metalness: 0.78 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x151820, roughness: 0.55 });
    this.trafficGreenMat = new THREE.MeshStandardMaterial({
      color: 0x22ff88,
      emissive: 0x14e870,
      emissiveIntensity: 2.2,
    });
    this.trafficRedMat = new THREE.MeshStandardMaterial({
      color: 0xff2a3a,
      emissive: 0xff1e2d,
      emissiveIntensity: 2.2,
    });

    // Place realistic cantilevered steel traffic signal gantries at downtown/Ocean Drive intersections
    const intersections: Array<[number, number]> = [
      [36, 36],
      [36, -36],
      [-36, 36],
      [-36, -36],
      [108, 36],
      [108, -36],
      [36, 108],
    ];
    for (const [ix, iz] of intersections) {
      for (const side of [
        { ox: -9.5, oz: -9.5, yaw: 0, isNS: true },
        { ox: 9.5, oz: 9.5, yaw: Math.PI, isNS: false },
      ]) {
        const g = new THREE.Group();
        g.position.set(ix + side.ox, 0.22, iz + side.oz);
        g.rotation.y = side.yaw;

        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 7.2, 8), steelMat);
        pole.position.y = 3.6;
        pole.castShadow = true;
        g.add(pole);

        const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 9.2, 8), steelMat);
        boom.rotation.z = Math.PI / 2;
        boom.position.set(4.5, 6.8, 0);
        g.add(boom);

        for (const bx of [3.2, 6.8]) {
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.15, 0.35), housingMat);
          box.position.set(bx, 6.2, 0);
          g.add(box);

          const lamp = new THREE.Mesh(
            new THREE.CircleGeometry(0.14, 10),
            side.isNS ? this.trafficGreenMat : this.trafficRedMat
          );
          lamp.position.set(bx, side.isNS ? 5.95 : 6.45, 0.19);
          g.add(lamp);
        }

        this.scene.add(g);
        this.physics.createStaticBox(ix + side.ox, 3.6, iz + side.oz, 0.22, 3.6, 0.22);
      }
    }
  }

  private buildDistricts(): void {
    const sidewalkPBR = createSidewalkPBR(this.renderer);
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: sidewalkPBR.map,
      roughnessMap: sidewalkPBR.roughnessMap,
      bumpMap: sidewalkPBR.bumpMap,
      bumpScale: 0.025,
      roughness: 0.9,
      metalness: 0.04,
    });

    // Downtown Miami Glass Curtain-Wall Skyscraper PBR palettes
    const glassStyles = [
      { frameColor: '#2c3847', glassTop: '#5697bf', glassBottom: '#1c344a', warmRatio: 0.62, seed: 101 },
      { frameColor: '#b5aa9c', glassTop: '#6ea1ba', glassBottom: '#2b4357', warmRatio: 0.78, seed: 202 },
      { frameColor: '#1d2430', glassTop: '#3c7da8', glassBottom: '#132436', warmRatio: 0.5, seed: 303 },
      { frameColor: '#c9a68d', glassTop: '#7ea8bf', glassBottom: '#34485c', warmRatio: 0.84, seed: 404 },
    ];
    const skyscraperMats = glassStyles.map((st) => {
      const pbr = createSkyscraperFacadePBR(this.renderer, st);
      const mat = new THREE.MeshStandardMaterial({
        map: pbr.map,
        roughnessMap: pbr.roughnessMap,
        bumpMap: pbr.bumpMap,
        bumpScale: 0.09,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: pbr.emissiveMap,
        emissiveIntensity: 0.35,
        roughness: 0.55,
        metalness: 0.42,
        envMapIntensity: 1.6,
      });
      this.emissiveFacades.push(mat);
      return mat;
    });

    // GTA 6 Ocean Drive Pastel Art Deco Hotel PBR palettes
    const artDecoSpecs = [
      { stucco: '#f2c6b6', trim: '#fff6eb', neon: 0xff4b9a, title: 'OCEAN VIEW', sub: 'ART DECO HOTEL · VICE BEACH' },
      { stucco: '#c4e6dc', trim: '#f5fbf9', neon: 0x26f0d8, title: 'THE COLONY', sub: 'LOUNGE · ROOFTOP POOL' },
      { stucco: '#f4e6cc', trim: '#ffffff', neon: 0xffbe3b, title: 'PALM ROYALE', sub: 'LUXURY SUITES · VALET' },
      { stucco: '#e8c4d8', trim: '#fff5fa', neon: 0xc066ff, title: 'VICE CLUB', sub: 'NIGHTCLUB · LIVE DJ' },
      { stucco: '#d8e2ec', trim: '#ffffff', neon: 0x38bdf8, title: 'STARLIGHT', sub: 'OCEAN DRIVE RESIDENCES' },
    ];
    const artDecoMats = artDecoSpecs.map((sp, i) => {
      const pbr = createArtDecoFacadePBR(this.renderer, sp.stucco, sp.trim, 700 + i * 53);
      const mat = new THREE.MeshStandardMaterial({
        map: pbr.map,
        roughnessMap: pbr.roughnessMap,
        bumpMap: pbr.bumpMap,
        bumpScale: 0.06,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: pbr.emissiveMap,
        emissiveIntensity: 0.35,
        roughness: 0.72,
        metalness: 0.14,
        envMapIntensity: 1.15,
      });
      this.emissiveFacades.push(mat);
      return mat;
    });

    this.beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff2b2b,
      emissive: 0xff1e1e,
      emissiveIntensity: 2.4,
      roughness: 0.2,
    });

    const concreteTrim = new THREE.MeshStandardMaterial({ color: 0xd8cfc2, roughness: 0.82 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x222731, roughness: 0.42, metalness: 0.78 });

    // Ground-floor luxury glass storefront / hotel lobby PBR materials (eliminates blank white walls!)
    const lobbyStyles: Array<[string, string]> = [
      ['#323846', '#ff4b9a'],
      ['#cfc3b2', '#26f0d8'],
      ['#28303e', '#ffbe3b'],
    ];
    const lobbyMats = lobbyStyles.map(([stone, acc]) => {
      const sp = createStorefrontPBR(this.renderer, stone, acc);
      const m = new THREE.MeshStandardMaterial({
        map: sp.map,
        roughnessMap: sp.roughnessMap,
        bumpMap: sp.bumpMap,
        bumpScale: 0.05,
        emissive: 0xffffff,
        emissiveMap: sp.emissiveMap,
        emissiveIntensity: 0.5,
        roughness: 0.65,
        metalness: 0.25,
        envMapIntensity: 1.35,
      });
      this.emissiveFacades.push(m);
      return m;
    });
    const glassBalconyMat = new THREE.MeshPhysicalMaterial({
      color: 0x5ea8cc,
      roughness: 0.08,
      metalness: 0.2,
      transparent: true,
      opacity: 0.58,
      envMapIntensity: 1.7,
    });
    const neonAccents = [0xff4b9a, 0x22f0d8, 0xffbe3b, 0x57a0ff];

    // Iconic GTA 6 Vice City billboards mounted on downtown buildings
    const billboards = [
      createBillboardTexture('VISIT LEONIDA', 'SUNSHINE · BEACHES · NO RULES', '#ff4b9a', '#2c1c5a', '#ffbe3b'),
      createBillboardTexture('VICE AUTO EXOTICS', 'CLEARCOAT PERFECTION · OCEAN DRIVE', '#0b2239', '#0f5c78', '#38f7d9'),
      createBillboardTexture('SPRUNK EXTREME', 'THE ESSENCE OF LIFE · 24/7', '#0a3a24', '#168048', '#a3e635'),
      createBillboardTexture('OCEAN DRIVE NIGHTS', 'LIVE MUSIC · CLUB VICE · TONIGHT', '#311042', '#9d174d', '#f9a8d4'),
    ];

    const blockCenters = [-144, -72, 0, 72, 144];
    let hotelIdx = 0;
    let bbIdx = 0;

    for (let bi = 0; bi < blockCenters.length; bi++) {
      for (let bj = 0; bj < blockCenters.length; bj++) {
        const cx = blockCenters[bi];
        const cz = blockCenters[bj];

        // Open interactive zones
        if (bi === 0 && bj === 1) continue; // Stunt Arena (-144, -72)
        if (bi === 2 && bj === 2) {
          this.buildBlockSidewalk(cx, cz, sidewalkMat);
          this.placePalmsAroundBlock(cx, cz);
          continue; // Central Plaza + Pay 'n' Spray
        }
        if (bi === 1 && bj === 3) {
          this.buildParkBlock(cx, cz, sidewalkMat);
          continue; // Grove Palm Park
        }

        this.buildBlockSidewalk(cx, cz, sidewalkMat);
        this.placePalmsAroundBlock(cx, cz);

        const isOceanDrive = bi >= 3; // East side facing the beach -> Art Deco Pastel Hotels!
        const isDowntown = Math.abs(cx) <= 72 && cz <= 0;

        const slots: Array<[number, number]> = [
          [-13, -13],
          [13, -13],
          [-13, 13],
          [13, 13],
        ];

        for (let si = 0; si < slots.length; si++) {
          const [ox, oz] = slots[si];
          const bx = cx + ox;
          const bz = cz + oz;

          if (isOceanDrive || (!isDowntown && this.rand() < 0.55)) {
            // GTA 6 Ocean Drive Art Deco Pastel Hotel with balconies, neon signs & awnings!
            const idx = hotelIdx++ % artDecoSpecs.length;
            const spec = artDecoSpecs[idx];
            const w = 18.5 + this.rand() * 3.5;
            const d = 18.5 + this.rand() * 3.5;
            const h = isOceanDrive ? 18 + this.rand() * 14 : 15 + this.rand() * 13;
            const addPointLight = isOceanDrive && si === 1 && bj % 2 === 0;
            this.buildArtDecoHotel(
              bx,
              bz,
              w,
              d,
              h,
              artDecoMats[idx],
              lobbyMats[idx % lobbyMats.length],
              concreteTrim,
              glassBalconyMat,
              spec.neon,
              spec.title,
              spec.sub,
              addPointLight
            );
          } else {
            // Luxury Miami Glass Curtain-Wall Skyscraper with terraces, rooftop billboards & beacons!
            const w = 18 + this.rand() * 4.5;
            const d = 18 + this.rand() * 4.5;
            const h = isDowntown ? 38 + this.rand() * 46 : 24 + this.rand() * 22;
            const mat = skyscraperMats[Math.floor(this.rand() * skyscraperMats.length)];
            const neon = neonAccents[Math.floor(this.rand() * neonAccents.length)];
            const bbTex = isDowntown && si === 0 ? billboards[bbIdx++ % billboards.length] : null;
            this.buildMiamiSkyscraper(
              bx,
              bz,
              w,
              d,
              h,
              mat,
              lobbyMats[(bi + bj + si) % lobbyMats.length],
              concreteTrim,
              darkMetal,
              glassBalconyMat,
              neon,
              bbTex
            );
          }
        }
      }
    }
  }

  private buildBlockSidewalk(cx: number, cz: number, mat: THREE.Material): void {
    const slabW = 54;
    const slabH = 0.22;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(slabW, slabH, slabW), mat);
    mesh.position.set(cx, slabH / 2, cz);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.physics.createStaticBox(cx, slabH / 2, cz, slabW / 2, slabH / 2, slabW / 2, 0, 0, 0.9);
  }

  private buildParkBlock(cx: number, cz: number, sidewalkMat: THREE.Material): void {
    this.buildBlockSidewalk(cx, cz, sidewalkMat);
    const grass = new THREE.Mesh(
      new THREE.BoxGeometry(46, 0.08, 46),
      new THREE.MeshStandardMaterial({ color: 0x38663d, roughness: 0.95 })
    );
    grass.position.set(cx, 0.24, cz);
    grass.receiveShadow = true;
    this.scene.add(grass);

    const stone = new THREE.MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.78 });
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.2, 0.85, 24), stone);
    basin.position.set(cx, 0.65, cz);
    basin.castShadow = basin.receiveShadow = true;
    this.scene.add(basin);
    this.physics.createStaticBox(cx, 0.65, cz, 5.2, 0.45, 5.2);

    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(5.0, 5.0, 0.2, 24),
      new THREE.MeshPhysicalMaterial({
        color: 0x1fc7d4,
        roughness: 0.06,
        metalness: 0.1,
        clearcoat: 1,
        envMapIntensity: 1.8,
      })
    );
    water.position.set(cx, 0.98, cz);
    this.scene.add(water);

    const palmPts: Array<[number, number]> = [
      [-16, -16],
      [16, -16],
      [-16, 16],
      [16, 16],
      [0, -18],
      [0, 18],
      [-18, 0],
      [18, 0],
    ];
    for (const [ox, oz] of palmPts) {
      this.addRealisticPalmTree(cx + ox, cz + oz);
    }
  }

  private placePalmsAroundBlock(cx: number, cz: number): void {
    const spots: Array<[number, number]> = [
      [cx + 24.4, cz + 14],
      [cx - 24.4, cz - 14],
      [cx + 14, cz - 24.4],
      [cx - 14, cz + 24.4],
    ];
    for (const [tx, tz] of spots) {
      this.addRealisticPalmTree(tx, tz);
    }
  }

  /**
   * Realistic arched-trunk coastal palm tree with 13 feathered alpha-cutout fronds
   * (zero cartoon spheres!).
   */
  private addRealisticPalmTree(x: number, z: number): void {
    const g = new THREE.Group();
    const totalH = 8.2 + this.rand() * 4.2;
    const leanDir = this.rand() * Math.PI * 2;
    const leanAmount = 0.45 + this.rand() * 0.75;

    // 4 gently curved tapered trunk segments
    const segs = 4;
    let prevX = 0;
    let prevY = 0;
    let prevZ = 0;
    for (let s = 0; s < segs; s++) {
      const t1 = (s + 1) / segs;
      const nx = Math.cos(leanDir) * leanAmount * t1 * t1;
      const ny = totalH * t1;
      const nz = Math.sin(leanDir) * leanAmount * t1 * t1;

      const rBot = THREE.MathUtils.lerp(0.28, 0.14, s / segs);
      const rTop = THREE.MathUtils.lerp(0.28, 0.14, t1);
      const segLen = Math.hypot(nx - prevX, ny - prevY, nz - prevZ);
      const segMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(rTop, rBot, segLen + 0.08, 7),
        this.palmTrunkMat
      );
      segMesh.position.set((prevX + nx) / 2, (prevY + ny) / 2, (prevZ + nz) / 2);
      segMesh.lookAt(nx, ny + 100, nz); // orient along segment
      const dirVec = new THREE.Vector3(nx - prevX, ny - prevY, nz - prevZ).normalize();
      segMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirVec);
      segMesh.castShadow = true;
      g.add(segMesh);

      prevX = nx;
      prevY = ny;
      prevZ = nz;
    }

    // Crown of 13 layered feathered palm fronds
    const crown = new THREE.Group();
    crown.position.set(prevX, prevY, prevZ);
    for (let k = 0; k < 13; k++) {
      const frond = new THREE.Mesh(this.palmFrondGeo, this.palmFrondMat);
      const ang = (k / 13) * Math.PI * 2 + this.rand() * 0.2;
      const scale = 0.85 + (k % 3) * 0.14;
      frond.scale.setScalar(scale);
      frond.rotation.order = 'YXZ';
      frond.rotation.y = ang;
      frond.rotation.x = k < 5 ? -0.32 : 0.08 + (k % 2) * 0.18;
      frond.castShadow = true;
      crown.add(frond);
    }
    g.add(crown);

    g.position.set(x, 0.2, z);
    this.scene.add(g);
    this.physics.createStaticBox(x, totalH / 2, z, 0.26, totalH / 2, 0.26);
  }

  private buildArtDecoHotel(
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    facadeMat: THREE.MeshStandardMaterial,
    lobbyMat: THREE.Material,
    trimMat: THREE.Material,
    glassBalconyMat: THREE.Material,
    neonHex: number,
    title: string,
    sub: string,
    addPointLight: boolean
  ): void {
    const group = new THREE.Group();
    group.position.set(x, 0.22, z);

    // Street-level hospitality lobby with recessed glass storefront & café canopy awning
    const lobbyH = 4.4;
    const lobby = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, lobbyH, d + 0.4), lobbyMat);
    lobby.position.y = lobbyH / 2;
    lobby.castShadow = lobby.receiveShadow = true;
    group.add(lobby);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(w + 2.2, 0.35, d + 2.2), trimMat);
    canopy.position.y = lobbyH + 0.15;
    canopy.castShadow = true;
    group.add(canopy);

    // Main Art Deco tower shaft
    const bodyH = h - lobbyH;
    const bodyGeo = new THREE.BoxGeometry(w, bodyH, d);
    this.scaleBoxUVs(bodyGeo, w / 12, bodyH / 12);
    const body = new THREE.Mesh(bodyGeo, facadeMat);
    body.position.y = lobbyH + bodyH / 2;
    body.castShadow = body.receiveShadow = true;
    group.add(body);

    // Stepped Art Deco horizontal balconies + glass railings along upper floors
    const numBalc = Math.min(4, Math.floor(bodyH / 4.2));
    for (let b = 0; b < numBalc; b++) {
      const by = lobbyH + 3.2 + b * 4.0;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 1.4, 0.24, d + 1.4), trimMat);
      slab.position.y = by;
      slab.castShadow = true;
      group.add(slab);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(w + 1.32, 0.85, d + 1.32), glassBalconyMat);
      rail.position.y = by + 0.52;
      group.add(rail);
    }

    // Iconic Art Deco stepped crown parapet + vertical neon accent fins
    const crown = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 2.2, d * 0.78), trimMat);
    crown.position.y = h + 1.1;
    crown.castShadow = true;
    group.add(crown);

    const neonMat = new THREE.MeshStandardMaterial({
      color: neonHex,
      emissive: neonHex,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    this.neonMaterials.push(neonMat);

    // Glowing horizontal neon tubing around roof & canopy
    const roofNeon = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.24, d + 0.6), neonMat);
    roofNeon.position.y = h - 0.1;
    group.add(roofNeon);

    const canopyNeon = new THREE.Mesh(new THREE.BoxGeometry(w + 2.35, 0.16, d + 2.35), neonMat);
    canopyNeon.position.y = lobbyH + 0.18;
    group.add(canopyNeon);

    // Illuminated Art Deco Hotel Marquee Signboard
    const signTex = createNeonSignTexture(title, sub, `#${neonHex.toString(16).padStart(6, '0')}`, '#fff5fa');
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: 0xffffff,
      emissiveMap: signTex,
      emissiveIntensity: 0.9,
      roughness: 0.28,
    });
    this.neonMaterials.push(signMat);

    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(w * 0.68, 2.4, 0.35), signMat);
    signBoard.position.set(0, lobbyH + 1.5, d / 2 + 0.45);
    group.add(signBoard);

    const signBoardBack = signBoard.clone();
    signBoardBack.position.z = -(d / 2 + 0.45);
    signBoardBack.rotation.y = Math.PI;
    group.add(signBoardBack);

    if (addPointLight) {
      const pt = new THREE.PointLight(neonHex, 14, 24, 1.6);
      pt.position.set(0, lobbyH + 1.2, d / 2 + 2.2);
      group.add(pt);
      this.neonLights.push(pt);
    }

    this.scene.add(group);
    this.physics.createStaticBox(x, 0.22 + h / 2, z, (w + 0.8) / 2, h / 2, (d + 0.8) / 2);

    this.footprints.push({
      x,
      z,
      w: w + 1.2,
      d: d + 1.2,
      h,
      district: 'Ocean Drive',
      color: '#6b4c6e',
      label: title,
    });
  }

  private buildMiamiSkyscraper(
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    facadeMat: THREE.MeshStandardMaterial,
    lobbyMat: THREE.Material,
    trimMat: THREE.Material,
    metalMat: THREE.Material,
    glassBalconyMat: THREE.Material,
    neonHex: number,
    billboardTex: THREE.CanvasTexture | null
  ): void {
    const group = new THREE.Group();
    group.position.set(x, 0.22, z);

    const podiumH = 5.4;
    const podium = new THREE.Mesh(new THREE.BoxGeometry(w + 1.2, podiumH, d + 1.2), lobbyMat);
    podium.position.y = podiumH / 2;
    podium.castShadow = podium.receiveShadow = true;
    group.add(podium);

    const neonMat = new THREE.MeshStandardMaterial({
      color: neonHex,
      emissive: neonHex,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    });
    this.neonMaterials.push(neonMat);

    const neonBand = new THREE.Mesh(new THREE.BoxGeometry(w + 1.45, 0.28, d + 1.45), neonMat);
    neonBand.position.y = podiumH + 0.14;
    group.add(neonBand);

    // Main reflective glass curtain-wall shaft
    const mainH = h * 0.7;
    const mainGeo = new THREE.BoxGeometry(w, mainH, d);
    this.scaleBoxUVs(mainGeo, w / 16, mainH / 16);
    const mainMesh = new THREE.Mesh(mainGeo, facadeMat);
    mainMesh.position.y = podiumH + mainH / 2;
    mainMesh.castShadow = mainMesh.receiveShadow = true;
    group.add(mainMesh);

    // Recessed penthouse setback tier with glass terrace railing
    const topW = w * 0.72;
    const topD = d * 0.72;
    const topH = h * 0.3;
    const topGeo = new THREE.BoxGeometry(topW, topH, topD);
    this.scaleBoxUVs(topGeo, topW / 16, topH / 16);
    const topMesh = new THREE.Mesh(topGeo, facadeMat);
    topMesh.position.y = podiumH + mainH + topH / 2;
    topMesh.castShadow = topMesh.receiveShadow = true;
    group.add(topMesh);

    const terraceRail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.15, 1.1, d + 0.15), glassBalconyMat);
    terraceRail.position.y = podiumH + mainH + 0.55;
    group.add(terraceRail);

    // Rooftop crown, mechanical penthouse, & aviation beacon
    const roofY = podiumH + mainH + topH;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(topW + 0.6, 0.9, topD + 0.6), trimMat);
    crown.position.y = roofY + 0.45;
    group.add(crown);

    const crownGlow = new THREE.Mesh(new THREE.BoxGeometry(topW + 0.72, 0.22, topD + 0.72), neonMat);
    crownGlow.position.y = roofY + 0.95;
    group.add(crownGlow);

    const hvac = new THREE.Mesh(new THREE.BoxGeometry(topW * 0.42, 2.4, topD * 0.38), metalMat);
    hvac.position.set(topW * 0.14, roofY + 1.8, -topD * 0.12);
    group.add(hvac);

    if (h > 46) {
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.24, 13, 6), metalMat);
      spire.position.set(-topW * 0.15, roofY + 7.0, topD * 0.15);
      group.add(spire);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), this.beaconMat);
      beacon.position.set(-topW * 0.15, roofY + 13.7, topD * 0.15);
      group.add(beacon);
    }

    // GTA 6 illuminated rooftop / mid-rise billboard
    if (billboardTex) {
      const bbMat = new THREE.MeshStandardMaterial({
        map: billboardTex,
        emissive: 0xffffff,
        emissiveMap: billboardTex,
        emissiveIntensity: 0.72,
        roughness: 0.3,
      });
      const bb = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 5.2, 0.4), bbMat);
      bb.position.set(0, podiumH + 3.4, d / 2 + 0.35);
      group.add(bb);
    }

    this.scene.add(group);
    this.physics.createStaticBox(x, 0.22 + (podiumH + mainH) / 2, z, (w + 1.0) / 2, (podiumH + mainH) / 2, (d + 1.0) / 2);

    this.footprints.push({
      x,
      z,
      w: w + 1.2,
      d: d + 1.2,
      h: roofY,
      district: 'Downtown Vice',
      color: '#345275',
    });
  }

  private scaleBoxUVs(geo: THREE.BoxGeometry, sx: number, sy: number): void {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
    }
  }

  private buildBeachAndHarbor(): void {
    // Sun-bleached Florida golden beach sand
    const sand = new THREE.Mesh(
      new THREE.PlaneGeometry(86, 480),
      new THREE.MeshStandardMaterial({ color: 0xe3cb9c, roughness: 0.94 })
    );
    sand.rotation.x = -Math.PI / 2;
    sand.position.set(228, 0.04, 0);
    sand.receiveShadow = true;
    this.scene.add(sand);

    // Coastal boardwalk promenade with realistic palm colonnade
    const boardwalk = new THREE.Mesh(
      new THREE.BoxGeometry(6.5, 0.24, 420),
      new THREE.MeshStandardMaterial({ color: 0x9c7b5c, roughness: 0.86 })
    );
    boardwalk.position.set(194, 0.12, 0);
    boardwalk.receiveShadow = true;
    this.scene.add(boardwalk);

    for (let z = -190; z <= 190; z += 20) {
      this.addRealisticPalmTree(199 + (this.rand() - 0.5) * 3, z);
    }

    // Tropical turquoise reflective Miami Ocean
    const oceanGeo = new THREE.PlaneGeometry(340, 820, 36, 56);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = new THREE.MeshPhysicalMaterial({
      color: 0x0a6c8c,
      roughness: 0.1,
      metalness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 2.2,
    });
    this.oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.oceanMesh.position.set(418, -0.35, 0);
    this.oceanMesh.receiveShadow = true;
    this.scene.add(this.oceanMesh);

    // Wooden Harbor Pier + Mega Stunt Ramp over ocean
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5a3f, roughness: 0.88 });
    const pier = new THREE.Mesh(new THREE.BoxGeometry(62, 1.2, 16), woodMat);
    pier.position.set(224, 0.65, 108);
    pier.castShadow = pier.receiveShadow = true;
    this.scene.add(pier);
    this.physics.createStaticBox(224, 0.65, 108, 31, 0.6, 8);

    this.addStuntRamp('海滩栈桥起飞坡道', 248, 108, 12, 16, 4.4, Math.PI / 2, 0.65);
  }

  private buildFreewayAndStuntPark(): void {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x787d87, roughness: 0.86 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xc2c6cc, roughness: 0.6, metalness: 0.38 });

    const deckY = 6.2;
    const deckLen = 96;
    const deckW = 14;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 0.9, deckW), concreteMat);
    deck.position.set(-36, deckY, -108);
    deck.castShadow = deck.receiveShadow = true;
    this.scene.add(deck);
    this.physics.createStaticBox(-36, deckY, -108, deckLen / 2, 0.45, deckW / 2);

    for (const sz of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 0.95, 0.45), railMat);
      rail.position.set(-36, deckY + 0.85, -108 + sz * (deckW / 2 - 0.25));
      rail.castShadow = true;
      this.scene.add(rail);
      this.physics.createStaticBox(-36, deckY + 0.85, -108 + sz * (deckW / 2 - 0.25), deckLen / 2, 0.48, 0.24);
    }

    for (const px of [-76, -36, 4]) {
      for (const sz of [-5, 5]) {
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, deckY, 12), concreteMat);
        pillar.position.set(px, deckY / 2, -108 + sz);
        pillar.castShadow = pillar.receiveShadow = true;
        this.scene.add(pillar);
        this.physics.createStaticBox(px, deckY / 2, -108 + sz, 0.9, deckY / 2, 0.9);
      }
    }

    this.addDriveRamp(-104, -108, 13.5, 42, deckY + 0.4, Math.PI / 2);
    this.addDriveRamp(32, -108, 13.5, 42, deckY + 0.4, -Math.PI / 2);

    // West Stunt Arena
    const arenaFloor = new THREE.Mesh(
      new THREE.BoxGeometry(56, 0.2, 56),
      new THREE.MeshStandardMaterial({ color: 0x353b47, roughness: 0.86 })
    );
    arenaFloor.position.set(-144, 0.1, -72);
    arenaFloor.receiveShadow = true;
    this.scene.add(arenaFloor);

    this.addStuntRamp('市中心飞跃跳台', 0, -14, 11, 16, 4.2, 0);
    this.addStuntRamp('特技场大飞跃', -154, -72, 12, 18, 5.2, 0);
    this.addStuntRamp('特技场双桶滚坡道', -132, -72, 9, 15, 4.5, Math.PI);
    this.addStuntRamp('海洋大道特技台', 108, 36, 10, 15, 3.8, -Math.PI / 2);
    this.addStuntRamp('南湾大桥飞跃坡', -36, 144, 11, 16, 4.4, Math.PI / 2);
  }

  private addDriveRamp(x: number, z: number, width: number, length: number, height: number, yaw: number): void {
    const angle = Math.atan2(height, length);
    const hyp = Math.hypot(length, height);
    const mat = new THREE.MeshStandardMaterial({ color: 0x454954, roughness: 0.85 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.8, hyp), mat);
    mesh.position.set(x, height / 2 - 0.35, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    mesh.rotation.x = -angle;
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.physics.createStaticBox(x, height / 2 - 0.35, z, width / 2, 0.4, hyp / 2, yaw, -angle, 1.0);
  }

  private addStuntRamp(
    name: string,
    x: number,
    z: number,
    width: number,
    length: number,
    height: number,
    yaw: number,
    baseY = 0
  ): void {
    const tex = createRampStripeTexture(this.renderer);
    const rampMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.14 });
    const sideMat = new THREE.MeshStandardMaterial({ color: 0x222731, roughness: 0.85 });

    const angle = Math.atan2(height, length);
    const hyp = Math.hypot(length, height);

    const slope = new THREE.Mesh(new THREE.BoxGeometry(width, 0.6, hyp), rampMat);
    slope.position.set(x, baseY + height / 2 - 0.28, z);
    slope.rotation.order = 'YXZ';
    slope.rotation.y = yaw;
    slope.rotation.x = -angle;
    slope.castShadow = slope.receiveShadow = true;
    this.scene.add(slope);

    const backSupport = new THREE.Mesh(new THREE.BoxGeometry(width - 0.4, height, 1.2), sideMat);
    backSupport.position.set(
      x + Math.sin(yaw) * (length * 0.46),
      baseY + height / 2,
      z + Math.cos(yaw) * (length * 0.46)
    );
    backSupport.rotation.y = yaw;
    backSupport.castShadow = true;
    this.scene.add(backSupport);

    this.physics.createStaticBox(
      x,
      baseY + height / 2 - 0.28,
      z,
      width / 2,
      0.3,
      hyp / 2,
      yaw,
      -angle,
      1.05
    );

    this.stuntRamps.push({ name, x, z, yaw });
  }

  private buildPayNSprayGarage(): void {
    const gx = 10;
    const gz = 14;
    const group = new THREE.Group();
    group.position.set(gx, 0.22, gz);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x2b3240, roughness: 0.75, metalness: 0.22 });
    const trimBandMat = new THREE.MeshStandardMaterial({ color: 0xff5498, emissive: 0xff2b80, emissiveIntensity: 1.1 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x181d28, roughness: 0.52, metalness: 0.48 });

    const signTex = createNeonSignTexture("PAY 'N' SPRAY", 'FREE REPAIR · RESPRAY · CLEAR WANTED', '#38f7d9', '#ffbe3b');
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: 0xffffff,
      emissiveMap: signTex,
      emissiveIntensity: 0.95,
      roughness: 0.28,
    });

    for (const sx of [-5.8, 5.8]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(1.0, 5.2, 14), wallMat);
      sideWall.position.set(sx, 2.6, 0);
      sideWall.castShadow = sideWall.receiveShadow = true;
      group.add(sideWall);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.32, 14.08), trimBandMat);
      stripe.position.set(sx, 1.35, 0);
      group.add(stripe);

      this.physics.createStaticBox(gx + sx, 2.8, gz, 0.5, 2.6, 7);
    }

    const roof = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.95, 15), roofMat);
    roof.position.set(0, 5.5, 0);
    roof.castShadow = roof.receiveShadow = true;
    group.add(roof);

    for (const sz of [-7.6, 7.6]) {
      const sign = new THREE.Mesh(new THREE.BoxGeometry(11.4, 2.3, 0.35), signMat);
      sign.position.set(0, 6.8, sz);
      if (sz < 0) sign.rotation.y = Math.PI;
      group.add(sign);
    }

    this.garageRingMat = new THREE.MeshBasicMaterial({
      color: 0x38f7d9,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    const pad = new THREE.Mesh(new THREE.RingGeometry(3.2, 4.1, 40), this.garageRingMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.08;
    group.add(pad);

    this.scene.add(group);
    this.garages.push({ name: "Pay 'n' Spray 修车喷漆店", x: gx, z: gz, radius: 5.5 });
  }

  private buildDestructibleProps(): void {
    const glowTex = createSoftGlowTexture();
    this.lampGlowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffbf72,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2f3642, roughness: 0.42, metalness: 0.78 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff0c4,
      emissive: 0xffd578,
      emissiveIntensity: 2.2,
    });
    const hydrantMat = new THREE.MeshStandardMaterial({ color: 0xd92b2b, roughness: 0.38, metalness: 0.42 });
    const crateMat = new THREE.MeshStandardMaterial({ color: 0xb68148, roughness: 0.85 });
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xff5b1a, roughness: 0.45 });
    const coneStripe = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, emissive: 0x444444, roughness: 0.35 });
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x2665a8, roughness: 0.4, metalness: 0.65 });
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0xf4b62b, roughness: 0.6 });

    const lampCoords: Array<[number, number, number]> = [
      [25.6, -20, 0],
      [25.6, 20, 0],
      [46.4, -20, Math.PI],
      [46.4, 20, Math.PI],
      [-25.6, -20, Math.PI],
      [-25.6, 20, Math.PI],
      [-46.4, -20, 0],
      [-46.4, 20, 0],
      [25.6, -90, 0],
      [46.4, -90, Math.PI],
      [97.6, -20, 0],
      [97.6, 20, 0],
      [118.4, 20, Math.PI],
      [169.6, 40, 0],
      [169.6, 80, 0],
    ];
    for (const [lx, lz, yaw] of lampCoords) {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 6.2, 8), poleMat);
      pole.castShadow = true;
      g.add(pole);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.12, 0.12), poleMat);
      arm.position.set(0.9, 3.0, 0);
      g.add(arm);

      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.14, 0.32), bulbMat);
      lamp.position.set(1.75, 2.9, 0);
      g.add(lamp);

      const pool = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), this.lampGlowMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(1.75, -3.0, 0);
      pool.name = 'lampPool';
      g.add(pool);

      this.spawnDestructible('lamp', g, new THREE.Vector3(lx, 3.33, lz), [0.16, 3.1, 0.16], 24, yaw);
    }

    const hydrantCoords: Array<[number, number]> = [
      [25.6, 8],
      [46.4, -8],
      [-25.6, 10],
      [-46.4, -10],
      [97.6, 10],
      [118.4, -14],
      [25.6, -56],
      [-25.6, 56],
      [169.6, 18],
    ];
    for (const [hx, hz] of hydrantCoords) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.92, 10), hydrantMat);
      body.castShadow = true;
      g.add(body);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 8), hydrantMat);
      cap.position.y = 0.46;
      g.add(cap);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.56, 8), hydrantMat);
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.y = 0.18;
      g.add(nozzle);

      this.spawnDestructible('hydrant', g, new THREE.Vector3(hx, 0.69, hz), [0.24, 0.46, 0.24], 22, 0);
    }

    const crateStacks: Array<[number, number]> = [
      [-144, -52],
      [-126, -86],
      [14, -4],
      [88, 36],
      [188, 92],
    ];
    for (const [sx, sz] of crateStacks) {
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 3 - row; col++) {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), crateMat);
          mesh.castShadow = mesh.receiveShadow = true;
          const pos = new THREE.Vector3(sx + (col - (2 - row) * 0.5) * 1.18, 0.78 + row * 1.12, sz);
          this.spawnDestructible('crate', mesh, pos, [0.55, 0.55, 0.55], 16, 0);
        }
      }
    }

    for (let i = 0; i < 14; i++) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.55), coneMat);
      base.position.y = -0.34;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.72, 10), coneMat);
      cone.castShadow = true;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.16, 10), coneStripe);
      ring.position.y = 0.04;
      g.add(base, cone, ring);

      const cx = i < 7 ? -8 + i * 2.6 : -162 + (i - 7) * 3.0;
      const cz = i < 7 ? -26 : -62;
      this.spawnDestructible('cone', g, new THREE.Vector3(cx, 0.42, cz), [0.25, 0.38, 0.25], 4, 0);
    }

    for (let i = 0; i < 8; i++) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.1, 12), barrelMat);
      barrel.castShadow = barrel.receiveShadow = true;
      this.spawnDestructible(
        'barrel',
        barrel,
        new THREE.Vector3(-148 + (i % 4) * 1.1, 0.78 + Math.floor(i / 4) * 1.15, -86),
        [0.38, 0.55, 0.38],
        22,
        0
      );
    }

    for (let i = 0; i < 4; i++) {
      const barrier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 0.55), barrierMat);
      barrier.castShadow = barrier.receiveShadow = true;
      this.spawnDestructible(
        'barrier',
        barrier,
        new THREE.Vector3(10 + i * 3.2, 0.68, -28),
        [1.3, 0.45, 0.28],
        38,
        0
      );
    }
  }

  private spawnDestructible(
    kind: DestructibleProp['kind'],
    mesh: THREE.Object3D,
    pos: THREE.Vector3,
    halfExtents: [number, number, number],
    mass: number,
    yaw: number
  ): void {
    const { body, collider } = this.physics.createDynamicBox(pos, halfExtents, mass, 0.75, 0.2, yaw);
    mesh.position.copy(pos);
    mesh.rotation.y = yaw;
    this.scene.add(mesh);

    this.destructibles.push({
      id: this.nextPropId++,
      kind,
      mesh,
      body,
      collider,
      initialPos: pos.clone(),
      initialQuat: mesh.quaternion.clone(),
      smashed: false,
      sprayTimer: 0,
    });
  }

  public setTimePreset(preset: TimePreset): void {
    if (preset === 'sunset') this.hour = 17.65;
    else if (preset === 'noon') this.hour = 13.0;
    else if (preset === 'night') this.hour = 22.8;
    else this.hour = 6.35;
  }

  public cycleTimePreset(): TimePreset {
    if (this.hour >= 16 && this.hour < 20) {
      this.setTimePreset('night');
      return 'night';
    }
    if (this.hour >= 20 || this.hour < 5.5) {
      this.setTimePreset('dawn');
      return 'dawn';
    }
    if (this.hour >= 5.5 && this.hour < 10) {
      this.setTimePreset('noon');
      return 'noon';
    }
    this.setTimePreset('sunset');
    return 'sunset';
  }

  public getDistrictAt(x: number, z: number): string {
    if (x > 186) return 'VICE BEACH · 莱奥尼达海滩';
    if (x > 95) return 'OCEAN DRIVE · 海洋霓虹大道';
    if (x < -112 && z < -36 && z > -115) return 'WEST STUNT ARENA · 特技竞技场';
    if (z < -90 && x > -115 && x < 70) return 'NORTH FREEWAY · 北环高架';
    if (Math.abs(x) <= 84 && z <= 18) return 'DOWNTOWN VICE · 市中心金融区';
    if (x < -36 && z > 36) return 'GROVE PARK · 格罗夫棕榈公园';
    return 'STARLIGHT STRIP · 棕榈星光大道';
  }

  public updateAtmosphere(
    dt: number,
    focusPos: THREE.Vector3,
    camPos: THREE.Vector3,
    activeCarTransform: { pos: THREE.Vector3; forward: THREE.Vector3; right: THREE.Vector3 } | null
  ): void {
    if (this.autoCycleTime) {
      this.hour = (this.hour + dt * 0.035) % 24;
    }

    const sunAngle = ((this.hour - 12) * Math.PI) / 12;
    const elev = Math.cos(sunAngle);
    const day = THREE.MathUtils.clamp((elev + 0.18) * 2.6, 0, 1);
    const sunset = THREE.MathUtils.clamp(1 - Math.abs(elev - 0.08) * 2.4, 0, 1);
    this.nightFactor = 1 - day;

    const sunDir = new THREE.Vector3(
      Math.sin(sunAngle) * 0.85,
      Math.max(-0.2, elev),
      -Math.cos(sunAngle * 0.5) * 0.55
    ).normalize();

    const uniforms = (this.skyMesh.material as THREE.ShaderMaterial).uniforms;
    uniforms.uSunDir.value.copy(sunDir);
    uniforms.uSunIntensity.value = day;
    uniforms.uNight.value = this.nightFactor;
    uniforms.uTime.value = performance.now() * 0.001;

    const cTmp = new THREE.Color();
    const blendColor = (target: THREE.Color, nightHex: number, dayHex: number, duskHex: number) => {
      target.setHex(nightHex).lerp(cTmp.setHex(dayHex), day).lerp(cTmp.setHex(duskHex), sunset * 0.88);
    };

    // GTA 6 vibrant Miami color grading (turquoise day / coral-magenta sunset / neon indigo night)
    blendColor(uniforms.uTopColor.value, 0x060c22, 0x1e74cc, 0x2a316e);
    blendColor(uniforms.uMidColor.value, 0x12193b, 0x70bce8, 0xd86284);
    blendColor(uniforms.uHorizonColor.value, 0x1d2445, 0xc9e8ff, 0xffad70);

    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(uniforms.uHorizonColor.value);
    fog.density = THREE.MathUtils.lerp(0.0018, 0.0032, this.nightFactor);

    this.hemiLight.intensity = 0.48 + day * 0.88;
    blendColor(this.hemiLight.color, 0x526cb8, 0xe0f2ff, 0xffc6b8);
    this.hemiLight.groundColor.setHex(this.nightFactor > 0.5 ? 0x1d2038 : 0x5e5358);

    this.sunLight.intensity = 0.25 + day * 2.75;
    blendColor(this.sunLight.color, 0x7094e8, 0xfff5e4, 0xffa65c);
    this.sunLight.target.position.set(Math.round(focusPos.x), 0, Math.round(focusPos.z));
    this.sunLight.position.copy(sunDir).multiplyScalar(140);
    this.sunLight.position.y = Math.max(36, this.sunLight.position.y);
    this.sunLight.position.add(this.sunLight.target.position);

    this.scene.environmentIntensity = 0.42 + day * 0.72;

    const emis = 0.12 + this.nightFactor * 1.45 + sunset * 0.58;
    for (const mat of this.emissiveFacades) mat.emissiveIntensity = emis;

    const neonBoost = 0.85 + this.nightFactor * 1.65 + sunset * 0.8;
    for (const nm of this.neonMaterials) nm.emissiveIntensity = neonBoost;
    for (const nl of this.neonLights) nl.intensity = 4 + (this.nightFactor + sunset * 0.7) * 16;

    if (this.lampGlowMat) {
      this.lampGlowMat.opacity = Math.max(0.04, this.nightFactor * 0.72 + sunset * 0.3);
    }

    const t = performance.now() * 0.001;
    if (this.oceanMesh) this.oceanMesh.position.y = -0.35 + Math.sin(t * 1.4) * 0.14;
    if (this.beaconMat) this.beaconMat.emissiveIntensity = 1.2 + Math.abs(Math.sin(t * 2.6)) * 2.4;
    if (this.garageRingMat) this.garageRingMat.opacity = 0.5 + Math.sin(t * 3.5) * 0.25;

    // Alternating intersection traffic lights every 8 seconds
    const greenPhase = Math.floor(t / 8) % 2 === 0;
    if (this.trafficGreenMat && this.trafficRedMat) {
      this.trafficGreenMat.emissive.setHex(greenPhase ? 0x14e870 : 0xff1e2d);
      this.trafficGreenMat.color.setHex(greenPhase ? 0x22ff88 : 0xff2a3a);
      this.trafficRedMat.emissive.setHex(greenPhase ? 0xff1e2d : 0x14e870);
      this.trafficRedMat.color.setHex(greenPhase ? 0xff2a3a : 0x22ff88);
    }

    const hlOn = !!activeCarTransform && (this.nightFactor > 0.18 || sunset > 0.35);
    const hlIntensity = hlOn ? 46 * Math.max(this.nightFactor, sunset * 0.45) : 0;
    this.headlightLeft.intensity = hlIntensity;
    this.headlightRight.intensity = hlIntensity;
    if (hlOn && activeCarTransform) {
      const { pos, forward, right } = activeCarTransform;
      const base = pos.clone().addScaledVector(forward, 2.2);
      base.y += 0.65;
      const target = pos.clone().addScaledVector(forward, 28);
      target.y = Math.max(0, pos.y - 0.8);

      this.headlightLeft.position.copy(base).addScaledVector(right, 0.72);
      this.headlightLeft.target.position.copy(target).addScaledVector(right, 1.4);
      this.headlightRight.position.copy(base).addScaledVector(right, -0.72);
      this.headlightRight.target.position.copy(target).addScaledVector(right, -1.4);
    }

    this.skyMesh.position.copy(camPos);
  }

  public syncDestructibles(dt: number, onSmash: (prop: DestructibleProp, pos: THREE.Vector3) => void): void {
    const tmpQ = new THREE.Quaternion();
    const tmpP = new THREE.Vector3();
    for (const p of this.destructibles) {
      const tr = p.body.translation();
      const rot = p.body.rotation();
      tmpP.set(tr.x, tr.y, tr.z);
      tmpQ.set(rot.x, rot.y, rot.z, rot.w);
      p.mesh.position.copy(tmpP);
      p.mesh.quaternion.copy(tmpQ);

      if (!p.smashed) {
        const moved = tmpP.distanceToSquared(p.initialPos);
        const tilted = p.initialQuat.angleTo(tmpQ);
        if (moved > 1.1 || tilted > 0.52) {
          p.smashed = true;
          if (p.kind === 'hydrant') p.sprayTimer = 8.0;
          if (p.kind === 'lamp') {
            const pool = p.mesh.getObjectByName('lampPool');
            if (pool) pool.visible = false;
            p.body.setAngularDamping(0.15);
            p.body.setLinearDamping(0.12);
          }
          onSmash(p, tmpP.clone());
        }
      } else if (p.sprayTimer > 0) {
        p.sprayTimer = Math.max(0, p.sprayTimer - dt);
      }
    }
  }
}
