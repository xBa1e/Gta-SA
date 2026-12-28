import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { DoorPush } from '../entities/PushArm';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

const up = new THREE.Vector3(0, 1, 0);
const smooth = THREE.MathUtils.smoothstep;

export class SwingDoor {
  private readonly body: RAPIER.RigidBody;
  private readonly hinge: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly across: THREE.Vector3;
  readonly reach: DoorPush = { weight: 0, target: new THREE.Vector3() };
  readonly collider: RAPIER.Collider;
  private age = 0;
  private hold = 0;
  private side = 0;
  private contact = 0;
  private opening = true;
  angle = 0;
  speed = 0;

  constructor(
    physics: PhysicsWorld,
    readonly center: THREE.Vector3,
    readonly yaw: number,
    readonly width: number,
    readonly height: number,
    private readonly leaf: THREE.InstancedMesh
  ) {
    this.normal = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    this.across = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    this.hinge = center.clone().addScaledVector(this.across, -width/2);
    leaf.position.copy(this.hinge);
    leaf.rotation.y = yaw;
    const api = physics.rapier;
    this.body = physics.world.createRigidBody(api.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(this.hinge.x, this.hinge.y, this.hinge.z).setRotation(leaf.quaternion));
    this.collider = physics.world.createCollider(api.ColliderDesc.cuboid(width/2-.015, height/2-.02, .055)
      .setTranslation(width/2, height/2, 0), this.body);
  }

  dispose(scene: THREE.Scene, physics: PhysicsWorld): void {
    scene.remove(this.leaf);
    this.leaf.dispose();
    physics.world.removeRigidBody(this.body);
  }

  step(dt: number, pos: THREE.Vector3 | null, dx: number, dz: number, grounded: boolean): DoorPush | null {
    if (
      !this.side &&
      (!pos ||
        !grounded ||
        Math.abs(pos.x - this.center.x) > 2 ||
        Math.abs(pos.z - this.center.z) > 2 ||
        Math.abs(pos.y - this.center.y - 0.91) > 0.65)
    ) return null;
    const x = pos ? pos.x-this.center.x : Infinity;
    const z = pos ? pos.z-this.center.z : Infinity;
    const near = !!pos && Math.abs(pos.y-this.center.y-.91)<.52;
    const depth = x*this.normal.x + z*this.normal.z;
    const offset = x*this.across.x + z*this.across.z;
    if (!this.side) {
      const approach = -(dx*this.normal.x + dz*this.normal.z)*Math.sign(depth);
      if (!near || Math.abs(depth)>.68 || Math.abs(offset)>this.width/2-.18 || approach<.24) return null;
      this.side = Math.sign(depth);
      this.age = 0;
      this.opening = true;
      this.contact = THREE.MathUtils.clamp(this.width/2 + offset + this.side*.2, .21, this.width-.12);
    }
    this.age += dt;
    // Keep the entire sweep clear before letting the closer return the door.
    const occupied = near && Math.abs(depth)<this.width+.65 && Math.abs(offset)<this.width/2+.58;
    if (occupied) {
      this.hold = .95;
      this.opening = true;
    } else if ((this.hold -= dt) <= 0) {
      this.opening = false;
    }
    const previous = this.angle;
    if (this.opening) {
      const target = smooth(this.age, .15, .62) * Math.PI * .51;
      this.angle = this.side * Math.min(target, Math.abs(this.angle) + dt * 5.4);
    } else {
      this.angle = THREE.MathUtils.damp(this.angle, 0, 5, dt);
      if (Math.abs(this.angle)<.012) this.angle = 0;
      if (!this.angle) this.side = 0;
    }
    if (this.angle !== previous) {
      this.leaf.quaternion.setFromAxisAngle(up, this.yaw+this.angle);
      this.body.setNextKinematicRotation(this.leaf.quaternion);
    }
    if (this.age >= .61 || !near || !grounded || !occupied) return null;
    this.reach.weight = smooth(this.age, 0, .16) * (1-smooth(this.age, .33, .61));
    this.reach.target.set(this.contact, 1.33, this.side*.16).applyQuaternion(this.leaf.quaternion).add(this.hinge);
    this.speed = .42 + 2.8*smooth(this.age, .22, .55);
    return this.reach;
  }
}
