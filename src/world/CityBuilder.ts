import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type {
  BuildingFootprint,
  DestructibleProp,
  GarageZone,
  ShopZone,
  StuntRampInfo,
  TimePreset,
} from '../types';
import {
  createArtDecoFacadePBR,
  createAsphaltPBR,
  createBillboardTexture,
  createCloudNoiseTexture,
  createNeonSignTexture,
  createPalmFrondTexture,
  createRampStripeTexture,
  createSidewalkPBR,
  createSkylinePanoramaTexture,
  createSkyscraperFacadePBR,
  createSoftGlowTexture,
  createStorefrontPBR,
  createVerticalMarqueeTexture,
} from './ProceduralTextures';
import {
  CAUSEWAY_Z,
  WATER_LEVEL,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  getBiomeAt,
  getTerrainHeight,
  queryMountainRoad,
} from './TerrainHeight';
import { LeonidaBiomesBuilder } from './LeonidaBiomes';
import { BuildingInteriors } from './BuildingInteriors';
import { WeatherCycle } from './WeatherCycle';
import { StormEffects } from './StormEffects';

export const ROAD_COORDS = [-180, -108, -36, 36, 108, 180];
export const BLOCK_SIZE = 72;
export const WORLD_HALF = 360;

export interface LandmarkStop {
  name: string;
  district: string;
  x: number;
  z: number;
  icon: 'hotel' | 'downtown' | 'beach' | 'garage' | 'stunt' | 'park' | 'mountain' | 'island' | 'swamp' | 'port';
}

export const LANDMARKS: LandmarkStop[] = [
  { name: '海洋大道 · Ocean View 酒店', district: 'Ocean Drive', x: 144, z: 36, icon: 'hotel' },
  { name: 'Pegassi 旋转豪宅大厦', district: 'Downtown Vice', x: 86, z: 26, icon: 'downtown' },
  { name: '卡拉加山 · VICE CITY 观景台', district: 'Mount Kalaga', x: -78, z: -294, icon: 'mountain' },
  { name: 'VICE CITY 山坡巨型地标', district: 'Mount Kalaga', x: 46, z: -218, icon: 'mountain' },
  { name: '莱奥尼达礁岛 · 霓虹大桥 & 安全屋', district: 'Leonida Keys', x: 378, z: 36, icon: 'island' },
  { name: '草河湿地 · 气垫船木屋码头', district: 'Grassrivers', x: -276, z: 108, icon: 'swamp' },
  { name: '格尔霍恩港 · Starlet 汽车旅馆', district: 'Port Gellhorn', x: -136, z: 248, icon: 'port' },
  { name: '格尔霍恩集装箱货运码头', district: 'Port Gellhorn', x: 52, z: 248, icon: 'port' },
  { name: '威斯海滩 · 救生塔与栈桥', district: 'Vice Beach', x: 202, z: 70, icon: 'beach' },
  { name: "Pay 'n' Spray 喷漆改装店", district: 'Palm Strip', x: 10, z: 14, icon: 'garage' },
  { name: '西岸特技竞技场', district: 'Stunt Arena', x: -144, z: -72, icon: 'stunt' },
  { name: '格罗夫棕榈公园', district: 'Grove Park', x: -72, z: 72, icon: 'park' },
];

export class CityBuilder {
  readonly interiors: BuildingInteriors;
  readonly weather = new WeatherCycle();
  storm!: StormEffects;
  public footprints: BuildingFootprint[] = [];
  public destructibles: DestructibleProp[] = [];
  public stuntRamps: StuntRampInfo[] = [];
  public garages: GarageZone[] = [];
  public shops: ShopZone[] = [];
  public roadNodes: number[] = ROAD_COORDS;

  public sunLight!: THREE.DirectionalLight;
  public hemiLight!: THREE.HemisphereLight;
  public skyMesh!: THREE.Mesh;
  public oceanMesh!: THREE.Mesh;
  public headlightLeft!: THREE.SpotLight;
  public headlightRight!: THREE.SpotLight;
  public biomes!: LeonidaBiomesBuilder;

  private skyUniforms!: Record<string, THREE.IUniform>;
  private waterUniforms!: Record<string, THREE.IUniform>;
  private roadShaderUniforms: Record<string, THREE.IUniform> = {
    uSunDir: { value: new THREE.Vector3(0.4, 0.25, -0.85).normalize() },
    uSkyHorizon: { value: new THREE.Color(0xffb074) },
    uDaylight: { value: 0.7 },
    uNight: { value: 0.3 },
    uSunset: { value: 0.85 },
  };

  private emissiveFacades: THREE.MeshStandardMaterial[] = [];
  private neonMaterials: THREE.MeshStandardMaterial[] = [];
  private neonLights: THREE.PointLight[] = [];
  private lampGlowMat!: THREE.MeshBasicMaterial;
  private beaconMat!: THREE.MeshStandardMaterial;
  private garageRingMat!: THREE.MeshBasicMaterial;
  private shopRingMats: THREE.MeshBasicMaterial[] = [];
  private palmFrondMat!: THREE.MeshStandardMaterial;
  private palmFrondGeo!: THREE.BufferGeometry;
  private palmTrunkMat!: THREE.MeshStandardMaterial;
  private palmTrunkMatrices: THREE.Matrix4[] = [];
  private palmFrondMatrices: THREE.Matrix4[] = [];
  private trafficGreenMat!: THREE.MeshStandardMaterial;
  private trafficRedMat!: THREE.MeshStandardMaterial;

  public hour = 17.68; // Signature GTA 6 Coral-Violet Magic Hour Vice City sunset!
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
    this.interiors = new BuildingInteriors(scene, physics);
    let s = 6062026;
    this.rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  public build(): void {
    this.storm = new StormEffects(this.scene);
    Object.assign(this.roadShaderUniforms, this.storm.uniforms);
    this.setupAtmosphere();
    this.prepareFoliageAssets();
    this.buildMultiBiomeTerrainAndRoads();
    this.buildUnifiedOceanAndBayWater();
    this.buildTrafficSignals();
    this.buildDistricts();
    this.buildBeachBoardwalkAndPier();
    this.buildFreewayAndStuntPark();
    this.buildPayNSprayGarage();
    this.buildInteractiveShops();
    this.buildDestructibleProps();

    // Build all rich GTA 6 outer Leonida biomes
    this.biomes = new LeonidaBiomesBuilder({
      scene: this.scene,
      renderer: this.renderer,
      physics: this.physics,
      rand: this.rand,
      neonMaterials: this.neonMaterials,
      neonLights: this.neonLights,
      footprints: this.footprints,
      interiors: this.interiors,
      stuntRamps: this.stuntRamps,
      wetAsphalt: (material) => this.enhanceWetNeonRoadMaterial(material),
      addPalmTree: (x, z, yOverride) => this.addRealisticPalmTree(x, z, yOverride),
      addStuntRamp: (name, x, z, w, l, h, yaw, baseY) => this.addStuntRamp(name, x, z, w, l, h, yaw, baseY),
    });
    this.biomes.buildAll();
    this.interiors.finish();

    // Flush ALL ~110 palm trees across every biome into just 2 InstancedMesh draw calls!
    this.flushInstancedPalms();

    this.updateAtmosphere(0, new THREE.Vector3(36, 0, 16), new THREE.Vector3(36, 5, 28), null);
  }

  private setupAtmosphere(): void {
    if (this.envMap) {
      this.scene.environment = this.envMap;
    }

    // Humid tropical coastal atmospheric haze
    this.scene.fog = new THREE.FogExp2(0xe69285, 0.00145);

    this.hemiLight = new THREE.HemisphereLight(0xffd2be, 0x3b4468, 1.08);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffb676, 3.0);
    this.sunLight.castShadow = true;
    // Crisp 1024 shadow map over a tight 68m radius = sharper texels + 4x fewer shadow pixels!
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.left = -68;
    this.sunLight.shadow.camera.right = 68;
    this.sunLight.shadow.camera.top = 68;
    this.sunLight.shadow.camera.bottom = -68;
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 260;
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.045;
    this.scene.add(this.sunLight, this.sunLight.target);

    this.headlightLeft = new THREE.SpotLight(0xfff1d2, 0, 58, 0.52, 0.68, 1.45);
    this.headlightRight = new THREE.SpotLight(0xfff1d2, 0, 58, 0.52, 0.68, 1.45);
    this.scene.add(
      this.headlightLeft,
      this.headlightLeft.target,
      this.headlightRight,
      this.headlightRight.target
    );

    const cloudTex = createCloudNoiseTexture();
    const skylineTex = createSkylinePanoramaTexture();

    this.skyUniforms = {
      ...this.storm.uniforms,
      uTopColor: { value: new THREE.Color(0x283270) },
      uMidColor: { value: new THREE.Color(0xd86688) },
      uHorizonColor: { value: new THREE.Color(0xffac72) },
      uSunDir: { value: new THREE.Vector3(0.45, 0.18, -0.88).normalize() },
      uSunIntensity: { value: 1.0 },
      uSunset: { value: 0.85 },
      uNight: { value: 0.0 },
      uTime: { value: 0.0 },
      uClouds: { value: cloudTex },
      uSkyline: { value: skylineTex },
    };

    // GTA 6 Leonida Volumetric Cumulus Sky + 360° Neon-Crowned Distant Bay Skyline
    const skyGeo = new THREE.SphereGeometry(980, 48, 28);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position.z = gl_Position.w;
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform float uSunIntensity;
        uniform float uSunset;
        uniform float uNight;
        uniform float uTime;
        uniform sampler2D uClouds;
        uniform sampler2D uSkyline;
        uniform float uStorm, uFlash;
        uniform sampler2D uBolt;
        uniform vec2 uBoltDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 sunN = normalize(uSunDir);
          float sunDot = max(dot(d, sunN), 0.0);

          // Rich multi-stop GTA 6 sky gradient (azure midday / coral-violet magic hour / teal-indigo night)
          vec3 lower = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.23, h));
          vec3 col = mix(lower, uTopColor, smoothstep(0.16, 0.72, h));

          // Warm tropical sunset atmospheric scattering halo
          float sunsetBloom = pow(sunDot, 7.5) * (0.45 * uSunIntensity + 0.55 * uSunset);
          col += vec3(1.0, 0.44, 0.24) * sunsetBloom * (1. - uStorm);

          // Billowing multi-octave Florida cumulus clouds (matching Vice_City_01 / Leonida_Keys_01 / SQUALO_01!)
          if (d.y > 0.012) {
            vec2 cuv = d.xz * (0.115 / (h + 0.065)) + vec2(uTime * 0.0022 + 0.14, 0.06);
            float n1 = texture2D(uClouds, cuv).r;
            float n2 = texture2D(uClouds, cuv * 3.15 - vec2(uTime * 0.001, 0.0)).r;
            float n = n1 * 0.68 + n2 * 0.32;
            float cover = smoothstep(0.41, 0.61, n) * smoothstep(0.015, 0.14, h) * (1.0 - smoothstep(0.74, 0.96, h));

            // Cloud shading: bright sunlit white-gold tops, cool lavender/mauve shadowed undersides!
            vec3 dayCloud = mix(vec3(0.72, 0.82, 0.94), vec3(1.0, 0.99, 0.96), smoothstep(0.42, 0.76, n));
            vec3 duskCloud = mix(vec3(0.36, 0.22, 0.46), vec3(1.0, 0.68, 0.54), smoothstep(0.43, 0.74, n));
            vec3 nightCloud = vec3(0.08, 0.12, 0.22);
            vec3 cloudCol = mix(nightCloud, dayCloud, uSunIntensity);
            cloudCol = mix(cloudCol, duskCloud, uSunset * 0.92);
            // Rim light facing the sun
            float rim = (1.0 - smoothstep(0.45, 0.63, n)) * pow(sunDot, 4.0);
            cloudCol += vec3(1.0, 0.64, 0.34) * rim * (0.72 * uSunset + 0.45 * uSunIntensity);

            vec3 cloudBank = mix(vec3(.012,.018,.047), vec3(.21,.29,.39), uSunIntensity);
            cloudBank *= .48 + smoothstep(.28,.76,n)*.92;
            cloudCol = mix(cloudCol, cloudBank, uStorm);
            cover = mix(cover, smoothstep(.012,.16,h)*(.64+.35*smoothstep(.27,.55,n)),uStorm);
            col = mix(col, cloudCol, cover * 0.88);

            // Crisp solar disc attenuated gently by clouds
            col += vec3(1.0, 0.68, 0.34) * pow(sunDot, 110.0) * (1.0 - cover * 0.65) * uSunIntensity * (1. - uStorm);
            col += vec3(1.75, 1.32, 0.88) * smoothstep(0.9988, 0.9994, sunDot) * (1.0 - cover * 0.55) * uSunIntensity * (1. - uStorm);
          }

          // Clear coastal night stars
          if (uNight > 0.18 && d.y > 0.1) {
            vec2 starUv = floor(d.xz / (d.y + 0.1) * 185.0);
            float st = step(0.9969, hash(starUv));
            col += vec3(0.84, 0.92, 1.0) * st * uNight * smoothstep(0.1, 0.4, d.y) * (1.-uStorm);
          }

          if (uFlash > 0. && d.y > 0.) {
            float alignment = max(0., dot(d.xz, uBoltDir));
            float side = dot(d.xz, vec2(uBoltDir.y,-uBoltDir.x));
            vec2 uv = vec2(.5 + side * 3.2, (d.y-.035)*2.05);
            float arc = 0.;
            if (alignment>.7 && abs(uv.x-.5)<.5 && abs(uv.y-.5)<.5) {
              arc = texture2D(uBolt, uv).a * smoothstep(0.,.12,uv.y)*(1.-smoothstep(.81,1.,uv.y));
            }
            col += vec3(.56,.71,1.) * uFlash * (.13+.58*pow(alignment,9.)+arc*3.);
          }

          // 360° Distant Bayfront Skyline with warm office windows & electric cyan/emerald rooftop crowns!
          if (d.y < 0.16 && d.y > -0.02) {
            float u = atan(d.x, d.z) / 6.2831853 + 0.5;
            vec4 b = texture2D(uSkyline, vec2(u, clamp(d.y * 6.4, 0.0, 1.0)));
            vec3 sil = mix(vec3(0.07, 0.08, 0.18), uHorizonColor * 0.72, b.r * 0.68 + 0.2 * uSunIntensity);
            float glowFactor = clamp(uNight * 1.15 + uSunset * 0.75, 0.0, 1.2);
            sil += vec3(1.0, 0.76, 0.42) * b.g * glowFactor;
            // Electric emerald-cyan / magenta rooftop crowns matching SQUALO_01.jpg!
            vec3 crownTint = mix(vec3(0.18, 0.95, 0.78), vec3(1.0, 0.22, 0.76), step(0.5, fract(u * 19.0)));
            sil += crownTint * b.b * glowFactor * 1.1;
            float horizonFade = smoothstep(-0.01, 0.008, d.y);
            col = mix(col, sil, b.a * horizonFade * 0.78);
          }

          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    // Draw behind opaque geometry; depth testing skips hidden sky fragments.
    this.skyMesh.renderOrder = 100;
    this.scene.add(this.skyMesh);
  }

  private prepareFoliageAssets(): void {
    const frondTex = createPalmFrondTexture();
    this.palmFrondMat = new THREE.MeshStandardMaterial({
      map: frondTex,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.66,
      metalness: 0.02,
      envMapIntensity: 0.75,
    });
    this.palmTrunkMat = new THREE.MeshStandardMaterial({
      color: 0x6b5644,
      roughness: 0.94,
    });

    const geo = new THREE.PlaneGeometry(1.75, 4.3, 2, 8);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const yOrig = pos.getY(i);
      const t = (yOrig + 2.15) / 4.3;
      const archY = Math.sin(t * Math.PI * 0.85) * 1.15 - t * t * 1.25;
      const forwardZ = t * 3.95;
      const vFold = -Math.abs(x) * 0.16;
      pos.setXYZ(i, x, archY + vFold, forwardZ);
    }
    geo.computeVertexNormals();
    this.palmFrondGeo = geo;
  }

  /**
   * Builds the continuous 3D multi-biome Leonida terrain mesh + exact Rapier3D Trimesh collider,
   * plus GTA 6 wet neon-reflecting street asphalt across Vice City!
   */
  private buildMultiBiomeTerrainAndRoads(): void {
    // 1. Continuous 3D Multi-Biome Terrain Mesh spanning X:[-360..470], Z:[-360..350]
    // 96x84 = ~16k tris -> fast Rapier3D trimesh raycasts & silky smooth terrain hills!
    const width = WORLD_MAX_X - WORLD_MIN_X + 20;
    const depth = WORLD_MAX_Z - WORLD_MIN_Z + 20;
    const centerX = (WORLD_MIN_X + WORLD_MAX_X) * 0.5;
    const centerZ = (WORLD_MIN_Z + WORLD_MAX_Z) * 0.5;
    const segX = 96;
    const segZ = 84;

    const terrainGeo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    terrainGeo.rotateX(-Math.PI / 2);
    terrainGeo.translate(centerX, 0, centerZ);

    const pos = terrainGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      pos.setY(i, getTerrainHeight(vx, vz));
    }
    terrainGeo.computeVertexNormals();

    // Rich biome vertex coloring (ivory sand, Mount Kalaga forest/rock cliffs, paved mountain road,
    // dark Grassrivers swamp peat, Port Gellhorn concrete harbor, urban base!)
    const norm = terrainGeo.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();

    const cUrban = new THREE.Color(0x464e44);
    const cSand = new THREE.Color(0xe6dbc2); // Bleached powdery Vice Beach ivory sand (Vice_City_05.jpg!)
    const cWetSand = new THREE.Color(0xb8a88a);
    const cSeabed = new THREE.Color(0x6ea69c);
    const cGrass = new THREE.Color(0x3a6434);
    const cHighGrass = new THREE.Color(0x2d4e29);
    const cRock = new THREE.Color(0x6e685f);
    const cSwamp = new THREE.Color(0x2e3b25);
    const cPort = new THREE.Color(0x6a6f75);
    const cMtnRoad = new THREE.Color(0x282b33);
    const cRoadLine = new THREE.Color(0xe2a82e);

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const ny = norm.getY(i);

      const biome = getBiomeAt(vx, vz);
      const grain = ((Math.sin(vx * 0.27 + vz * 0.19) * 0.5 + 0.5) - 0.5) * 0.06;

      if (vx >= -196 && vx <= 196 && vz >= -196 && vz <= 196) {
        c.copy(cUrban);
      } else if (biome === 'port_gellhorn' && vy > -0.3) {
        c.copy(cPort);
      } else if (biome === 'grassrivers') {
        c.copy(cSwamp).lerp(cGrass, THREE.MathUtils.clamp((vy + 0.6) * 0.85, 0, 1));
      } else if (biome === 'vice_beach' || biome === 'bay_water') {
        if (vy < -1.2) c.copy(cSeabed);
        else if (vy < -0.25) c.copy(cWetSand);
        else c.copy(cSand);
      } else if (biome === 'leonida_keys') {
        if (vy < -0.5) c.copy(cSeabed);
        else if (vy < 1.15) c.copy(cSand);
        else c.copy(cSand).lerp(cGrass, THREE.MathUtils.clamp((vy - 1.15) * 0.55, 0, 0.85));
      } else {
        // Mount Kalaga National Park: lush forest slopes + exposed granite rock on steep ridges!
        const rockSlope = THREE.MathUtils.clamp((0.86 - ny) * 4.5, 0, 1);
        c.copy(cGrass).lerp(cHighGrass, THREE.MathUtils.clamp(vy / 26, 0, 1));
        c.lerp(cRock, rockSlope);

        // Seamless painted winding Mount Kalaga scenic highway right on the 3D terrain!
        const rInfo = queryMountainRoad(vx, vz);
        if (rInfo.dist < 7.6) {
          const asphaltT = 1 - THREE.MathUtils.smoothstep(rInfo.dist, 5.8, 7.6);
          c.lerp(cMtnRoad, asphaltT);
          if (rInfo.dist < 0.95) {
            c.lerp(cRoadLine, 0.55);
          }
        }
      }

      c.offsetHSL(0, 0, grain);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.scene.add(terrainMesh);

    // Exact Rapier3D static trimesh physics collider matching EVERY mountain, slope, beach, and island!
    this.physics.terrainCollider = this.physics.createTerrainTrimesh(terrainGeo, 1.0);
    // Dedicated seamless flat cuboid collider across the urban basin [-196..196] at y=+0.002
    // so 250 km/h supercar wheels NEVER snag on internal trimesh triangle edges on city avenues!
    this.physics.createStaticBox(0, -0.498, 0, 196, 0.5, 196, 0, 0, 1.0);
    // Deep submarine safety catch plane below seabed so nothing ever drops to -Infinity
    this.physics.createStaticBox(centerX, -5.5, centerZ, width * 0.6, 1.0, depth * 0.6);

    // 2. GTA 6 Wet Neon-Reflecting Asphalt Shader (VAPID_STANIER_01.jpg + VINTAGE_VICE_CITY_PACK_01.jpg!)
    const roadPBR = createAsphaltPBR(this.renderer, 26);
    const roadMat = this.enhanceWetNeonRoadMaterial(
      new THREE.MeshStandardMaterial({
        map: roadPBR.map,
        roughnessMap: roadPBR.roughnessMap,
        bumpMap: roadPBR.bumpMap,
        bumpScale: 0.04,
        roughness: 1.0,
        metalness: 0.05,
        envMapIntensity: 1.05,
      })
    );

    const interMat = this.enhanceWetNeonRoadMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x252831,
        roughness: 0.82,
        metalness: 0.05,
        envMapIntensity: 0.8,
      })
    );

    const roadW = 16;
    const roadLen = 396;
    const roadGeoNS = new THREE.PlaneGeometry(roadW, roadLen);
    roadGeoNS.rotateX(-Math.PI / 2);

    const interGeo = new THREE.PlaneGeometry(roadW, roadW);
    interGeo.rotateX(-Math.PI / 2);
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xeae5d6, roughness: 0.78 });
    const stripeGeo = new THREE.BoxGeometry(0.76, 0.02, 2.3);

    // Batch ALL 36 intersections + ALL 576 crosswalk stripes into just 2 InstancedMeshes (saves 610 draw calls!)
    const interMatrices: THREE.Matrix4[] = [];
    const stripeMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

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
        dummy.position.set(r, 0.032, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        interMatrices.push(dummy.matrix.clone());

        for (let k = -6; k <= 6; k += 1.75) {
          for (const side of [-1, 1]) {
            dummy.position.set(r + k, 0.04, z + side * 7.6);
            dummy.rotation.set(0, 0, 0);
            dummy.updateMatrix();
            stripeMatrices.push(dummy.matrix.clone());

            dummy.position.set(r + side * 7.6, 0.04, z + k);
            dummy.rotation.set(0, Math.PI / 2, 0);
            dummy.updateMatrix();
            stripeMatrices.push(dummy.matrix.clone());
          }
        }
      }
    }

    const interInst = new THREE.InstancedMesh(interGeo, interMat, interMatrices.length);
    interInst.receiveShadow = true;
    interMatrices.forEach((m, i) => interInst.setMatrixAt(i, m));
    this.scene.add(interInst);

    const stripeInst = new THREE.InstancedMesh(stripeGeo, stripeMat, stripeMatrices.length);
    stripeInst.receiveShadow = true;
    stripeMatrices.forEach((m, i) => stripeInst.setMatrixAt(i, m));
    this.scene.add(stripeInst);

    // Invisible outer world boundary cushions around the huge 820m x 700m Leonida map
    this.physics.createStaticBox(centerX, 15, WORLD_MIN_Z - 6, width * 0.55, 25, 2);
    this.physics.createStaticBox(centerX, 15, WORLD_MAX_Z + 6, width * 0.55, 25, 2);
    this.physics.createStaticBox(WORLD_MIN_X - 6, 15, centerZ, 2, 25, depth * 0.55);
    this.physics.createStaticBox(WORLD_MAX_X + 6, 15, centerZ, 2, 25, depth * 0.55);
  }

  /**
   * Injects GTA 6 post-rain Fresnel sky reflections + golden sunset specular streaks +
   * saturated pink/cyan/amber neon road scatter into our PBR asphalt material!
   */
  private enhanceWetNeonRoadMaterial(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    const uniforms = this.roadShaderUniforms;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader =
        'varying vec3 vStreetPos;\n' +
        shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `
          #include <worldpos_vertex>
          vec4 roadVertex = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            roadVertex = instanceMatrix * roadVertex;
          #endif
          vStreetPos = (modelMatrix * roadVertex).xyz;
          `
        );
      shader.fragmentShader =
        `
        varying vec3 vStreetPos;
        uniform vec3 uSunDir;
        uniform vec3 uSkyHorizon;
        uniform float uDaylight;
        uniform float uNight;
        uniform float uSunset;
        uniform float uWetness, uRain, uStorm, uFlash, uWeatherTime;
        float streetHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float streetNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(streetHash(i), streetHash(i + vec2(1.0, 0.0)), u.x),
            mix(streetHash(i + vec2(0.0, 1.0)), streetHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        ` +
        shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `
          #include <roughnessmap_fragment>
          float wNoise = streetNoise(vStreetPos.xz * 0.075) * 0.62 + streetNoise(vStreetPos.xz * 0.21 + 3.1) * 0.38;
          // Puddles retreat to depressions first. Keep road paint legible at full saturation.
          float puddle = smoothstep(.64, .86, wNoise + .32*uWetness) * uWetness;
          float wet = .35*uWetness + .65*puddle;
          diffuseColor.rgb *= 1. - wet * .33;
          roughnessFactor = mix(roughnessFactor, .15, wet * .88);
          `
        ).replace(
          '#include <opaque_fragment>',
          `
          vec3 vDir = normalize(cameraPosition - vStreetPos);
          float fresnel = pow(1.0 - clamp(vDir.y,0.,1.), 3.4);
          float sheen = .06 + smoothstep(.42,.72,wNoise)*.09 + wet*.95;

          // Grazing sky reflection & directional golden sunset specular streak
          float sunSpec = pow(max(dot(reflect(-vDir, vec3(0.0, 1.0, 0.0)), normalize(uSunDir)), 0.0), 46.0);
          vec3 roadGlow = uSkyHorizon * sheen * (fresnel*.39 + sunSpec * (.48*uDaylight + .72*uSunset)*(1.-uStorm));
          roadGlow += vec3(.44,.61,.98) * uFlash * sheen * (.06+.39*fresnel);

          // Saturated GTA 6 Ocean Drive & Downtown neon reflections bleeding on wet asphalt at twilight/night!
          vec2 cell = mod(vStreetPos.xz, 72.0) - 36.0;
          vec2 side = abs(cell);
          float curbProx = smoothstep(0.8, 7.6, min(side.x, side.y));
          float along = side.x > side.y ? vStreetPos.x : vStreetPos.z;
          float lateral = side.x > side.y ? cell.y : cell.x;
          float bandIdx = sin(floor((along+8.)/18.)*6.7 + sign(lateral)*2.3);
          vec3 neonPink = vec3(1.0, 0.14, 0.56);
          vec3 neonCyan = vec3(0.05, 0.88, 0.96);
          vec3 neonAmber = vec3(1.0, 0.66, 0.16);
          vec3 neonCol = mix(neonCyan, neonPink, 0.5 + 0.5 * bandIdx);
          neonCol = mix(neonCol, neonAmber, smoothstep(0.65, 0.95, sin(along * 0.13 + 1.2)));

          float oceanBoost = smoothstep(50.0, 130.0, vStreetPos.x) * 0.55 + 0.55;
          float neonStrength = clamp(uNight * .97 + uSunset * .56 + uStorm*.25, 0., 1.);
          float streak = .6 + .4 * sin(along*1.15 + wNoise*6.);
          if (uWetness > .005) {
            float warp = streetNoise(vec2(lateral*4.,along*18.))-.5;
            float band = abs(fract((lateral + warp*.72 + sin(along*.34)*.31)/3.4)-.5);
            streak += puddle * (1.-smoothstep(.015,.19,band)) * (1.2+warp);
          }
          roadGlow += neonCol * neonStrength * (.14+.86*curbProx) * sheen * (.24+.76*fresnel) * streak * oceanBoost;
          if (uRain > .02 && wet > .07 && vDir.y > .07) {
            vec2 q = mat2(.8, .6, -.6, .8) * vStreetPos.xz * 2.7;
            float seed = streetHash(floor(q));
            float age = fract(uWeatherTime*(1.2+seed*.8)+seed*30.)*1.65;
            float radius = length(fract(q)-.24-vec2(seed,fract(seed*141.))*.52);
            float ripple = 1.-smoothstep(.008,.057,abs(radius-age*(.17+.08*seed)));
            roadGlow += vec3(.21,.32,.45)*ripple*max(0.,1.-age)*uRain*wet*smoothstep(.07,.32,vDir.y);
          }
          outgoingLight += roadGlow;
          #include <opaque_fragment>
          `
        );
    };
    return mat;
  }

  /**
   * Unified GTA 6 Turquoise-to-Cobalt Bay Ocean & Grassrivers Marsh Water Shader
   * (Leonida_Keys_01.jpg + ULTIMATE_EDITION_SQUALO_01.jpg + Grassrivers_03.jpg!):
   * - Exact per-vertex depth from getTerrainHeight(x, z) -> translucent turquoise shallows (#25d6dc)
   *   transitioning to deep cobalt (#0b3c72), plus white shoreline foam!
   * - Swamp region (x < -195, z > -60) shifts smoothly to dark reflective emerald-peat Grassrivers water!
   * - Fresnel 360° skyline reflections, dual-layer animated wave ripples, sun glitter path, and
   *   hot-magenta under-bridge glow reflected right in the bay chop!
   */
  private buildUnifiedOceanAndBayWater(): void {
    const waterGeo = new THREE.PlaneGeometry(1480, 1360, 84, 76);
    waterGeo.rotateX(-Math.PI / 2);
    waterGeo.translate(90, 0, 0);

    const pos = waterGeo.attributes.position;
    const depths = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);
      const th = getTerrainHeight(wx, wz);
      depths[i] = WATER_LEVEL - th; // > 0 means submerged water depth in meters!
    }
    waterGeo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));

    // Prune triangles completely hidden under dry urban/mountain terrain (cuts ~60% water overdraw!)
    const rawIdx = waterGeo.index!.array;
    const keptIdx: number[] = [];
    for (let i = 0; i < rawIdx.length; i += 3) {
      const a = rawIdx[i];
      const b = rawIdx[i + 1];
      const c = rawIdx[i + 2];
      if (depths[a] > -0.35 || depths[b] > -0.35 || depths[c] > -0.35) {
        keptIdx.push(a, b, c);
      }
    }
    waterGeo.setIndex(keptIdx);

    this.waterUniforms = {
      uTime: { value: 0 },
      uSunDir: this.skyUniforms.uSunDir,
      uHorizon: this.skyUniforms.uHorizonColor,
      uTopColor: this.skyUniforms.uTopColor,
      uDaylight: this.skyUniforms.uSunIntensity,
      uSunset: this.skyUniforms.uSunset,
      uNight: this.skyUniforms.uNight,
      uClouds: this.skyUniforms.uClouds,
      uSkyline: this.skyUniforms.uSkyline,
    };

    const waterMat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      transparent: true,
      depthWrite: true,
      vertexShader: `
        attribute float aDepth;
        varying vec3 vWorld;
        varying float vDepth;
        uniform float uTime;
        void main() {
          vDepth = aDepth;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          // Subtle physical bay chop on open water (damped cleanly near shore & swamp)
          float waveAmp = smoothstep(0.3, 2.2, aDepth) * 0.11;
          wp.y += (sin(wp.x * 0.11 + uTime * 1.45) * 0.55 + cos(wp.z * 0.09 - uTime * 1.15) * 0.45) * waveAmp;
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorld;
        varying float vDepth;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uHorizon;
        uniform vec3 uTopColor;
        uniform float uDaylight;
        uniform float uSunset;
        uniform float uNight;
        uniform sampler2D uClouds;
        uniform sampler2D uSkyline;

        void main() {
          if (vDepth < -0.15) discard;

          vec3 viewVec = normalize(vWorld - cameraPosition);
          vec2 uvA = vWorld.xz * vec2(0.018, 0.026) + vec2(uTime * 0.016, -uTime * 0.012);
          vec2 uvB = vWorld.xz * vec2(0.044, 0.038) + vec2(-uTime * 0.022, uTime * 0.018);
          float rA = texture2D(uClouds, uvA).r - 0.5;
          float rB = texture2D(uClouds, uvB).r - 0.5;
          float ripple = rA * 0.62 + rB * 0.38;

          vec3 N = normalize(vec3(ripple * 0.34, 1.0, (rA - rB) * 0.34));
          vec3 refl = reflect(viewVec, N);
          float fresnel = clamp(0.08 + 0.92 * pow(1.0 - max(dot(-viewVec, N), 0.0), 3.6), 0.0, 1.0);

          // Biome check: Grassrivers western swamp vs tropical turquoise Vice Bay!
          float swampMask = smoothstep(192.0, 214.0, -vWorld.x) * smoothstep(-75.0, -30.0, vWorld.z) * (1.0 - smoothstep(225.0, 270.0, vWorld.z));

          // Depth-graded GTA 6 tropical turquoise shallows -> rich cerulean -> deep cobalt offshore!
          float depthT = smoothstep(0.05, 3.0, vDepth);
          vec3 shallowDay = vec3(0.14, 0.84, 0.85);
          vec3 deepDay = vec3(0.05, 0.25, 0.50);
          vec3 shallowNight = vec3(0.03, 0.14, 0.20);
          vec3 deepNight = vec3(0.02, 0.05, 0.14);

          vec3 oceanCol = mix(
            mix(shallowNight, deepNight, depthT),
            mix(shallowDay, deepDay, depthT),
            clamp(uDaylight + uSunset * 0.35, 0.0, 1.0)
          );
          vec3 swampCol = mix(vec3(0.03, 0.07, 0.05), vec3(0.08, 0.16, 0.10), uDaylight);
          vec3 waterBase = mix(oceanCol, swampCol, swampMask);

          // Sky + 360° Neon Skyline reflections in the choppy bay water!
          vec3 skyRefl = mix(uHorizon, uTopColor, smoothstep(0.0, 0.55, max(refl.y, 0.0)));
          float skyU = atan(refl.x, refl.z) / 6.2831853 + 0.5;
          vec4 b = texture2D(uSkyline, vec2(skyU, clamp(max(refl.y, 0.0) * 5.2, 0.0, 1.0)));
          float nightBoost = clamp(uNight * 1.15 + uSunset * 0.85, 0.0, 1.2);
          vec3 cityRefl = vec3(0.09, 0.07, 0.18) + b.g * vec3(1.0, 0.68, 0.34) * nightBoost + b.b * vec3(0.2, 0.95, 0.82) * nightBoost;
          vec3 envRefl = mix(skyRefl, cityRefl, b.a * 0.72);

          vec3 col = mix(waterBase, envRefl, fresnel * 0.76 + 0.12);

          // Hot-magenta reflection ribbon shimmering under the Leonida Keys Neon Causeway Bridge (z=36, x=220..350)!
          float bridgeX = smoothstep(214.0, 232.0, vWorld.x) * (1.0 - smoothstep(340.0, 358.0, vWorld.x));
          float bridgeZ = exp(-pow((vWorld.z - ${CAUSEWAY_Z.toFixed(1)}) / 19.0, 2.0));
          float bridgeGlow = bridgeX * bridgeZ * (0.35 + 0.65 * clamp(uNight + uSunset * 0.85, 0.0, 1.0));
          col += vec3(1.0, 0.14, 0.82) * bridgeGlow * (0.55 + 0.7 * max(0.0, ripple + 0.35)) * 0.78;

          // Blinding solar/sunset glitter path across wave facets
          vec3 sunN = normalize(uSunDir);
          float spec = pow(max(dot(refl, sunN), 0.0), 115.0);
          vec3 specCol = mix(vec3(1.0, 0.92, 0.76), vec3(1.0, 0.54, 0.28), uSunset);
          col += specCol * spec * (1.25 * uDaylight + 0.9 * uSunset);

          // Crisp animated white tropical surf foam hugging Vice Beach & Leonida Keys coastlines!
          float shoreWave = sin(vDepth * 14.0 - uTime * 2.6 + ripple * 6.0);
          float foamMask = (1.0 - smoothstep(0.02, 0.62, vDepth)) * smoothstep(0.0, 0.12, vDepth) * (1.0 - swampMask);
          float foamLine = foamMask * (0.58 + 0.42 * smoothstep(0.15, 0.85, shoreWave));
          vec3 foamCol = mix(vec3(0.45, 0.52, 0.66), vec3(0.96, 0.98, 1.0), clamp(uDaylight + uSunset * 0.4, 0.0, 1.0));
          col = mix(col, foamCol, clamp(foamLine, 0.0, 0.88));

          float alpha = smoothstep(-0.08, 0.22, vDepth);
          gl_FragColor = vec4(col, mix(0.84, 0.97, depthT) * alpha);
          #include <colorspace_fragment>
        }
      `,
    });

    this.oceanMesh = new THREE.Mesh(waterGeo, waterMat);
    this.oceanMesh.position.y = WATER_LEVEL;
    this.oceanMesh.renderOrder = 2;
    this.scene.add(this.oceanMesh);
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

    const intersections: Array<[number, number]> = [
      [36, 36],
      [36, -36],
      [-36, 36],
      [-36, -36],
      [108, 36],
      [108, -36],
      [36, 108],
      [108, 108],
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
        roughness: 0.52,
        metalness: 0.44,
        envMapIntensity: 1.65,
      });
      this.emissiveFacades.push(mat);
      return mat;
    });

    const artDecoSpecs = [
      { stucco: '#f2c6b6', trim: '#fff6eb', neon: 0xff3b94, title: 'OCEAN VIEW', sub: 'ART DECO HOTEL · VICE BEACH' },
      { stucco: '#c4e6dc', trim: '#f5fbf9', neon: 0x22f4d8, title: 'THE COLONY', sub: 'LOUNGE · ROOFTOP POOL' },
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

    const concreteTrim = new THREE.MeshStandardMaterial({ color: 0xe2d8cb, roughness: 0.8 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x222731, roughness: 0.42, metalness: 0.78 });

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
      envMapIntensity: 1.75,
    });

    // Vertical neon blade marquees for Ocean Drive & Starlight Strip (inspired by Vintage Vice City!)
    const verticalBladeMats = [
      ['OCEAN', '#ff3b98'],
      ['SURF', '#22f4d8'],
      ['VICE', '#ffbe3b'],
      ['CLUB', '#c066ff'],
      ['HOTEL', '#38bdf8'],
    ].map(([label, hex]) => {
      const tex = createVerticalMarqueeTexture(label, hex);
      const m = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: 1.15,
        roughness: 0.25,
      });
      this.neonMaterials.push(m);
      return m;
    });

    const neonAccents = [0xff4b9a, 0x28f5c4, 0xffbe3b, 0x38bdf8];

    const billboards = [
      createBillboardTexture('VISIT LEONIDA', 'MOUNT KALAGA · LEONIDA KEYS · VICE BEACH', '#ff4b9a', '#2c1c5a', '#ffbe3b'),
      createBillboardTexture('GROTTI EXOTICS', 'CLEARCOAT PERFECTION · OCEAN DRIVE', '#0b2239', '#0f5c78', '#38f7d9'),
      createBillboardTexture('SPRUNK EXTREME', 'THE ESSENCE OF LIFE · 24/7', '#0a3a24', '#168048', '#a3e635'),
      createBillboardTexture('OCEAN VIEW HOTEL', 'VINTAGE VICE NIGHTS · LIVE DJ TONIGHT', '#311042', '#9d174d', '#f9a8d4'),
    ];

    const blockCenters = [-144, -72, 0, 72, 144];
    let hotelIdx = 0;
    let bbIdx = 0;

    for (let bi = 0; bi < blockCenters.length; bi++) {
      for (let bj = 0; bj < blockCenters.length; bj++) {
        const cx = blockCenters[bi];
        const cz = blockCenters[bj];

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

        const isOceanDrive = bi >= 3;
        const isDowntown = Math.abs(cx) <= 72 && cz <= 0;

        // HERO LANDMARK #1: Pegassi Residences Curved Modernist Rotunda Tower (ULTIMATE_EDITION_GROTTI_CHEETAH_01.jpg!)
        if (bi === 3 && bj === 2) {
          this.buildPegassiRotundaTower(cx + 2, cz - 2, concreteTrim, glassBalconyMat, lobbyMats[0]);
          continue;
        }

        // HERO LANDMARK #2: Dedicated Flagship OCEAN VIEW HOTEL (VINTAGE_VICE_CITY_PACK_01.jpg!)
        if (bi === 4 && bj === 2) {
          this.buildHeroOceanViewHotel(cx, cz, artDecoMats[0], lobbyMats[0], concreteTrim, glassBalconyMat);
          continue;
        }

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
            const idx = hotelIdx++ % artDecoSpecs.length;
            const spec = artDecoSpecs[idx];
            const w = 18.5 + this.rand() * 3.5;
            const d = 18.5 + this.rand() * 3.5;
            const h = isOceanDrive ? 18 + this.rand() * 14 : 15 + this.rand() * 13;
            const addPointLight = isOceanDrive && si === 1 && bj % 2 === 0;
            const bladeMat = isOceanDrive || si === 2 ? verticalBladeMats[(bi + bj + si) % verticalBladeMats.length] : null;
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
              addPointLight,
              bladeMat
            );
          } else {
            const w = 18 + this.rand() * 4.5;
            const d = 18 + this.rand() * 4.5;
            const h = isDowntown ? 40 + this.rand() * 48 : 24 + this.rand() * 22;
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

  /**
   * Hero Architectural Centerpiece #1: Pegassi Residences Curved Modernist Rotunda Tower
   * Directly recreating ULTIMATE_EDITION_GROTTI_CHEETAH_01.jpg!
   */
  private buildPegassiRotundaTower(
    cx: number,
    cz: number,
    concreteTrim: THREE.Material,
    glassBalconyMat: THREE.Material,
    lobbyMat: THREE.Material
  ): void {
    const group = new THREE.Group();
    group.position.set(cx, 0.22, cz);

    const warmConcrete = new THREE.MeshStandardMaterial({
      color: 0xf0dcd0,
      roughness: 0.62,
      metalness: 0.06,
      envMapIntensity: 1.15,
    });
    const darkGlassCore = new THREE.MeshPhysicalMaterial({
      color: 0x203448,
      emissive: 0xffb878,
      emissiveIntensity: 0.22,
      roughness: 0.1,
      metalness: 0.35,
      clearcoat: 1.0,
      envMapIntensity: 1.9,
    });
    this.emissiveFacades.push(darkGlassCore);

    // Sleek circular podium & cantilevered sweeping concrete porte-cochere drive-through canopy
    // Open-ended outer glass cylinder + rooftop cap so upper floors inside have unobstructed views & stairwells!
    const core = new THREE.Mesh(new THREE.CylinderGeometry(13.5, 14.0, 28.8, 32, 1, true), darkGlassCore);
    core.position.y = 19.6;
    core.castShadow = core.receiveShadow = true;
    group.add(core);

    const roofCap = new THREE.Mesh(new THREE.CircleGeometry(13.6, 32), warmConcrete);
    roofCap.rotation.x = -Math.PI / 2;
    roofCap.position.y = 34.02;
    group.add(roofCap);

    this.interiors.add(group, {
      name: 'Pegassi Residences',
      kind: 'rotunda',
      width: 28.6,
      depth: 28.6,
      height: 5.2,
      totalHeight: 35.6,
      floorHeight: 3.8,
      facade: lobbyMat,
    });

    this.addHollowRing(group, 19.5, 13.5, 0.65, 5.4, warmConcrete, true);

    // 7 stacked sweeping curved concrete balcony rings (hollow inside radius 13.3 so upper interiors stay open!)
    for (let floor = 0; floor < 7; floor++) {
      const fy = 9.0 + floor * 3.8;
      const rad = floor % 2 === 0 ? 17.6 : 16.4;
      this.addHollowRing(group, rad, 13.3, 0.95, fy, warmConcrete, true);

      const rail = new THREE.Mesh(new THREE.CylinderGeometry(rad - 0.12, rad - 0.12, 1.05, 36, 1, true), glassBalconyMat);
      rail.position.y = fy + 0.95;
      group.add(rail);

      // Perimeter cylindrical columns matching the Pegassi Residences reference
      for (let c = 0; c < 8; c++) {
        const a = (c / 8) * Math.PI * 2;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 3.8, 10), concreteTrim);
        col.position.set(Math.cos(a) * (rad - 1.3), fy + 1.9, Math.sin(a) * (rad - 1.3));
        group.add(col);
      }
    }

    // Glowing coral/amber rooftop crown ring
    const crownNeon = new THREE.MeshStandardMaterial({
      color: 0xff7096,
      emissive: 0xff4b88,
      emissiveIntensity: 2.2,
    });
    this.neonMaterials.push(crownNeon);
    const crownRing = new THREE.Mesh(new THREE.TorusGeometry(16.8, 0.22, 8, 40), crownNeon);
    crownRing.rotation.x = Math.PI / 2;
    crownRing.position.y = 35.8;
    group.add(crownRing);

    // Dark Polished Granite Monolith Entrance Sign: "PEGASSI RESIDENCES · SOUTH TOWER"
    const monoTex = createNeonSignTexture('Pegassi', 'RESIDENCES · SOUTH TOWER', '#e2e8f0', '#ffffff', '#17191f');
    const monoMat = new THREE.MeshStandardMaterial({
      map: monoTex,
      emissive: 0xffffff,
      emissiveMap: monoTex,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.35,
    });
    const monolith = new THREE.Mesh(new THREE.BoxGeometry(2.6, 5.4, 0.7), monoMat);
    monolith.position.set(16.5, 2.7, 17.5);
    monolith.rotation.y = 0.45;
    monolith.castShadow = true;
    group.add(monolith);

    // Emissive canopy light wash (no expensive fragment-shader PointLight loop!)
    const wash = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 34),
      new THREE.MeshBasicMaterial({
        map: createSoftGlowTexture(),
        color: 0xffa468,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    wash.rotation.x = -Math.PI / 2;
    wash.position.set(0, 0.08, 12);
    group.add(wash);

    this.scene.add(group);

    // Entrance tropical courtyard palms + lush coastal shrub planters (ULTIMATE_EDITION_GROTTI_CHEETAH_01.jpg!)
    this.addRealisticPalmTree(cx - 18, cz + 18, 0.22);
    this.addRealisticPalmTree(cx + 12, cz + 19, 0.22);
    const planterMat = new THREE.MeshStandardMaterial({ color: 0xded5c8, roughness: 0.8 });
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x386a34, roughness: 0.9 });
    const bollardGlow = new THREE.MeshStandardMaterial({
      color: 0xffe4a8,
      emissive: 0xffb858,
      emissiveIntensity: 2.0,
    });
    this.neonMaterials.push(bollardGlow);
    for (const [px, pz, pw, pd] of [
      [-18.5, 19.5, 9.5, 3.2],
      [15.0, 19.5, 9.5, 3.2],
      [-21.5, -12.0, 3.2, 12.0],
    ]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.55, pd), planterMat);
      curb.position.set(px, 0.28, pz);
      curb.castShadow = curb.receiveShadow = true;
      group.add(curb);
      for (let k = -1; k <= 1; k++) {
        const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 1), bushMat);
        bush.position.set(
          px + (pw > pd ? k * 2.6 : 0),
          0.95,
          pz + (pd > pw ? k * 3.4 : 0)
        );
        bush.scale.set(1.2, 0.72, 1.15);
        bush.castShadow = true;
        group.add(bush);
      }
    }
    for (const bx of [-12, -6, 6, 12]) {
      const bPost = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.88, 8), bollardGlow);
      bPost.position.set(bx, 0.44, 21.5);
      group.add(bPost);
    }

    this.footprints.push({
      x: cx,
      z: cz,
      w: 32,
      d: 32,
      h: 36,
      district: 'Downtown Vice',
      color: '#c98878',
      label: 'Pegassi Residences',
    });
  }

  /**
   * Hero Architectural Centerpiece #2: Flagship OCEAN VIEW HOTEL on Ocean Drive
   * Directly recreating VINTAGE_VICE_CITY_PACK_01.jpg!
   * - Fluted Art Deco columns, glowing hot-magenta horizontal & vertical neon light tubes,
   *   bold backlit "OCEAN VIEW HOTEL" marquee, electric-blue LED porch balustrades & sidewalk cafe!
   */
  private buildHeroOceanViewHotel(
    cx: number,
    cz: number,
    facadeMat: THREE.MeshStandardMaterial,
    lobbyMat: THREE.Material,
    trimMat: THREE.Material,
    glassBalconyMat: THREE.Material
  ): void {
    const group = new THREE.Group();
    group.position.set(cx, 0.22, cz);

    const w = 42;
    const d = 28;
    const h = 23;
    const lobbyH = 5.0;

    // Ground lobby + multi-story enterable Ocean View Hotel suites
    this.interiors.add(group, {
      name: 'Ocean View Hotel',
      kind: 'hotel',
      width: w,
      depth: d,
      height: lobbyH,
      totalHeight: h,
      floorHeight: 4.5,
      facade: lobbyMat,
    });

    // Fluted travertine Art Deco colonnade across the front porch
    const colMat = new THREE.MeshStandardMaterial({ color: 0xefe4d8, roughness: 0.72 });
    for (let sx = -16; sx <= 16; sx += 8) {
      if (sx === 0) continue; // Clear path through the centre of the portico.
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, lobbyH, 14), colMat);
      col.position.set(sx, lobbyH / 2, d / 2 + 2.4);
      col.castShadow = true;
      group.add(col);
    }

    // Glowing electric-blue LED porch balustrade posts (VINTAGE_VICE_CITY_PACK_01.jpg!)
    const blueLedMat = new THREE.MeshStandardMaterial({
      color: 0x54a8ff,
      emissive: 0x2684ff,
      emissiveIntensity: 2.6,
    });
    this.neonMaterials.push(blueLedMat);
    for (let bx = -19; bx <= 19; bx += 2.6) {
      if (Math.abs(bx) < 3.2) continue; // Keep grand hotel entrance open
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.15, 0.28), blueLedMat);
      post.position.set(bx, 0.58, d / 2 + 3.2);
      group.add(post);
    }

    // Deep cantilevered marquee canopy with bright hot-magenta neon framing (hollow inside so stairwell & elevator are open!)
    this.addHollowRectFrame(group, w + 3.2, d + 6.4, w - 2.2, d - 2.2, 0.55, lobbyH + 0.25, trimMat, 1.2, true);

    const hotPinkNeon = new THREE.MeshStandardMaterial({
      color: 0xff2c8c,
      emissive: 0xff167e,
      emissiveIntensity: 3.1,
      roughness: 0.15,
    });
    this.neonMaterials.push(hotPinkNeon);

    this.addHollowRectFrame(group, w + 3.5, d + 6.6, w + 2.8, d + 5.9, 0.24, lobbyH + 0.32, hotPinkNeon, 1.2, false);

    // Main stepped pastel coral Art Deco tower body (bottom cap stripped so 1F stairwell/elevator looks straight into 2F!)
    const bodyH = h - lobbyH;
    const bodyGeo = this.stripBottomFace(new THREE.BoxGeometry(w - 2, bodyH, d - 2));
    this.scaleBoxUVs(bodyGeo, (w - 2) / 12, bodyH / 12);
    const body = new THREE.Mesh(bodyGeo, facadeMat);
    body.position.y = lobbyH + bodyH / 2;
    body.castShadow = body.receiveShadow = true;
    group.add(body);

    // Iconic vertical twin hot-magenta Art Deco neon light fins rising up the facade!
    for (const vx of [-11, -9.6, 9.6, 11]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.22, bodyH + 2.4, 0.35), hotPinkNeon);
      fin.position.set(vx, lobbyH + bodyH / 2 + 0.8, d / 2 - 0.75);
      group.add(fin);
    }

    // Stepped Art Deco horizontal eyebrow balconies (hollow perimeter frames so upper rooms are 100% clear!)
    for (let b = 0; b < 3; b++) {
      const by = lobbyH + 4.2 + b * 4.5;
      this.addHollowRectFrame(group, w + 0.6, d + 0.8, w - 2.2, d - 2.2, 0.32, by, trimMat, 0, false);
      const rail = new THREE.Mesh(this.stripTopAndBottomFaces(new THREE.BoxGeometry(w + 0.4, 0.9, d + 0.6)), glassBalconyMat);
      rail.position.y = by + 0.52;
      group.add(rail);
    }

    // Hero Glowing "OCEAN VIEW HOTEL" Marquee Sign facing South & East toward Ocean Drive!
    const marqueeTex = createNeonSignTexture(
      'OCEAN VIEW HOTEL',
      'VINTAGE VICE · OCEAN DRIVE · ESTABLISHED 1986',
      '#ff2a8a',
      '#fff4fa',
      '#26091c'
    );
    const marqueeMat = new THREE.MeshStandardMaterial({
      map: marqueeTex,
      emissive: 0xffffff,
      emissiveMap: marqueeTex,
      emissiveIntensity: 1.45,
      roughness: 0.22,
    });
    this.neonMaterials.push(marqueeMat);

    const frontSign = new THREE.Mesh(new THREE.BoxGeometry(28, 3.8, 0.5), marqueeMat);
    frontSign.position.set(0, lobbyH + 2.35, d / 2 + 3.6);
    group.add(frontSign);

    const roofSign = new THREE.Mesh(new THREE.BoxGeometry(24, 3.4, 0.5), marqueeMat);
    roofSign.position.set(0, h + 2.0, d / 2 - 1.0);
    group.add(roofSign);

    // Sidewalk café umbrellas & round tables outside the hotel (VAPID_STANIER_01.jpg!)
    const umbMat = new THREE.MeshStandardMaterial({ color: 0xffbe3b, roughness: 0.7, side: THREE.DoubleSide });
    const poleM = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, metalness: 0.7 });
    for (const ux of [-14, -7, 7, 14]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.5, 6), poleM);
      pole.position.set(ux, 1.25, d / 2 + 6.4);
      const umb = new THREE.Mesh(new THREE.ConeGeometry(1.75, 0.55, 8, 1, true), umbMat);
      umb.position.set(ux, 2.45, d / 2 + 6.4);
      const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.08, 12), trimMat);
      tbl.position.set(ux, 0.85, d / 2 + 6.4);
      group.add(pole, umb, tbl);
    }

    // Soft magenta neon sidewalk glow wash (zero dynamic PointLight shader cost!)
    const neonWash = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 22),
      new THREE.MeshBasicMaterial({
        map: createSoftGlowTexture(),
        color: 0xff2c8c,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    neonWash.rotation.x = -Math.PI / 2;
    neonWash.position.set(0, 0.09, d / 2 + 6.8);
    group.add(neonWash);

    this.scene.add(group);

    this.footprints.push({
      x: cx,
      z: cz,
      w: w + 1.5,
      d: d + 2,
      h,
      district: 'Ocean Drive',
      color: '#b83c78',
      label: 'OCEAN VIEW HOTEL',
    });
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
      this.addRealisticPalmTree(cx + ox, cz + oz, 0.22);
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
      this.addRealisticPalmTree(tx, tz, 0.22);
    }
  }

  public addRealisticPalmTree(x: number, z: number, yOverride?: number): void {
    const baseY = yOverride !== undefined ? yOverride : Math.max(0, getTerrainHeight(x, z));
    const totalH = 8.4 + this.rand() * 4.4;
    const leanDir = this.rand() * Math.PI * 2;
    const leanAmount = 0.45 + this.rand() * 0.78;

    const dummy = new THREE.Object3D();
    const upVec = new THREE.Vector3(0, 1, 0);
    const dirVec = new THREE.Vector3();

    const segs = 4;
    let prevX = 0;
    let prevY = 0;
    let prevZ = 0;
    for (let s = 0; s < segs; s++) {
      const t1 = (s + 1) / segs;
      const nx = Math.cos(leanDir) * leanAmount * t1 * t1;
      const ny = totalH * t1;
      const nz = Math.sin(leanDir) * leanAmount * t1 * t1;

      const rMid = THREE.MathUtils.lerp(0.28, 0.14, (s + 0.5) / segs);
      const segLen = Math.hypot(nx - prevX, ny - prevY, nz - prevZ) + 0.08;
      dummy.position.set(x + (prevX + nx) * 0.5, baseY + (prevY + ny) * 0.5, z + (prevZ + nz) * 0.5);
      dirVec.set(nx - prevX, ny - prevY, nz - prevZ).normalize();
      dummy.quaternion.setFromUnitVectors(upVec, dirVec);
      dummy.scale.set(rMid, segLen, rMid);
      dummy.updateMatrix();
      this.palmTrunkMatrices.push(dummy.matrix.clone());

      prevX = nx;
      prevY = ny;
      prevZ = nz;
    }

    const crownX = x + prevX;
    const crownY = baseY + prevY;
    const crownZ = z + prevZ;
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    for (let k = 0; k < 11; k++) {
      const ang = (k / 11) * Math.PI * 2 + this.rand() * 0.22;
      const sc = 0.88 + (k % 3) * 0.14;
      dummy.position.set(crownX, crownY, crownZ);
      euler.set(k < 4 ? -0.3 : 0.08 + (k % 2) * 0.18, ang, 0);
      dummy.quaternion.setFromEuler(euler);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      this.palmFrondMatrices.push(dummy.matrix.clone());
    }

    this.physics.createStaticBox(x, baseY + totalH / 2, z, 0.26, totalH / 2, 0.26);
  }

  private flushInstancedPalms(): void {
    if (this.palmTrunkMatrices.length > 0) {
      const unitTrunkGeo = new THREE.CylinderGeometry(0.82, 1.08, 1.0, 6);
      const trunkMesh = new THREE.InstancedMesh(
        unitTrunkGeo,
        this.palmTrunkMat,
        this.palmTrunkMatrices.length
      );
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      this.palmTrunkMatrices.forEach((m, i) => trunkMesh.setMatrixAt(i, m));
      this.scene.add(trunkMesh);
      this.palmTrunkMatrices = [];
    }
    if (this.palmFrondMatrices.length > 0) {
      const frondMesh = new THREE.InstancedMesh(
        this.palmFrondGeo,
        this.palmFrondMat,
        this.palmFrondMatrices.length
      );
      // Fronds stay vibrant without doubling shadow-map draw cost across 1,200 alpha-tested planes!
      frondMesh.castShadow = false;
      frondMesh.receiveShadow = false;
      this.palmFrondMatrices.forEach((m, i) => frondMesh.setMatrixAt(i, m));
      this.scene.add(frondMesh);
      this.palmFrondMatrices = [];
    }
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
    addPointLight: boolean,
    verticalBladeMat: THREE.Material | null
  ): void {
    const group = new THREE.Group();
    group.position.set(x, 0.22, z);

    const lobbyH = 4.4;
    this.interiors.add(group, {
      name: title,
      kind: 'hotel',
      width: w + 0.4,
      depth: d + 0.4,
      height: lobbyH,
      totalHeight: h,
      floorHeight: 3.6,
      facade: lobbyMat,
      yaw: z < Math.round(z / 72) * 72 ? Math.PI : 0,
    });

    this.addHollowRectFrame(group, w + 2.2, d + 2.2, w - 0.2, d - 0.2, 0.35, lobbyH + 0.15, trimMat, 0, true);

    const bodyH = h - lobbyH;
    const bodyGeo = this.stripBottomFace(new THREE.BoxGeometry(w, bodyH, d));
    this.scaleBoxUVs(bodyGeo, w / 12, bodyH / 12);
    const body = new THREE.Mesh(bodyGeo, facadeMat);
    body.position.y = lobbyH + bodyH / 2;
    body.castShadow = body.receiveShadow = true;
    group.add(body);

    const numBalc = Math.min(4, Math.floor(bodyH / 4.2));
    for (let b = 0; b < numBalc; b++) {
      const by = lobbyH + 3.2 + b * 4.0;
      this.addHollowRectFrame(group, w + 1.4, d + 1.4, w - 0.2, d - 0.2, 0.24, by, trimMat, 0, true);

      const rail = new THREE.Mesh(this.stripTopAndBottomFaces(new THREE.BoxGeometry(w + 1.32, 0.85, d + 1.32)), glassBalconyMat);
      rail.position.y = by + 0.52;
      group.add(rail);
    }

    const crown = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 2.2, d * 0.78), trimMat);
    crown.position.y = h + 1.1;
    crown.castShadow = true;
    group.add(crown);

    const neonMat = new THREE.MeshStandardMaterial({
      color: neonHex,
      emissive: neonHex,
      emissiveIntensity: 2.3,
      roughness: 0.2,
    });
    this.neonMaterials.push(neonMat);

    const roofNeon = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.26, d + 0.6), neonMat);
    roofNeon.position.y = h - 0.1;
    group.add(roofNeon);

    this.addHollowRectFrame(group, w + 2.35, d + 2.35, w + 1.9, d + 1.9, 0.18, lobbyH + 0.18, neonMat, 0, false);

    // Vertical projecting glowing Art Deco neon marquee blade!
    if (verticalBladeMat) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.7, 6.4, 0.32), verticalBladeMat);
      blade.position.set(w / 2 + 0.9, lobbyH + 4.8, d * 0.28);
      group.add(blade);
    }

    const signTex = createNeonSignTexture(title, sub, `#${neonHex.toString(16).padStart(6, '0')}`, '#fff5fa');
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: 0xffffff,
      emissiveMap: signTex,
      emissiveIntensity: 0.95,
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
      // Lightweight additive neon street pool instead of expensive dynamic PointLight
      const pool = new THREE.Mesh(
        new THREE.PlaneGeometry(18, 18),
        new THREE.MeshBasicMaterial({
          map: createSoftGlowTexture(),
          color: neonHex,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(0, 0.08, d / 2 + 3.5);
      group.add(pool);
    }

    this.scene.add(group);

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
    const mainH = h * 0.7;
    const topW = w * 0.72;
    const topD = d * 0.72;
    const topH = h * 0.3;
    const roofY = podiumH + mainH + topH;

    this.interiors.add(group, {
      name: 'Downtown Tower',
      kind: 'office',
      width: w + 1.2,
      depth: d + 1.2,
      height: podiumH,
      totalHeight: roofY,
      floorHeight: 3.8,
      setbackHeight: podiumH + mainH,
      setbackWidth: topW,
      setbackDepth: topD,
      facade: lobbyMat,
      yaw: z < Math.round(z / 72) * 72 ? Math.PI : 0,
    });

    const neonMat = new THREE.MeshStandardMaterial({
      color: neonHex,
      emissive: neonHex,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    this.neonMaterials.push(neonMat);

    this.addHollowRectFrame(group, w + 1.45, d + 1.45, w + 0.85, d + 0.85, 0.28, podiumH + 0.14, neonMat, 0, false);

    const mainGeo = this.stripBottomFace(new THREE.BoxGeometry(w, mainH, d));
    this.scaleBoxUVs(mainGeo, w / 16, mainH / 16);
    const mainMesh = new THREE.Mesh(mainGeo, facadeMat);
    mainMesh.position.y = podiumH + mainH / 2;
    mainMesh.castShadow = mainMesh.receiveShadow = true;
    group.add(mainMesh);

    const topGeo = this.stripBottomFace(new THREE.BoxGeometry(topW, topH, topD));
    this.scaleBoxUVs(topGeo, topW / 16, topH / 16);
    const topMesh = new THREE.Mesh(topGeo, facadeMat);
    topMesh.position.y = podiumH + mainH + topH / 2;
    topMesh.castShadow = topMesh.receiveShadow = true;
    group.add(topMesh);

    const terraceRail = new THREE.Mesh(this.stripTopAndBottomFaces(new THREE.BoxGeometry(w + 0.15, 1.1, d + 0.15)), glassBalconyMat);
    terraceRail.position.y = podiumH + mainH + 0.55;
    group.add(terraceRail);

    // Glowing architectural crown + vertical corner ribs (matching SQUALO_01.jpg emerald/cyan tower crowns!)
    const crown = new THREE.Mesh(new THREE.BoxGeometry(topW + 0.6, 1.0, topD + 0.6), trimMat);
    crown.position.y = roofY + 0.5;
    group.add(crown);

    const crownGlow = new THREE.Mesh(new THREE.BoxGeometry(topW + 0.78, 0.34, topD + 0.78), neonMat);
    crownGlow.position.y = roofY + 1.05;
    group.add(crownGlow);

    if (h > 48) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const cornerNeon = new THREE.Mesh(new THREE.BoxGeometry(0.28, topH * 0.75, 0.28), neonMat);
          cornerNeon.position.set(sx * (topW / 2 + 0.12), roofY - topH * 0.35, sz * (topD / 2 + 0.12));
          group.add(cornerNeon);
        }
      }
    }

    const hvac = new THREE.Mesh(new THREE.BoxGeometry(topW * 0.42, 2.4, topD * 0.38), metalMat);
    hvac.position.set(topW * 0.14, roofY + 1.8, -topD * 0.12);
    group.add(hvac);

    if (h > 46) {
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.24, 14, 6), metalMat);
      spire.position.set(-topW * 0.15, roofY + 7.5, topD * 0.15);
      group.add(spire);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), this.beaconMat);
      beacon.position.set(-topW * 0.15, roofY + 14.6, topD * 0.15);
      group.add(beacon);
    }

    if (billboardTex) {
      const bbMat = new THREE.MeshStandardMaterial({
        map: billboardTex,
        emissive: 0xffffff,
        emissiveMap: billboardTex,
        emissiveIntensity: 0.75,
        roughness: 0.3,
      });
      const bb = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 5.2, 0.4), bbMat);
      bb.position.set(0, podiumH + 3.4, d / 2 + 0.35);
      group.add(bb);
    }

    this.scene.add(group);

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

  private stripBottomFace(geo: THREE.BoxGeometry): THREE.BoxGeometry {
    const idx = geo.index;
    const norm = geo.attributes.normal;
    if (!idx || !norm) return geo;
    const kept: number[] = [];
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i);
      if (norm.getY(a) < -0.9) continue;
      kept.push(a, idx.getX(i + 1), idx.getX(i + 2));
    }
    geo.setIndex(kept);
    return geo;
  }

  private stripTopAndBottomFaces(geo: THREE.BoxGeometry): THREE.BoxGeometry {
    const idx = geo.index;
    const norm = geo.attributes.normal;
    if (!idx || !norm) return geo;
    const kept: number[] = [];
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i);
      if (Math.abs(norm.getY(a)) > 0.9) continue;
      kept.push(a, idx.getX(i + 1), idx.getX(i + 2));
    }
    geo.setIndex(kept);
    return geo;
  }

  private addHollowRectFrame(
    group: THREE.Group,
    outerW: number,
    outerD: number,
    innerW: number,
    innerD: number,
    thickness: number,
    y: number,
    mat: THREE.Material,
    zOffset = 0,
    castShadow = false
  ): void {
    const ox0 = -outerW * 0.5;
    const ox1 = outerW * 0.5;
    const oz0 = zOffset - outerD * 0.5;
    const oz1 = zOffset + outerD * 0.5;
    const ix0 = Math.max(ox0, -innerW * 0.5);
    const ix1 = Math.min(ox1, innerW * 0.5);
    const iz0 = Math.max(oz0, -innerD * 0.5);
    const iz1 = Math.min(oz1, innerD * 0.5);
    const pieces: Array<[number, number, number, number]> = [];
    if (iz0 > oz0 + 0.02) pieces.push([0, (oz0 + iz0) * 0.5, outerW, iz0 - oz0]);
    if (oz1 > iz1 + 0.02) pieces.push([0, (iz1 + oz1) * 0.5, outerW, oz1 - iz1]);
    const midD = Math.max(0.02, iz1 - iz0);
    if (ix0 > ox0 + 0.02) pieces.push([(ox0 + ix0) * 0.5, (iz0 + iz1) * 0.5, ix0 - ox0, midD]);
    if (ox1 > ix1 + 0.02) pieces.push([(ix1 + ox1) * 0.5, (iz0 + iz1) * 0.5, ox1 - ix1, midD]);
    for (const [px, pz, pw, pd] of pieces) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(pw, thickness, pd), mat);
      m.position.set(px, y, pz);
      m.castShadow = castShadow;
      m.receiveShadow = castShadow;
      group.add(m);
    }
  }

  private addHollowRing(
    group: THREE.Group,
    outerR: number,
    innerR: number,
    thickness: number,
    y: number,
    mat: THREE.Material,
    castShadow = false
  ): void {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, Math.min(innerR, outerR - 0.15), 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 32 });
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = y - thickness * 0.5;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = castShadow;
    group.add(mesh);
  }

  private buildBeachBoardwalkAndPier(): void {
    // Coastal boardwalk promenade split cleanly at Causeway Bridge (z=36) with palm colonnade!
    const bwMat = new THREE.MeshStandardMaterial({ color: 0xa48464, roughness: 0.86 });
    const bwNorth = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.24, 210), bwMat);
    bwNorth.position.set(194, 0.12, -80);
    bwNorth.receiveShadow = true;
    this.scene.add(bwNorth);

    const bwSouth = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.24, 152), bwMat);
    bwSouth.position.set(194, 0.12, 124);
    bwSouth.receiveShadow = true;
    this.scene.add(bwSouth);

    for (let z = -182; z <= 186; z += 18) {
      if (Math.abs(z - CAUSEWAY_Z) < 14) continue;
      this.addRealisticPalmTree(199 + (this.rand() - 0.5) * 3, z);
    }

    // Wooden Vice Beach Harbor Pier + Mega Stunt Ramp spanning out over translucent turquoise shallows
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5a3f, roughness: 0.88 });
    const pier = new THREE.Mesh(new THREE.BoxGeometry(62, 1.2, 16), woodMat);
    pier.position.set(224, 0.65, 108);
    pier.castShadow = pier.receiveShadow = true;
    this.scene.add(pier);
    this.physics.createStaticBox(224, 0.65, 108, 31, 0.6, 8);

    // Timber pilings supporting the pier into the seabed
    for (let px = 200; px <= 252; px += 10) {
      for (const pz of [-6.8, 6.8]) {
        const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 5.2, 8), woodMat);
        pile.position.set(px, -1.8, 108 + pz);
        this.scene.add(pile);
      }
    }

    this.addStuntRamp('海滩栈桥起飞坡道', 248, 108, 12, 16, 4.4, Math.PI / 2, 0.65);
  }

  private buildFreewayAndStuntPark(): void {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x787d87, roughness: 0.86 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xc2c6cc, roughness: 0.6, metalness: 0.38 });

    const deckY = 6.2;
    const deckLen = 96;
    const deckW = 14;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 0.9, deckW), this.enhanceWetNeonRoadMaterial(concreteMat.clone()));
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

  public addStuntRamp(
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

    // The east wall gets a pedestrian exit. Leave both drive-through bays open.
    this.interiors.add(group, {
      name: "Pay 'n' Spray", kind: 'garage', width: 14, depth: 11.6, height: 5.2, facade: wallMat, yaw: Math.PI/2,
    });
    {
      const sx = -5.8;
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

  /**
   * Builds 6 interactive GTA Vice City / Leonida shops across the world — each with
   * a distinct glowing 3D entrance marker ring, neon shop sign, and map/radar icon badge!
   */
  private buildInteractiveShops(): void {
    const shopDefs: ShopZone[] = [
      {
        id: 'pay_n_spray',
        kind: 'respray',
        name: "Pay 'n' Spray 修车喷漆店",
        shortLabel: '修车喷漆',
        district: 'Palm Strip',
        description: '免费满血修车 · 金属清漆改色 · 清除通缉警星',
        cost: 0,
        iconChar: '修',
        color: '#38f7d9',
        x: 10,
        z: 14,
        radius: 6.2,
        requiresVehicle: true,
      },
      {
        id: 'vice_customs',
        kind: 'customs',
        name: 'Vice Auto Customs 性能改装厂',
        shortLabel: '性能改装',
        district: 'Downtown East',
        description: '涡轮增压马力+15% · 极速提升 · 满血修复 ($300)',
        cost: 300,
        iconChar: '改',
        color: '#fbbf24',
        x: 108,
        z: -56,
        radius: 6.4,
        requiresVehicle: true,
      },
      {
        id: 'vice_threads',
        kind: 'clothing',
        name: 'Vice Threads 海洋大道潮牌服饰店',
        shortLabel: '潮牌服饰',
        district: 'Ocean Drive',
        description: '更换迈阿密限定街头穿搭 ($150)',
        cost: 150,
        iconChar: '衣',
        color: '#ff4b9a',
        x: 122,
        z: 22,
        radius: 5.0,
      },
      {
        id: 'burger_shot',
        kind: 'food',
        name: 'Burger Shot 24/7 快餐便利店',
        shortLabel: '快餐回血',
        district: 'Downtown West',
        description: '购买古巴咖啡与汉堡套餐 · 恢复 100% 生命与体力 ($50)',
        cost: 50,
        iconChar: '食',
        color: '#4ade80',
        x: -54,
        z: 18,
        radius: 5.0,
      },
      {
        id: 'leonida_gear',
        kind: 'gear',
        name: 'Leonida Gear 街头防具补给店',
        shortLabel: '装备补给',
        district: 'Grove Park',
        description: '补充凯夫拉护甲满血 + 消除 1 颗通缉星 ($200)',
        cost: 200,
        iconChar: '护',
        color: '#fb923c',
        x: -96,
        z: 96,
        radius: 5.2,
      },
      {
        id: 'keys_cafe',
        kind: 'cafe',
        name: 'Keys 礁岛滨海咖啡补给站',
        shortLabel: '海岛咖啡',
        district: 'Leonida Keys',
        description: '热带冰沙补满生命体力 + 顺带检修爱车 ($40)',
        cost: 40,
        iconChar: '饮',
        color: '#2dd4bf',
        x: 382,
        z: 28,
        radius: 5.6,
      },
    ];

    this.shops = shopDefs;

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.45, metalness: 0.72 });
    const ringGeo = new THREE.RingGeometry(2.6, 3.35, 32);
    ringGeo.rotateX(-Math.PI / 2);

    for (const shop of shopDefs) {
      if (shop.id === 'pay_n_spray') continue; // Pay 'n' Spray already has its full drive-in garage booth!

      const gy = Math.max(0.24, getTerrainHeight(shop.x, shop.z) + 0.08);
      const grp = new THREE.Group();
      grp.position.set(shop.x, gy, shop.z);

      const hexNum = new THREE.Color(shop.color).getHex();
      const ringMat = new THREE.MeshBasicMaterial({
        color: hexNum,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
      });
      this.shopRingMats.push(ringMat);

      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.06;
      grp.add(ring);

      // Sleek illuminated sidewalk kiosk sign marking the interactive shop entrance!
      const signTex = createNeonSignTexture(
        shop.shortLabel,
        shop.cost > 0 ? `${shop.district.toUpperCase()} · $${shop.cost} · PRESS E` : `${shop.district.toUpperCase()} · FREE`,
        shop.color,
        '#ffffff',
        '#101524'
      );
      const signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: 0xffffff,
        emissiveMap: signTex,
        emissiveIntensity: 1.1,
        roughness: 0.25,
      });
      this.neonMaterials.push(signMat);

      const kioskPost = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 4.4, 8), poleMat);
      kioskPost.position.set(3.2, 2.2, 0);
      grp.add(kioskPost);

      const board = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.35, 0.26), signMat);
      board.position.set(3.2, 4.65, 0);
      grp.add(board);

      this.scene.add(grp);
    }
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
      [169.6, 48, 0],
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
      [28, 232], // Port Gellhorn harbor crates!
    ];
    for (const [sx, sz] of crateStacks) {
      const by = Math.max(0.22, getTerrainHeight(sx, sz) + 0.1);
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 3 - row; col++) {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), crateMat);
          mesh.castShadow = mesh.receiveShadow = true;
          const pos = new THREE.Vector3(sx + (col - (2 - row) * 0.5) * 1.18, by + 0.56 + row * 1.12, sz);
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
    if (preset === 'sunset') this.hour = 17.68;
    else if (preset === 'noon') this.hour = 12.8;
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
    const b = getBiomeAt(x, z);
    if (b === 'mount_kalaga') return 'MOUNT KALAGA · 卡拉加国家公园山地';
    if (b === 'leonida_keys') return 'LEONIDA KEYS · 莱奥尼达热带礁岛';
    if (b === 'grassrivers') return 'GRASSRIVERS · 草河沼泽湿地';
    if (b === 'port_gellhorn') return 'PORT GELLHORN · 格尔霍恩货运港';
    if (b === 'bay_water') return 'VICE BAY · 莱奥尼达翡翠海湾';
    if (b === 'vice_beach') return 'VICE BEACH · 莱奥尼达白沙滩';
    if (b === 'ocean_drive') return 'OCEAN DRIVE · 海洋霓虹大道';
    if (x < -112 && z < -36 && z > -115) return 'WEST STUNT ARENA · 特技竞技场';
    if (z < -90 && x > -115 && x < 70) return 'NORTH FREEWAY · 北环高架';
    if (x < -36 && z > 36) return 'GROVE PARK · 格罗夫棕榈公园';
    return 'DOWNTOWN VICE · 市中心金融区';
  }

  public updateAtmosphere(
    dt: number,
    focusPos: THREE.Vector3,
    camPos: THREE.Vector3,
    activeCarTransform: {
      pos: THREE.Vector3;
      forward: THREE.Vector3;
      right: THREE.Vector3;
      headlightsBroken?: boolean;
    } | null
  ): void {
    this.interiors.updateVisibility(camPos);
    this.storm.update(this.weather, camPos, focusPos);
    if (this.interiors.inside(camPos)) this.storm.hideRain();
    const { cloud, flash, rain } = this.weather;
    if (this.autoCycleTime) {
      this.hour = (this.hour + dt * 0.025) % 24;
    }

    const sunAngle = ((this.hour - 12) * Math.PI) / 12;
    const elev = Math.cos(sunAngle);
    const day = THREE.MathUtils.clamp((elev + 0.16) * 2.5, 0, 1);
    const sunset = THREE.MathUtils.clamp(1 - Math.abs(elev - 0.08) * 2.35, 0, 1);
    this.nightFactor = 1 - day;

    const sunDir = new THREE.Vector3(
      Math.sin(sunAngle) * 0.85,
      Math.max(-0.2, elev),
      -Math.cos(sunAngle * 0.5) * 0.58
    ).normalize();

    const t = performance.now() * 0.001;
    this.skyUniforms.uSunDir.value.copy(sunDir);
    this.skyUniforms.uSunIntensity.value = day;
    this.skyUniforms.uSunset.value = sunset;
    this.skyUniforms.uNight.value = this.nightFactor;
    this.skyUniforms.uTime.value = t;
    if (this.waterUniforms) {
      this.waterUniforms.uTime.value = t;
    }

    const cTmp = new THREE.Color();
    const blendColor = (target: THREE.Color, nightHex: number, dayHex: number, duskHex: number) => {
      target.setHex(nightHex).lerp(cTmp.setHex(dayHex), day).lerp(cTmp.setHex(duskHex), sunset * 0.9);
    };

    // Faithful GTA 6 color grading matching user's 3 reference folders:
    // Midday (Vice_City_05/Leonida_Keys_01): crisp azure sky -> pale ice horizon
    // Magic Hour (Vice_City_01/GROTTI_CHEETAH_01/SQUALO_01): lavender-indigo zenith -> mauve-coral -> peach horizon
    // Neon Night (VAPID_STANIER_01): deep humid teal-indigo fog pierced by saturated neon
    blendColor(this.skyUniforms.uTopColor.value, 0x071024, 0x2674bc, 0x3b3374);
    blendColor(this.skyUniforms.uMidColor.value, 0x101c34, 0x72bce8, 0xb85c8c);
    blendColor(this.skyUniforms.uHorizonColor.value, 0x132238, 0xcbe9fa, 0xff9e68);
    this.skyUniforms.uTopColor.value.lerp(cTmp.setHex(0x24375b), cloud * .89);
    this.skyUniforms.uMidColor.value.lerp(cTmp.setHex(0x425473), cloud * .86);
    this.skyUniforms.uHorizonColor.value.lerp(
      cTmp.setHex(0x263955).multiplyScalar(1 + day*3.6), cloud*.84
    );

    // Sync wet neon road shader uniforms
    this.roadShaderUniforms.uSunDir.value.copy(sunDir);
    this.roadShaderUniforms.uSkyHorizon.value.copy(this.skyUniforms.uHorizonColor.value);
    this.roadShaderUniforms.uDaylight.value = day;
    this.roadShaderUniforms.uNight.value = this.nightFactor;
    this.roadShaderUniforms.uSunset.value = sunset;

    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(this.skyUniforms.uHorizonColor.value);
    fog.density = THREE.MathUtils.lerp(0.00125, 0.00235, this.nightFactor) + rain*.0055;
    fog.color.lerp(cTmp.setHex(0xb8cfff), flash*.24);

    this.hemiLight.intensity = .52 + day*.92 + flash*1.5;
    blendColor(this.hemiLight.color, 0x5c7ec8, 0xe8f6ff, 0xffccb8);
    this.hemiLight.color.lerp(cTmp.setHex(0xb4cafa), cloud*.62);
    this.hemiLight.groundColor.setHex(this.nightFactor > 0.5 ? 0x1b223a : 0x625658);

    this.sunLight.intensity = (.28 + day*2.85) * (1.-cloud*.8) + flash*1.35;
    blendColor(this.sunLight.color, 0x769cf0, 0xfff5e0, 0xff9c58);
    this.sunLight.color.lerp(cTmp.setHex(0xbcd5ff), cloud*.84);
    this.sunLight.target.position.set(Math.round(focusPos.x), Math.round(focusPos.y), Math.round(focusPos.z));
    this.sunLight.position.copy(sunDir).multiplyScalar(155);
    this.sunLight.position.y = Math.max(42, this.sunLight.position.y);
    this.sunLight.position.add(this.sunLight.target.position);

    this.scene.environmentIntensity = (.45 + day*.78) * (1-cloud*.36) + flash*.38;

    const emis = 0.14 + this.nightFactor * 1.55 + sunset * 0.65;
    for (const mat of this.emissiveFacades) mat.emissiveIntensity = emis;

    const neonBoost = 0.92 + this.nightFactor * 1.75 + sunset * 0.9;
    for (const nm of this.neonMaterials) nm.emissiveIntensity = neonBoost;
    for (const nl of this.neonLights) nl.intensity = 4 + (this.nightFactor + sunset * 0.75) * 18;

    if (this.lampGlowMat) {
      this.lampGlowMat.opacity = Math.max(0.04, this.nightFactor * 0.74 + sunset * 0.34);
    }

    if (this.beaconMat) this.beaconMat.emissiveIntensity = 1.2 + Math.abs(Math.sin(t * 2.6)) * 2.4;
    const ringPulse = 0.52 + Math.sin(t * 3.5) * 0.25;
    if (this.garageRingMat) this.garageRingMat.opacity = ringPulse;
    for (const sm of this.shopRingMats) sm.opacity = ringPulse;

    if (this.biomes) {
      this.biomes.update(dt, this.nightFactor, sunset);
    }

    const greenPhase = Math.floor(t / 8) % 2 === 0;
    if (this.trafficGreenMat && this.trafficRedMat) {
      this.trafficGreenMat.emissive.setHex(greenPhase ? 0x14e870 : 0xff1e2d);
      this.trafficGreenMat.color.setHex(greenPhase ? 0x22ff88 : 0xff2a3a);
      this.trafficRedMat.emissive.setHex(greenPhase ? 0xff1e2d : 0x14e870);
      this.trafficRedMat.color.setHex(greenPhase ? 0xff2a3a : 0x22ff88);
    }

    const hlOn = !!activeCarTransform && (this.nightFactor > 0.18 || sunset > 0.35 || rain > .12);
    const broken = !!activeCarTransform?.headlightsBroken;
    const baseHl = hlOn ? 52 * Math.max(this.nightFactor, sunset * 0.48, rain * 0.86) : 0;
    // When front headlights are shattered, left beam dies and right beam flickers weakly!
    const flicker = broken ? (Math.sin(t * 28) > 0.35 ? 0.32 : 0.04) : 1.0;
    this.headlightLeft.intensity = broken ? 0 : baseHl;
    this.headlightRight.intensity = baseHl * flicker;
    if (hlOn && activeCarTransform) {
      const { pos, forward, right } = activeCarTransform;
      const base = pos.clone().addScaledVector(forward, 2.2);
      base.y += 0.65;
      const target = pos.clone().addScaledVector(forward, 30);
      target.y = pos.y - 0.8;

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
