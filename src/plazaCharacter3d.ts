import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Character3DAdapter, Character3DFrameState } from './customCharacterTypes';
import { GroguForceCompanion } from './groguForceCompanion';
import { createProceduralPbrKit, type ProceduralPbrKit } from './pbrMaterialLibrary';
import {
  createScopedAnimeLights,
  disposeGlbObject,
  loadGlbModel,
  TwoBoneIKSolver,
  type ArmChainRig,
  type GlbHumanoidRig,
  type ScopedAnimeLights,
} from './glbCharacter3d';
import type {
  Glb3DSpec,
  Procedural3DSpec,
  ProceduralMount,
  ProceduralShape,
} from './wardrobeTypes';

export type PlazaCharacter3DInput =
  | { kind: 'procedural_3d'; id: string; procedural3d: Procedural3DSpec }
  | { kind: 'glb_3d'; id: string; glb3d: Glb3DSpec };

const DEFAULT_MOUNT_PIVOTS: Record<ProceduralMount, [number, number, number]> = {
  body: [0, 0, 0],
  head: [0, 1.05, 0],
  leftArm: [-0.45, 0.72, 0.1],
  rightArm: [0.45, 0.72, 0.1],
  tail: [0, 0.45, -0.4],
  prop: [0, 0, 0],
};

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function approach(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function createPrimitiveGeometry(shape: ProceduralShape): THREE.BufferGeometry {
  switch (shape) {
    case 'sphere':
    case 'ellipsoid':
      return new THREE.SphereGeometry(1, 24, 18);
    case 'box':
      return new THREE.BoxGeometry(1, 1, 1);
    case 'roundedBox':
      return new RoundedBoxGeometry(1, 1, 1, 4, 0.16);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 22);
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, 22);
    case 'torus':
      return new THREE.TorusGeometry(0.5, 0.16, 14, 28);
    case 'capsule':
      return new THREE.CapsuleGeometry(0.35, 0.45, 8, 16);
    default:
      return new THREE.SphereGeometry(1, 20, 14);
  }
}

function getLocalHalfExtents(shape: ProceduralShape, scale: [number, number, number]): [number, number, number] {
  const [sx, sy, sz] = scale;
  if (shape === 'sphere' || shape === 'ellipsoid') return [sx, sy, sz];
  if (shape === 'capsule') return [sx * 0.35, sy * 0.575, sz * 0.35];
  if (shape === 'torus') return [sx * 0.66, sy * 0.66, sz * 0.16];
  return [sx * 0.5, sy * 0.5, sz * 0.5];
}

function resolvePrimitiveTransform(
  prim: Procedural3DSpec['primitives'][number],
): { pos: [number, number, number]; rot?: [number, number, number]; scale: [number, number, number] } {
  if (Array.isArray(prim.from) && prim.from.length === 3 && Array.isArray(prim.to) && prim.to.length === 3) {
    const ax = Number(prim.from[0]) || 0;
    const ay = Number(prim.from[1]) || 0;
    const az = Number(prim.from[2]) || 0;
    const bx = Number(prim.to[0]) || 0;
    const by = Number(prim.to[1]) || 0;
    const bz = Number(prim.to[2]) || 0;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.max(0.02, Math.hypot(dx, dy, dz));
    const ux = dx / len;
    const uy = dy / len;
    const uz = dz / len;
    const r = clampNum(typeof prim.radius === 'number' ? prim.radius : 0.085, 0.015, 0.6);
    const rz = -Math.asin(clampNum(ux, -1, 1));
    const rx = Math.atan2(uz, uy);
    let sx: number;
    let sy: number;
    let sz: number;
    if (prim.shape === 'cylinder') {
      sx = r * 2;
      sz = r * 2;
      sy = len;
    } else if (prim.shape === 'ellipsoid' || prim.shape === 'sphere') {
      sx = r;
      sz = r;
      sy = len * 0.5 + r * 0.65;
    } else {
      sx = r / 0.35;
      sz = r / 0.35;
      sy = (len + r * 1.3) / 1.15;
    }
    return {
      pos: [(ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5],
      rot: [rx, 0, rz],
      scale: [clampNum(sx, 0.02, 4), clampNum(sy, 0.02, 4), clampNum(sz, 0.02, 4)],
    };
  }
  const pos = prim.pos || [0, 0, 0];
  const sc = prim.scale || [0.3, 0.3, 0.3];
  return {
    pos: [Number(pos[0]) || 0, Number(pos[1]) || 0, Number(pos[2]) || 0],
    rot: prim.rot
      ? [Number(prim.rot[0]) || 0, Number(prim.rot[1]) || 0, Number(prim.rot[2]) || 0]
      : undefined,
    scale: [
      clampNum(Number(sc[0]) || 0.3, 0.01, 4),
      clampNum(Number(sc[1]) || 0.3, 0.01, 4),
      clampNum(Number(sc[2]) || 0.3, 0.01, 4),
    ],
  };
}

function pointToBoxesDistance(pt: THREE.Vector3, boxes: THREE.Box3[]): number {
  if (boxes.length === 0) return 0;
  let best = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    const d = boxes[i].distanceToPoint(pt);
    if (d < best) best = d;
    if (best === 0) return 0;
  }
  return best;
}

function parseHexColor(hex: string | undefined, fallback: number): THREE.Color {
  try {
    return new THREE.Color(hex || fallback);
  } catch {
    return new THREE.Color(fallback);
  }
}

type ArmEllipsoidCollider = {
  kind: 'ellipsoid';
  cx: number;
  cy: number;
  cz: number;
  ax: [number, number, number];
  ay: [number, number, number];
  az: [number, number, number];
};

type ArmPointsCollider = {
  kind: 'points';
  pts: Array<[number, number, number]>;
};

type ArmCollider = ArmEllipsoidCollider | ArmPointsCollider;

type RawArmPrim = {
  mesh: THREE.Mesh;
  shape: ProceduralShape;
  lx: number;
  ly: number;
  lz: number;
  sx: number;
  sy: number;
  sz: number;
};

type ArticulatedArmRig = {
  shoulderGroup: THREE.Group;
  upperGroup: THREE.Group;
  forearmGroup: THREE.Group;
  upperLen: number;
  forearmLen: number;
  upperRestDir: THREE.Vector3;
  forearmRestDir: THREE.Vector3;
  poleLocal: THREE.Vector3;
  forearmColliders: ArmCollider[];
};

/**
 * Desktop Three.js adapter for Skin Plaza `kind: "procedural_3d"` characters.
 * Combines Skin Plaza segment/anatomical pivot support with forged Beskar PBR materials,
 * rigid 2-bone elbow IK, exact geometric lower-arm surface contact, and Grogu Force companion.
 */
export class PlazaProcedural3DAdapter implements Character3DAdapter {
  public readonly id: string;
  public readonly root = new THREE.Group();

  private readonly lightsGroup = new THREE.Group();
  private readonly studioLights: THREE.Light[] = [];
  private readonly charGroup = new THREE.Group();
  private readonly mounts: Record<ProceduralMount, THREE.Group>;
  private readonly pivots: Record<ProceduralMount, THREE.Vector3>;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private visible = false;
  private disposed = false;

  // Strictly phase-accumulated clocks (zero elapsed * dynamicFreq glitches)
  private breathPhase = 0;
  private tailPhase = 0;
  private leftTap = 0;
  private rightTap = 0;
  private leftKickUntil = 0;
  private rightKickUntil = 0;
  private boopBounce = 0;
  private thinkAmt = 0;

  // Desktop proportion alignment & exact 3D hand-to-key targeting
  private readonly desktopScale: number;
  private readonly deskOffsetZ = 0.28;
  private readonly leftRestOffset = new THREE.Vector3(0.08, -0.38, 0.68);
  private readonly rightRestOffset = new THREE.Vector3(-0.08, -0.38, 0.68);
  private readonly leftRestDir = new THREE.Vector3();
  private readonly rightRestDir = new THREE.Vector3();
  private readonly leftRestLen: number;
  private readonly rightRestLen: number;
  private readonly leftTargetWorld = new THREE.Vector3();
  private readonly rightTargetWorld = new THREE.Vector3();
  private readonly leftKeyWorld = new THREE.Vector3();
  private readonly rightKeyWorld = new THREE.Vector3();
  private hasLeftKeyWorld = false;
  private hasRightKeyWorld = false;
  private armTargetsInitialized = false;
  private mouseStance = 0;
  private bodySlideX = 0;
  private bodySlideZ = 0;
  private bodyLeanPitch = 0.03;
  private bodyYaw = 0;
  private headPitchSmooth = 0;
  private headYawSmooth = 0;
  private headRollSmooth = 0;
  private readonly tmpWorld = new THREE.Vector3();
  private readonly tmpDesired = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpPivot = new THREE.Vector3();
  private readonly tmpArmPos = new THREE.Vector3();
  private readonly tmpArmScale = new THREE.Vector3();
  private readonly tmpArmMat = new THREE.Matrix4();
  private readonly tmpWorldMat = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpUpperQuat = new THREE.Quaternion();
  private readonly tmpForearmQuat = new THREE.Quaternion();
  private readonly tmpElbowLocal = new THREE.Vector3();
  private readonly tmpBendAxis = new THREE.Vector3();
  private readonly tmpClampedT = new THREE.Vector3();
  private readonly tmpDir1 = new THREE.Vector3();
  private readonly tmpDir2 = new THREE.Vector3();
  private readonly leftColliders: ArmCollider[] = [];
  private readonly rightColliders: ArmCollider[] = [];
  private readonly leftArmRig: ArticulatedArmRig | null = null;
  private readonly rightArmRig: ArticulatedArmRig | null = null;
  private readonly pbrKit: ProceduralPbrKit;
  private readonly grogu: GroguForceCompanion | null = null;

  constructor(id: string, spec: Procedural3DSpec) {
    this.id = id;
    this.root.name = `PlazaProcedural3D_${id}`;
    this.root.visible = false;

    const isMando = id.toLowerCase().includes('mando');

    // Photographic 3-point studio lighting (high-contrast metallic reflections, zero ambient washout)
    const hemi = new THREE.HemisphereLight(0xdce8f8, 0x3b3532, 0.86);
    hemi.position.set(0, 3.2, 0.4);
    this.lightsGroup.add(hemi);
    this.studioLights.push(hemi);

    const key = new THREE.DirectionalLight(0xfff6ea, 1.55);
    key.position.set(1.8, 2.9, 3.2);
    key.target.position.set(0, 0.9, 0.1);
    this.lightsGroup.add(key);
    this.lightsGroup.add(key.target);
    this.studioLights.push(key);

    const fill = new THREE.DirectionalLight(0xbcd6f5, 0.65);
    fill.position.set(-2.4, 1.6, 2.0);
    fill.target.position.set(0, 0.9, 0.1);
    this.lightsGroup.add(fill);
    this.lightsGroup.add(fill.target);
    this.studioLights.push(fill);

    const rim = new THREE.DirectionalLight(0xd8eeff, 1.15);
    rim.position.set(-1.4, 2.4, -3.0);
    rim.target.position.set(0, 1.0, 0);
    this.lightsGroup.add(rim);
    this.lightsGroup.add(rim.target);
    this.studioLights.push(rim);

    this.lightsGroup.visible = false;
    this.root.add(this.lightsGroup);
    this.root.add(this.charGroup);
    this.pbrKit = createProceduralPbrKit();

    type StagedPrim = {
      mount: ProceduralMount;
      shape: ProceduralShape;
      mesh: THREE.Mesh;
      pos: THREE.Vector3;
      scale: [number, number, number];
      box: THREE.Box3;
      anchors: THREE.Vector3[];
    };

    const geoCache = new Map<ProceduralShape, THREE.BufferGeometry>();
    const staged: StagedPrim[] = [];
    let maxHeadBodyY = 1.65;

    for (const prim of (spec.primitives || []).slice(0, 128)) {
      const mountKey: ProceduralMount =
        prim.mount && DEFAULT_MOUNT_PIVOTS[prim.mount] ? prim.mount : 'body';
      const tf = resolvePrimitiveTransform(prim);
      let geo = geoCache.get(prim.shape);
      if (!geo) {
        geo = createPrimitiveGeometry(prim.shape);
        geo.computeBoundingBox();
        geoCache.set(prim.shape, geo);
        this.geometries.push(geo);
      }
      const color = parseHexColor(prim.color, 0xffd94a);
      const roughVal = typeof prim.roughness === 'number' ? clampNum(prim.roughness, 0.05, 1) : 0.7;
      const lum = color.r * 0.299 + color.g * 0.587 + color.b * 0.114;

      let mat: THREE.Material;
      if (prim.emissive) {
        mat = new THREE.MeshStandardMaterial({
          color,
          emissive: parseHexColor(prim.emissive, 0x000000),
          emissiveIntensity: 0.85,
          roughness: roughVal,
          metalness: 0.15,
          envMap: this.pbrKit.envMap,
          envMapIntensity: 0.6,
        });
      } else if (lum < 0.16 && roughVal <= 0.22) {
        // Glossy obsidian glass (Mando T-visor)
        mat = new THREE.MeshPhysicalMaterial({
          color: 0x05070a,
          roughness: 0.05,
          metalness: 0.2,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMap: this.pbrKit.envMap,
          envMapIntensity: 1.9,
        });
      } else if (roughVal <= 0.45) {
        // Authentic high-contrast forged Beskar chrome-steel & brass hardware (zero grainy noise!)
        const steelColor = color.clone().multiplyScalar(0.84);
        mat = new THREE.MeshStandardMaterial({
          color: steelColor,
          roughness: clampNum(roughVal, 0.18, 0.36),
          metalness: roughVal <= 0.3 ? 0.88 : 0.74,
          envMap: this.pbrKit.envMap,
          envMapIntensity: 1.55,
        });
      } else if (roughVal >= 0.85) {
        // Smooth matte woven cloak / cloth fabric
        mat = new THREE.MeshStandardMaterial({
          color,
          roughness: 0.94,
          metalness: 0.0,
          envMap: this.pbrKit.envMap,
          envMapIntensity: 0.14,
        });
      } else {
        // Smooth rich leather / flight suit / gloves / boots
        mat = new THREE.MeshStandardMaterial({
          color,
          roughness: clampNum(roughVal, 0.64, 0.84),
          metalness: 0.05,
          envMap: this.pbrKit.envMap,
          envMapIntensity: 0.3,
        });
      }
      this.materials.push(mat);

      const mesh = new THREE.Mesh(geo, mat);
      const [px, py, pz] = tf.pos;
      const [sx, sy, sz] = tf.scale;
      mesh.position.set(px, py, pz);
      if (tf.rot) {
        mesh.rotation.set(tf.rot[0], tf.rot[1], tf.rot[2]);
      }
      mesh.scale.set(sx, sy, sz);
      mesh.updateMatrix();

      const halfY = prim.shape === 'sphere' || prim.shape === 'ellipsoid' ? sy : sy * 0.5;
      if (mountKey === 'head' || mountKey === 'body') {
        maxHeadBodyY = Math.max(maxHeadBodyY, py + halfY);
      }

      const box = new THREE.Box3();
      if (geo.boundingBox) box.copy(geo.boundingBox).applyMatrix4(mesh.matrix);

      const posVec = new THREE.Vector3(px, py, pz);
      const anchors: THREE.Vector3[] = [posVec.clone()];
      const [hx, hy, hz] = getLocalHalfExtents(prim.shape, tf.scale);
      const maxH = Math.max(hx, hy, hz);
      const minH = Math.min(hx, hy, hz);
      if (maxH > minH * 1.18) {
        const inset = Math.min(minH * 0.75, maxH * 0.35);
        const span = Math.max(0.01, maxH - inset);
        const axis =
          hy >= hx && hy >= hz
            ? new THREE.Vector3(0, span, 0)
            : hx >= hz
              ? new THREE.Vector3(span, 0, 0)
              : new THREE.Vector3(0, 0, span);
        axis.applyQuaternion(mesh.quaternion);
        anchors.push(posVec.clone().add(axis), posVec.clone().sub(axis));
      }

      staged.push({
        mount: mountKey,
        shape: prim.shape,
        mesh,
        pos: posVec,
        scale: tf.scale,
        box,
        anchors,
      });
    }

    const pivots: Record<ProceduralMount, THREE.Vector3> = {
      body: new THREE.Vector3(...DEFAULT_MOUNT_PIVOTS.body),
      head: new THREE.Vector3(...DEFAULT_MOUNT_PIVOTS.head),
      leftArm: new THREE.Vector3(...DEFAULT_MOUNT_PIVOTS.leftArm),
      rightArm: new THREE.Vector3(...DEFAULT_MOUNT_PIVOTS.rightArm),
      tail: new THREE.Vector3(...DEFAULT_MOUNT_PIVOTS.tail),
      prop: new THREE.Vector3(...DEFAULT_MOUNT_PIVOTS.prop),
    };

    const hasArticulatedElbowSphere = staged.some(
      (s) =>
        (s.mount === 'leftArm' || s.mount === 'rightArm') &&
        s.shape === 'sphere' &&
        s.pos.z - DEFAULT_MOUNT_PIVOTS[s.mount][2] > 0.2 &&
        s.pos.z - DEFAULT_MOUNT_PIVOTS[s.mount][2] < 0.52,
    );

    // Auto-detect anatomical neck/shoulder/tail pivots for non-articulated community Skin Plaza characters,
    // while keeping exact calibrated pivots for Mando & articulated 2-bone elbow rigs.
    if (!isMando && !hasArticulatedElbowSphere) {
      const byMount: Record<ProceduralMount, StagedPrim[]> = {
        body: [],
        head: [],
        leftArm: [],
        rightArm: [],
        tail: [],
        prop: [],
      };
      for (const s of staged) byMount[s.mount].push(s);

      const bodyBoxes = byMount.body.map((s) => s.box);
      const bodyUnion = new THREE.Box3();
      for (const b of bodyBoxes) bodyUnion.union(b);
      const hasBody = !bodyUnion.isEmpty();

      if (byMount.head.length > 0) {
        const headUnion = new THREE.Box3();
        for (const s of byMount.head) headUnion.union(s.box);
        const headH = Math.max(0.05, headUnion.max.y - headUnion.min.y);
        const cx = clampNum((headUnion.min.x + headUnion.max.x) * 0.5, -0.25, 0.25);
        const cz = clampNum((headUnion.min.z + headUnion.max.z) * 0.5, -0.25, 0.35);
        let neckY = headUnion.min.y + Math.min(0.14, headH * 0.22);
        if (hasBody) {
          neckY = clampNum(bodyUnion.max.y, headUnion.min.y, headUnion.min.y + Math.min(0.24, headH * 0.36));
        }
        pivots.head.set(cx, clampNum(neckY, 0.5, 1.65), cz);
      }

      for (const armMount of ['leftArm', 'rightArm'] as const) {
        const list = byMount[armMount];
        if (list.length === 0) continue;
        let bestPt: THREE.Vector3 | null = null;
        let bestScore = Infinity;
        for (const s of list) {
          for (const pt of s.anchors) {
            const dBody = hasBody ? pointToBoxesDistance(pt, bodyBoxes) : 0;
            const score = dBody * 3.0 + pt.z * 0.28 - pt.y * 0.16;
            if (score < bestScore) {
              bestScore = score;
              bestPt = pt;
            }
          }
        }
        if (bestPt) {
          pivots[armMount].set(
            clampNum(bestPt.x, -1.2, 1.2),
            clampNum(bestPt.y, 0.15, 1.6),
            clampNum(bestPt.z, -0.8, 0.85),
          );
        }
      }

      if (byMount.tail.length > 0) {
        let bestPt: THREE.Vector3 | null = null;
        let bestScore = Infinity;
        for (const s of byMount.tail) {
          for (const pt of s.anchors) {
            const dBody = hasBody ? pointToBoxesDistance(pt, bodyBoxes) : 0;
            const score = dBody * 3.0 - pt.z * 0.35;
            if (score < bestScore) {
              bestScore = score;
              bestPt = pt;
            }
          }
        }
        if (bestPt) {
          pivots.tail.set(
            clampNum(bestPt.x, -0.8, 0.8),
            clampNum(bestPt.y, 0.05, 1.3),
            clampNum(bestPt.z, -1.1, 0.5),
          );
        }
      }
    }
    this.pivots = pivots;

    const mounts = {} as Record<ProceduralMount, THREE.Group>;
    (['body', 'head', 'leftArm', 'rightArm', 'tail', 'prop'] as ProceduralMount[]).forEach((m) => {
      const g = new THREE.Group();
      g.name = `mount_${m}`;
      g.position.copy(pivots[m]);
      mounts[m] = g;
      if (m === 'body' || m === 'prop') {
        this.charGroup.add(g);
      } else {
        mounts.body.add(g);
      }
    });
    this.mounts = mounts;

    const rawLeftArmPrims: RawArmPrim[] = [];
    const rawRightArmPrims: RawArmPrim[] = [];
    let bestLeftZ = -Infinity;
    let bestRightZ = -Infinity;

    for (const s of staged) {
      const pv = pivots[s.mount];
      const lx = s.pos.x - pv.x;
      const ly = s.pos.y - pv.y;
      const lz = s.pos.z - pv.z;
      const [sx, sy, sz] = s.scale;
      s.mesh.position.set(lx, ly, lz);
      mounts[s.mount].add(s.mesh);

      if (s.mount === 'leftArm' || s.mount === 'rightArm') {
        const rawEntry: RawArmPrim = { mesh: s.mesh, shape: s.shape, lx, ly, lz, sx, sy, sz };
        if (s.mount === 'leftArm') {
          rawLeftArmPrims.push(rawEntry);
          if (s.pos.z > bestLeftZ) {
            bestLeftZ = s.pos.z;
            this.leftRestOffset.set(lx, ly, lz);
          }
        } else {
          rawRightArmPrims.push(rawEntry);
          if (s.pos.z > bestRightZ) {
            bestRightZ = s.pos.z;
            this.rightRestOffset.set(lx, ly, lz);
          }
        }
        // Record lower-arm colliders (fallback for non-articulated procedural characters)
        if (lz > 0.30) {
          const targetList = s.mount === 'leftArm' ? this.leftColliders : this.rightColliders;
          targetList.push(this.buildMeshCollider(s.shape, s.mesh.position, s.mesh.rotation, sx, sy, sz));
        }
      }
    }

    // Match original KuroCat's bold seated silhouette presence (~2.14 local inside rootScale 0.90 -> ~1.93 world)
    this.desktopScale = clampNum(2.14 / Math.max(1.2, maxHeadBodyY), 1.15, 1.32);
    this.leftRestLen = Math.max(0.25, this.leftRestOffset.length());
    this.rightRestLen = Math.max(0.25, this.rightRestOffset.length());
    this.leftRestDir.copy(this.leftRestOffset).divideScalar(this.leftRestLen);
    this.rightRestDir.copy(this.rightRestOffset).divideScalar(this.rightRestLen);

    // Upgrade multi-segment arms (upper arm + elbow + forearm/glove) to rigid 2-bone elbow IK
    // so hands NEVER grow or shrink regardless of near/far desk reach!
    this.leftArmRig = this.buildArticulatedArmRig(mounts.leftArm, rawLeftArmPrims, -1);
    this.rightArmRig = this.buildArticulatedArmRig(mounts.rightArm, rawRightArmPrims, 1);

    // Attach floating Hover-Pram Grogu Force companion for Mandalorian characters
    if (isMando) {
      this.grogu = new GroguForceCompanion(this.pbrKit);
      mounts.body.add(this.grogu.bodyMount);
      this.root.add(this.grogu.vfxMount);
    }
  }

  private buildMeshCollider(
    shape: ProceduralShape,
    pos: THREE.Vector3,
    rot: THREE.Euler,
    sx: number,
    sy: number,
    sz: number,
  ): ArmCollider {
    const rotQ = new THREE.Quaternion().setFromEuler(rot);
    if (shape === 'sphere' || shape === 'ellipsoid') {
      const vx = new THREE.Vector3(sx, 0, 0).applyQuaternion(rotQ);
      const vy = new THREE.Vector3(0, sy, 0).applyQuaternion(rotQ);
      const vz = new THREE.Vector3(0, 0, sz).applyQuaternion(rotQ);
      return {
        kind: 'ellipsoid',
        cx: pos.x,
        cy: pos.y,
        cz: pos.z,
        ax: [vx.x, vx.y, vx.z],
        ay: [vy.x, vy.y, vy.z],
        az: [vz.x, vz.y, vz.z],
      };
    }
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    const pts: Array<[number, number, number]> = [];
    const v = new THREE.Vector3();
    for (const sxSign of [-1, 1]) {
      for (const sySign of [-1, 1]) {
        for (const szSign of [-1, 1]) {
          v.set(sxSign * hx, sySign * hy, szSign * hz).applyQuaternion(rotQ);
          pts.push([pos.x + v.x, pos.y + v.y, pos.z + v.z]);
        }
      }
    }
    return { kind: 'points', pts };
  }

  private buildArticulatedArmRig(
    armMount: THREE.Group,
    prims: readonly RawArmPrim[],
    side: -1 | 1,
  ): ArticulatedArmRig | null {
    const elbowPrim = prims.find((p) => p.shape === 'sphere' && p.lz > 0.2 && p.lz < 0.52);
    if (!elbowPrim) return null;
    let handPrim: RawArmPrim | null = null;
    for (const p of prims) {
      if (!handPrim || p.lz > handPrim.lz) handPrim = p;
    }
    if (!handPrim || handPrim.lz - elbowPrim.lz < 0.2) return null;

    const eRaw = new THREE.Vector3(elbowPrim.lx, elbowPrim.ly, elbowPrim.lz);
    const hRaw = new THREE.Vector3(handPrim.lx, handPrim.ly, handPrim.lz);
    const l1Raw = eRaw.length();
    const fVecRaw = new THREE.Vector3().subVectors(hRaw, eRaw);
    const l2Raw = fVecRaw.length();
    if (l1Raw < 0.15 || l2Raw < 0.15) return null;

    // Keep 100% original cute Q-chibi upper-arm & forearm proportions (ZERO artificial lengthening!)
    // Reach to far corners & lower rows is handled naturally by torso lean + smooth desk positioning.
    const targetL1 = l1Raw;
    const targetL2 = l2Raw;
    const eRest = eRaw.clone();

    const shoulderGroup = new THREE.Group();
    const upperGroup = new THREE.Group();
    const forearmGroup = new THREE.Group();
    forearmGroup.position.copy(eRest);

    const forearmColliders: ArmCollider[] = [];
    for (const p of prims) {
      if (p.lz < 0.14) {
        // Shoulder pauldron: fixed at shoulder, never stretches or scales
        shoulderGroup.add(p.mesh);
      } else if (p.lz <= elbowPrim.lz + 0.04) {
        // Upper arm sleeve & elbow joint sphere (exact original proportions)
        upperGroup.add(p.mesh);
      } else {
        // Forearm gauntlet, wrist rocket, glove, hand plate (origin = elbow joint, exact 1.0x proportions)
        p.mesh.position.set(p.lx - eRaw.x, p.ly - eRaw.y, p.lz - eRaw.z);
        forearmGroup.add(p.mesh);
        forearmColliders.push(
          this.buildMeshCollider(
            p.shape,
            p.mesh.position,
            p.mesh.rotation,
            p.mesh.scale.x,
            p.mesh.scale.y,
            p.mesh.scale.z,
          ),
        );
      }
    }

    armMount.clear();
    armMount.add(shoulderGroup, upperGroup, forearmGroup);

    return {
      shoulderGroup,
      upperGroup,
      forearmGroup,
      upperLen: targetL1,
      forearmLen: targetL2,
      upperRestDir: eRaw.clone().divideScalar(l1Raw),
      forearmRestDir: fVecRaw.clone().divideScalar(l2Raw),
      poleLocal: new THREE.Vector3(side * 0.68, -0.38, -0.62).normalize(),
      forearmColliders,
    };
  }

  /**
   * Computes the exact lowest world-space Y coordinate across the rotated/scaled lower arm
   * (glove ellipsoid + gauntlet/hand-plate corners) so hands kiss desk surfaces with 0 clipping and 0 gap.
   */
  private measureArmMinWorldY(
    armPos: THREE.Vector3,
    armQuat: THREE.Quaternion,
    armScale: number,
    colliders: readonly ArmCollider[],
  ): number {
    this.tmpArmScale.setScalar(armScale);
    this.tmpArmMat.compose(armPos, armQuat, this.tmpArmScale);
    this.tmpWorldMat.multiplyMatrices(this.mounts.body.matrixWorld, this.tmpArmMat);
    const e = this.tmpWorldMat.elements;
    // Row 1 of column-major 4x4 matrix maps arm-local (x, y, z, 1) -> world Y
    const m10 = e[1];
    const m11 = e[5];
    const m12 = e[9];
    const m13 = e[13];

    let minY = Infinity;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.kind === 'ellipsoid') {
        const centerY = m10 * c.cx + m11 * c.cy + m12 * c.cz + m13;
        const dx = m10 * c.ax[0] + m11 * c.ax[1] + m12 * c.ax[2];
        const dy = m10 * c.ay[0] + m11 * c.ay[1] + m12 * c.ay[2];
        const dz = m10 * c.az[0] + m11 * c.az[1] + m12 * c.az[2];
        const drop = Math.hypot(dx, dy, dz);
        const y = centerY - drop;
        if (y < minY) minY = y;
      } else {
        const pts = c.pts;
        for (let j = 0; j < pts.length; j++) {
          const p = pts[j];
          const y = m10 * p[0] + m11 * p[1] + m12 * p[2] + m13;
          if (y < minY) minY = y;
        }
      }
    }
    return minY;
  }

  public isReady(): boolean {
    return !this.disposed;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible && !this.disposed;
    this.root.visible = this.visible;
    this.lightsGroup.visible = this.visible;
  }

  public isAnimating(): boolean {
    return (
      this.leftTap > 0.03 ||
      this.rightTap > 0.03 ||
      this.boopBounce > 0.03 ||
      this.thinkAmt > 0.02 ||
      (this.mouseStance > 0.015 && this.mouseStance < 0.985) ||
      Boolean(this.grogu?.isAnimating())
    );
  }

  public onKeyDown(worldTarget: THREE.Vector3, side: -1 | 1, useTail = false): void {
    if (useTail && this.grogu) {
      this.grogu.onForceKey(worldTarget);
      return;
    }
    const now = performance.now();
    if (side < 0) {
      this.leftKickUntil = now + 135;
      this.leftKeyWorld.copy(worldTarget);
      this.hasLeftKeyWorld = true;
    } else {
      this.rightKickUntil = now + 135;
      this.rightKeyWorld.copy(worldTarget);
      this.hasRightKeyWorld = true;
    }
  }

  public onTapZone(_zone: 'nose' | 'chin' | 'tail' | 'head' | 'body'): void {
    this.boopBounce = 1;
  }

  public update(state: Character3DFrameState): void {
    if (!this.visible || this.disposed) return;

    const dt = Math.min(0.05, Math.max(0.001, state.dt));
    const now = performance.now();

    const breathFreq = state.sleepAmt > 0.35 ? 1.35 : 2.35;
    const tailFreq = state.sleepAmt > 0.35 ? 1.05 : 3.1;
    this.breathPhase = (this.breathPhase + dt * breathFreq) % (Math.PI * 2);
    this.tailPhase = (this.tailPhase + dt * tailFreq) % (Math.PI * 2);
    this.boopBounce = Math.max(0, this.boopBounce - dt * 3.8);

    // Follow KuroCat's world root (scruff drag, edge-peek, desk placement)
    this.root.position.copy(state.rootPos);
    this.root.rotation.copy(state.rootRot);
    this.root.scale.setScalar(state.rootScale);

    const isMousing =
      (state.leftPawMode === 'mouse' || state.mouseActive) &&
      state.sleepAmt < 0.4 &&
      state.privacyAmt < 0.25 &&
      state.scruffAmt < 0.2 &&
      state.peekAmt < 0.25;

    const leftTarget =
      state.leftPawDown ||
      state.leftPawMode === 'key' ||
      state.mouseLeftDown ||
      state.mouseRightDown ||
      now < this.leftKickUntil
        ? 1
        : 0;
    const rightTarget =
      state.rightPawDown ||
      state.rightPawMode === 'key' ||
      now < this.rightKickUntil
        ? 1
        : 0;

    const rise = approach(32, dt);
    const fall = approach(13, dt);
    this.leftTap += (leftTarget - this.leftTap) * (leftTarget > this.leftTap ? rise : fall);
    this.rightTap += (rightTarget - this.rightTap) * (rightTarget > this.rightTap ? rise : fall);

    const thinkAllowed =
      state.sleepAmt < 0.3 &&
      state.privacyAmt < 0.2 &&
      state.scruffAmt < 0.15 &&
      state.peekAmt < 0.2;
    const ta = thinkAllowed ? clampNum(state.thinkAmt ?? 0, 0, 1) * (isMousing ? 0 : 1) : 0;
    const thinkPhase = state.thinkPhase ?? 0;
    this.thinkAmt = ta;

    const breath = Math.sin(this.breathPhase) * 0.024 * (1 + state.sleepAmt * 0.4);
    const sq = clampNum(state.squash * 0.06, -0.06, 0.09);
    const scruffStretch = state.scruffAmt * 0.06;
    const hopY =
      this.boopBounce * 0.06 +
      (state.petEnergy > 0.1 ? Math.abs(Math.sin(this.breathPhase * 2.2)) * 0.03 * state.petEnergy : 0);

    const activeTyping = leftTarget > 0.1 || rightTarget > 0.1 ? 1 : 0;
    this.mouseStance += ((isMousing ? 1 : 0) - this.mouseStance) * approach(isMousing ? 14 : 7.5, dt);

    // Measure how far forward / sideways any active pressed key is so Mando naturally leans
    // forward to reach bottom-row keys (Z/X/C/V, Command, Option) with rigid 2-bone arms!
    let activeKeyMaxZ = 0.95;
    let activeKeyBiasX = 0;
    let activeKeyCount = 0;
    const leftKeyNow = !isMousing && (state.leftPawMode === 'key' || now < this.leftKickUntil) && this.hasLeftKeyWorld;
    const rightKeyNow = (state.rightPawMode === 'key' || now < this.rightKickUntil) && this.hasRightKeyWorld;
    if (leftKeyNow) {
      activeKeyMaxZ = Math.max(activeKeyMaxZ, this.leftKeyWorld.z);
      activeKeyBiasX += this.leftKeyWorld.x;
      activeKeyCount += 1;
    }
    if (rightKeyNow) {
      activeKeyMaxZ = Math.max(activeKeyMaxZ, this.rightKeyWorld.z);
      activeKeyBiasX += this.rightKeyWorld.x;
      activeKeyCount += 1;
    }
    const lowerRowReach = clampNum((activeKeyMaxZ - 1.12) / 0.36, 0, 1);

    // Steady mouse stance so minor trackpad wiggles move only the arm; glide smoothly left at far-left edge,
    // or shift subtly toward left/right keys while typing so cute short Q-chibi arms reach every key cleanly
    const edgeFollow = isMousing ? clampNum((state.leftPawWorld.x + 1.10) * 0.52, -0.26, 0) : 0;
    const keySlideX = !isMousing && activeKeyCount > 0
      ? clampNum((activeKeyBiasX / activeKeyCount - 0.15) * 0.32, -0.26, 0.26)
      : 0;
    const targetSlideX = -0.44 * this.mouseStance + edgeFollow + keySlideX * (1 - this.mouseStance);
    this.bodySlideX += (targetSlideX - this.bodySlideX) * approach(7.5, dt);

    const targetSlideZ = lowerRowReach * 0.08 + this.mouseStance * 0.04;
    this.bodySlideZ += (targetSlideZ - this.bodySlideZ) * approach(10, dt);

    const targetLeanPitch =
      0.04 +
      0.14 * this.mouseStance +
      (activeTyping ? 0.08 * (1 - this.mouseStance) : 0) +
      lowerRowReach * 0.14;
    this.bodyLeanPitch += (targetLeanPitch - this.bodyLeanPitch) * approach(9.5, dt);
    const targetBodyYaw = -0.14 * this.mouseStance + (this.leftTap - this.rightTap) * 0.035;
    this.bodyYaw += (targetBodyYaw - this.bodyYaw) * approach(9.5, dt);
    this.charGroup.position.set(this.bodySlideX, hopY, this.deskOffsetZ + this.bodySlideZ);
    const ds = this.desktopScale;
    this.charGroup.scale.set(
      ds * (1 - breath * 0.5 + sq * 0.6 - scruffStretch * 0.45),
      ds * (1 + breath - sq + scruffStretch),
      ds * (1 - breath * 0.5 + sq * 0.6 - scruffStretch * 0.45),
    );
    this.charGroup.rotation.set(
      this.bodyLeanPitch,
      this.bodyYaw,
      (this.rightTap - this.leftTap) * 0.032 + state.scruffSwing * 0.18 * Math.max(0.25, state.scruffAmt),
    );

    // Head tracks cursor in full 2D (pitch + yaw + subtle roll) using YXZ neck order + smooth exponential damping
    const head = this.mounts.head;
    const headPivot = this.pivots.head;
    head.position.set(
      headPivot.x,
      headPivot.y + breath * 0.5 - state.sleepAmt * 0.04,
      headPivot.z,
    );
    const targetHeadPitch =
      clampNum(-state.lookY * 0.56, -0.58, 0.46) +
      state.sleepAmt * 0.26 +
      (this.leftTap + this.rightTap) * 0.04 -
      0.08 * ta;
    const targetHeadYaw =
      clampNum(state.lookX * 0.58, -0.62, 0.62) +
      (-0.10 + Math.sin(thinkPhase * 0.5) * 0.06) * ta;
    const targetHeadRoll =
      clampNum(state.lookX * 0.11, -0.14, 0.14) +
      Math.sin(this.breathPhase * 0.5) * 0.032 +
      (this.rightTap - this.leftTap) * 0.045 +
      (0.11 + Math.sin(thinkPhase) * 0.032) * ta;
    const headAlpha = approach(16, dt);
    this.headPitchSmooth += (targetHeadPitch - this.headPitchSmooth) * headAlpha;
    this.headYawSmooth += (targetHeadYaw - this.headYawSmooth) * headAlpha;
    this.headRollSmooth += (targetHeadRoll - this.headRollSmooth) * headAlpha;
    head.rotation.set(this.headPitchSmooth, this.headYawSmooth, this.headRollSmooth, 'YXZ');

    // Update body world matrix once so world <-> body-local conversions stay exact and jitter-free
    this.root.updateMatrixWorld(true);

    const solveArm = (
      mountKey: 'leftArm' | 'rightArm',
      pawWorld: THREE.Vector3,
      pawMode: Character3DFrameState['leftPawMode'],
      pawDown: boolean,
      kickActive: boolean,
      keyWorld: THREE.Vector3,
      hasKeyWorld: boolean,
      restOffset: THREE.Vector3,
      restDir: THREE.Vector3,
      restLen: number,
      colliders: readonly ArmCollider[],
      rig: ArticulatedArmRig | null,
      smoothedWorld: THREE.Vector3,
    ) => {
      const pv = this.pivots[mountKey];
      this.tmpPivot.copy(pv);
      const trackingDesk =
        pawMode === 'key' ||
        pawMode === 'mouse' ||
        pawMode === 'gamepad' ||
        pawMode === 'privacy' ||
        pawDown ||
        kickActive;
      const activeColliders = rig ? rig.forearmColliders : colliders;
      const useSurfaceContact =
        activeColliders.length > 0 && pawMode !== 'privacy' && pawMode !== 'gamepad';

      if (trackingDesk) {
        if ((pawMode === 'key' || (kickActive && pawMode === 'rest')) && hasKeyWorld) {
          // Exact keycap top surface coordinate (bypassing catEngine3d's cat-pounce arc & high hover)
          this.tmpWorld.copy(keyWorld);
          const pressingKey = pawDown || kickActive;
          this.tmpWorld.y += pressingKey ? 0.001 : 0.042;
        } else {
          this.tmpWorld.copy(pawWorld);
          if (pawMode === 'mouse') {
            if (pawWorld.y < 0.105) {
              // Trackpad: mouseTopWorld sits +0.025 (sliding) / +0.005 (click) above exact glass surface (y=0.042)
              this.tmpWorld.y -= pawDown ? 0.005 : 0.023;
            } else {
              // Desktop 3D mouse: mouseTopWorld sits on the mouse shell top
              this.tmpWorld.y += pawDown ? -0.002 : 0.003;
            }
          } else if (pawMode === 'key') {
            this.tmpWorld.y += pawDown ? 0.001 : -0.075;
          }
        }
      } else {
        // Ready-to-type idle hover: convert rest hand bottom into world space for seamless transitions
        const idleBob = Math.sin(this.breathPhase + (mountKey === 'leftArm' ? 0 : 0.7)) * 0.015;
        this.tmpWorld.set(
          pv.x + restOffset.x,
          pv.y + restOffset.y - 0.07 + idleBob,
          pv.z + restOffset.z + 0.04,
        );
        this.mounts.body.localToWorld(this.tmpWorld);
        if (useSurfaceContact) {
          this.tmpWorld.y = Math.max(0.145, this.tmpWorld.y - 0.105);
        }
      }

      if (!this.armTargetsInitialized) {
        smoothedWorld.copy(this.tmpWorld);
      } else {
        const fastStrike = trackingDesk && pawMode !== 'mouse' && (pawDown || kickActive);
        const mouseRate = this.mouseStance > 0.55 ? 90 : 32;
        const smoothRate = fastStrike ? 42 : pawMode === 'mouse' ? mouseRate : trackingDesk ? 24 : 11;
        smoothedWorld.lerp(this.tmpWorld, approach(smoothRate, dt));
      }

      const armGroup = this.mounts[mountKey];
      const desiredBottomY = smoothedWorld.y;
      let aimY = useSurfaceContact ? desiredBottomY + 0.10 : desiredBottomY;
      const maxIters = useSurfaceContact ? 4 : 1;

      if (rig) {
        // Rigid 2-bone analytic elbow IK: arm, gauntlet, pauldron, and glove stay 100% CONSTANT 1.0x SIZE!
        armGroup.position.copy(this.tmpPivot);
        armGroup.quaternion.identity();
        armGroup.scale.setScalar(1);

        const L1 = rig.upperLen;
        const L2 = rig.forearmLen;
        const minD = Math.abs(L1 - L2) + 0.08;
        const maxD = L1 + L2 - 0.004;

        for (let iter = 0; iter < maxIters; iter++) {
          this.tmpDesired.set(smoothedWorld.x, aimY, smoothedWorld.z);
          this.mounts.body.worldToLocal(this.tmpDesired);

          this.tmpVec.subVectors(this.tmpDesired, this.tmpPivot);
          const rawDist = this.tmpVec.length();
          if (rawDist < 0.05) return;

          const d = clampNum(rawDist, minD, maxD);
          this.tmpDir.copy(this.tmpVec).divideScalar(rawDist);
          this.tmpClampedT.copy(this.tmpDir).multiplyScalar(d);

          const dotPole = rig.poleLocal.dot(this.tmpDir);
          this.tmpBendAxis.copy(rig.poleLocal).addScaledVector(this.tmpDir, -dotPole);
          if (this.tmpBendAxis.lengthSq() < 1e-6) {
            this.tmpBendAxis.set(mountKey === 'leftArm' ? -1 : 1, 0, 0);
          }
          this.tmpBendAxis.normalize();

          const a = (d * d + L1 * L1 - L2 * L2) / (2 * d);
          const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
          this.tmpElbowLocal
            .copy(this.tmpDir)
            .multiplyScalar(a)
            .addScaledVector(this.tmpBendAxis, h);

          this.tmpDir1.copy(this.tmpElbowLocal).divideScalar(L1);
          this.tmpUpperQuat.setFromUnitVectors(rig.upperRestDir, this.tmpDir1);

          this.tmpDir2.subVectors(this.tmpClampedT, this.tmpElbowLocal).divideScalar(L2);
          this.tmpForearmQuat.setFromUnitVectors(rig.forearmRestDir, this.tmpDir2);

          if (!useSurfaceContact) break;

          this.tmpArmPos.copy(this.tmpPivot).add(this.tmpElbowLocal);
          const actualMinY = this.measureArmMinWorldY(
            this.tmpArmPos,
            this.tmpForearmQuat,
            1,
            rig.forearmColliders,
          );
          if (!Number.isFinite(actualMinY)) break;
          const errY = desiredBottomY - actualMinY;
          aimY += errY;
          if (Math.abs(errY) < 0.0005) break;
        }

        rig.shoulderGroup.quaternion.identity().slerp(this.tmpUpperQuat, 0.32);
        rig.upperGroup.quaternion.copy(this.tmpUpperQuat);
        rig.forearmGroup.position.copy(this.tmpElbowLocal);
        rig.forearmGroup.quaternion.copy(this.tmpForearmQuat);
        return;
      }

      // Generic fallback for single-segment procedural characters without elbow joints
      let finalScale = 1;
      for (let iter = 0; iter < maxIters; iter++) {
        this.tmpDesired.set(smoothedWorld.x, aimY, smoothedWorld.z);
        this.mounts.body.worldToLocal(this.tmpDesired);

        this.tmpVec.subVectors(this.tmpDesired, this.tmpPivot);
        const dist = this.tmpVec.length();
        if (dist < 0.05) {
          armGroup.position.copy(this.tmpPivot);
          armGroup.quaternion.identity();
          armGroup.scale.setScalar(1);
          return;
        }

        this.tmpDir.copy(this.tmpVec).divideScalar(dist);
        this.tmpQuat.setFromUnitVectors(restDir, this.tmpDir);

        finalScale = clampNum(dist / restLen, 0.85, 1.15);
        const shoulderShift = clampNum(dist - finalScale * restLen, -0.06, 0.08);
        this.tmpArmPos.copy(this.tmpPivot).addScaledVector(this.tmpDir, shoulderShift);

        if (!useSurfaceContact) break;

        const actualMinY = this.measureArmMinWorldY(
          this.tmpArmPos,
          this.tmpQuat,
          finalScale,
          colliders,
        );
        if (!Number.isFinite(actualMinY)) break;
        const errY = desiredBottomY - actualMinY;
        aimY += errY;
        if (Math.abs(errY) < 0.0005) break;
      }

      armGroup.position.copy(this.tmpArmPos);
      armGroup.quaternion.copy(this.tmpQuat);
      armGroup.scale.setScalar(finalScale);
    };

    solveArm(
      'leftArm',
      state.leftPawWorld,
      state.leftPawMode,
      state.leftPawDown || state.mouseLeftDown || state.mouseRightDown,
      now < this.leftKickUntil,
      this.leftKeyWorld,
      this.hasLeftKeyWorld,
      this.leftRestOffset,
      this.leftRestDir,
      this.leftRestLen,
      this.leftColliders,
      this.leftArmRig,
      this.leftTargetWorld,
    );
    solveArm(
      'rightArm',
      state.rightPawWorld,
      state.rightPawMode,
      state.rightPawDown,
      now < this.rightKickUntil,
      this.rightKeyWorld,
      this.hasRightKeyWorld,
      this.rightRestOffset,
      this.rightRestDir,
      this.rightRestLen,
      this.rightColliders,
      this.rightArmRig,
      this.rightTargetWorld,
    );
    this.armTargetsInitialized = true;

    // Tail wag around real tail root pivot
    const tail = this.mounts.tail;
    const tailAmp = 0.22 + state.happyAmt * 0.22 + (state.tailActive ? 0.25 : 0);
    tail.rotation.set(0, Math.sin(this.tailPhase) * tailAmp, 0);

    // Prop gentle hover
    this.mounts.prop.position.set(
      this.pivots.prop.x,
      this.pivots.prop.y + Math.sin(this.breathPhase) * 0.018,
      this.pivots.prop.z,
    );

    // Floating Grogu companion + Force Push VFX onto tail-assist keys
    if (this.grogu) {
      this.grogu.update(state, dt, this.root, this.mounts.body);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.visible = false;
    this.root.visible = false;
    this.lightsGroup.visible = false;
    this.grogu?.dispose();
    this.pbrKit.dispose();
    for (const l of this.studioLights) l.dispose();
    this.studioLights.length = 0;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.root.clear();
  }
}

/**
 * Desktop Three.js adapter for Skin Plaza `kind: "glb_3d"` characters.
 * Auto-scales & grounds arbitrary uploaded GLB models into KuroCat's 3D desk space,
 * wires MeshoptDecoder + scoped anime lighting + analytic 2-bone arm IK for real mouse grip & typing.
 */
export class PlazaGlb3DAdapter implements Character3DAdapter {
  public readonly id: string;
  public readonly root = new THREE.Group();

  private readonly lights: ScopedAnimeLights;
  private readonly modelHolder = new THREE.Group();
  private readonly ikSolver = new TwoBoneIKSolver();

  private loadedScene: THREE.Group | null = null;
  private humanoidRig: GlbHumanoidRig | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private ready = false;
  private visible = false;
  private disposed = false;

  // Strictly phase-accumulated clocks
  private breathPhase = 0;
  private leftTap = 0;
  private rightTap = 0;
  private leftKickUntil = 0;
  private rightKickUntil = 0;
  private boopBounce = 0;
  private baseScale = 1;
  private baseOffsetY = 0;
  private baseFacingYaw = 0;

  // Smooth mouse grip & arm IK blending states
  private mouseBlend = 0;
  private mousePress = 0;
  private leftArmIkWeight = 0;
  private rightArmIkWeight = 0;
  private thinkAmt = 0;
  private readonly leftTargetSmooth = new THREE.Vector3(-0.6, 0.25, 0.72);
  private readonly rightTargetSmooth = new THREE.Vector3(0.45, 0.25, 0.72);

  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpUpperPre = new THREE.Quaternion();
  private readonly tmpLowerPre = new THREE.Quaternion();
  private readonly tmpUpperPost = new THREE.Quaternion();
  private readonly tmpLowerPost = new THREE.Quaternion();
  private readonly tmpShoulderW = new THREE.Vector3();
  private readonly tmpTargetW = new THREE.Vector3();
  private readonly tmpPoleW = new THREE.Vector3();
  private readonly tmpLocal = new THREE.Vector3();

  constructor(id: string, spec: Glb3DSpec, onLoaded?: () => void) {
    this.id = id;
    this.root.name = `PlazaGlb3D_${id}`;
    this.root.visible = false;

    this.lights = createScopedAnimeLights(1.05);
    this.lights.setEnabled(false);
    this.root.add(this.lights.group);
    this.root.add(this.modelHolder);

    this.baseScale = clampNum(spec.scale ?? 1, 0.3, 2.2);
    this.baseOffsetY = clampNum(spec.offsetY ?? 0, -0.8, 0.8);
    this.baseFacingYaw = clampNum(spec.facingYaw ?? 0, -Math.PI * 2, Math.PI * 2);

    const src = spec.dataUrl || spec.url;
    if (src) {
      void this.loadAsync(src, onLoaded);
    }
  }

  private async loadAsync(src: string, onLoaded?: () => void): Promise<void> {
    try {
      const { gltf, rig } = await loadGlbModel(src, {
        isCancelled: () => this.disposed,
        materialTuning: {
          emissiveFill: 0.2,
          faceEmissiveFill: 0.24,
          minRoughness: 0.55,
          maxMetalness: 0.65,
        },
      });
      if (this.disposed) return;

      const scene = gltf.scene;

      // Normalize scale & grounding to KuroCat's 3D silhouette (~1.68 units tall standing at y = 0)
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(0.001, size.y, size.x * 0.85, size.z * 0.85);
      const normScale = (1.68 / maxDim) * this.baseScale;
      scene.scale.setScalar(normScale);
      scene.position.set(
        -center.x * normScale,
        -box.min.y * normScale + this.baseOffsetY,
        -center.z * normScale,
      );
      scene.rotation.y = this.baseFacingYaw;

      this.loadedScene = scene;
      this.modelHolder.add(scene);

      if (rig.bones.head || rig.viewerLeftArm || rig.viewerRightArm) {
        this.humanoidRig = rig;
      }

      if (gltf.animations && gltf.animations.length > 0) {
        this.mixer = new THREE.AnimationMixer(scene);
        const action = this.mixer.clipAction(gltf.animations[0]);
        action.play();
      }

      this.ready = true;
      this.root.visible = this.visible;
      this.lights.setEnabled(this.visible);
      onLoaded?.();
    } catch (err) {
      console.warn('[KuroCat-3D] failed to load Plaza GLB character:', this.id, err);
    }
  }

  public isReady(): boolean {
    return this.ready && !this.disposed;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible && !this.disposed;
    this.root.visible = this.visible && this.ready;
    this.lights.setEnabled(this.visible && this.ready);
  }

  public isAnimating(): boolean {
    return (
      Boolean(this.mixer) ||
      this.leftTap > 0.03 ||
      this.rightTap > 0.03 ||
      this.boopBounce > 0.03 ||
      this.mouseBlend > 0.02 ||
      this.mousePress > 0.02 ||
      this.leftArmIkWeight > 0.02 ||
      this.rightArmIkWeight > 0.02 ||
      this.thinkAmt > 0.02
    );
  }

  public onKeyDown(_worldTarget: THREE.Vector3, side: -1 | 1): void {
    const now = performance.now();
    if (side < 0) this.leftKickUntil = now + 135;
    else this.rightKickUntil = now + 135;
  }

  public onTapZone(_zone: 'nose' | 'chin' | 'tail' | 'head' | 'body'): void {
    this.boopBounce = 1;
  }

  /** Solves 2-bone IK on a humanoid arm and smoothly blends over its base/clip pose. */
  private applyBlendedArmIK(
    rig: GlbHumanoidRig,
    arm: ArmChainRig,
    targetWorld: THREE.Vector3,
    sideSign: -1 | 1,
    blendWeight: number,
    chinPole = false,
  ): void {
    if (blendWeight <= 0.005) {
      if (!this.mixer) {
        const uRest = rig.restPoses.get(arm.upperArm);
        const lRest = rig.restPoses.get(arm.lowerArm);
        if (uRest) arm.upperArm.quaternion.copy(uRest.restQuat);
        if (lRest) arm.lowerArm.quaternion.copy(lRest.restQuat);
      }
      return;
    }

    // Snapshot pre-IK pose (rest pose when no AnimationMixer, or current animation clip pose)
    if (!this.mixer) {
      const uRest = rig.restPoses.get(arm.upperArm);
      const lRest = rig.restPoses.get(arm.lowerArm);
      if (uRest) arm.upperArm.quaternion.copy(uRest.restQuat);
      if (lRest) arm.lowerArm.quaternion.copy(lRest.restQuat);
    }
    this.tmpUpperPre.copy(arm.upperArm.quaternion);
    this.tmpLowerPre.copy(arm.lowerArm.quaternion);

    arm.upperArm.updateWorldMatrix(true, false);
    arm.upperArm.getWorldPosition(this.tmpShoulderW);

    // Clamp target inside actual reachable arm sphere so short-armed chibi GLBs never hyper-extend or tear
    const worldScale = Math.max(0.05, this.root.scale.x * (rig.scene.scale.x || 1));
    const maxArmReach = Math.max(0.12, (arm.upperLen + arm.lowerLen) * worldScale);
    const clampedTarget = targetWorld.clone().sub(this.tmpShoulderW);
    const dist = clampedTarget.length();
    if (dist > maxArmReach * 0.94 && dist > 1e-4) {
      clampedTarget.multiplyScalar((maxArmReach * 0.94) / dist);
    }
    clampedTarget.add(this.tmpShoulderW);

    if (chinPole) {
      // Natural downward-outward elbow pole for chin-resting pondering pose
      this.tmpPoleW.set(
        this.tmpShoulderW.x + sideSign * 0.36,
        this.tmpShoulderW.y - 0.36,
        this.tmpShoulderW.z + 0.18,
      );
    } else {
      // Outward-down-back elbow pole keeps arms bending naturally over the keyboard/mouse
      this.tmpPoleW.set(
        this.tmpShoulderW.x + sideSign * 0.42,
        this.tmpShoulderW.y - 0.18,
        this.tmpShoulderW.z - 0.44,
      );
    }

    this.ikSolver.solve(rig, arm, clampedTarget, this.tmpPoleW, 0.96);

    if (blendWeight < 0.995) {
      this.tmpUpperPost.copy(arm.upperArm.quaternion);
      this.tmpLowerPost.copy(arm.lowerArm.quaternion);
      arm.upperArm.quaternion.copy(this.tmpUpperPre).slerp(this.tmpUpperPost, blendWeight);
      arm.lowerArm.quaternion.copy(this.tmpLowerPre).slerp(this.tmpLowerPost, blendWeight);
      arm.upperArm.updateMatrixWorld(true);
    }
  }

  public update(state: Character3DFrameState): void {
    if (!this.visible || !this.ready || this.disposed) return;

    const dt = Math.min(0.05, Math.max(0.001, state.dt));
    const now = performance.now();
    const invScale = 1 / Math.max(0.2, state.rootScale);

    const breathFreq = state.sleepAmt > 0.35 ? 1.35 : 2.3;
    this.breathPhase = (this.breathPhase + dt * breathFreq) % (Math.PI * 2);
    this.boopBounce = Math.max(0, this.boopBounce - dt * 3.8);

    this.root.position.copy(state.rootPos);
    this.root.rotation.copy(state.rootRot);
    this.root.scale.setScalar(state.rootScale);

    if (this.mixer) {
      this.mixer.update(dt);
    }

    const isMousing =
      (state.leftPawMode === 'mouse' || state.mouseActive) &&
      state.sleepAmt < 0.4 &&
      state.privacyAmt < 0.25 &&
      state.scruffAmt < 0.2 &&
      state.peekAmt < 0.25;

    this.mouseBlend += ((isMousing ? 1 : 0) - this.mouseBlend) * approach(11, dt);
    if (this.mouseBlend < 0.002 && !isMousing) this.mouseBlend = 0;

    const mouseClickWanted = isMousing && (state.mouseLeftDown || state.mouseRightDown);
    this.mousePress += ((mouseClickWanted ? 1 : 0) - this.mousePress) * approach(28, dt);
    if (this.mousePress < 0.002 && !mouseClickWanted) this.mousePress = 0;

    const leftKeyActive =
      !isMousing &&
      (state.leftPawDown || state.leftPawMode === 'key' || now < this.leftKickUntil);
    const rightKeyActive =
      state.rightPawDown || state.rightPawMode === 'key' || now < this.rightKickUntil;

    const rise = Math.min(1, dt * 32);
    const fall = Math.min(1, dt * 14);
    const leftTarget = leftKeyActive ? 1 : 0;
    const rightTarget = rightKeyActive ? 1 : 0;
    this.leftTap += (leftTarget - this.leftTap) * (leftTarget > this.leftTap ? rise : fall);
    this.rightTap += (rightTarget - this.rightTap) * (rightTarget > this.rightTap ? rise : fall);

    // Body shifts gently toward the left-side desk mouse so even short-armed chibi GLBs reach cleanly
    const mb = this.mouseBlend;
    const thinkAllowed =
      state.sleepAmt < 0.3 &&
      state.privacyAmt < 0.2 &&
      state.scruffAmt < 0.15 &&
      state.peekAmt < 0.2;
    const ta = thinkAllowed ? clampNum(state.thinkAmt ?? 0, 0, 1) * (1 - mb) : 0;
    const thinkPhase = state.thinkPhase ?? 0;
    this.thinkAmt = ta;
    const hasHeadBone = Boolean(this.humanoidRig?.bones.head && !this.mixer);
    const holderThinkTilt = hasHeadBone ? 0 : ta;
    const leftArmForReach = this.humanoidRig?.viewerLeftArm ?? null;
    const armReachRatio = leftArmForReach
      ? clampNum((leftArmForReach.upperLen + leftArmForReach.lowerLen) * (this.humanoidRig?.scene.scale.x || 1) / 0.72, 0.45, 1.15)
      : 1;
    const maxMouseShift = clampNum(0.46 - armReachRatio * 0.14, 0.28, 0.44);
    let bodyShiftX = -Math.min(0.32, maxMouseShift) * mb;
    let bodyShiftZ = 0.06 * mb;
    if (isMousing) {
      this.tmpLocal.copy(state.leftPawWorld).sub(state.rootPos).multiplyScalar(invScale);
      bodyShiftX = clampNum((this.tmpLocal.x + 0.42) * 0.42, -maxMouseShift, 0) * mb;
    }

    const breath = Math.sin(this.breathPhase) * 0.018 * (1 + state.sleepAmt * 0.4);
    const sq = clampNum(state.squash * 0.05, -0.05, 0.08);
    const hopY = this.boopBounce * 0.06;

    this.modelHolder.position.set(bodyShiftX, hopY - this.mousePress * 0.018, bodyShiftZ);
    this.modelHolder.scale.set(1 - breath * 0.4 + sq * 0.5, 1 + breath - sq, 1 - breath * 0.4 + sq * 0.5);
    this.modelHolder.rotation.set(
      (this.leftTap + this.rightTap) * 0.04 +
        state.sleepAmt * 0.08 +
        mb * 0.04 +
        this.mousePress * 0.025 -
        0.03 * holderThinkTilt,
      clampNum(state.lookX * 0.18, -0.25, 0.25) -
        mb * 0.13 +
        (-0.06 + Math.sin(thinkPhase * 0.5) * 0.04) * holderThinkTilt,
      (this.rightTap - this.leftTap) * 0.055 +
        mb * 0.07 +
        state.scruffSwing * 0.16 * Math.max(0.25, state.scruffAmt) +
        (0.065 + Math.sin(thinkPhase) * 0.02) * holderThinkTilt,
    );

    // Humanoid head gaze & 2-bone arm IK for real mouse grip + key pressing + thinking chin-lift
    if (this.humanoidRig) {
      if (!this.mixer) {
        const head = this.humanoidRig.bones.head;
        const headRest = head ? this.humanoidRig.restPoses.get(head) : undefined;
        if (head && headRest) {
          this.tmpEuler.set(
            clampNum(-state.lookY * 0.22, -0.32, 0.32) + state.sleepAmt * 0.2 + mb * 0.04 - 0.08 * ta,
            clampNum(state.lookX * 0.34, -0.45, 0.45) +
              mb * 0.08 +
              (-0.10 + Math.sin(thinkPhase * 0.5) * 0.06) * ta,
            (0.11 + Math.sin(thinkPhase) * 0.032) * ta,
          );
          this.tmpQuat.setFromEuler(this.tmpEuler);
          head.quaternion.copy(headRest.restQuat).multiply(this.tmpQuat);
        }
      }

      this.root.updateMatrixWorld(true);

      const leftArm = this.humanoidRig.viewerLeftArm;
      const rightArm = this.humanoidRig.viewerRightArm;

      const wantLeftIk = (isMousing || leftKeyActive) && Boolean(leftArm);
      const wantRightThink = !rightKeyActive && ta > 0.08 && Boolean(rightArm);
      const wantRightIk = (rightKeyActive || wantRightThink) && Boolean(rightArm);
      const targetRightWeight = rightKeyActive ? 1 : wantRightThink ? ta : 0;

      this.leftArmIkWeight += ((wantLeftIk ? 1 : 0) - this.leftArmIkWeight) * approach(wantLeftIk ? 18 : 10, dt);
      this.rightArmIkWeight +=
        (targetRightWeight - this.rightArmIkWeight) * approach(rightKeyActive ? 20 : 10, dt);
      if (this.leftArmIkWeight < 0.004 && !wantLeftIk) this.leftArmIkWeight = 0;
      if (this.rightArmIkWeight < 0.004 && !wantRightIk) this.rightArmIkWeight = 0;

      if (leftArm) {
        if (wantLeftIk) {
          this.tmpTargetW.copy(state.leftPawWorld);
          if (isMousing) {
            this.tmpTargetW.y += 0.02 - this.mousePress * 0.045;
          } else {
            this.tmpTargetW.y += 0.03 - this.leftTap * 0.04;
          }
          if (this.leftArmIkWeight < 0.05) {
            this.leftTargetSmooth.copy(this.tmpTargetW);
          } else {
            this.leftTargetSmooth.lerp(this.tmpTargetW, approach(22, dt));
          }
        }
        this.applyBlendedArmIK(this.humanoidRig, leftArm, this.leftTargetSmooth, -1, this.leftArmIkWeight);
      }

      if (rightArm) {
        if (wantRightIk) {
          if (rightKeyActive) {
            this.tmpTargetW.copy(state.rightPawWorld);
            this.tmpTargetW.y += 0.03 - this.rightTap * 0.04;
          } else if (this.humanoidRig.bones.head) {
            this.humanoidRig.bones.head.getWorldPosition(this.tmpTargetW);
            this.tmpTargetW.x += 0.14 * state.rootScale;
            this.tmpTargetW.y += (-0.11 + Math.sin(thinkPhase * 2.0) * 0.008) * state.rootScale;
            this.tmpTargetW.z += 0.20 * state.rootScale;
          } else {
            this.tmpTargetW.copy(state.rightPawWorld);
          }
          if (this.rightArmIkWeight < 0.05) {
            this.rightTargetSmooth.copy(this.tmpTargetW);
          } else {
            this.rightTargetSmooth.lerp(this.tmpTargetW, approach(rightKeyActive ? 22 : 12, dt));
          }
        }
        this.applyBlendedArmIK(
          this.humanoidRig,
          rightArm,
          this.rightTargetSmooth,
          1,
          this.rightArmIkWeight,
          wantRightThink,
        );
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.visible = false;
    this.ready = false;
    this.root.visible = false;
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.lights.dispose();
    if (this.loadedScene) {
      disposeGlbObject(this.loadedScene);
      this.loadedScene = null;
    }
    this.humanoidRig = null;
    this.root.clear();
  }
}
