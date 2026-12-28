import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';

export type VehicleKind =
  | 'ferrari'
  | 'concept_gt'
  | 'classic_gt'
  | 'police'
  | 'rally_coupe'
  | 'drift_spider'
  | 'taxi';

export type TimePreset = 'sunset' | 'noon' | 'night' | 'dawn';

export type CameraMode = 'chase_far' | 'chase_close' | 'hood' | 'orbit';

export type QualityPreset = 'ultra' | 'high' | 'fast';

export interface VehicleSpec {
  kind: VehicleKind;
  modelKey: 'ferrari' | 'car_concept' | 'classic_gt' | 'rally';
  displayName: string;
  category: string;
  mass: number;
  engineForce: number;
  maxSpeedKmh: number;
  brakeForce: number;
  handbrakeForce: number;
  steerMax: number;
  suspensionRest: number;
  suspensionStiffness: number;
  suspensionCompression: number;
  suspensionRelaxation: number;
  maxSuspensionTravel: number;
  frictionSlip: number;
  driftFrictionSlip: number;
  sideFriction: number;
  awd: boolean;
  chassisHalfExtents: [number, number, number];
  chassisOffsetY: number;
  defaultColor: number;
  hasSiren?: boolean;
  hasTaxiSign?: boolean;
  enginePitchBase: number;
}

export interface WheelRig {
  steerPivot: THREE.Group;
  spinPivot: THREE.Group;
  restLocalPos: THREE.Vector3;
  restVisualY: number;
  radius: number;
  isFront: boolean;
  isLeft: boolean;
}

export type DamageStage = 'pristine' | 'scratched' | 'damaged' | 'smoking' | 'burning' | 'wrecked';

export interface VehicleDamageZones {
  front: number;
  rear: number;
  left: number;
  right: number;
}

export interface DeformableMeshTarget {
  mesh: THREE.Mesh;
  origPos: Float32Array;
  origNorm: Float32Array;
  invToChassis: THREE.Matrix4;
  toChassis: THREE.Matrix4;
}

export interface VehicleDamageState {
  zones: VehicleDamageZones;
  stage: DamageStage;
  headlightsBroken: boolean;
  taillightsBroken: boolean;
  windshieldCracked: boolean;
  bumperDetached: boolean;
  dentCount: number;
  smokeAcc: number;
  wreckNotified: boolean;
  fireNotified: boolean;
}

export interface VehicleInstance {
  id: number;
  spec: VehicleSpec;
  root: THREE.Group;
  chassisBody: RAPIER.RigidBody;
  chassisCollider: RAPIER.Collider;
  controller: RAPIER.DynamicRayCastVehicleController;
  wheels: WheelRig[];
  tailMaterials: THREE.MeshStandardMaterial[];
  headlightMaterials: THREE.MeshStandardMaterial[];
  glassMaterials: THREE.MeshPhysicalMaterial[];
  deformTargets: DeformableMeshTarget[];
  headlightMeshes: THREE.Mesh[];
  sirenBar?: {
    redLight: THREE.PointLight;
    blueLight: THREE.PointLight;
    redMesh: THREE.Mesh;
    blueMesh: THREE.Mesh;
    active: boolean;
  };
  paintColor: number;
  hp: number;
  maxHp: number;
  damage: VehicleDamageState;
  prevPos: THREE.Vector3;
  prevQuat: THREE.Quaternion;
  isPlayerControlled: boolean;
  isAI: boolean;
  isPoliceChaser: boolean;
  aiSpeed: number;
  aiLaneAxis: 'x' | 'z';
  aiSign: 1 | -1;
  aiTurnCooldown: number;
  currentSteer: number;
  currentSpeedKmh: number;
  groundedWheels: number;
  airTime: number;
  airStartPos: THREE.Vector3;
  airTotalRoll: number;
  isDrifting: boolean;
  driftIntensity: number;
  smokeAcc: number;
  hornActive: boolean;
  flippedTimer: number;
}

export interface DestructibleProp {
  id: number;
  kind: 'lamp' | 'hydrant' | 'crate' | 'cone' | 'barrel' | 'barrier';
  mesh: THREE.Object3D;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  initialPos: THREE.Vector3;
  initialQuat: THREE.Quaternion;
  smashed: boolean;
  sprayTimer: number;
}

export interface BuildingFootprint {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  district: string;
  color: string;
  label?: string;
}

export interface StuntRampInfo {
  name: string;
  x: number;
  z: number;
  yaw: number;
}

export interface GarageZone {
  name: string;
  x: number;
  z: number;
  radius: number;
}

export type ShopKind = 'respray' | 'customs' | 'clothing' | 'food' | 'gear' | 'cafe';

export interface ShopZone {
  id: string;
  kind: ShopKind;
  name: string;
  shortLabel: string;
  district: string;
  description: string;
  cost: number;
  iconChar: string;
  color: string;
  x: number;
  z: number;
  radius: number;
  requiresVehicle?: boolean;
}

export interface WaypointState {
  active: boolean;
  x: number;
  z: number;
  label: string;
  route: Array<{ x: number; z: number }>;
  distanceMeters: number;
}

export interface JobState {
  mode: 'taxi' | 'checkpoint';
  pickup: boolean;
  targetName: string;
  targetX: number;
  targetZ: number;
  timeLeft: number;
  timeLimit: number;
  basePay: number;
  damagePenalty: number;
  checkpointsLeft: number;
}

export interface ControlsState {
  forward: number;
  right: number;
  sprint: boolean;
  handbrake: boolean;
  jump: boolean;
  nitro: boolean;
  horn: boolean;
}
