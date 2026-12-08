import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Character3DAdapter, Character3DFrameState } from './customCharacterTypes';
import { GroguForceCompanion } from './groguForceCompanion';
import { createProceduralPbrKit, type ProceduralPbrKit } from './pbrMaterialLibrary';
import {
  createScopedAnimeLights,
  disposeGlbObject,
  loadGlbModel,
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

const MOUNT_PIVOTS: Record<ProceduralMount, [number, number, number]> = {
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

function parseHexColor(hex: string | undefined, fallback: number): THREE.Color {
  try {
    return new THREE.Color(hex || fallback);
  } catch {
    return new THREE.Color(fallback);
  }
}

/**
 * Desktop Three.js adapter for Skin Plaza `kind: "procedural_3d"` characters.
 * Uses the exact unit-primitive geometry & mount hierarchy from Skin Plaza so models
 * match preview proportions 1:1 while interacting with KuroCat's real 3D mechanical keyboard.
 */
export class PlazaProcedural3DAdapter implements Character3DAdapter {
  public readonly id: string;
  public readonly root = new THREE.Group();

  private readonly lightsGroup = new THREE.Group();
  private readonly studioLights: THREE.Light[] = [];
  private readonly charGroup = new THREE.Group();
  private readonly mounts: Record<ProceduralMount, THREE.Group>;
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

  // Desktop proportion alignment & exact 3D hand-to-key targeting
  private readonly desktopScale: number;
  private readonly deskOffsetZ = 0.22;
  private readonly leftRestOffset = new THREE.Vector3(0.08, -0.38, 0.68);
  private readonly rightRestOffset = new THREE.Vector3(-0.08, -0.38, 0.68);
  private readonly leftRestDir = new THREE.Vector3();
  private readonly rightRestDir = new THREE.Vector3();
  private readonly leftRestLen: number;
  private readonly rightRestLen: number;
  private readonly leftTargetLocal = new THREE.Vector3();
  private readonly rightTargetLocal = new THREE.Vector3();
  private readonly leftKeyWorld = new THREE.Vector3();
  private readonly rightKeyWorld = new THREE.Vector3();
  private hasLeftKeyWorld = false;
  private hasRightKeyWorld = false;
  private armTargetsInitialized = false;
  private bodySlideX = 0;
  private bodyLeanPitch = 0.03;
  private bodyYaw = 0;
  private readonly tmpWorld = new THREE.Vector3();
  private readonly tmpDesired = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpPivot = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly pbrKit: ProceduralPbrKit;
  private readonly grogu: GroguForceCompanion | null = null;

  constructor(id: string, spec: Procedural3DSpec) {
    this.id = id;
    this.root.name = `PlazaProcedural3D_${id}`;
    this.root.visible = false;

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

    const mounts = {} as Record<ProceduralMount, THREE.Group>;
    (['body', 'head', 'leftArm', 'rightArm', 'tail', 'prop'] as ProceduralMount[]).forEach((m) => {
      const g = new THREE.Group();
      g.name = `mount_${m}`;
      const [px, py, pz] = MOUNT_PIVOTS[m];
      g.position.set(px, py, pz);
      mounts[m] = g;
      if (m === 'body' || m === 'prop') {
        this.charGroup.add(g);
      } else {
        mounts.body.add(g);
      }
    });
    this.mounts = mounts;

    const geoCache = new Map<ProceduralShape, THREE.BufferGeometry>();
    let maxHeadBodyY = 1.65;
    let bestLeftZ = -Infinity;
    let bestRightZ = -Infinity;

    for (const prim of (spec.primitives || []).slice(0, 128)) {
      const mountKey: ProceduralMount =
        prim.mount && mounts[prim.mount] ? prim.mount : 'body';
      const pivot = MOUNT_PIVOTS[mountKey];
      let geo = geoCache.get(prim.shape);
      if (!geo) {
        geo = createPrimitiveGeometry(prim.shape);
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
      const pos = prim.pos || [0, 0, 0];
      const px = Number(pos[0]) || 0;
      const py = Number(pos[1]) || 0;
      const pz = Number(pos[2]) || 0;
      mesh.position.set(px - pivot[0], py - pivot[1], pz - pivot[2]);
      if (prim.rot) {
        mesh.rotation.set(
          Number(prim.rot[0]) || 0,
          Number(prim.rot[1]) || 0,
          Number(prim.rot[2]) || 0,
        );
      }
      const sc = prim.scale || [0.3, 0.3, 0.3];
      const sx = Math.max(0.01, Math.min(4, Number(sc[0]) || 0.3));
      const sy = Math.max(0.01, Math.min(4, Number(sc[1]) || 0.3));
      const sz = Math.max(0.01, Math.min(4, Number(sc[2]) || 0.3));
      mesh.scale.set(sx, sy, sz);
      mounts[mountKey].add(mesh);

      const halfY = prim.shape === 'sphere' || prim.shape === 'ellipsoid' ? sy : sy * 0.5;
      if (mountKey === 'head' || mountKey === 'body') {
        maxHeadBodyY = Math.max(maxHeadBodyY, py + halfY);
      }
      if (mountKey === 'leftArm' && pz > bestLeftZ) {
        bestLeftZ = pz;
        this.leftRestOffset.set(px - pivot[0], py - pivot[1], pz - pivot[2]);
      }
      if (mountKey === 'rightArm' && pz > bestRightZ) {
        bestRightZ = pz;
        this.rightRestOffset.set(px - pivot[0], py - pivot[1], pz - pivot[2]);
      }
    }

    // Match original KuroCat's bold seated silhouette presence (~2.14 local inside rootScale 0.90 -> ~1.93 world)
    this.desktopScale = clampNum(2.14 / Math.max(1.2, maxHeadBodyY), 1.15, 1.32);
    this.leftRestLen = Math.max(0.25, this.leftRestOffset.length());
    this.rightRestLen = Math.max(0.25, this.rightRestOffset.length());
    this.leftRestDir.copy(this.leftRestOffset).divideScalar(this.leftRestLen);
    this.rightRestDir.copy(this.rightRestOffset).divideScalar(this.rightRestLen);

    // Attach floating Hover-Pram Grogu Force companion for Mandalorian characters
    if (id.toLowerCase().includes('mando')) {
      this.grogu = new GroguForceCompanion(this.pbrKit);
      mounts.body.add(this.grogu.bodyMount);
      this.root.add(this.grogu.vfxMount);
    }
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

    const rise = Math.min(1, dt * 34);
    const fall = Math.min(1, dt * 14);
    this.leftTap += (leftTarget - this.leftTap) * (leftTarget > this.leftTap ? rise : fall);
    this.rightTap += (rightTarget - this.rightTap) * (rightTarget > this.rightTap ? rise : fall);

    const breath = Math.sin(this.breathPhase) * 0.024 * (1 + state.sleepAmt * 0.4);
    const sq = clampNum(state.squash * 0.06, -0.06, 0.09);
    const scruffStretch = state.scruffAmt * 0.06;
    const hopY =
      this.boopBounce * 0.06 +
      (state.petEnergy > 0.1 ? Math.abs(Math.sin(this.breathPhase * 2.2)) * 0.03 * state.petEnergy : 0);

    const activeTyping = leftTarget > 0.1 || rightTarget > 0.1 ? 1 : 0;
    const isMousing = state.leftPawMode === 'mouse';
    const targetSlideX = isMousing
      ? clampNum((state.leftPawWorld.x + 0.72) * 0.65, -0.52, -0.26)
      : 0;
    this.bodySlideX += (targetSlideX - this.bodySlideX) * Math.min(1, dt * 11);
    const targetLeanPitch = isMousing ? 0.11 : activeTyping ? 0.09 : 0.03;
    this.bodyLeanPitch += (targetLeanPitch - this.bodyLeanPitch) * Math.min(1, dt * 11);
    const targetBodyYaw = (isMousing ? -0.14 : 0) + (this.leftTap - this.rightTap) * 0.04;
    this.bodyYaw += (targetBodyYaw - this.bodyYaw) * Math.min(1, dt * 12);
    this.charGroup.position.set(this.bodySlideX, hopY, this.deskOffsetZ);
    const ds = this.desktopScale;
    this.charGroup.scale.set(
      ds * (1 - breath * 0.5 + sq * 0.6 - scruffStretch * 0.45),
      ds * (1 + breath - sq + scruffStretch),
      ds * (1 - breath * 0.5 + sq * 0.6 - scruffStretch * 0.45),
    );
    this.charGroup.rotation.set(
      this.bodyLeanPitch,
      this.bodyYaw,
      (this.rightTap - this.leftTap) * 0.035 + state.scruffSwing * 0.18 * Math.max(0.25, state.scruffAmt),
    );

    // Head tracks cursor in full 2D (pitch + yaw + subtle roll) using YXZ neck order
    // Helmeted/procedural characters have no moving pupils, so give vertical pitch clear amplitude
    const head = this.mounts.head;
    head.position.set(
      MOUNT_PIVOTS.head[0],
      MOUNT_PIVOTS.head[1] + breath * 0.5 - state.sleepAmt * 0.04,
      MOUNT_PIVOTS.head[2],
    );
    const headPitch =
      clampNum(-state.lookY * 0.56, -0.58, 0.46) +
      state.sleepAmt * 0.26 +
      (this.leftTap + this.rightTap) * 0.045;
    const headYaw = clampNum(state.lookX * 0.58, -0.62, 0.62);
    const headRoll =
      clampNum(state.lookX * 0.11, -0.14, 0.14) +
      Math.sin(this.breathPhase * 0.5) * 0.035 +
      (this.rightTap - this.leftTap) * 0.05;
    head.rotation.set(headPitch, headYaw, headRoll, 'YXZ');

    // Update body world matrix once so we can convert real keycap/mouse world targets accurately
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
      smoothedLocal: THREE.Vector3,
    ) => {
      const pivotArr = MOUNT_PIVOTS[mountKey];
      this.tmpPivot.set(pivotArr[0], pivotArr[1], pivotArr[2]);
      const trackingDesk =
        pawMode === 'key' ||
        pawMode === 'mouse' ||
        pawMode === 'gamepad' ||
        pawMode === 'privacy' ||
        pawDown ||
        kickActive;

      if (trackingDesk) {
        if ((pawMode === 'key' || (kickActive && pawMode === 'rest')) && hasKeyWorld) {
          // Use the exact keycap world target directly (bypassing catEngine3d's +0.22 cat-pounce arc
          // and +0.14 high hover) so Mando's gloved palm taps right onto the keycap surface!
          this.tmpWorld.copy(keyWorld);
          const pressingKey = pawDown || kickActive;
          this.tmpWorld.y += pressingKey ? 0.048 : 0.095;
        } else {
          this.tmpWorld.copy(pawWorld);
          if (pawMode === 'mouse') {
            // Keep gloved palm skimming cleanly on the trackpad / mouse surface (zero floating air gap)
            this.tmpWorld.y += pawDown ? 0.004 : 0.018;
          } else if (pawMode === 'key') {
            this.tmpWorld.y += pawDown ? 0.035 : -0.025;
          }
        }
        this.tmpDesired.copy(this.tmpWorld);
        this.mounts.body.worldToLocal(this.tmpDesired);
      } else {
        // Ready-to-type hover poised naturally just above the keyboard home row
        const idleBob = Math.sin(this.breathPhase + (mountKey === 'leftArm' ? 0 : 0.7)) * 0.016;
        this.tmpDesired.set(
          pivotArr[0] + restOffset.x,
          pivotArr[1] + restOffset.y - 0.08 + idleBob,
          pivotArr[2] + restOffset.z + 0.04,
        );
      }

      if (!this.armTargetsInitialized) {
        smoothedLocal.copy(this.tmpDesired);
      } else {
        const fastStrike = trackingDesk && (pawDown || kickActive);
        const blend = Math.min(1, dt * (fastStrike ? 48 : trackingDesk ? 28 : 12));
        smoothedLocal.lerp(this.tmpDesired, blend);
      }

      this.tmpVec.subVectors(smoothedLocal, this.tmpPivot);
      const dist = this.tmpVec.length();
      const armGroup = this.mounts[mountKey];
      if (dist < 0.05) {
        armGroup.position.copy(this.tmpPivot);
        armGroup.quaternion.identity();
        armGroup.scale.setScalar(1);
        return;
      }

      this.tmpDir.copy(this.tmpVec).divideScalar(dist);
      this.tmpQuat.setFromUnitVectors(restDir, this.tmpDir);

      // Keep shoulders firmly attached to torso while giving full reach down to keys & trackpad corners
      const armScale = clampNum(dist / restLen, 0.92, 1.22);
      const shoulderShift = clampNum(dist - armScale * restLen, -0.02, 0.09);

      armGroup.position.copy(this.tmpPivot).addScaledVector(this.tmpDir, shoulderShift);
      armGroup.quaternion.copy(this.tmpQuat);
      armGroup.scale.setScalar(armScale);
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
      this.leftTargetLocal,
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
      this.rightTargetLocal,
    );
    this.armTargetsInitialized = true;

    // Tail wag
    const tail = this.mounts.tail;
    const tailAmp = 0.22 + state.happyAmt * 0.22 + (state.tailActive ? 0.25 : 0);
    tail.rotation.set(0, Math.sin(this.tailPhase) * tailAmp, 0);

    // Prop gentle hover
    this.mounts.prop.position.set(
      MOUNT_PIVOTS.prop[0],
      MOUNT_PIVOTS.prop[1] + Math.sin(this.breathPhase) * 0.018,
      MOUNT_PIVOTS.prop[2],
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
 * wires MeshoptDecoder + scoped anime lighting + humanoid/animation playback.
 */
export class PlazaGlb3DAdapter implements Character3DAdapter {
  public readonly id: string;
  public readonly root = new THREE.Group();

  private readonly lights: ScopedAnimeLights;
  private readonly modelHolder = new THREE.Group();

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

  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpQuat = new THREE.Quaternion();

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
    return Boolean(this.mixer) || this.leftTap > 0.03 || this.rightTap > 0.03 || this.boopBounce > 0.03;
  }

  public onKeyDown(_worldTarget: THREE.Vector3, side: -1 | 1): void {
    const now = performance.now();
    if (side < 0) this.leftKickUntil = now + 135;
    else this.rightKickUntil = now + 135;
  }

  public onTapZone(_zone: 'nose' | 'chin' | 'tail' | 'head' | 'body'): void {
    this.boopBounce = 1;
  }

  public update(state: Character3DFrameState): void {
    if (!this.visible || !this.ready || this.disposed) return;

    const dt = Math.min(0.05, Math.max(0.001, state.dt));
    const now = performance.now();

    const breathFreq = state.sleepAmt > 0.35 ? 1.35 : 2.3;
    this.breathPhase = (this.breathPhase + dt * breathFreq) % (Math.PI * 2);
    this.boopBounce = Math.max(0, this.boopBounce - dt * 3.8);

    this.root.position.copy(state.rootPos);
    this.root.rotation.copy(state.rootRot);
    this.root.scale.setScalar(state.rootScale);

    if (this.mixer) {
      this.mixer.update(dt);
    }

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

    const rise = Math.min(1, dt * 32);
    const fall = Math.min(1, dt * 14);
    this.leftTap += (leftTarget - this.leftTap) * (leftTarget > this.leftTap ? rise : fall);
    this.rightTap += (rightTarget - this.rightTap) * (rightTarget > this.rightTap ? rise : fall);

    const breath = Math.sin(this.breathPhase) * 0.018 * (1 + state.sleepAmt * 0.4);
    const sq = clampNum(state.squash * 0.05, -0.05, 0.08);
    const hopY = this.boopBounce * 0.06;

    this.modelHolder.position.set(0, hopY, 0);
    this.modelHolder.scale.set(1 - breath * 0.4 + sq * 0.5, 1 + breath - sq, 1 - breath * 0.4 + sq * 0.5);
    this.modelHolder.rotation.set(
      (this.leftTap + this.rightTap) * 0.04 + state.sleepAmt * 0.08,
      clampNum(state.lookX * 0.18, -0.25, 0.25),
      (this.rightTap - this.leftTap) * 0.055 + state.scruffSwing * 0.16 * Math.max(0.25, state.scruffAmt),
    );

    // Subtle additive head bone gaze when humanoid skeleton exists and no clip overrides it
    if (this.humanoidRig && !this.mixer) {
      const head = this.humanoidRig.bones.head;
      const headRest = head ? this.humanoidRig.restPoses.get(head) : undefined;
      if (head && headRest) {
        this.tmpEuler.set(
          clampNum(-state.lookY * 0.22, -0.32, 0.32) + state.sleepAmt * 0.2,
          clampNum(state.lookX * 0.34, -0.45, 0.45),
          0,
        );
        this.tmpQuat.setFromEuler(this.tmpEuler);
        head.quaternion.copy(headRest.restQuat).multiply(this.tmpQuat);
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
