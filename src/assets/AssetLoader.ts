import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { DeformableMeshTarget, VehicleSpec, WheelRig } from '../types';

export type HumanAnimKey = 'idle' | 'walk' | 'run' | 'jump' | 'talk' | 'dance';

export interface CharacterOutfitStyle {
  topColor?: number;
  bottomColor?: number;
  shoeColor?: number;
  hideHat?: boolean;
}

export interface LoadedHumanAsset {
  scene: THREE.Group;
  nativeClips: THREE.AnimationClip[];
  height: number;
  usesMixamoPrefix: boolean;
}

export interface NormalizedVehicleBuild {
  root: THREE.Group;
  wheels: WheelRig[];
  tailMaterials: THREE.MeshStandardMaterial[];
  headlightMaterials: THREE.MeshStandardMaterial[];
  glassMaterials: THREE.MeshPhysicalMaterial[];
  deformTargets: DeformableMeshTarget[];
  bodyMaterials: THREE.MeshPhysicalMaterial[];
  size: THREE.Vector3;
}

export class AssetLoader {
  private gltfLoader: GLTFLoader;
  private rgbeLoader: RGBELoader;

  public envMap: THREE.Texture | null = null;
  public humans = new Map<'jason' | 'lucia', LoadedHumanAsset>();
  public rpmAnimations = new Map<HumanAnimKey, THREE.AnimationClip>();
  public mixamoAnimations = new Map<HumanAnimKey, THREE.AnimationClip>();

  public vehicleGltfs = new Map<'ferrari' | 'car_concept' | 'classic_gt' | 'rally_chassis' | 'rally_wheel', GLTF>();

  constructor() {
    this.gltfLoader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('./draco/');
    this.gltfLoader.setDRACOLoader(dracoLoader);
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
    this.rgbeLoader = new RGBELoader();
  }

  public async loadAll(
    renderer: THREE.WebGLRenderer,
    onProgress: (ratio: number, label: string) => void
  ): Promise<void> {
    const ktx2Loader = new KTX2Loader();
    ktx2Loader.setTranscoderPath('./basis/');
    ktx2Loader.detectSupport(renderer);
    this.gltfLoader.setKTX2Loader(ktx2Loader);

    const tasks: Array<{ label: string; run: () => Promise<void> }> = [
      {
        label: 'HDRI 迈阿密夕阳环境反射',
        run: async () => {
          const hdr = await this.rgbeLoader.loadAsync('./env/venice_sunset_1k.hdr');
          const pmrem = new THREE.PMREMGenerator(renderer);
          pmrem.compileEquirectangularShader();
          this.envMap = pmrem.fromEquirectangular(hdr).texture;
          hdr.dispose();
          pmrem.dispose();
        },
      },
      {
        label: '写实真人主角 (Jason · 现代青年)',
        run: async () => {
          const gltf = await this.gltfLoader.loadAsync('./models/characters/jason.glb');
          this.prepareShadowsAndPBR(gltf.scene, 0.88);
          this.humans.set('jason', {
            scene: gltf.scene,
            nativeClips: gltf.animations,
            height: 1.82,
            usesMixamoPrefix: false,
          });
        },
      },
      {
        label: '写实真人主角 (Lucia · 现代女主)',
        run: async () => {
          const gltf = await this.gltfLoader.loadAsync('./models/characters/lucia.glb');
          this.prepareShadowsAndPBR(gltf.scene, 0.88);
          this.humans.set('lucia', {
            scene: gltf.scene,
            nativeClips: gltf.animations,
            height: 1.72,
            usesMixamoPrefix: false,
          });
        },
      },
    ];

    // Official ReadyPlayerMe human locomotion & social animations
    const animFiles: Array<[HumanAnimKey, string]> = [
      ['idle', './models/anims/idle.glb'],
      ['walk', './models/anims/walk.glb'],
      ['run', './models/anims/run.glb'],
      ['jump', './models/anims/jump.glb'],
      ['talk', './models/anims/talk.glb'],
      ['dance', './models/anims/dance.glb'],
    ];
    for (const [key, url] of animFiles) {
      tasks.push({
        label: `真人骨骼动作 (${key})`,
        run: async () => {
          const gltf = await this.gltfLoader.loadAsync(url);
          if (gltf.animations.length > 0) {
            const rawClip = gltf.animations[0];
            this.rpmAnimations.set(key, this.sanitizeClip(rawClip, key, false));
            this.mixamoAnimations.set(key, this.sanitizeClip(rawClip, key, true));
          }
        },
      });
    }

    // Photorealistic high-poly PBR vehicle GLBs only!
    const vehicleFiles: Array<['ferrari' | 'car_concept' | 'rally_chassis' | 'rally_wheel', string, string]> = [
      ['ferrari', './models/vehicles/ferrari.glb', 'Ferrari 458 超跑'],
      ['car_concept', './models/vehicles/car_concept.glb', 'Leonida GT 概念跑车'],
      ['rally_chassis', './models/vehicles/rally_chassis.glb', 'Weevil Turbo 街头钢炮'],
      ['rally_wheel', './models/vehicles/rally_wheel.glb', '高性能轮毂'],
    ];
    for (const [key, url, title] of vehicleFiles) {
      tasks.push({
        label: `写实载具 (${title})`,
        run: async () => {
          const gltf = await this.gltfLoader.loadAsync(url);
          this.vehicleGltfs.set(key, gltf);
        },
      });
    }

    let completed = 0;
    const total = tasks.length;
    await Promise.all(
      tasks.map(async (t) => {
        await t.run();
        completed++;
        onProgress(completed / total, `已加载 ${t.label} (${completed}/${total})`);
      })
    );
  }

  /**
   * Strips horizontal X/Z root motion from Hips.position so the visual character stays
   * strictly aligned inside its Rapier3D physics capsule, and optionally retargets
   * ReadyPlayerMe bone names onto Mixamo (`mixamorig:`) skeletons.
   */
  private sanitizeClip(
    clip: THREE.AnimationClip,
    newName: string,
    addMixamoPrefix: boolean
  ): THREE.AnimationClip {
    const cloned = clip.clone();
    cloned.name = newName;
    const keptTracks: THREE.KeyframeTrack[] = [];

    for (const track of cloned.tracks) {
      const dotIdx = track.name.lastIndexOf('.');
      if (dotIdx < 0) continue;
      const nodeName = track.name.slice(0, dotIdx);
      const prop = track.name.slice(dotIdx + 1);

      // Skip scale tracks and skip Hips.position on retargeted Mixamo skeletons (cm vs m scale)
      if (prop === 'scale') continue;
      if (prop === 'position') {
        // The run clip includes joint translations from a different body. Keep the
        // avatar's bone lengths and let the capsule provide all travel and jump height.
        if (addMixamoPrefix || nodeName !== 'Hips') continue;
        if (nodeName === 'Hips' && track.values.length >= 3) {
          for (let i = 0; i < track.values.length; i += 3) {
            track.values[i] = 0;
            track.values[i + 2] = 0;
            if (newName === 'jump') track.values[i + 1] = Math.min(1.04, track.values[i + 1]);
          }
        }
      }

      // Meet at the midpoint of the two end poses, spreading the correction over
      // adjacent samples. In particular run.glb has a 12° seam at the thigh.
      if ((newName === 'walk' || newName === 'run') && track.times.length > 2) {
        const v = track.values;
        if (prop === 'quaternion') {
          const mid = new THREE.Quaternion().fromArray(v).slerp(new THREE.Quaternion().fromArray(v, v.length - 4), .5);
          for (const i of [0, 4, v.length - 8, v.length - 4]) {
            new THREE.Quaternion().fromArray(v, i).slerp(mid, i === 0 || i === v.length - 4 ? 1 : .15).toArray(v, i);
          }
        } else if (prop === 'position') {
          v[1] = v[v.length - 2] = (v[1] + v[v.length - 2]) / 2;
        }
      }

      if (addMixamoPrefix) {
        // Three.js GLTFLoader sanitizes colons out of node names (`mixamorig:Hips` -> `mixamorigHips`)!
        track.name = `mixamorig${nodeName}.${prop}`;
        // Compensate michelle.glb Character (+90° X) / Hips (-90° X) FBX rest-pose axis offset!
        if (nodeName === 'Hips' && prop === 'quaternion') {
          const qOffset = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
          const qTmp = new THREE.Quaternion();
          for (let i = 0; i < track.values.length; i += 4) {
            qTmp.set(track.values[i], track.values[i + 1], track.values[i + 2], track.values[i + 3]);
            qTmp.premultiply(qOffset);
            track.values[i] = qTmp.x;
            track.values[i + 1] = qTmp.y;
            track.values[i + 2] = qTmp.z;
            track.values[i + 3] = qTmp.w;
          }
        }
      }
      keptTracks.push(track);
    }

    cloned.tracks = keptTracks;
    return cloned;
  }

  private prepareShadowsAndPBR(obj: THREE.Object3D, envIntensity: number): void {
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && 'envMapIntensity' in m) {
            (m as THREE.MeshStandardMaterial).envMapIntensity = envIntensity;
          }
        }
      }
    });
  }

  public cloneHuman(
    key: 'jason' | 'lucia',
    outfit?: CharacterOutfitStyle
  ): {
    group: THREE.Group;
    mixer: THREE.AnimationMixer;
    clips: Map<HumanAnimKey, THREE.AnimationClip>;
  } {
    const asset = this.humans.get(key);
    if (!asset) throw new Error(`Missing human asset: ${key}`);

    const cloned = SkeletonUtils.clone(asset.scene) as THREE.Group;
    const root = new THREE.Group();
    root.add(cloned);

    // Clean realistic human PBR materials (preserving natural facial skin, eyes, hair & clothing!)
    cloned.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const name = (mesh.name || '').toLowerCase();
      if (outfit?.hideHat && name.includes('headwear')) {
        mesh.visible = false;
        return;
      }
      const orig = mesh.material as THREE.MeshStandardMaterial;
      if (!orig || !orig.clone) return;
      const mat = orig.clone();
      mat.envMapIntensity = 0.8;

      if (name.includes('head') || name.includes('body') || name.includes('skin')) {
        if ('roughness' in mat) mat.roughness = Math.max(0.52, mat.roughness ?? 0.58);
      }
      // Give Lucia natural dark brunette hair instead of bright neon-purple anime dye
      if (key === 'lucia' && name.includes('hair')) {
        mat.color.setHex(0x3a261e);
        if ('roughness' in mat) mat.roughness = 0.72;
      }

      if (outfit) {
        if (outfit.topColor !== undefined && name.includes('outfit_top')) {
          mat.color.lerp(new THREE.Color(outfit.topColor), 0.72);
        } else if (outfit.bottomColor !== undefined && name.includes('outfit_bottom')) {
          mat.color.lerp(new THREE.Color(outfit.bottomColor), 0.72);
        } else if (outfit.shoeColor !== undefined && name.includes('footwear')) {
          mat.color.lerp(new THREE.Color(outfit.shoeColor), 0.65);
        }
      }
      mesh.material = mat;
    });

    const mixer = new THREE.AnimationMixer(cloned);
    const clips = new Map<HumanAnimKey, THREE.AnimationClip>();
    const sourceMap = asset.usesMixamoPrefix ? this.mixamoAnimations : this.rpmAnimations;
    for (const [ak, clip] of sourceMap.entries()) {
      clips.set(ak, clip);
    }

    return { group: root, mixer, clips };
  }

  /**
   * Builds a normalized photorealistic GLB vehicle aligned to +Z forward, centered X/Z,
   * grounded at Y=0, with all 4 wheels cleanly reparented into steerPivot -> spinPivot rigs.
   */
  public instantiateVehicle(spec: VehicleSpec, paintColor: number): NormalizedVehicleBuild {
    const visualRoot = new THREE.Group();
    const alignGroup = new THREE.Group();
    visualRoot.add(alignGroup);

    const tailMaterials: THREE.MeshStandardMaterial[] = [];
    const headlightMaterials: THREE.MeshStandardMaterial[] = [];
    const glassMaterials: THREE.MeshPhysicalMaterial[] = [];
    const deformTargets: DeformableMeshTarget[] = [];
    const bodyMaterials: THREE.MeshPhysicalMaterial[] = [];
    const wheels: WheelRig[] = [];

    const bodyPaintMat = new THREE.MeshPhysicalMaterial({
      color: paintColor,
      metalness: spec.kind === 'police' ? 0.42 : 0.68,
      roughness: 0.13,
      clearcoat: 1.0,
      clearcoatRoughness: 0.035,
      envMapIntensity: 2.1,
    });
    bodyMaterials.push(bodyPaintMat);

    const accentPaintMat = new THREE.MeshPhysicalMaterial({
      color: spec.kind === 'police' ? 0xf4f6fa : 0x161a22,
      metalness: 0.55,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.9,
    });

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x09111c,
      metalness: 0.28,
      roughness: 0.03,
      transparent: true,
      opacity: 0.84,
      clearcoat: 1.0,
      envMapIntensity: 2.25,
    });
    glassMaterials.push(glassMat);

    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xcc1818,
      emissive: 0xff1e14,
      emissiveIntensity: 0.85,
      roughness: 0.18,
      metalness: 0.1,
    });
    tailMaterials.push(tailMat);

    const headMat = new THREE.MeshStandardMaterial({
      color: 0xfff8eb,
      emissive: 0xfff0c8,
      emissiveIntensity: 1.1,
      roughness: 0.12,
    });
    headlightMaterials.push(headMat);

    const targetLength = spec.chassisHalfExtents[2] * 2.08;

    if (spec.modelKey === 'rally') {
      const chassisGltf = this.vehicleGltfs.get('rally_chassis')!;
      const wheelGltf = this.vehicleGltfs.get('rally_wheel')!;
      const chassisRaw = chassisGltf.scene.clone(true);
      alignGroup.add(chassisRaw);

      // Measure main chassis mesh cleanly (ignore tiny floating UI needles if any)
      const mainChassisMesh = chassisRaw.getObjectByName('Chassis') ?? chassisRaw;
      alignGroup.updateMatrixWorld(true);
      const rawBox = new THREE.Box3().setFromObject(mainChassisMesh);
      const rawSize = rawBox.getSize(new THREE.Vector3());
      const scale = targetLength / Math.max(rawSize.z, rawSize.x, 1);
      alignGroup.scale.setScalar(scale);
      alignGroup.updateMatrixWorld(true);

      const scaledBox = new THREE.Box3().setFromObject(mainChassisMesh);
      const c = scaledBox.getCenter(new THREE.Vector3());
      // Planted street-coupe ride height (14cm ground clearance, zero lifted SUV gap!)
      alignGroup.position.set(-c.x, -scaledBox.min.y + 0.14, -c.z);
      alignGroup.updateMatrixWorld(true);

      // Upgrade materials on rally coupe
      chassisRaw.traverse((child) => {
        if (!(child as THREE.Mesh).isMesh) return;
        const m = child as THREE.Mesh;
        m.castShadow = m.receiveShadow = true;
        const matName = ((m.material as THREE.MeshStandardMaterial)?.name || '').toLowerCase();
        if (matName === 'bodypaint') m.material = bodyPaintMat;
        else if (matName === 'bodypaint_accent') m.material = accentPaintMat;
        else if (matName === 'glass') m.material = glassMat;
        else if (matName.includes('brakelight')) m.material = tailMat;
        else if (matName.includes('headlight')) m.material = headMat;
        else if (m.material && (m.material as THREE.MeshStandardMaterial).clone) {
          const cl = (m.material as THREE.MeshStandardMaterial).clone();
          cl.envMapIntensity = 1.3;
          m.material = cl;
        }
      });

      // Attach 4 real rally_wheel.glb wheels tucked cleanly inside wheel arches
      const finalBox = new THREE.Box3().setFromObject(mainChassisMesh);
      const fSize = finalBox.getSize(new THREE.Vector3());
      const wheelRadius = 0.34;
      const wheelSpecCoords: Array<[number, number, number, boolean, boolean]> = [
        [fSize.x * 0.43, wheelRadius, fSize.z * 0.3, true, true],
        [-fSize.x * 0.43, wheelRadius, fSize.z * 0.3, true, false],
        [fSize.x * 0.43, wheelRadius, -fSize.z * 0.31, false, true],
        [-fSize.x * 0.43, wheelRadius, -fSize.z * 0.31, false, false],
      ];

      const wheelsHolder = new THREE.Group();
      visualRoot.add(wheelsHolder);

      for (const [wx, wy, wz, isFront, isLeft] of wheelSpecCoords) {
        const wClone = wheelGltf.scene.clone(true);
        wClone.scale.setScalar(1.04);
        if (!isLeft) wClone.rotation.y = Math.PI;
        wClone.traverse((ch) => {
          if ((ch as THREE.Mesh).isMesh) {
            ch.castShadow = ch.receiveShadow = true;
          }
        });
        const steerPivot = new THREE.Group();
        steerPivot.position.set(wx, wy, wz);
        const spinPivot = new THREE.Group();
        spinPivot.add(wClone);
        steerPivot.add(spinPivot);
        wheelsHolder.add(steerPivot);

        wheels.push({
          steerPivot,
          spinPivot,
          restLocalPos: new THREE.Vector3(wx, wy - spec.chassisOffsetY, wz),
          restVisualY: wy,
          radius: wheelRadius,
          isFront,
          isLeft,
        });
      }

      if (spec.hasTaxiSign) {
        const signMat = new THREE.MeshStandardMaterial({
          color: 0xffcc22,
          emissive: 0xffaa00,
          emissiveIntensity: 0.65,
          roughness: 0.35,
        });
        const sign = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.28), signMat);
        sign.position.set(0, finalBox.max.y + 0.1, 0.05);
        visualRoot.add(sign);
      }

      const outerRoot = new THREE.Group();
      visualRoot.position.y = -spec.chassisOffsetY;
      this.addVehicleContactShadow(visualRoot, spec.chassisHalfExtents[0] * 2.45, spec.chassisHalfExtents[2] * 2.38);
      outerRoot.add(visualRoot);
      this.captureDeformTargets(outerRoot, alignGroup, deformTargets);
      return {
        root: outerRoot,
        wheels,
        tailMaterials,
        headlightMaterials,
        glassMaterials,
        deformTargets,
        bodyMaterials,
        size: fSize,
      };
    }

    // Standard full-car GLBs: ferrari, car_concept, classic_gt
    const gltf = this.vehicleGltfs.get(spec.modelKey)!;
    const raw = gltf.scene.clone(true);
    alignGroup.add(raw);
    visualRoot.updateMatrixWorld(true);

    // Find wheel nodes per model
    const findWheelNodes = (): Array<{ node: THREE.Object3D; isFront: boolean; isLeft: boolean }> => {
      if (spec.modelKey === 'ferrari') {
        const map: Array<[string, boolean, boolean]> = [
          ['wheel_fl', true, true],
          ['wheel_fr', true, false],
          ['wheel_rl', false, true],
          ['wheel_rr', false, false],
        ];
        return map
          .map(([n, f, l]) => ({ node: raw.getObjectByName(n)!, isFront: f, isLeft: l }))
          .filter((x) => !!x.node);
      }
      if (spec.modelKey === 'car_concept') {
        const map: Array<[string, boolean, boolean]> = [
          ['WheelFrontL', true, true],
          ['WheelFrontR', true, false],
          ['WheelRearL', false, true],
          ['WheelRearR', false, false],
        ];
        return map
          .map(([n, f, l]) => ({ node: raw.getObjectByName(n)!, isFront: f, isLeft: l }))
          .filter((x) => !!x.node);
      }
      // classic_gt
      const map: Array<[string, boolean, boolean]> = [
        ['front left wheel', true, true],
        ['front right wheel', true, false],
        ['rear left wheel', false, true],
        ['rear right wheel', false, false],
      ];
      return map
        .map(([n, f, l]) => ({ node: raw.getObjectByName(n)!, isFront: f, isLeft: l }))
        .filter((x) => !!x.node);
    };

    const wheelEntries = findWheelNodes();

    // Auto-orient front axle to +Z using front vs rear wheel bounding centers!
    if (wheelEntries.length >= 4) {
      const flBox = new THREE.Box3().setFromObject(wheelEntries[0].node);
      const rlBox = new THREE.Box3().setFromObject(wheelEntries[2].node);
      const flC = flBox.getCenter(new THREE.Vector3());
      const rlC = rlBox.getCenter(new THREE.Vector3());
      const dz = flC.z - rlC.z;
      const dx = flC.x - rlC.x;
      if (Math.abs(dx) > Math.abs(dz)) {
        alignGroup.rotation.y = dx > 0 ? -Math.PI / 2 : Math.PI / 2;
      } else if (dz < 0) {
        alignGroup.rotation.y = Math.PI;
      }
      visualRoot.updateMatrixWorld(true);
    }

    // Normalize scale to real-world car length (~4.5m–4.8m) & ground wheels at Y=0
    const preBox = new THREE.Box3().setFromObject(alignGroup);
    const preSize = preBox.getSize(new THREE.Vector3());
    const lengthScale = targetLength / Math.max(preSize.z, 0.5);
    alignGroup.scale.setScalar(lengthScale);
    visualRoot.updateMatrixWorld(true);

    const fullBox = new THREE.Box3().setFromObject(alignGroup);
    const center = fullBox.getCenter(new THREE.Vector3());
    const size = fullBox.getSize(new THREE.Vector3());
    alignGroup.position.x -= center.x;
    alignGroup.position.z -= center.z;
    alignGroup.position.y -= fullBox.min.y;
    visualRoot.updateMatrixWorld(true);

    // Reparent all 4 wheels into normalized steerPivot -> spinPivot rigs
    const wheelsHolder = new THREE.Group();
    visualRoot.add(wheelsHolder);

    for (const entry of wheelEntries) {
      const wBox = new THREE.Box3().setFromObject(entry.node);
      if (wBox.isEmpty()) continue;
      const wCenter = wBox.getCenter(new THREE.Vector3());
      const wSize = wBox.getSize(new THREE.Vector3());
      // Exact grounded axle height equals physical tire radius (prevents lifted suspension gap!)
      const radius = Math.max(0.28, Math.min(0.42, Math.min(wCenter.y, wSize.y * 0.5)));

      const steerPivot = new THREE.Group();
      steerPivot.position.copy(wCenter);
      const spinPivot = new THREE.Group();
      steerPivot.add(spinPivot);
      wheelsHolder.add(steerPivot);
      visualRoot.updateMatrixWorld(true);

      spinPivot.attach(entry.node);
      wheels.push({
        steerPivot,
        spinPivot,
        restLocalPos: new THREE.Vector3(wCenter.x, wCenter.y - spec.chassisOffsetY, wCenter.z),
        restVisualY: wCenter.y,
        radius,
        isFront: wCenter.z > 0,
        isLeft: wCenter.x > 0,
      });
    }

    wheels.sort((a, b) => {
      if (a.isFront !== b.isFront) return a.isFront ? -1 : 1;
      return a.isLeft ? -1 : 1;
    });

    // Upgrade PBR materials cleanly per model
    visualRoot.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      mesh.castShadow = mesh.receiveShadow = true;
      const name = (mesh.name || '').toLowerCase();
      const origMat = mesh.material as THREE.MeshStandardMaterial;
      const matName = (origMat?.name || '').toLowerCase();

      if (spec.modelKey === 'ferrari') {
        if (name === 'body' || matName === 'body') mesh.material = bodyPaintMat;
        else if (name === 'glass' || matName === 'glass') mesh.material = glassMat;
        else if (name === 'lights_red' || matName.includes('red')) mesh.material = tailMat;
        else if (name === 'lights' || name === 'leds') mesh.material = headMat;
        else if (origMat?.clone) {
          const cl = origMat.clone();
          cl.envMapIntensity = 1.45;
          mesh.material = cl;
        }
      } else if (spec.modelKey === 'car_concept') {
        if (matName.includes('paint 1')) {
          mesh.material = bodyPaintMat;
        } else if (matName.includes('paint 2')) {
          mesh.material = accentPaintMat;
        } else if (matName.includes('glass') || name.includes('windshield') || name.includes('window')) {
          mesh.material = glassMat;
        } else if (matName.includes('brakelight') || name.includes('taillight')) {
          mesh.material = tailMat;
        } else if (matName.includes('headlight') || name.includes('headlight')) {
          mesh.material = headMat;
        } else if (origMat?.clone) {
          const cl = origMat.clone();
          cl.envMapIntensity = 1.4;
          mesh.material = cl;
        }
      } else if (spec.modelKey === 'classic_gt') {
        if (name.includes('body_blue') || matName === 'blue') {
          const painted = bodyPaintMat.clone();
          if (origMat.map) painted.map = origMat.map;
          if (origMat.normalMap) painted.normalMap = origMat.normalMap;
          bodyMaterials.push(painted);
          mesh.material = painted;
        } else if (origMat?.clone) {
          const cl = origMat.clone();
          cl.envMapIntensity = 1.35;
          mesh.material = cl;
        }
      }
    });

    const outerRoot = new THREE.Group();
    visualRoot.position.y = -spec.chassisOffsetY;
    this.addVehicleContactShadow(visualRoot, spec.chassisHalfExtents[0] * 2.45, spec.chassisHalfExtents[2] * 2.38);
    outerRoot.add(visualRoot);
    this.captureDeformTargets(outerRoot, alignGroup, deformTargets);

    return {
      root: outerRoot,
      wheels,
      tailMaterials,
      headlightMaterials,
      glassMaterials,
      deformTargets,
      bodyMaterials,
      size,
    };
  }

  /**
   * Clones deformable chassis body BufferGeometries per vehicle instance and records
   * pristine vertex snapshots + exact chassis transform matrices for real 3D crash denting.
   */
  private captureDeformTargets(
    outerRoot: THREE.Group,
    alignGroup: THREE.Group,
    out: DeformableMeshTarget[]
  ): void {
    outerRoot.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(outerRoot.matrixWorld).invert();

    alignGroup.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      const posAttr = mesh.geometry?.attributes?.position;
      if (!posAttr || posAttr.count < 24 || posAttr.count > 22000) return;

      const name = (mesh.name || '').toLowerCase();
      // Skip wheels, tiny badges/needles, and seats/interiors
      if (name.includes('wheel') || name.includes('tire') || name.includes('rim') || name.includes('steer')) {
        return;
      }

      // Clone geometry so deforming this car never mutates sibling instances of the same GLB!
      mesh.geometry = mesh.geometry.clone();
      const clonedPos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      if (!mesh.geometry.attributes.normal) {
        mesh.geometry.computeVertexNormals();
      }
      const clonedNorm = mesh.geometry.attributes.normal as THREE.BufferAttribute;

      const toChassis = new THREE.Matrix4().multiplyMatrices(invRoot, mesh.matrixWorld);
      const invToChassis = new THREE.Matrix4().copy(toChassis).invert();

      out.push({
        mesh,
        origPos: new Float32Array(clonedPos.array as ArrayLike<number>),
        origNorm: new Float32Array(clonedNorm.array as ArrayLike<number>),
        toChassis,
        invToChassis,
      });
    });
  }

  private contactShadowTex: THREE.CanvasTexture | null = null;

  private addVehicleContactShadow(visualRoot: THREE.Group, width: number, length: number): void {
    if (!this.contactShadowTex) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(64, 64, 12, 64, 64, 60);
      grad.addColorStop(0, 'rgba(5,7,14,0.88)');
      grad.addColorStop(0.55, 'rgba(6,8,16,0.52)');
      grad.addColorStop(1, 'rgba(6,8,16,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      this.contactShadowTex = new THREE.CanvasTexture(c);
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(width, length), mat);
    quad.rotation.x = -Math.PI / 2;
    quad.position.y = 0.05;
    visualRoot.add(quad);
  }
}
