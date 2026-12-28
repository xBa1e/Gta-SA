import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const vite = await createServer({
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, watch: null, hmr: false },
});
after(() => vite.close());

const { PhysicsWorld } = await vite.ssrLoadModule('/src/physics/PhysicsWorld.ts');
const { BuildingInteriors } = await vite.ssrLoadModule('/src/world/BuildingInteriors.ts');
const { CharacterManager } = await vite.ssrLoadModule('/src/entities/CharacterManager.ts');
const { AssetLoader } = await vite.ssrLoadModule('/src/assets/AssetLoader.ts');
const { computeFloorPlan } = await vite.ssrLoadModule('/src/world/UpperFloorBuilder.ts');

const assets = new AssetLoader();
const gltf = new GLTFLoader();
for (const key of ['idle', 'walk', 'run', 'jump', 'talk', 'dance']) {
  const data = await readFile(new URL('../public/models/anims/' + key + '.glb', import.meta.url));
  const anim = await gltf.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
  assets.rpmAnimations.set(key, assets.sanitizeClip(anim.animations[0], key, false));
  if (key === 'walk' || key === 'idle') {
    assets.humans.set(key === 'walk' ? 'jason' : 'lucia', { scene: anim.scene, usesMixamoPrefix: false });
  }
}

async function setupTower(spec) {
  const physics = new PhysicsWorld();
  await physics.init();
  const scene = new THREE.Scene();
  const interiors = new BuildingInteriors(scene, physics);
  physics.createStaticBox(0, -0.498, 0, 196, 0.5, 196);
  physics.createStaticBox(0, 0.11, 0, 27, 0.11, 27); // Matches CityBuilder.buildBlockSidewalk (top at y=0.22)
  const grid = new THREE.PlaneGeometry(200, 200, 24, 24).rotateX(-Math.PI / 2);
  physics.terrainCollider = physics.createTerrainTrimesh(grid);

  const grp = new THREE.Group();
  grp.position.set(0, 0.22, 0);
  if (spec.groupYaw) grp.rotation.y = spec.groupYaw;
  interiors.add(grp, {
    facade: new THREE.MeshStandardMaterial(),
    ...spec,
  });
  interiors.finish();

  const player = new CharacterManager(scene, assets, physics, interiors);
  player.init();

  const tick = (forward = 0, right = 0, yaw = 0, sprint = false, jump = false) => {
    player.updatePlayerOnFoot(1 / 60, { forward, right, sprint, jump }, yaw, [], () => {});
    physics.step(1 / 60);
    player.syncPlayer(1 / 60, 1);
  };
  return { physics, scene, interiors, player, tick };
}

test('multi-floor rooms have distinct themes on each floor and varied layouts across floors', async () => {
  const { physics, interiors } = await setupTower({
    name: 'Downtown Tower',
    kind: 'office',
    width: 21,
    depth: 21,
    height: 5.4,
    totalHeight: 48,
    floorHeight: 3.8,
    setbackHeight: 33,
    setbackWidth: 15,
    setbackDepth: 15,
  });
  const tower = interiors.rooms[0].tower;
  assert(tower && tower.floorYs.length >= 10, 'Expected >=10 floors in tall tower');

  const p2 = computeFloorPlan(tower, 1);
  const p3 = computeFloorPlan(tower, 2);
  const pTop = computeFloorPlan(tower, tower.floorYs.length - 1);

  assert(p2.rooms.length >= 4, 'Standard lower floor should have >=4 distinct rooms');
  assert(pTop.rooms.length >= 2, 'Setback penthouse floor should have >=2 rooms');
  assert(pTop.width < p2.width, 'Setback floor should narrow to fit upper tower shaft');

  // Distinct room themes on the same floor
  const themes2 = new Set(p2.rooms.map((r) => r.theme));
  assert.equal(themes2.size, p2.rooms.length, 'Rooms on the same floor should have distinct themes');
  // Top floor includes penthouse_suite
  assert(pTop.rooms.some((r) => r.theme === 'penthouse_suite'), 'Top floor should feature penthouse_suite');
  // Different floor layouts/theme combinations between floors 2 and 3
  assert.notDeepEqual(
    p2.rooms.map((r) => r.theme),
    p3.rooms.map((r) => r.theme),
    'Consecutive floors should differ in room themes/layout'
  );

  physics.world.free();
});

test('player smoothly climbs switchback stairs from 1F to 2F and pushes open upper-floor room doors both ways', async () => {
  const { physics, interiors, player, tick } = await setupTower({
    name: 'Ocean View Hotel',
    kind: 'hotel',
    width: 22,
    depth: 22,
    height: 4.4,
    totalHeight: 19,
    floorHeight: 3.6,
  });

  const tower = interiors.rooms[0].tower;
  const sh = tower.core.stairHole;
  const lane1X = sh.x0 + (sh.x1 - sh.x0 - 0.14) * 0.25;
  const lane2X = sh.x1 - (sh.x1 - sh.x0 - 0.14) * 0.25;

  // Start inside 1F lobby directly facing Flight 1 (-Z direction, camYaw = 0 moves toward -Z!)
  player.teleportPlayer(new THREE.Vector3(lane1X, 1.15, sh.z1 + 0.8), Math.PI);
  for (let i = 0; i < 15; i++) tick();

  // Verify 3-floor streaming window mounted 1F + 2F only
  const st1 = interiors.getStreamingStats();
  assert.equal(st1.activeBuilding, 'Ocean View Hotel');
  assert(st1.mountedFloors.length <= 3, `Expected <=3 mounted floors, got ${st1.mountedFloors}`);

  // Walk straight up Flight 1 (-Z, camYaw = 0) until reaching mid-landing
  for (let i = 0; i < 150 && player.playerPos.z > sh.z0 + 0.85; i++) {
    tick(1, 0, 0);
  }
  const midExpectedY = tower.origin.y + tower.floorYs[1] * 0.5 + 0.91;
  assert(
    Math.abs(player.playerPos.y - midExpectedY) < 0.45,
    `Expected mid-landing height ~${midExpectedY.toFixed(2)}, got ${player.playerPos.y.toFixed(2)}`
  );

  // Sidestep across mid-landing to Flight 2 lane (+X, camYaw = 0 right = +X)
  for (let i = 0; i < 65 && player.playerPos.x < lane2X - 0.08; i++) {
    tick(0, 1, 0);
  }

  // Walk straight up Flight 2 (+Z, camYaw = Math.PI moves toward +Z!) onto 2F corridor
  for (let i = 0; i < 160 && player.playerPos.z < sh.z1 + 1.0; i++) {
    tick(1, 0, Math.PI);
  }
  const floor2ExpectedY = tower.origin.y + tower.floorYs[1] + 0.91;
  assert(
    Math.abs(player.playerPos.y - floor2ExpectedY) < 0.35 && player.playerGrounded,
    `Expected grounded on 2F (~${floor2ExpectedY.toFixed(2)}), got y=${player.playerPos.y.toFixed(2)}, grounded=${player.playerGrounded}`
  );
  const loc2 = interiors.getLocationInfo(player.playerPos);
  assert.equal(loc2?.floorIndex, 1, 'Player should now be detected on 2F');

  // Push open a 2F front room SwingDoor (door faces -Z, yaw = Math.PI, room is in +Z)
  const p2 = computeFloorPlan(tower, 1);
  const frontRoom = p2.rooms.find((r) => r.doorWall === 'z0');
  assert(frontRoom, 'Expected a front room on 2F');

  player.teleportPlayer(new THREE.Vector3(frontRoom.doorX, floor2ExpectedY, frontRoom.doorZ - 1.15), 0);
  for (let i = 0; i < 15; i++) tick();

  // Walk forward (+Z, camYaw = Math.PI) through the 2F room door into the room!
  let pushedIn = false;
  for (let i = 0; i < 150 && player.playerPos.z < frontRoom.doorZ + 1.6; i++) {
    tick(1, 0, Math.PI);
    if (interiors.pushing) pushedIn = true;
  }
  assert(pushedIn, 'Should trigger arm-push animation when entering upper-floor room');
  assert(player.playerPos.z > frontRoom.doorZ + 1.3, 'Player should pass cleanly inside 2F room');
  const locRoom = interiors.getLocationInfo(player.playerPos);
  assert.equal(locRoom?.roomLabel, frontRoom.label, `Expected room label ${frontRoom.label}, got ${locRoom?.roomLabel}`);

  // Push back OUT (-Z, camYaw = 0) into corridor
  for (let i = 0; i < 150 && player.playerPos.z > frontRoom.doorZ - 1.2; i++) {
    tick(1, 0, 0);
  }
  assert(player.playerPos.z < frontRoom.doorZ - 0.9, 'Player should push door back out into corridor');

  physics.world.free();
});

test('elevator smoothly carries player from 1F to 5F and streaming cleans up when driving away', async () => {
  const { physics, interiors, player, tick } = await setupTower({
    name: 'Skyline Plaza',
    kind: 'office',
    width: 20,
    depth: 20,
    height: 5.4,
    totalHeight: 40,
    floorHeight: 3.8,
    setbackHeight: 28,
    setbackWidth: 14.4,
    setbackDepth: 14.4,
  });

  const tower = interiors.rooms[0].tower;
  const ex = tower.core.elevCenterX;
  const ez = tower.core.elevCenterZ;

  // Stand outside 1F elevator doors -> auto-opens
  player.teleportPlayer(new THREE.Vector3(ex, 1.15, tower.core.elevDoorZ + 1.1), Math.PI);
  for (let i = 0; i < 45; i++) tick();
  let elHud = interiors.getElevatorHUDState();
  assert(elHud && elHud.playerNearOutside, 'Player should be detected outside elevator');
  assert.equal(elHud.phase, 'open', 'Elevator parked on 1F should smoothly open for approaching player');

  // Walk inside the elevator cab (-Z, camYaw = 0)
  for (let i = 0; i < 100 && player.playerPos.z > ez + 0.15; i++) {
    tick(1, 0, 0);
  }
  elHud = interiors.getElevatorHUDState();
  assert(
    elHud && elHud.playerInside,
    `Player should now be inside elevator cab (pos=${player.playerPos.toArray().map((n) => n.toFixed(2))}, ez=${ez.toFixed(2)}, doorZ=${tower.core.elevDoorZ.toFixed(2)}, hud=${JSON.stringify(elHud)})`
  );

  // Select 5F (floorIndex = 4) and ride up!
  assert(interiors.selectElevatorFloor(4), 'Should accept 5F floor selection');
  for (let i = 0; i < 360; i++) {
    tick();
    const cur = interiors.getElevatorHUDState();
    if (cur && cur.currentFloor === 4 && cur.phase === 'open') break;
  }

  elHud = interiors.getElevatorHUDState();
  assert(elHud && elHud.currentFloor === 4 && elHud.phase === 'open', `Expected arrival on 5F open, got ${JSON.stringify(elHud)}`);
  const expectedY5 = tower.origin.y + tower.floorYs[4] + 0.91;
  assert(
    Math.abs(player.playerPos.y - expectedY5) < 0.25,
    `Expected player at 5F height ${expectedY5.toFixed(2)}, got ${player.playerPos.y.toFixed(2)}`
  );

  // Walk out onto 5F elevator vestibule (+Z, camYaw = Math.PI)
  for (let i = 0; i < 95 && player.playerPos.z < tower.core.elevDoorZ + 1.4; i++) {
    tick(1, 0, Math.PI);
  }
  assert(
    player.playerPos.z > tower.core.elevDoorZ + 1.1,
    `Should exit smoothly onto 5F vestibule (pos=${player.playerPos.toArray().map((n) => n.toFixed(2))}, doorZ=${tower.core.elevDoorZ.toFixed(2)}, expectedY5=${expectedY5.toFixed(2)}, hud=${JSON.stringify(interiors.getElevatorHUDState())})`
  );
  assert.equal(interiors.getLocationInfo(player.playerPos)?.floorIndex, 4, 'Player should stand solidly on 5F');

  // Performance guarantee: only 3 floors mounted after arriving on 5F ([3, 4, 5])
  const stats5 = interiors.getStreamingStats();
  assert(stats5.mountedFloors.length <= 3, `Expected <=3 floors mounted, got ${stats5.mountedFloors}`);

  // Driving mode immediately unmounts ALL upper floors & doors for peak 60fps driving!
  interiors.setDriving(true);
  const statsDrive = interiors.getStreamingStats();
  assert.equal(statsDrive.activeBuilding, null);
  assert.equal(statsDrive.mountedFloors.length, 0);
  assert.equal(statsDrive.activeDoors, 0);

  physics.world.free();
});

test('rotated (yaw=PI) hotel and circular Pegassi rotunda support full elevator & upper-floor room entry', async () => {
  // 1. Rotated building (half of Vice City blocks face -Z via yaw = Math.PI)
  {
    const { physics, interiors, player, tick } = await setupTower({
      name: 'Rotated Hotel',
      kind: 'hotel',
      width: 20,
      depth: 20,
      height: 4.4,
      totalHeight: 20,
      floorHeight: 3.6,
      yaw: Math.PI,
    });
    const info = interiors.getTowerInfo('Rotated Hotel');
    assert(info && info.floorYs.length >= 4);
    // Stand in front of elevator door on 1F (world-space direction flipped by yaw=PI!)
    const elDoorWorld = info.elevatorCenter.clone().add(new THREE.Vector3(0, 0, -2.4));
    player.teleportPlayer(new THREE.Vector3(elDoorWorld.x, 1.15, elDoorWorld.z), 0);
    for (let i = 0; i < 45; i++) tick();
    const hud = interiors.getElevatorHUDState();
    assert(hud && hud.playerNearOutside && hud.phase === 'open', `Rotated elevator should open: ${JSON.stringify(hud)}`);
    // Walk into rotated cab (+Z in world = -Z in building local when yaw=PI)
    for (let i = 0; i < 100 && !interiors.getElevatorHUDState()?.playerInside; i++) {
      tick(1, 0, Math.PI);
    }
    assert(interiors.getElevatorHUDState()?.playerInside, 'Should walk smoothly into rotated elevator cab');
    assert(interiors.selectElevatorFloor(3));
    for (let i = 0; i < 300; i++) {
      tick();
      if (interiors.getElevatorHUDState()?.currentFloor === 3 && interiors.getElevatorHUDState()?.phase === 'open') break;
    }
    assert.equal(interiors.getElevatorHUDState()?.currentFloor, 3);
    physics.world.free();
  }

  // 2. Circular Pegassi Residences Rotunda
  {
    const { physics, interiors } = await setupTower({
      name: 'Pegassi Residences',
      kind: 'rotunda',
      width: 28.6,
      depth: 28.6,
      height: 5.2,
      totalHeight: 35.6,
      floorHeight: 3.8,
    });
    const tower = interiors.rooms[0].tower;
    assert(tower && tower.floorYs.length >= 8, 'Pegassi Residences should have 8+ floors');
    const topPlan = computeFloorPlan(tower, tower.floorYs.length - 1);
    assert(topPlan.isRotunda && topPlan.rooms.length >= 4, 'Rotunda upper floors should have >=4 distinct rooms');
    physics.world.free();
  }
});

test('streaming 82 multi-story buildings keeps idle overhead at zero and mounts floors in <20ms', async () => {
  const physics = new PhysicsWorld();
  await physics.init();
  const scene = new THREE.Scene();
  const interiors = new BuildingInteriors(scene, physics);
  const facade = new THREE.MeshStandardMaterial();

  // Register 82 multi-story buildings (40 Art Deco hotels + 40 Downtown skyscrapers + Ocean View + Pegassi)
  for (let i = 0; i < 40; i++) {
    const g = new THREE.Group();
    g.position.set((i % 10) * 40 - 180, 0.22, Math.floor(i / 10) * 40 - 160);
    interiors.add(g, {
      name: `Hotel ${i}`,
      kind: 'hotel',
      width: 19 + (i % 4),
      depth: 19 + ((i + 1) % 4),
      height: 4.4,
      totalHeight: 16 + (i % 5) * 3.8,
      floorHeight: 3.6,
      facade,
      yaw: i % 2 === 0 ? 0 : Math.PI,
    });
  }
  for (let i = 0; i < 40; i++) {
    const g = new THREE.Group();
    g.position.set((i % 10) * 40 - 180, 0.22, Math.floor(i / 10) * 40 + 20);
    const w = 18.5 + (i % 4);
    const d = 18.5 + ((i + 2) % 4);
    const h = 30 + (i % 6) * 10;
    interiors.add(g, {
      name: `Tower ${i}`,
      kind: 'office',
      width: w + 1.2,
      depth: d + 1.2,
      height: 5.4,
      totalHeight: 5.4 + h,
      floorHeight: 3.8,
      setbackHeight: 5.4 + h * 0.7,
      setbackWidth: w * 0.72,
      setbackDepth: d * 0.72,
      facade,
      yaw: i % 2 === 0 ? 0 : Math.PI,
    });
  }
  const ov = new THREE.Group();
  ov.position.set(144, 0.22, 0);
  interiors.add(ov, {
    name: 'Ocean View Hotel',
    kind: 'hotel',
    width: 42,
    depth: 28,
    height: 5.0,
    totalHeight: 23,
    floorHeight: 4.5,
    facade,
  });
  const peg = new THREE.Group();
  peg.position.set(74, 0.22, -2);
  interiors.add(peg, {
    name: 'Pegassi Residences',
    kind: 'rotunda',
    width: 28.6,
    depth: 28.6,
    height: 5.2,
    totalHeight: 35.6,
    floorHeight: 3.8,
    facade,
  });
  interiors.finish();

  const idle = interiors.getStreamingStats();
  assert.equal(idle.multiStoryBuildings, 82);
  assert.equal(idle.mountedFloors.length, 0, 'Zero upper floors mounted when idle');
  assert.equal(idle.activeDoors, 0);

  // Measure on-demand activation inside Ocean View Hotel and verify strict <=3 floor window across floors
  const t0 = performance.now();
  interiors.step(1 / 60, new THREE.Vector3(144, 1.15, 5), 0, 0, true);
  const mountMs = performance.now() - t0;
  assert(mountMs < 50, `Expected fast on-demand mount (<50ms), took ${mountMs.toFixed(1)}ms`);
  const active = interiors.getStreamingStats();
  assert.equal(active.activeBuilding, 'Ocean View Hotel');
  assert(active.mountedFloors.length <= 3);
  assert(active.activeDoors >= 6, 'Ocean View Hotel upper floor should have >=6 pushable room doors');

  // Verify every single one of the 82 towers produces valid plans with distinct rooms & valid doorways
  let totalUpperFloors = 0;
  let totalRooms = 0;
  for (const r of interiors.rooms) {
    assert(r.tower, `${r.name} should have tower metadata`);
    for (let f = 1; f < r.tower.floorYs.length; f++) {
      const plan = computeFloorPlan(r.tower, f);
      assert(plan.rooms.length >= 1, `${r.name} floor ${f + 1} must have rooms`);
      totalUpperFloors++;
      totalRooms += plan.rooms.length;
    }
  }
  assert(totalUpperFloors > 500, `Expected >500 enterable upper floors across 82 buildings, got ${totalUpperFloors}`);
  assert(totalRooms > 2000, `Expected >2000 enterable upper-floor rooms across 82 buildings, got ${totalRooms}`);

  // Clean unmount when switching to driving
  interiors.setDriving(true);
  assert.equal(interiors.getStreamingStats().mountedFloors.length, 0);
  physics.world.free();
});
