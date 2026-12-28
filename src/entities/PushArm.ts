import * as THREE from 'three';

export interface DoorPush {
  target: THREE.Vector3;
  weight: number;
}

// Layer a two-bone reach over the current locomotion pose. Each bind pose can have
// different bone lengths and local axes, so solve in world coordinates.
export class PushArm {
  private upper?: THREE.Object3D;
  private lower?: THREE.Object3D;
  private hand?: THREE.Object3D;
  private authored: THREE.Quaternion[] = [];
  private joints: THREE.Object3D[] = [];
  private mixed = false;

  constructor(root: THREE.Group) {
    this.upper = root.getObjectByName('RightArm');
    this.lower = root.getObjectByName('RightForeArm');
    this.hand = root.getObjectByName('RightHand');
    if (this.upper && this.lower && this.hand) {
      this.joints = [this.upper, this.lower, this.hand];
      this.authored = this.joints.map(j => j.quaternion.clone());
    }
  }

  restore(): void {
    if (!this.mixed) return;
    this.joints.forEach((joint, i) => joint.quaternion.copy(this.authored[i]));
    this.mixed = false;
  }

  apply(push: DoorPush | null, heading: number): void {
    const { upper, lower, hand } = this;
    if (!push || !upper || !lower || !hand || push.weight <= 0) return;
    this.joints.forEach((joint, i) => this.authored[i].copy(joint.quaternion));
    const origin = upper.getWorldPosition(new THREE.Vector3());
    const elbow = lower.getWorldPosition(new THREE.Vector3());
    const wrist = hand.getWorldPosition(new THREE.Vector3());
    const a = elbow.distanceTo(origin), b = wrist.distanceTo(elbow);
    const axis = push.target.clone().sub(origin);
    const distance = THREE.MathUtils.clamp(axis.length(), Math.abs(a-b)+.01, a+b-.005);
    axis.normalize();
    const along = (a*a - b*b + distance*distance) / (2*distance);
    const pole = new THREE.Vector3(-Math.cos(heading) * .65, -1, Math.sin(heading) * .65);
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    const elbowDir = axis.clone().multiplyScalar(along).addScaledVector(pole, Math.sqrt(Math.max(0, a*a-along*along)));
    const aim = (joint: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) => {
      const parent = joint.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
      const delta = new THREE.Quaternion().setFromUnitVectors(
        from.applyQuaternion(parent).normalize(), to.applyQuaternion(parent).normalize()
      );
      joint.quaternion.premultiply(delta);
    };
    aim(upper, elbow.sub(origin), elbowDir.clone());
    lower.getWorldPosition(elbow);
    hand.getWorldPosition(wrist);
    aim(lower, wrist.sub(elbow), axis.multiplyScalar(distance).sub(elbowDir));
    // Align fingers upwards, flat against the push bar.
    const finger = hand.getObjectByName('RightHandMiddle1');
    if (finger) aim(hand, finger.getWorldPosition(wrist).sub(hand.getWorldPosition(elbow)), new THREE.Vector3(0, 1, 0));
    this.joints.forEach((joint, i) => joint.quaternion.slerp(this.authored[i], 1-push.weight));
    this.mixed = true;
  }
}
