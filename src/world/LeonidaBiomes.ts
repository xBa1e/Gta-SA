import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { BuildingFootprint, StuntRampInfo } from '../types';
import {
  BOARDWALK_END_X,
  BOARDWALK_START_X,
  BOARDWALK_Y,
  BOARDWALK_Z,
  CAUSEWAY_END_X,
  CAUSEWAY_START_X,
  CAUSEWAY_Z,
  MOUNTAIN_ROAD_SAMPLES,
  WATER_LEVEL,
  getCausewayBridgeHeight,
  getTerrainHeight,
  queryMountainRoad,
} from './TerrainHeight';
import {
  createMotelSignTexture,
  createNeonSignTexture,
  createSawgrassTexture,
  createShippingContainerTexture,
  createSoftGlowTexture,
  createWoodPlankTexture,
} from './ProceduralTextures';

export interface AnimatedBoat {
  group: THREE.Group;
  wakeMesh: THREE.Mesh;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
}

export interface LeonidaBiomesContext {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  physics: PhysicsWorld;
  rand: () => number;
  neonMaterials: THREE.MeshStandardMaterial[];
  neonLights: THREE.PointLight[];
  footprints: BuildingFootprint[];
  stuntRamps: StuntRampInfo[];
  wetAsphalt: (material: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial;
  addPalmTree: (x: number, z: number, yOverride?: number) => void;
  addStuntRamp: (
    name: string,
    x: number,
    z: number,
    width: number,
    length: number,
    height: number,
    yaw: number,
    baseY?: number
  ) => void;
}

export class LeonidaBiomesBuilder {
  public boats: AnimatedBoat[] = [];
  public airboatFan: THREE.Object3D | null = null;
  public viceSignCones: THREE.MeshBasicMaterial[] = [];
  public bridgeNeonMat!: THREE.MeshStandardMaterial;
  public bridgeGlowMat!: THREE.MeshBasicMaterial;

  constructor(private ctx: LeonidaBiomesContext) {}

  public buildAll(): void {
    this.buildNeonCausewayBridge();
    this.buildLeonidaKeySafehouseAndDock();
    this.buildViceBeachLifeguardAndClutter();
    this.buildMountKalagaForestAndViceSign();
    this.buildGrassriversWetlandsAndAirboatShack();
    this.buildPortGellhornHarborAndStarletMotel();
    this.buildAnimatedSqualoBoats();
  }

  /**
   * Multi-span arched Leonida Keys Causeway Bridge (Leonida_Keys_01.jpg + SQUALO_01.jpg):
   * - Smoothly drivable Rapier3D ramps + arched deck from Vice Beach (x=192) to Leonida Key (x=364)
   * - Concrete piers descending into turquoise bay
   * - Signature GTA 6 hot-magenta underside LED uplights reflecting off the water!
   */
  private buildNeonCausewayBridge(): void {
    const { scene, physics, neonMaterials } = this.ctx;

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xb9b4aa, roughness: 0.82 });
    const asphaltMat = this.ctx.wetAsphalt(new THREE.MeshStandardMaterial({ color: 0x2a2d35, roughness: 0.78, metalness: 0.05 }));
    const railMat = new THREE.MeshStandardMaterial({ color: 0xd8d5ce, roughness: 0.65, metalness: 0.25 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2f3542, roughness: 0.45, metalness: 0.78 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff0c8,
      emissive: 0xffd27a,
      emissiveIntensity: 2.2,
    });

    this.bridgeNeonMat = new THREE.MeshStandardMaterial({
      color: 0xff3be2,
      emissive: 0xff1ed6,
      emissiveIntensity: 2.6,
      roughness: 0.2,
    });
    neonMaterials.push(this.bridgeNeonMat);

    const glowTex = createSoftGlowTexture();
    this.bridgeGlowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xff2ad4,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const bridgeW = 14.4;
    const segments = 22;
    const totalSpan = CAUSEWAY_END_X - CAUSEWAY_START_X;
    const segDx = totalSpan / segments;

    for (let i = 0; i < segments; i++) {
      const x0 = CAUSEWAY_START_X + i * segDx;
      const x1 = x0 + segDx;
      const xm = (x0 + x1) * 0.5;
      const y0 = getCausewayBridgeHeight(x0, CAUSEWAY_Z) ?? 0;
      const y1 = getCausewayBridgeHeight(x1, CAUSEWAY_Z) ?? 0;
      const ym = (y0 + y1) * 0.5;
      const dy = y1 - y0;
      const segLen = Math.hypot(segDx, dy) + 0.25;
      const pitch = -Math.atan2(dy, segDx); // slope along +X (rotate around Z!)

      const deckGrp = new THREE.Group();
      deckGrp.position.set(xm, ym - 0.38, CAUSEWAY_Z);
      deckGrp.rotation.z = -pitch; // +dy as x increases => tilt nose up around +Z

      const slab = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.78, bridgeW), concreteMat);
      slab.receiveShadow = true;
      deckGrp.add(slab);

      const roadTop = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.06, bridgeW - 1.8), asphaltMat);
      roadTop.position.y = 0.41;
      roadTop.receiveShadow = true;
      deckGrp.add(roadTop);

      // Dashed yellow bridge centerline
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(segLen * 0.65, 0.02, 0.28),
        new THREE.MeshStandardMaterial({ color: 0xf0b83a, roughness: 0.7 })
      );
      stripe.position.y = 0.45;
      deckGrp.add(stripe);

      // Side concrete Jersey barriers + tubular railings
      for (const sz of [-1, 1]) {
        const barrier = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.92, 0.55), railMat);
        barrier.position.set(0, 0.78, sz * (bridgeW / 2 - 0.28));
        deckGrp.add(barrier);

        // Hot-magenta underside LED strip along outer girders!
        if (xm > 224 && xm < 342) {
          const neonStrip = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.26, 0.28), this.bridgeNeonMat);
          neonStrip.position.set(0, -0.44, sz * (bridgeW / 2 - 0.55));
          deckGrp.add(neonStrip);
        }
      }

      scene.add(deckGrp);

      // Exact Rapier3D physics deck + barriers rotated smoothly along the bridge curve!
      // Note: createStaticBox uses Euler(pitch, yaw, 0, 'YXZ'): with yaw = +PI/2, local +Z points to +X,
      // and negative pitch tilts local +Z upward!
      const slopeAngle = Math.atan2(dy, segDx);
      physics.createStaticBox(xm, ym - 0.38, CAUSEWAY_Z, bridgeW / 2, 0.39, segLen / 2, Math.PI / 2, -slopeAngle, 1.0);
      for (const sz of [-1, 1]) {
        physics.createStaticBox(
          xm,
          ym + 0.42,
          CAUSEWAY_Z + sz * (bridgeW / 2 - 0.28),
          0.32,
          0.55,
          segLen / 2,
          Math.PI / 2,
          -slopeAngle,
          0.5
        );
      }

      // Arched concrete piers & warm bridge streetlights every 2 segments
      if (i % 2 === 1 && xm > 218 && xm < 348) {
        const pierH = ym + 4.2;
        for (const pz of [-4.8, 4.8]) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.88, pierH, 10), concreteMat);
          col.position.set(xm, ym - 0.6 - pierH / 2, CAUSEWAY_Z + pz);
          col.castShadow = col.receiveShadow = true;
          scene.add(col);
        }
        // Horizontal pier cross-beam + glowing magenta arch uplight wash!
        const beam = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.25, 12.2), concreteMat);
        beam.position.set(xm, ym - 1.35, CAUSEWAY_Z);
        scene.add(beam);

        const underNeon = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25, 11.4), this.bridgeNeonMat);
        underNeon.position.set(xm, ym - 2.0, CAUSEWAY_Z);
        scene.add(underNeon);

        // Glowing magenta reflection halo projected onto the bay water surface below!
        const waterWash = new THREE.Mesh(new THREE.PlaneGeometry(16, 22), this.bridgeGlowMat);
        waterWash.rotation.x = -Math.PI / 2;
        waterWash.position.set(xm, WATER_LEVEL + 0.08, CAUSEWAY_Z);
        scene.add(waterWash);

        // Twin bridge streetlights
        for (const sz of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 5.4, 7), poleMat);
          post.position.set(xm, ym + 2.7, CAUSEWAY_Z + sz * (bridgeW / 2 - 0.3));
          scene.add(post);
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 1.15), bulbMat);
          head.position.set(xm, ym + 5.35, CAUSEWAY_Z + sz * (bridgeW / 2 - 0.85));
          scene.add(head);
        }
      }
    }

    // Bridge approach connecting paved road strip onto Vice Beach (x=180..196 at z=36)
    const approach = new THREE.Mesh(new THREE.PlaneGeometry(18, 15.2), asphaltMat);
    approach.rotation.x = -Math.PI / 2;
    approach.position.set(187, 0.04, CAUSEWAY_Z);
    approach.receiveShadow = true;
    scene.add(approach);
  }

  /**
   * Leonida Key Offshore Island (SAFEHOUSE_VEHICLES_01.jpg + Leonida_Keys_01.jpg):
   * - Weathered turquoise-painted clapboard stilt safehouse with wrap-around wooden porch,
   *   diagonal stairs, gable corrugated roof, warm interior windows & open carport stilts
   * - Wooden marina boat dock extending into translucent turquoise lagoon
   * - Lush tropical palm groves + sandbar islet palms + coastal jump ramp
   */
  private buildLeonidaKeySafehouseAndDock(): void {
    const { scene, renderer, physics, rand, addPalmTree, addStuntRamp, footprints } = this.ctx;

    const sx = 394;
    const sz = 16;
    const baseY = getTerrainHeight(sx, sz);

    const turquoiseClapboard = new THREE.MeshStandardMaterial({
      map: createWoodPlankTexture(renderer, '#4a9b95', '#2a5a58', true),
      roughness: 0.86,
      metalness: 0.04,
    });
    const timberMat = new THREE.MeshStandardMaterial({
      map: createWoodPlankTexture(renderer, '#8f7254', '#4d3a27', false),
      roughness: 0.9,
    });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x3b484e, roughness: 0.62, metalness: 0.45 });
    const warmWindowMat = new THREE.MeshStandardMaterial({
      color: 0x3b4e5a,
      emissive: 0xffc878,
      emissiveIntensity: 0.65,
      roughness: 0.2,
    });

    const house = new THREE.Group();
    house.position.set(sx, baseY, sz);
    house.rotation.y = -0.25;

    const deckH = 3.2;
    const deckW = 14.5;
    const deckD = 10.2;

    // Concrete/timber stilt columns supporting the raised coastal safehouse (leaving carport open below!)
    for (const px of [-6.4, -2.2, 2.2, 6.4]) {
      for (const pz of [-4.4, 0, 4.4]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, deckH + 0.6, 0.42), timberMat);
        post.position.set(px, deckH / 2 - 0.25, pz);
        post.castShadow = post.receiveShadow = true;
        house.add(post);
      }
    }

    // Elevated wrap-around timber porch deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.36, deckD), timberMat);
    deck.position.y = deckH;
    deck.castShadow = deck.receiveShadow = true;
    house.add(deck);

    // Porch railings along front & sides
    const frontRail = new THREE.Mesh(new THREE.BoxGeometry(deckW * 0.66, 0.95, 0.14), timberMat);
    frontRail.position.set(-2.2, deckH + 0.62, deckD / 2 - 0.15);
    house.add(frontRail);
    const leftRail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, deckD), timberMat);
    leftRail.position.set(-deckW / 2 + 0.15, deckH + 0.62, 0);
    house.add(leftRail);

    // Diagonal external wooden staircase climbing up to the porch
    const stairs = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.28, 5.4), timberMat);
    stairs.position.set(4.6, deckH * 0.5, deckD / 2 + 1.8);
    stairs.rotation.x = Math.atan2(deckH, 4.4);
    stairs.castShadow = true;
    house.add(stairs);

    // Main weathered turquoise clapboard cabin volume
    const cabinW = 11.4;
    const cabinH = 3.7;
    const cabinD = 7.4;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(cabinW, cabinH, cabinD), turquoiseClapboard);
    cabin.position.set(-0.6, deckH + cabinH / 2 + 0.18, -0.8);
    cabin.castShadow = cabin.receiveShadow = true;
    house.add(cabin);

    // Windows with shutters
    for (const wx of [-4.2, -0.8, 2.6]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.45, 0.18), warmWindowMat);
      win.position.set(wx, deckH + 2.05, cabinD / 2 - 0.76);
      house.add(win);
    }

    // Gable roof slopes
    for (const side of [-1, 1]) {
      const slope = new THREE.Mesh(new THREE.BoxGeometry(cabinW + 1.6, 0.24, cabinD * 0.68), roofMat);
      slope.position.set(-0.6, deckH + cabinH + 1.1, -0.8 + side * 2.1);
      slope.rotation.x = side * 0.34;
      slope.castShadow = true;
      house.add(slope);
    }

    // Rooftop TV satellite dish (classic Leonida Keys detail from SAFEHOUSE_VEHICLES_01.jpg!)
    const dish = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.15, 0.25, 12),
      new THREE.MeshStandardMaterial({ color: 0xdcdcdc, roughness: 0.5 })
    );
    dish.position.set(4.5, deckH + 1.6, deckD / 2 - 0.3);
    dish.rotation.x = Math.PI / 2.4;
    house.add(dish);

    scene.add(house);
    physics.createStaticBox(sx, baseY + deckH + 2.0, sz, 7.2, 3.6, 5.2, -0.25);

    footprints.push({
      x: sx,
      z: sz,
      w: 15,
      d: 11,
      h: 8,
      district: 'Leonida Keys',
      color: '#2d8a85',
      label: 'Keys Stilt Safehouse',
    });

    // Paved tropical island loop track pad arriving from Causeway Bridge
    const islandRoadMat = new THREE.MeshStandardMaterial({ color: 0xcfc4a8, roughness: 0.92 });
    const arrivalPad = new THREE.Mesh(new THREE.CylinderGeometry(16, 17, 0.16, 24), islandRoadMat);
    arrivalPad.position.set(378, getTerrainHeight(378, 36) + 0.04, 36);
    arrivalPad.receiveShadow = true;
    scene.add(arrivalPad);

    // Wooden Marina Boat Dock extending into the southern turquoise cove
    const dockX = 360;
    const dockZ = 98;
    const dockLen = 32;
    const dockDeck = new THREE.Mesh(new THREE.BoxGeometry(dockLen, 0.35, 6.2), timberMat);
    dockDeck.position.set(dockX, 0.65, dockZ);
    dockDeck.castShadow = dockDeck.receiveShadow = true;
    scene.add(dockDeck);
    physics.createStaticBox(dockX, 0.65, dockZ, dockLen / 2, 0.2, 3.1);

    for (let px = dockX - 14; px <= dockX + 14; px += 7) {
      for (const pz of [-2.7, 2.7]) {
        const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 4.4, 8), timberMat);
        piling.position.set(px, -0.8, dockZ + pz);
        piling.castShadow = true;
        scene.add(piling);
      }
    }

    // Tropical palm groves across Leonida Key Island & the two scenic offshore islets!
    const palmSpots: Array<[number, number]> = [
      [372, 12],
      [382, -10],
      [408, -6],
      [424, 18],
      [422, 46],
      [406, 72],
      [388, 86],
      [370, 64],
      [414, 96],
      [432, 32],
      [396, -24],
      [376, -34],
      [418, -28],
      [394, 54],
      [368, -14],
      // North Sandbar Islet (322, -125)
      [318, -128],
      [327, -118],
      [314, -114],
      [330, -135],
      // South Reef Cay (338, 178)
      [336, 176],
      [344, 184],
      [330, 186],
    ];
    for (const [px, pz] of palmSpots) {
      const py = getTerrainHeight(px, pz);
      if (py > 0.1) addPalmTree(px + (rand() - 0.5) * 3, pz + (rand() - 0.5) * 3, py);
    }

    // Coastal island mega-jump aimed back toward the turquoise bay!
    const rampY = getTerrainHeight(416, 62);
    addStuntRamp('莱奥尼达礁岛飞海跳台', 416, 62, 10, 15, 4.2, -Math.PI * 0.65, rampY);
  }

  /**
   * Vice Beach Hero Props (Vice_City_05.jpg):
   * - Iconic Yellow/Orange Raised Wooden Lifeguard Tower on Stilts with cantilevered awning
   * - Colorful beach umbrellas & lounge chairs scattered across the powdery ivory sand
   */
  private buildViceBeachLifeguardAndClutter(): void {
    const { scene, renderer, physics, rand } = this.ctx;

    const lx = 217;
    const lz = 64;
    const ly = getTerrainHeight(lx, lz);

    const yellowWood = new THREE.MeshStandardMaterial({
      map: createWoodPlankTexture(renderer, '#f2b824', '#b87612', true),
      roughness: 0.72,
    });
    const orangeTrim = new THREE.MeshStandardMaterial({ color: 0xe6651f, roughness: 0.68 });
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x5c432e, roughness: 0.9 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x203b4f,
      roughness: 0.08,
      metalness: 0.2,
      clearcoat: 1.0,
    });

    const tower = new THREE.Group();
    tower.position.set(lx, ly, lz);
    tower.rotation.y = Math.PI / 2; // Facing east toward the turquoise surf!

    // 4 angled support stilts
    for (const sx of [-1.6, 1.6]) {
      for (const sz of [-1.6, 1.6]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.2, 0.24), darkWood);
        leg.position.set(sx, 1.45, sz);
        leg.castShadow = true;
        tower.add(leg);
      }
    }

    // Elevated deck platform & safety rails
    const deck = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.26, 4.8), yellowWood);
    deck.position.y = 2.95;
    deck.castShadow = deck.receiveShadow = true;
    tower.add(deck);

    for (const rz of [-2.25, 2.25]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.9, 0.14), yellowWood);
      rail.position.set(0, 3.5, rz);
      tower.add(rail);
    }

    // Lifeguard watch booth with dark tinted panoramic glass & cantilevered yellow roof
    const booth = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 2.8), yellowWood);
    booth.position.set(0, 4.15, -0.35);
    booth.castShadow = true;
    tower.add(booth);

    const winBand = new THREE.Mesh(new THREE.BoxGeometry(3.28, 0.95, 2.88), glassMat);
    winBand.position.set(0, 4.5, -0.35);
    tower.add(winBand);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.28, 5.4), orangeTrim);
    roof.position.set(0, 5.45, -0.1);
    roof.rotation.x = 0.08;
    roof.castShadow = true;
    tower.add(roof);

    // Distinctive triangular roof crest (from Vice_City_05.jpg!)
    const crest = new THREE.Mesh(new THREE.ConeGeometry(1.4, 1.35, 3), yellowWood);
    crest.position.set(0, 6.2, -0.2);
    crest.rotation.y = Math.PI / 6;
    tower.add(crest);

    // Side access stairs
    const stair = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.22, 4.2), yellowWood);
    stair.position.set(-2.6, 1.45, 0.6);
    stair.rotation.x = 0.68;
    tower.add(stair);

    // Red rescue buoy hanging on railing
    const buoy = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.14, 0.55, 6, 8),
      new THREE.MeshStandardMaterial({ color: 0xe61e2a, roughness: 0.4 })
    );
    buoy.position.set(2.55, 3.5, 1.8);
    tower.add(buoy);

    scene.add(tower);
    physics.createStaticBox(lx, ly + 2.8, lz, 2.5, 2.8, 2.5);

    // Second iconic teal/coral lifeguard tower further north on Vice Beach
    const tower2 = tower.clone();
    const ly2 = getTerrainHeight(216, -68);
    tower2.position.set(216, ly2, -68);
    scene.add(tower2);
    physics.createStaticBox(216, ly2 + 2.8, -68, 2.5, 2.8, 2.5);

    // Colorful Vice Beach umbrellas & white beach loungers batched into InstancedMeshes (only 3 draw calls!)
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.6, roughness: 0.4 });
    const chairMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.78 });
    const umbGeo = new THREE.ConeGeometry(1.85, 0.65, 10, 1, true);
    const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6);
    const chairGeo = new THREE.BoxGeometry(0.76, 0.26, 1.95);
    const umbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, side: THREE.DoubleSide });
    const umbrellaColors = [0xff4b9a, 0x22d3ee, 0xfbbf24, 0xf97316, 0xf8fafc, 0x34d399];

    const uSpots: Array<{ x: number; y: number; z: number; c: number; tilt: number; yaw: number }> = [];
    for (let i = 0; i < 22; i++) {
      const bz = -165 + i * 15.2 + (rand() - 0.5) * 4;
      if (Math.abs(bz - CAUSEWAY_Z) < 16 || Math.abs(bz - 108) < 16) continue;
      const bx = 210 + (i % 3) * 6.5 + (rand() - 0.5) * 2.5;
      const by = getTerrainHeight(bx, bz);
      if (by < -0.12) continue;
      uSpots.push({
        x: bx,
        y: by,
        z: bz,
        c: umbrellaColors[i % umbrellaColors.length],
        tilt: (rand() - 0.5) * 0.16,
        yaw: Math.PI / 2 + (rand() - 0.5) * 0.25,
      });
    }
    if (uSpots.length > 0) {
      const mPoles = new THREE.InstancedMesh(poleGeo, poleMat, uSpots.length);
      const mTops = new THREE.InstancedMesh(umbGeo, umbMat, uSpots.length);
      const mChairs = new THREE.InstancedMesh(chairGeo, chairMat, uSpots.length);
      const dummy = new THREE.Object3D();
      const tmpCol = new THREE.Color();
      uSpots.forEach((u, idx) => {
        dummy.position.set(u.x, u.y + 1.15, u.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mPoles.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(u.x, u.y + 2.25, u.z);
        dummy.rotation.set(0, 0, u.tilt);
        dummy.updateMatrix();
        mTops.setMatrixAt(idx, dummy.matrix);
        mTops.setColorAt(idx, tmpCol.setHex(u.c));

        dummy.position.set(u.x + 0.8, u.y + 0.16, u.z + 0.5);
        dummy.rotation.set(0, u.yaw, 0);
        dummy.updateMatrix();
        mChairs.setMatrixAt(idx, dummy.matrix);
      });
      scene.add(mPoles, mTops, mChairs);
    }
  }

  /**
   * Mount Kalaga National Park (Vice_City_01.jpg + Mount_Kalaga_National_Park_02.jpg):
   * - Giant illuminated 3D weathered steel-truss "VICE CITY" hillside sign with ground uplight cones!
   * - Instanced coastal pine/cypress forest & granite cliff boulders carpeting the mountains
   * - Highway cliff guardrails along the winding mountain road + Summit Overlook Jump!
   */
  private buildMountKalagaForestAndViceSign(): void {
    const { scene, physics, rand, addStuntRamp } = this.ctx;

    // 1. Giant Weathered 3D "VICE CITY" Steel-Truss Illuminated Hillside Sign (Vice_City_01.jpg!)
    this.buildViceCityHillsideSign(58, -258);

    // 2. Instanced Mount Kalaga Coastal Pine / Cypress Trees (only 4 draw calls for 160 trees!)
    const treePositions: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
    for (let attempt = 0; attempt < 520 && treePositions.length < 165; attempt++) {
      const tx = -305 + rand() * 505;
      const tz = -335 + rand() * 145;
      // Also populate the Northwest forested bluff (x < -210, z in [-200..-80])
      const inNW = attempt > 390;
      const px = inNW ? -315 + rand() * 100 : tx;
      const pz = inNW ? -215 + rand() * 135 : tz;

      const py = getTerrainHeight(px, pz);
      if (py < 1.6) continue;
      if (queryMountainRoad(px, pz).dist < 11.5) continue;
      if (Math.hypot(px - 58, pz + 258) < 28) continue; // Keep VICE CITY sign view clear!
      if (Math.hypot(px + 78, pz + 296) < 16) continue; // Keep summit overlook clear!

      treePositions.push({ x: px, y: py, z: pz, s: 0.78 + rand() * 0.75, rot: rand() * Math.PI * 2 });
    }

    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 4.6, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4f3a2a, roughness: 0.95 });
    const tier1Geo = new THREE.ConeGeometry(2.5, 4.6, 7);
    const tier2Geo = new THREE.ConeGeometry(1.9, 4.2, 7);
    const tier3Geo = new THREE.ConeGeometry(1.25, 3.4, 7);
    const pineMat1 = new THREE.MeshStandardMaterial({ color: 0x26482b, roughness: 0.9 });
    const pineMat2 = new THREE.MeshStandardMaterial({ color: 0x335c33, roughness: 0.88 });

    const count = treePositions.length;
    const mTrunk = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const mT1 = new THREE.InstancedMesh(tier1Geo, pineMat1, count);
    const mT2 = new THREE.InstancedMesh(tier2Geo, pineMat2, count);
    const mT3 = new THREE.InstancedMesh(tier3Geo, pineMat1, count);
    mTrunk.castShadow = mT1.castShadow = mT2.castShadow = mT3.castShadow = true;
    mT1.receiveShadow = mT2.receiveShadow = true;

    const dummy = new THREE.Object3D();
    treePositions.forEach((tp, idx) => {
      dummy.rotation.set(0, tp.rot, 0);
      dummy.scale.setScalar(tp.s);
      dummy.position.set(tp.x, tp.y + 2.1 * tp.s, tp.z);
      dummy.updateMatrix();
      mTrunk.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tp.x, tp.y + 5.0 * tp.s, tp.z);
      dummy.updateMatrix();
      mT1.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tp.x, tp.y + 7.6 * tp.s, tp.z);
      dummy.updateMatrix();
      mT2.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tp.x, tp.y + 9.8 * tp.s, tp.z);
      dummy.updateMatrix();
      mT3.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(mTrunk, mT1, mT2, mT3);

    // 3. Instanced Granite Cliff Boulders on Mount Kalaga slopes
    const rockGeo = new THREE.DodecahedronGeometry(1.8, 1);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6b6760, roughness: 0.93 });
    const rockCoords: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
    for (let i = 0; i < 65; i++) {
      const rx = -295 + rand() * 470;
      const rz = -330 + rand() * 140;
      const ry = getTerrainHeight(rx, rz);
      if (ry < 2.5 || queryMountainRoad(rx, rz).dist < 10.5) continue;
      rockCoords.push({
        x: rx,
        y: ry - 0.3,
        z: rz,
        sx: 0.9 + rand() * 1.9,
        sy: 0.6 + rand() * 1.2,
        sz: 0.9 + rand() * 1.8,
        ry: rand() * Math.PI * 2,
      });
    }
    if (rockCoords.length > 0) {
      const mRock = new THREE.InstancedMesh(rockGeo, rockMat, rockCoords.length);
      mRock.castShadow = mRock.receiveShadow = true;
      rockCoords.forEach((rc, idx) => {
        dummy.position.set(rc.x, rc.y, rc.z);
        dummy.rotation.set(rand() * 0.4, rc.ry, rand() * 0.4);
        dummy.scale.set(rc.sx, rc.sy, rc.sz);
        dummy.updateMatrix();
        mRock.setMatrixAt(idx, dummy.matrix);
      });
      scene.add(mRock);
    }

    // 4. Mountain Highway Guardrail Posts along outer cliff shoulder
    const postMat = new THREE.MeshStandardMaterial({ color: 0x8e96a0, roughness: 0.55, metalness: 0.5 });
    const postGeo = new THREE.BoxGeometry(0.18, 0.95, 0.18);
    const railPosts: THREE.Matrix4[] = [];
    for (let i = 4; i < MOUNTAIN_ROAD_SAMPLES.length - 4; i += 2) {
      const a = MOUNTAIN_ROAD_SAMPLES[i - 1];
      const b = MOUNTAIN_ROAD_SAMPLES[i + 1];
      const tx = b.x - a.x;
      const tz = b.z - a.z;
      const len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len;
      const nz = tx / len;
      const cur = MOUNTAIN_ROAD_SAMPLES[i];
      for (const side of [-1, 1]) {
        const gx = cur.x + nx * side * 7.8;
        const gz = cur.z + nz * side * 7.8;
        const gy = getTerrainHeight(gx, gz);
        if (gy > 2.2) {
          dummy.position.set(gx, gy + 0.45, gz);
          dummy.rotation.set(0, Math.atan2(tx, tz), 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          railPosts.push(dummy.matrix.clone());
        }
      }
    }
    if (railPosts.length > 0) {
      const mPosts = new THREE.InstancedMesh(postGeo, postMat, railPosts.length);
      railPosts.forEach((mat, idx) => mPosts.setMatrixAt(idx, mat));
      scene.add(mPosts);
    }

    // 5. Mount Kalaga Summit Overlook Timber Deck + Massive Downhill Cliff Jump Ramp!
    const ox = -78;
    const oz = -296;
    const oy = getTerrainHeight(ox, oz);
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x7c5e42, roughness: 0.88 });
    const lookout = new THREE.Mesh(new THREE.BoxGeometry(16, 0.45, 9), deckMat);
    lookout.position.set(ox, oy + 0.12, oz + 10);
    lookout.receiveShadow = true;
    scene.add(lookout);
    physics.createStaticBox(ox, oy + 0.12, oz + 10, 8, 0.25, 4.5);

    // Mega Cliff Stunt Jump launching straight south off Mount Kalaga overlooking Vice City!
    addStuntRamp('卡拉加山顶悬崖飞跃跳台', -58, -280, 11, 16, 3.8, 0, getTerrainHeight(-58, -280));
  }

  /**
   * Builds the iconic GTA 6 weathered white-metal & rusted steel-truss "VICE CITY" sign
   * from Vice_City_01.jpg with glowing warm upward floodlight beams!
   */
  private buildViceCityHillsideSign(cx: number, cz: number): void {
    const { scene, physics, addPalmTree } = this.ctx;
    const baseY = getTerrainHeight(cx, cz);

    const group = new THREE.Group();
    group.position.set(cx, baseY, cz);
    group.rotation.y = -0.18; // Angled gracefully toward Downtown Vice & Ocean Drive

    const letterMat = new THREE.MeshStandardMaterial({
      color: 0xeae2d8,
      emissive: 0xffba78,
      emissiveIntensity: 0.45,
      roughness: 0.68,
      metalness: 0.22,
    });
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x5c3626, // Weathered rusted steel scaffolding (Vice_City_01.jpg!)
      roughness: 0.88,
      metalness: 0.55,
    });

    // Helper to stamp bold 3D block strokes for each letter (each ~5.6m wide × 9.6m tall!)
    const addStroke = (lx: number, ox: number, oy: number, w: number, h: number, rotZ = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.65), letterMat);
      m.position.set(lx + ox, oy, 0);
      m.rotation.z = rotZ;
      m.castShadow = m.receiveShadow = true;
      group.add(m);
    };

    const addLetterTruss = (lx: number) => {
      for (const sx of [-1.8, 1.8]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 10.8, 0.24), trussMat);
        post.position.set(lx + sx, 5.2, -1.3);
        group.add(post);
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.2, 11.4, 0.2), trussMat);
        brace.position.set(lx + sx, 4.6, -2.9);
        brace.rotation.x = -0.34;
        group.add(brace);
      }
      for (const cy of [2.5, 5.8, 8.8]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.22, 0.22), trussMat);
        bar.position.set(lx, cy, -1.3);
        group.add(bar);
      }
    };

    const letters: Array<{ ch: string; x: number }> = [
      { ch: 'V', x: -27 },
      { ch: 'I', x: -20.5 },
      { ch: 'C', x: -14.5 },
      { ch: 'E', x: -7.5 },
      { ch: 'C', x: 3.5 },
      { ch: 'I', x: 10 },
      { ch: 'T', x: 16.5 },
      { ch: 'Y', x: 24 },
    ];

    for (const { ch, x } of letters) {
      addLetterTruss(x);
      if (ch === 'V') {
        addStroke(x, -1.4, 5.2, 1.5, 9.6, 0.24);
        addStroke(x, 1.4, 5.2, 1.5, 9.6, -0.24);
      } else if (ch === 'I') {
        addStroke(x, 0, 5.2, 1.75, 9.6);
      } else if (ch === 'C') {
        addStroke(x, -1.8, 5.2, 1.55, 9.6);
        addStroke(x, 0.3, 9.25, 4.4, 1.5);
        addStroke(x, 0.3, 1.15, 4.4, 1.5);
      } else if (ch === 'E') {
        addStroke(x, -1.8, 5.2, 1.55, 9.6);
        addStroke(x, 0.3, 9.25, 4.4, 1.5);
        addStroke(x, 0.0, 5.2, 3.9, 1.4);
        addStroke(x, 0.3, 1.15, 4.4, 1.5);
      } else if (ch === 'T') {
        addStroke(x, 0, 9.25, 5.4, 1.55);
        addStroke(x, 0, 4.6, 1.7, 8.6);
      } else if (ch === 'Y') {
        addStroke(x, -1.35, 7.6, 1.45, 5.0, 0.38);
        addStroke(x, 1.35, 7.6, 1.45, 5.0, -0.38);
        addStroke(x, 0, 3.0, 1.65, 5.4);
      }
    }

    // Warm golden ground uplight cones washing upward onto the letters (Vice_City_01.jpg!)
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xffb866,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.viceSignCones.push(coneMat);

    const lampBoxMat = new THREE.MeshStandardMaterial({
      color: 0x22262e,
      emissive: 0xffc470,
      emissiveIntensity: 1.5,
    });

    for (const ux of [-24, -12, 0, 12, 22]) {
      const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.65), lampBoxMat);
      fixture.position.set(ux, 0.25, 2.2);
      group.add(fixture);

      const cone = new THREE.Mesh(new THREE.ConeGeometry(4.6, 10.5, 16, 1, true), coneMat);
      cone.position.set(ux, 5.4, 0.8);
      cone.rotation.z = Math.PI; // Inverted cone fanning upward!
      group.add(cone);
    }

    scene.add(group);
    physics.createStaticBox(cx, baseY + 5.2, cz, 28, 5.2, 2.4, -0.18);

    // Tall coastal palms silhouetted behind the VICE CITY sign (just like Vice_City_01.jpg!)
    for (const [ox, oz] of [
      [-26, -6],
      [-18, -8],
      [18, -7],
      [27, -6],
    ]) {
      addPalmTree(cx + ox, cz + oz, getTerrainHeight(cx + ox, cz + oz));
    }
  }

  /**
   * Grassrivers Wetlands & Swamp Marsh (Grassrivers_01.jpg + Grassrivers_03.jpg):
   * - Elevated drivable timber boardwalk causeway from z=108 west into the flooded wetlands
   * - Weathered timber Airboat Shack & Dock with parked metal Airboat + spinning fan cage
   * - Instanced sawgrass reed clusters, floating emerald lily pads & swamp cypress trees
   */
  private buildGrassriversWetlandsAndAirboatShack(): void {
    const { scene, renderer, physics, rand, footprints } = this.ctx;

    const timberMat = new THREE.MeshStandardMaterial({
      map: createWoodPlankTexture(renderer, '#7a6045', '#3e2d1d', true),
      roughness: 0.92,
    });
    const tinMat = new THREE.MeshStandardMaterial({ color: 0x5c6669, roughness: 0.65, metalness: 0.55 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x8d97a3, roughness: 0.38, metalness: 0.78 });

    // 1. Drivable Elevated Timber Boardwalk Causeway (x=-188 -> -292, z=108, y=0.52m)
    const bwLen = Math.abs(BOARDWALK_END_X - BOARDWALK_START_X);
    const bwMidX = (BOARDWALK_START_X + BOARDWALK_END_X) * 0.5;
    const bwDeck = new THREE.Mesh(new THREE.BoxGeometry(bwLen, 0.42, 9.6), timberMat);
    bwDeck.position.set(bwMidX, BOARDWALK_Y - 0.16, BOARDWALK_Z);
    bwDeck.castShadow = bwDeck.receiveShadow = true;
    scene.add(bwDeck);
    physics.createStaticBox(bwMidX, BOARDWALK_Y - 0.16, BOARDWALK_Z, bwLen / 2, 0.21, 4.8, 0, 0, 0.95);

    // Timber pilings & rustic wooden low curb rails along boardwalk
    for (let px = BOARDWALK_START_X - 4; px >= BOARDWALK_END_X + 4; px -= 8) {
      for (const pz of [-4.4, 4.4]) {
        const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 2.8, 7), timberMat);
        pile.position.set(px, -0.4, BOARDWALK_Z + pz);
        scene.add(pile);
      }
    }
    for (const sz of [-4.6, 4.6]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(bwLen, 0.45, 0.32), timberMat);
      curb.position.set(bwMidX, BOARDWALK_Y + 0.25, BOARDWALK_Z + sz);
      scene.add(curb);
      physics.createStaticBox(bwMidX, BOARDWALK_Y + 0.25, BOARDWALK_Z + sz, bwLen / 2, 0.24, 0.18);
    }

    // 2. Grassrivers Airboat Dock & Weathered Shack at (-298, 108) (Grassrivers_01.jpg!)
    const dockPad = new THREE.Mesh(new THREE.BoxGeometry(20, 0.48, 18), timberMat);
    dockPad.position.set(-298, BOARDWALK_Y - 0.14, BOARDWALK_Z);
    dockPad.receiveShadow = true;
    scene.add(dockPad);
    physics.createStaticBox(-298, BOARDWALK_Y - 0.14, BOARDWALK_Z, 10, 0.24, 9);

    const shack = new THREE.Group();
    shack.position.set(-302, BOARDWALK_Y + 0.1, BOARDWALK_Z - 5.2);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(8.2, 3.4, 5.4), timberMat);
    cabin.position.y = 1.7;
    cabin.castShadow = cabin.receiveShadow = true;
    shack.add(cabin);

    const tinRoof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.18, 6.8), tinMat);
    tinRoof.position.set(0, 3.65, 0.2);
    tinRoof.rotation.x = 0.14;
    tinRoof.castShadow = true;
    shack.add(tinRoof);

    const shackSignTex = createNeonSignTexture('AIRGATOR', 'GRASSRIVERS AIRBOAT TOURS', '#fbbf24', '#fef3c7', '#231b14');
    const shackSign = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 1.5, 0.22),
      new THREE.MeshStandardMaterial({
        map: shackSignTex,
        emissive: 0xffffff,
        emissiveMap: shackSignTex,
        emissiveIntensity: 0.65,
      })
    );
    shackSign.position.set(0, 4.35, 2.8);
    shack.add(shackSign);
    scene.add(shack);
    physics.createStaticBox(-302, BOARDWALK_Y + 1.8, BOARDWALK_Z - 5.2, 4.2, 1.8, 2.8);

    footprints.push({
      x: -302,
      z: BOARDWALK_Z - 5.2,
      w: 12,
      d: 10,
      h: 4.5,
      district: 'Grassrivers',
      color: '#5a6337',
      label: 'Airboat Shack',
    });

    // 3. Detailed Moored Grassrivers Airboat right alongside the dock (Grassrivers_01 & 03.jpg!)
    const airboat = new THREE.Group();
    airboat.position.set(-296, WATER_LEVEL + 0.28, BOARDWALK_Z + 11.5);
    airboat.rotation.y = 0.42;

    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.55, 5.4), metalMat);
    hull.castShadow = true;
    airboat.add(hull);

    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.85, 0.75),
      new THREE.MeshStandardMaterial({ color: 0x3b4d34, roughness: 0.85 })
    );
    seat.position.set(0, 1.05, -0.4);
    airboat.add(seat);

    // Iconic circular mesh fan cage & spinning twin-blade propeller at stern
    const cage = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.06, 8, 20),
      new THREE.MeshStandardMaterial({ color: 0xb5bec9, metalness: 0.85, roughness: 0.3 })
    );
    cage.position.set(0, 1.55, -2.15);
    airboat.add(cage);

    const fanHub = new THREE.Group();
    fanHub.position.set(0, 1.55, -2.15);
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.16, 0.06), tinMat);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.05, 0.06), tinMat);
    fanHub.add(blade1, blade2);
    airboat.add(fanHub);
    this.airboatFan = fanHub;
    scene.add(airboat);

    // 4. Instanced Sawgrass Reed Clusters across the entire Grassrivers wetlands!
    const sawTex = createSawgrassTexture();
    const sawMat = new THREE.MeshStandardMaterial({
      map: sawTex,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
      roughness: 0.86,
    });
    const reedGeo = new THREE.PlaneGeometry(3.2, 2.5);
    const reedPositions: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];

    for (let i = 0; i < 180; i++) {
      const rx = -335 + rand() * 128;
      const rz = -45 + rand() * 265;
      if (Math.abs(rz - BOARDWALK_Z) < 10 && rx > -312) continue;
      const ry = getTerrainHeight(rx, rz);
      if (ry < -1.15 || ry > 1.2) continue;
      reedPositions.push({ x: rx, y: Math.max(ry, WATER_LEVEL - 0.15), z: rz, s: 0.75 + rand() * 0.85, rot: rand() * Math.PI });
    }

    const mReedA = new THREE.InstancedMesh(reedGeo, sawMat, reedPositions.length);
    const mReedB = new THREE.InstancedMesh(reedGeo, sawMat, reedPositions.length);
    const dummy = new THREE.Object3D();
    reedPositions.forEach((rp, idx) => {
      dummy.position.set(rp.x, rp.y + 1.0 * rp.s, rp.z);
      dummy.scale.setScalar(rp.s);
      dummy.rotation.set(0, rp.rot, 0);
      dummy.updateMatrix();
      mReedA.setMatrixAt(idx, dummy.matrix);

      dummy.rotation.set(0, rp.rot + Math.PI * 0.5, 0);
      dummy.updateMatrix();
      mReedB.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(mReedA, mReedB);

    // 5. Instanced Floating Emerald Lily-Pad Clusters on the dark Grassrivers mirror water (Grassrivers_03.jpg!)
    const padGeo = new THREE.CircleGeometry(0.55, 8);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshStandardMaterial({ color: 0x4b7d31, roughness: 0.62 });
    const padMatrices: THREE.Matrix4[] = [];
    for (let c = 0; c < 34; c++) {
      const cx = -325 + rand() * 115;
      const cz = -30 + rand() * 240;
      if (Math.abs(cz - BOARDWALK_Z) < 8) continue;
      for (let k = 0; k < 7; k++) {
        const px = cx + (rand() - 0.5) * 6.5;
        const pz = cz + (rand() - 0.5) * 6.5;
        if (getTerrainHeight(px, pz) < WATER_LEVEL - 0.05) {
          dummy.position.set(px, WATER_LEVEL + 0.04, pz);
          dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          dummy.scale.setScalar(0.55 + rand() * 0.9);
          dummy.updateMatrix();
          padMatrices.push(dummy.matrix.clone());
        }
      }
    }
    if (padMatrices.length > 0) {
      const mPads = new THREE.InstancedMesh(padGeo, padMat, padMatrices.length);
      padMatrices.forEach((m, i) => mPads.setMatrixAt(i, m));
      scene.add(mPads);
    }

    // 6. Gnarled Swamp Cypress Trees rising out of Grassrivers marsh hummocks
    const cyTrunk = new THREE.CylinderGeometry(0.22, 0.58, 7.5, 7);
    const cyCanopy = new THREE.DodecahedronGeometry(3.2, 1);
    const cyBarkMat = new THREE.MeshStandardMaterial({ color: 0x4f4438, roughness: 0.95 });
    const cyLeafMat = new THREE.MeshStandardMaterial({ color: 0x3b5930, roughness: 0.92 });
    const cyPts: Array<[number, number, number]> = [];
    for (let i = 0; i < 42; i++) {
      const cx = -332 + rand() * 118;
      const cz = -40 + rand() * 250;
      if (Math.abs(cz - BOARDWALK_Z) < 13 && cx > -316) continue;
      cyPts.push([cx, Math.max(WATER_LEVEL - 0.5, getTerrainHeight(cx, cz)), cz]);
    }
    const mCyT = new THREE.InstancedMesh(cyTrunk, cyBarkMat, cyPts.length);
    const mCyC = new THREE.InstancedMesh(cyCanopy, cyLeafMat, cyPts.length);
    mCyT.castShadow = mCyC.castShadow = true;
    cyPts.forEach(([cx, cy, cz], idx) => {
      const s = 0.8 + rand() * 0.65;
      dummy.position.set(cx, cy + 3.4 * s, cz);
      dummy.rotation.set((rand() - 0.5) * 0.14, rand() * 6.28, (rand() - 0.5) * 0.14);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      mCyT.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(cx, cy + 7.8 * s, cz);
      dummy.scale.set(s * 1.25, s * 0.68, s * 1.15);
      dummy.updateMatrix();
      mCyC.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(mCyT, mCyC);
  }

  /**
   * Port Gellhorn Industrial Harbor & Starlet Motel Strip (Port_Gellhorn_01.jpg):
   * - Vintage Starlet Motel with iconic glowing arrow neon tower sign & turquoise courtyard pool
   * - Industrial concrete cargo wharf extending south (z=196..278)
   * - 2 Giant towering steel Port Gantry Cranes + stacks of corrugated weathered shipping containers
   * - Moored coastal cargo barge + harbor stunt jump!
   */
  private buildPortGellhornHarborAndStarletMotel(): void {
    const { scene, renderer, physics, neonMaterials, footprints, addPalmTree, addStuntRamp } = this.ctx;

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x6b7078, roughness: 0.88 });
    const asphaltMat = this.ctx.wetAsphalt(new THREE.MeshStandardMaterial({ color: 0x2a2d35, roughness: 0.82 }));

    // South extension roads connecting Vice City avenues cleanly into Port Gellhorn Waterfront!
    for (const rx of [-108, -36, 36, 108]) {
      const ext = new THREE.Mesh(new THREE.PlaneGeometry(15.5, 62), asphaltMat);
      ext.rotation.x = -Math.PI / 2;
      ext.position.set(rx, 0.16, 224);
      ext.receiveShadow = true;
      scene.add(ext);
    }
    const harborBoulevard = new THREE.Mesh(new THREE.PlaneGeometry(360, 15.5), asphaltMat);
    harborBoulevard.rotation.x = -Math.PI / 2;
    harborBoulevard.position.set(0, 0.17, 248);
    harborBoulevard.receiveShadow = true;
    scene.add(harborBoulevard);

    // Concrete harbor quay wall edge along z=277
    const quayWall = new THREE.Mesh(new THREE.BoxGeometry(390, 4.2, 2.2), concreteMat);
    quayWall.position.set(0, -1.75, 277.5);
    quayWall.receiveShadow = true;
    scene.add(quayWall);

    // 1. Starlet Motel & Vintage Neon Arrow Sign at (-142, 232) (Port_Gellhorn_01.jpg!)
    const mx = -142;
    const mz = 228;
    const motelGrp = new THREE.Group();
    motelGrp.position.set(mx, 0.14, mz);

    const motelWall = new THREE.MeshStandardMaterial({ color: 0x8e867c, roughness: 0.86 });
    const motelRoof = new THREE.MeshStandardMaterial({ color: 0x3c434d, roughness: 0.72, metalness: 0.35 });
    const motelBody = new THREE.Mesh(new THREE.BoxGeometry(28, 4.8, 12), motelWall);
    motelBody.position.y = 2.4;
    motelBody.castShadow = motelBody.receiveShadow = true;
    motelGrp.add(motelBody);

    const overhang = new THREE.Mesh(new THREE.BoxGeometry(30, 0.36, 14.5), motelRoof);
    overhang.position.y = 4.95;
    overhang.castShadow = true;
    motelGrp.add(overhang);

    // Glowing warm "MOTEL" doorway neon sign
    const doorNeonTex = createNeonSignTexture('MOTEL', 'LOW RATES · 24H', '#ff6b2b', '#ffba66', '#1c120d');
    const doorNeonMat = new THREE.MeshStandardMaterial({
      map: doorNeonTex,
      emissive: 0xffffff,
      emissiveMap: doorNeonTex,
      emissiveIntensity: 1.35,
    });
    neonMaterials.push(doorNeonMat);
    const doorSign = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.6, 0.25), doorNeonMat);
    doorSign.position.set(0, 3.85, 6.9);
    motelGrp.add(doorSign);

    // Tall Steel-Pole Vintage Starlet MOTEL Illuminated Marquee Sign!
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c362e, roughness: 0.65, metalness: 0.6 });
    for (const px of [-2.4, 2.4]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 11.2, 8), poleMat);
      p.position.set(17.5 + px, 5.6, 8.5);
      p.castShadow = true;
      motelGrp.add(p);
    }
    const starletTex = createMotelSignTexture();
    const starletMat = new THREE.MeshStandardMaterial({
      map: starletTex,
      emissive: 0xffffff,
      emissiveMap: starletTex,
      emissiveIntensity: 1.25,
      roughness: 0.25,
    });
    neonMaterials.push(starletMat);
    const starletBoard = new THREE.Mesh(new THREE.BoxGeometry(7.8, 4.9, 0.55), starletMat);
    starletBoard.position.set(17.5, 9.6, 8.5);
    starletBoard.castShadow = true;
    motelGrp.add(starletBoard);

    // Illuminated turquoise Motel Courtyard Swimming Pool!
    const poolRim = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.28, 7.2), new THREE.MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.85 }));
    poolRim.position.set(-4, 0.14, 12.2);
    motelGrp.add(poolRim);
    const poolWater = new THREE.Mesh(
      new THREE.PlaneGeometry(11.0, 5.8),
      new THREE.MeshStandardMaterial({
        color: 0x22e3f0,
        emissive: 0x10a8c4,
        emissiveIntensity: 0.85,
        roughness: 0.08,
      })
    );
    poolWater.rotation.x = -Math.PI / 2;
    poolWater.position.set(-4, 0.3, 12.2);
    motelGrp.add(poolWater);

    scene.add(motelGrp);
    physics.createStaticBox(mx, 2.6, mz, 14.2, 2.5, 6.2);
    addPalmTree(mx - 18, mz + 9, 0.14);
    addPalmTree(mx + 22, mz + 3, 0.14);
    addPalmTree(mx + 14, mz - 9, 0.14);

    footprints.push({
      x: mx,
      z: mz,
      w: 30,
      d: 14,
      h: 5.5,
      district: 'Port Gellhorn',
      color: '#7a5746',
      label: 'Starlet Motel',
    });

    // 2. Port Gellhorn Cargo Container Yard & Towering Gantry Cranes!
    const containerSpecs: Array<[string, string]> = [
      ['#b82b2b', 'VICE-LINES'],
      ['#1b6a8c', 'LEONIDA'],
      ['#d17d1c', 'GELLHORN'],
      ['#246b47', 'SPRUNK-CO'],
      ['#2b3e63', 'PORT-AUTH'],
    ];
    const containerMats = containerSpecs.map(
      ([hex, code]) =>
        new THREE.MeshStandardMaterial({
          map: createShippingContainerTexture(renderer, hex, code),
          roughness: 0.68,
          metalness: 0.38,
        })
    );

    const contGeo = new THREE.BoxGeometry(12.2, 2.9, 2.8);
    const stacks: Array<[number, number, number, number]> = [
      // [x, z, yaw, levels]
      [-72, 224, 0, 2],
      [-72, 228, 0, 1],
      [-4, 222, 0, 2],
      [-4, 226, 0, 2],
      [14, 224, Math.PI / 2, 1],
      [68, 222, 0, 2],
      [68, 226, 0, 1],
      [88, 224, 0, 2],
      [138, 226, 0, 2],
      [138, 230, 0, 1],
      [2, 265, 0, 2],
      [82, 265, 0, 2],
      [146, 265, 0, 1],
    ];
    stacks.forEach(([cx, cz, yaw, levels], idx) => {
      for (let lv = 0; lv < levels; lv++) {
        const mesh = new THREE.Mesh(contGeo, containerMats[(idx + lv) % containerMats.length]);
        mesh.position.set(cx, 0.14 + 1.45 + lv * 2.92, cz);
        mesh.rotation.y = yaw;
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
      }
      physics.createStaticBox(cx, 0.14 + (levels * 2.9) / 2, cz, 6.1, (levels * 2.9) / 2, 1.4, yaw);
      footprints.push({
        x: cx,
        z: cz,
        w: yaw === 0 ? 12.4 : 3.0,
        d: yaw === 0 ? 3.0 : 12.4,
        h: levels * 3,
        district: 'Port Gellhorn',
        color: '#4e5d73',
      });
    });

    // 2 Towering Port Gellhorn Steel Gantry Cranes straddling the harbor quay!
    for (const [gx, colHex] of [
      [12, 0x1e6091],
      [112, 0xc84b26],
    ] as Array<[number, number]>) {
      this.buildPortGantryCrane(gx, 266, colHex);
    }

    // Moored Coastal Cargo Ship docked at Port Gellhorn Pier (z=298)
    const ship = new THREE.Group();
    ship.position.set(62, WATER_LEVEL + 0.5, 296);
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x263240, roughness: 0.72, metalness: 0.35 });
    const redLine = new THREE.MeshStandardMaterial({ color: 0x8f2424, roughness: 0.78 });
    const shipHull = new THREE.Mesh(new THREE.BoxGeometry(82, 5.2, 18), hullMat);
    shipHull.position.y = 2.2;
    shipHull.castShadow = shipHull.receiveShadow = true;
    ship.add(shipHull);
    const waterLine = new THREE.Mesh(new THREE.BoxGeometry(82.4, 1.6, 18.4), redLine);
    waterLine.position.y = 0.2;
    ship.add(waterLine);
    const bridge = new THREE.Mesh(
      new THREE.BoxGeometry(11, 11.5, 14),
      new THREE.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.75 })
    );
    bridge.position.set(-28, 10.2, 0);
    bridge.castShadow = true;
    ship.add(bridge);
    for (let k = 0; k < 4; k++) {
      const cBox = new THREE.Mesh(contGeo, containerMats[k % containerMats.length]);
      cBox.position.set(-8 + k * 14, 6.2, -3.5);
      ship.add(cBox);
      const cBox2 = new THREE.Mesh(contGeo, containerMats[(k + 2) % containerMats.length]);
      cBox2.position.set(-8 + k * 14, 6.2, 3.5);
      ship.add(cBox2);
    }
    scene.add(ship);

    // Harbor Container Mega Stunt Jump aiming over the docked ship!
    addStuntRamp('格尔霍恩港码头飞船跳台', 52, 266, 11, 16, 4.6, 0, 0.14);
  }

  private buildPortGantryCrane(cx: number, cz: number, paintHex: number): void {
    const { scene, physics } = this.ctx;
    const craneMat = new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.52, metalness: 0.45 });
    const cabMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 });

    const g = new THREE.Group();
    g.position.set(cx, 0.14, cz);

    const h = 30;
    const spanX = 16;
    const spanZ = 12;
    for (const sx of [-spanX / 2, spanX / 2]) {
      for (const sz of [-spanZ / 2, spanZ / 2]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(1.15, h, 1.15), craneMat);
        leg.position.set(sx, h / 2, sz);
        leg.castShadow = true;
        g.add(leg);
        physics.createStaticBox(cx + sx, h / 2, cz + sz, 0.65, h / 2, 0.65);
      }
      // Horizontal base bogie beam
      const baseBeam = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, spanZ + 2), craneMat);
      baseBeam.position.set(sx, 0.7, 0);
      g.add(baseBeam);
    }

    // Long horizontal ship-loading boom extending south over the harbor!
    const boom = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 46), craneMat);
    boom.position.set(0, h - 3.5, 11);
    boom.castShadow = true;
    g.add(boom);

    // Top A-frame mast + suspension stays
    const mast = new THREE.Mesh(new THREE.BoxGeometry(spanX + 1.5, 2.2, 2.4), craneMat);
    mast.position.set(0, h + 1.1, 0);
    g.add(mast);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3.0, 4.4), cabMat);
    cab.position.set(0, h - 6.2, 16);
    g.add(cab);

    scene.add(g);
  }

  /**
   * 3 Animated Luxury Squalo-Style Speedboats cruising around Vice Bay & under the Neon Causeway Bridge,
   * leaving crisp white foam V-wakes (ULTIMATE_EDITION_SQUALO_01.jpg + Leonida_Keys_01.jpg!).
   */
  private buildAnimatedSqualoBoats(): void {
    const { scene } = this.ctx;

    const wakeTex = createSoftGlowTexture();
    const wakeMat = new THREE.MeshBasicMaterial({
      map: wakeTex,
      color: 0xdff8ff,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });

    const boatConfigs = [
      { cx: 288, cz: 36, rx: 28, rz: 108, speed: 0.19, phase: 0.4, accent: 0xff4ba8 }, // Passes right under Neon Bridge!
      { cx: 295, cz: -145, rx: 46, rz: 44, speed: -0.22, phase: 2.1, accent: 0x24e5f0 },
      { cx: 295, cz: 215, rx: 52, rz: 48, speed: 0.17, phase: 4.0, accent: 0xffbe3b },
    ];

    for (const cfg of boatConfigs) {
      const grp = new THREE.Group();
      const whiteHull = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.14,
        metalness: 0.12,
        envMapIntensity: 1.6,
      });
      const accentMat = new THREE.MeshStandardMaterial({
        color: cfg.accent,
        roughness: 0.22,
        metalness: 0.25,
      });
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0x0f2030,
        roughness: 0.06,
        metalness: 0.3,
      });
      const navLight = new THREE.MeshStandardMaterial({
        color: 0x38f7d9,
        emissive: 0x22f0d0,
        emissiveIntensity: 2.2,
      });

      const hull = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.95, 6.6), whiteHull);
      hull.position.y = 0.35;
      hull.castShadow = true;
      grp.add(hull);

      const bow = new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.8, 4), whiteHull);
      bow.rotation.x = Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.scale.set(1.0, 1.0, 0.38);
      bow.position.set(0, 0.35, 4.6);
      grp.add(bow);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.56, 0.28, 6.4), accentMat);
      stripe.position.y = 0.55;
      grp.add(stripe);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.65, 1.4), glassMat);
      windshield.position.set(0, 1.05, 1.1);
      windshield.rotation.x = -0.42;
      grp.add(windshield);

      // Iconic arched Squalo radar spoiler arch!
      const arch = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.1, 8, 16, Math.PI), whiteHull);
      arch.position.set(0, 1.15, -1.25);
      grp.add(arch);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), navLight);
      beacon.position.set(0, 2.3, -1.25);
      grp.add(beacon);

      // Trailing white foam V-wake plane behind stern
      const wakeMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 18), wakeMat);
      wakeMesh.rotation.x = -Math.PI / 2;
      wakeMesh.position.set(0, 0.06, -11.5);
      grp.add(wakeMesh);

      scene.add(grp);
      this.boats.push({
        group: grp,
        wakeMesh,
        centerX: cfg.cx,
        centerZ: cfg.cz,
        radiusX: cfg.rx,
        radiusZ: cfg.rz,
        speed: cfg.speed,
        phase: cfg.phase,
      });
    }
  }

  public update(dt: number, nightFactor: number, sunsetFactor: number): void {
    const t = performance.now() * 0.001;

    // Spin Grassrivers airboat propeller slowly idling at dock
    if (this.airboatFan) {
      this.airboatFan.rotation.z += dt * 4.2;
    }

    // Update VICE CITY hillside sign golden uplight cones
    const coneOp = Math.max(0.06, nightFactor * 0.34 + sunsetFactor * 0.28);
    for (const cm of this.viceSignCones) {
      cm.opacity = coneOp;
    }

    // Pulse magenta under-bridge reflection wash on the bay water
    if (this.bridgeGlowMat) {
      this.bridgeGlowMat.opacity = Math.max(0.14, nightFactor * 0.72 + sunsetFactor * 0.56);
    }

    // Animate cruising Squalo speedboats across the turquoise bay
    for (const b of this.boats) {
      const a = t * b.speed + b.phase;
      const x = b.centerX + Math.cos(a) * b.radiusX;
      const z = b.centerZ + Math.sin(a) * b.radiusZ;
      const vx = -Math.sin(a) * b.radiusX * b.speed;
      const vz = Math.cos(a) * b.radiusZ * b.speed;

      b.group.position.set(x, WATER_LEVEL + 0.04 + Math.sin(t * 2.8 + b.phase) * 0.09, z);
      b.group.rotation.y = Math.atan2(vx, vz);
      b.group.rotation.z = Math.sin(t * 2.1 + b.phase) * 0.045;
      b.wakeMesh.scale.x = 0.92 + Math.sin(t * 6.5 + b.phase) * 0.1;
    }
  }
}
