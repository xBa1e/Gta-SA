import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { VehicleSpec, WheelRig } from '../types';

export class PhysicsWorld {
  public rapier!: typeof RAPIER;
  public world!: RAPIER.World;
  public gravityY = -14.5;
  public terrainCollider?: RAPIER.Collider;

  public async init(): Promise<void> {
    await RAPIER.init();
    this.rapier = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: this.gravityY, z: 0 });
    this.world.integrationParameters.numSolverIterations = 8;
    this.world.integrationParameters.numAdditionalFrictionIterations = 4;
  }

  public setGravity(y: number): void {
    this.gravityY = y;
    this.world.gravity = { x: 0, y, z: 0 };
  }

  public step(dt: number): void {
    this.world.timestep = dt;
    this.world.step();
  }

  public createGroundPlane(halfSize = 360): RAPIER.Collider {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed().setTranslation(0, -1, 0);
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = this.rapier.ColliderDesc.cuboid(halfSize, 1.0, halfSize)
      .setFriction(1.0)
      .setRestitution(0.05);
    return this.world.createCollider(colDesc, body);
  }

  /**
   * Builds an exact Rapier3D static triangle-mesh collider directly from any 3D terrain
   * BufferGeometry so hills, valleys, mountain roads, beaches, and offshore islands match
   * rendered geometry with 100% physical fidelity!
   */
  public createTerrainTrimesh(geometry: THREE.BufferGeometry, friction = 1.0): RAPIER.Collider {
    const pos = geometry.attributes.position;
    const vertices = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      vertices[i * 3] = pos.getX(i);
      vertices[i * 3 + 1] = pos.getY(i);
      vertices[i * 3 + 2] = pos.getZ(i);
    }

    let indices: Uint32Array;
    if (geometry.index) {
      const idxArr = geometry.index.array;
      indices = new Uint32Array(idxArr.length);
      for (let i = 0; i < idxArr.length; i++) indices[i] = idxArr[i];
    } else {
      indices = new Uint32Array(pos.count);
      for (let i = 0; i < pos.count; i++) indices[i] = i;
    }

    const bodyDesc = this.rapier.RigidBodyDesc.fixed();
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = this.rapier.ColliderDesc.trimesh(vertices, indices)
      .setFriction(friction)
      .setRestitution(0.04);
    return this.world.createCollider(colDesc, body);
  }

  public createStaticBox(
    x: number,
    y: number,
    z: number,
    hx: number,
    hy: number,
    hz: number,
    yaw = 0,
    pitch = 0,
    friction = 0.85
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const euler = new THREE.Euler(pitch, yaw, 0, 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(euler);
    const bodyDesc = this.rapier.RigidBodyDesc.fixed()
      .setTranslation(x, y, z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = this.rapier.ColliderDesc.cuboid(hx, hy, hz)
      .setFriction(friction)
      .setRestitution(0.1);
    const collider = this.world.createCollider(colDesc, body);
    return { body, collider };
  }

  public createDynamicBox(
    pos: THREE.Vector3,
    halfExtents: [number, number, number],
    mass: number,
    friction = 0.7,
    restitution = 0.25,
    yaw = 0
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const bodyDesc = this.rapier.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(0.25)
      .setAngularDamping(0.35);
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = this.rapier.ColliderDesc.cuboid(halfExtents[0], halfExtents[1], halfExtents[2])
      .setMass(mass)
      .setFriction(friction)
      .setRestitution(restitution);
    const collider = this.world.createCollider(colDesc, body);
    return { body, collider };
  }

  public createVehicleRig(
    spec: VehicleSpec,
    spawnPos: THREE.Vector3,
    spawnYaw: number,
    wheels: WheelRig[]
  ): {
    body: RAPIER.RigidBody;
    collider: RAPIER.Collider;
    controller: RAPIER.DynamicRayCastVehicleController;
  } {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spawnYaw);
    const bodyDesc = this.rapier.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCcdEnabled(true)
      .setLinearDamping(0.14)
      .setAngularDamping(0.55)
      .setCanSleep(false);

    const body = this.world.createRigidBody(bodyDesc);
    const [hx, hy, hz] = spec.chassisHalfExtents;

    // Raised, streamlined belly clearance so chassis collider NEVER scrapes flat asphalt or ramp transitions
    // at 250 km/h (previously roundCuboid borderRadius 0.14 lowered bottom to +0.16m -> high-speed road snags!).
    const colDesc = this.rapier.ColliderDesc.roundCuboid(hx, hy * 0.72, hz * 0.94, 0.08)
      .setTranslation(0, 0.24, 0)
      .setMass(spec.mass)
      .setFriction(0.38)
      .setRestitution(0.14);
    const collider = this.world.createCollider(colDesc, body);

    const controller = this.world.createVehicleController(body);
    controller.indexUpAxis = 1;
    controller.setIndexForwardAxis = 2; // +Z forward!

    // Compute exact static-equilibrium suspension length under gravity so tires rest
    // flush inside the fenders at factory supercar stance (zero lifted suspension bug!).
    const staticSag = Math.min(
      spec.suspensionRest * 0.45,
      Math.abs(this.gravityY) / (4 * Math.max(10, spec.suspensionStiffness))
    );
    const eqSuspLen = Math.max(0.06, spec.suspensionRest - staticSag);

    const wheelPositions: Array<{ x: number; y: number; z: number; r: number }> =
      wheels.length >= 4
        ? wheels.slice(0, 4).map((w) => ({
            x: w.restLocalPos.x,
            y: w.restLocalPos.y + eqSuspLen,
            z: w.restLocalPos.z,
            r: w.radius,
          }))
        : [
            { x: hx * 0.92, y: -hy * 0.35 + eqSuspLen, z: hz * 0.68, r: 0.35 },
            { x: -hx * 0.92, y: -hy * 0.35 + eqSuspLen, z: hz * 0.68, r: 0.35 },
            { x: hx * 0.92, y: -hy * 0.35 + eqSuspLen, z: -hz * 0.68, r: 0.35 },
            { x: -hx * 0.92, y: -hy * 0.35 + eqSuspLen, z: -hz * 0.68, r: 0.35 },
          ];

    for (let i = 0; i < wheelPositions.length; i++) {
      const wp = wheelPositions[i];
      controller.addWheel(
        { x: wp.x, y: wp.y, z: wp.z },
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        spec.suspensionRest,
        wp.r
      );
      controller.setWheelSuspensionStiffness(i, spec.suspensionStiffness);
      controller.setWheelSuspensionCompression(i, spec.suspensionCompression);
      controller.setWheelSuspensionRelaxation(i, spec.suspensionRelaxation);
      controller.setWheelMaxSuspensionTravel(i, spec.maxSuspensionTravel);
      controller.setWheelMaxSuspensionForce(i, spec.mass * 58);
      controller.setWheelFrictionSlip(i, spec.frictionSlip);
      controller.setWheelSideFrictionStiffness(i, spec.sideFriction);
    }

    return { body, collider, controller };
  }

  public createPlayerController(startPos: THREE.Vector3): {
    body: RAPIER.RigidBody;
    collider: RAPIER.Collider;
    controller: RAPIER.KinematicCharacterController;
  } {
    const bodyDesc = this.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(
      startPos.x,
      startPos.y,
      startPos.z
    );
    const body = this.world.createRigidBody(bodyDesc);
    // Capsule total height = 2 * 0.52 + 2 * 0.34 = 1.72m
    const colDesc = this.rapier.ColliderDesc.capsule(0.52, 0.34);
    const collider = this.world.createCollider(colDesc, body);

    const controller = this.world.createCharacterController(0.05);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((35 * Math.PI) / 180);
    controller.enableAutostep(0.48, 0.25, true);
    controller.enableSnapToGround(0.32);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(82);

    return { body, collider, controller };
  }
}
