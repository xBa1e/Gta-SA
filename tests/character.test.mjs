import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Vite resolves the same TypeScript modules as the game without starting an HTTP listener.
const vite = await createServer({
  configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, watch: null, hmr: false },
});
after(() => vite.close());
const { PhysicsWorld } = await vite.ssrLoadModule('/src/physics/PhysicsWorld.ts');
const { BuildingInteriors } = await vite.ssrLoadModule('/src/world/BuildingInteriors.ts');
const { CharacterManager } = await vite.ssrLoadModule('/src/entities/CharacterManager.ts');
const { AssetLoader } = await vite.ssrLoadModule('/src/assets/AssetLoader.ts');
const assets = new AssetLoader();
const gltf = new GLTFLoader();
for (const key of ['idle', 'walk', 'run', 'jump', 'talk', 'dance']) {
  const data = await readFile(new URL('../public/models/anims/' + key + '.glb', import.meta.url));
  const anim = await gltf.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset+data.length), '');
  assets.rpmAnimations.set(key, assets.sanitizeClip(anim.animations[0], key, false));
  // Exercise different skeletons without needing a WebGL texture decoder.
  if (key === 'walk' || key === 'idle') {
    assets.humans.set(key === 'walk' ? 'jason' : 'lucia', { scene: anim.scene, usesMixamoPrefix: false });
  }
}

test('walk and run keep joint lengths and close the loop without pose discontinuities', () => {
  for (const key of ['walk', 'run']) {
    for (const t of assets.rpmAnimations.get(key).tracks) {
      const v = t.values;
      if (t.name.endsWith('.position')) {
        assert.equal(t.name, 'Hips.position');
        assert.deepEqual(v.slice(0,3), v.slice(-3));
      } else if (t.name.endsWith('.quaternion')) {
        const a = new THREE.Quaternion().fromArray(v).normalize();
        const b = new THREE.Quaternion().fromArray(v,v.length-4).normalize();
        assert(a.angleTo(b)<.0001, t.name);
      }
    }
  }
});

async function setup() {
  const physics = new PhysicsWorld();
  await physics.init();
  const scene = new THREE.Scene();
  const building = new BuildingInteriors(scene, physics);
  physics.createStaticBox(0,-.498,0,196,.5,196);
  const grid = new THREE.PlaneGeometry(200,200,24,24).rotateX(-Math.PI/2);
  physics.terrainCollider = physics.createTerrainTrimesh(grid);
  const player = new CharacterManager(scene, assets, physics, building);
  player.init();
  const tick = (forward=0, sprint=false, yaw=0, jump=false) => {
    player.updatePlayerOnFoot(1/60, { forward, right: 0, sprint, jump }, yaw, [], () => {});
    physics.step(1/60);
    player.syncPlayer(1/60, 1);
  };
  return { physics, building, player, tick };
}

test('walk, sprint to exhaustion, switch rigs and stop on flat terrain without false jumps', async () => {
  const { player, tick, physics } = await setup();
  for (let i=0; i<60; i++) tick();
  const y = player.playerPos.y;
  let changes = 0;
  for (let i=0; i<600; i++) {
    if (i===140) player.switchProtagonist();
    const was = player.exhausted;
    tick(i<540 ? 1 : 0, i>75 && i<520);
    if (was!==player.exhausted) changes++;
    assert(player.playerGrounded);
    assert(Math.abs(y-player.playerPos.y)<.002);
    const rig = player.protagonists[player.activeProtagIdx];
    const sum = ['walk','run','jump','idle'].reduce((s,k) => s+rig.actions.get(k).getEffectiveWeight(), 0);
    assert(Math.abs(sum-1)<.0001);
  }
  assert(changes>=2 && changes<8);
  assert(player.playerPos.z < -23);
  tick(0,false,0,true);
  for (let i=0;i<22;i++) tick();
  assert(player.playerPos.y > y+1 && !player.playerGrounded);
  for (let i=0;i<78;i++) tick();
  assert(player.playerGrounded);
  physics.world.free();
});

test('rotated doorway stays solid until approached, opens both ways and closes when clear', async () => {
  const { player, tick, physics, building } = await setup();
  const group = new THREE.Group();
  group.rotation.y = -.25;
  building.add(group, { name:'Cabin', kind:'cabin', width:9, depth:10, height:3.6, facade:new THREE.MeshStandardMaterial() });
  building.finish();
  const { door } = building.rooms[0];
  const start = door.center.clone().addScaledVector(door.normal,1.5);
  start.y = 1;
  const place = p => {
    player.teleportPlayer(p, door.yaw+Math.PI);
    physics.step(1/60);
    for (let i=0;i<30;i++) tick();
  };
  place(start.clone().addScaledVector(door.across, 2.3));
  for (let i=0;i<60;i++) tick(1,false,door.yaw);
  assert.equal(door.angle, 0);
  assert.equal(building.inside(player.playerPos), undefined);
  place(start);
  for (const side of [1,-1]) {
    let raised=false, opened=false;
    const depth = () => player.playerPos.clone().sub(door.center).dot(door.normal);
    for (let i=0;i<180 && depth()*side>-3;i++) {
      tick(side,false,door.yaw);
      if (building.pushing && door.reach.weight>.9) {
        const hand = player.protagonists[0].group.getObjectByName('RightHand').getWorldPosition(new THREE.Vector3());
        if (hand.y>1.15 && hand.distanceTo(door.reach.target)<.2) raised=true;
      }
      if (door.angle*side>1.45) opened=true;
    }
    assert(raised && opened && depth()*side < -2.9);
    for (let i=0;i<160;i++) tick();
    assert.equal(door.angle,0);
    assert.equal(Boolean(building.inside(player.playerPos)),side===1);
  }
  physics.world.free();
});
