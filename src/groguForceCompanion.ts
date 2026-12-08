import * as THREE from 'three';
import type { Character3DFrameState } from './customCharacterTypes';
import type { ProceduralPbrKit } from './pbrMaterialLibrary';

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Floating Hover-Pram Grogu companion for KuroCat Mando.
 * Hovers beside the Mandalorian and channels glowing cyan Force Push VFX
 * onto KuroCat's tail-assist keys (Space, Enter, edge keys, or custom tail keys).
 */
export class GroguForceCompanion {
  /** Mounted inside character `body` so it scales & moves with Mando. */
  public readonly bodyMount = new THREE.Group();
  /** Mounted inside adapter `root` (world-aligned space) for exact Force beam & keycap ripple VFX. */
  public readonly vfxMount = new THREE.Group();

  private readonly pramGroup = new THREE.Group();
  private readonly groguHead = new THREE.Group();
  private readonly leftEar = new THREE.Group();
  private readonly rightEar = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly palmAnchor = new THREE.Object3D();

  private readonly repulsorMat: THREE.MeshBasicMaterial;
  private readonly palmGlow: THREE.Mesh;
  private readonly palmGlowMat: THREE.MeshBasicMaterial;
  private readonly keyRipple: THREE.Mesh;
  private readonly keyRippleMat: THREE.MeshBasicMaterial;
  private readonly keyCore: THREE.Mesh;
  private readonly keyCoreMat: THREE.MeshBasicMaterial;
  private readonly motes: THREE.Mesh[] = [];
  private readonly moteMats: THREE.MeshBasicMaterial[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private readonly homePos = new THREE.Vector3(0.82, 0.60, 0.14);
  private readonly forceTargetWorld = new THREE.Vector3(0.25, 0.22, 0.95);
  private hasForceTarget = false;
  private forceHoldUntil = 0;
  private forcePulseStart = 0;
  private exactKeyUntil = 0;
  private forceAmt = 0;
  private hoverPhase = 0;
  private earPhase = 0;

  private readonly tmpPalmWorld = new THREE.Vector3();
  private readonly tmpTargetRoot = new THREE.Vector3();
  private readonly tmpPalmRoot = new THREE.Vector3();
  private readonly tmpCtrl = new THREE.Vector3();
  private readonly tmpPt = new THREE.Vector3();
  private readonly tmpTargetBody = new THREE.Vector3();
  private readonly tmpPramPos = new THREE.Vector3();

  constructor(pbrKit: ProceduralPbrKit) {
    this.bodyMount.name = 'GroguCompanionMount';
    this.vfxMount.name = 'GroguForceVfxMount';

    this.pramGroup.position.copy(this.homePos);
    this.pramGroup.scale.setScalar(0.86);
    this.bodyMount.add(this.pramGroup);

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.materials.push(m);
      return m;
    };

    // --- 1) Iconic High-Contrast Metallic Hover Pram (clean, noise-free studio reflections!) ---
    const pramShellMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xaab4bf,
        roughness: 0.24,
        metalness: 0.84,
        envMap: pbrKit.envMap,
        envMapIntensity: 1.5,
        side: THREE.DoubleSide,
      }),
    );
    const pramHoodMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9aa5b2,
        roughness: 0.22,
        metalness: 0.86,
        envMap: pbrKit.envMap,
        envMapIntensity: 1.55,
        side: THREE.DoubleSide,
      }),
    );
    const pramRimMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x5c6673,
        roughness: 0.28,
        metalness: 0.86,
        envMap: pbrKit.envMap,
        envMapIntensity: 1.4,
      }),
    );
    const pramInnerMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x353b44,
        roughness: 0.92,
        metalness: 0.02,
      }),
    );

    // Lower egg bowl
    const bowlGeo = trackGeo(new THREE.SphereGeometry(0.23, 24, 16, 0, Math.PI * 2, Math.PI * 0.44, Math.PI * 0.56));
    const bowlMesh = new THREE.Mesh(bowlGeo, pramShellMat);
    bowlMesh.scale.set(1.06, 0.96, 1.08);
    this.pramGroup.add(bowlMesh);

    // Rear curved canopy hood (open in front +Z so Grogu is clearly visible)
    const hoodGeo = trackGeo(
      new THREE.SphereGeometry(0.236, 24, 14, Math.PI * 0.12, Math.PI * 0.76, 0.08, Math.PI * 0.44),
    );
    const hoodMesh = new THREE.Mesh(hoodGeo, pramHoodMat);
    hoodMesh.rotation.y = Math.PI; // wrap around back (-Z)
    hoodMesh.scale.set(1.06, 1.04, 1.08);
    this.pramGroup.add(hoodMesh);

    // Metallic waist rim
    const rimGeo = trackGeo(new THREE.TorusGeometry(0.232, 0.017, 10, 28));
    const rimMesh = new THREE.Mesh(rimGeo, pramRimMat);
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.y = 0.03;
    rimMesh.scale.set(1.05, 1.07, 1);
    this.pramGroup.add(rimMesh);

    // Dark interior cushion
    const cushionGeo = trackGeo(new THREE.SphereGeometry(0.205, 18, 12));
    const cushionMesh = new THREE.Mesh(cushionGeo, pramInnerMat);
    cushionMesh.position.set(0, -0.02, -0.01);
    cushionMesh.scale.set(1.0, 0.46, 1.0);
    this.pramGroup.add(cushionMesh);

    // Soft cyan repulsor anti-grav ring under the pram
    const repulsorGeo = trackGeo(new THREE.RingGeometry(0.06, 0.145, 24));
    this.repulsorMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x62e6ff,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const repulsorMesh = new THREE.Mesh(repulsorGeo, this.repulsorMat);
    repulsorMesh.rotation.x = Math.PI / 2;
    repulsorMesh.position.y = -0.228;
    this.pramGroup.add(repulsorMesh);

    // --- 2) Adorable Q-Style Grogu (smooth matte taupe robe + clean velvety sage skin + obsidian glass eyes) ---
    const robeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xa88f72,
        roughness: 0.92,
        metalness: 0.0,
        envMap: pbrKit.envMap,
        envMapIntensity: 0.16,
      }),
    );
    const collarMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd6c2a5,
        roughness: 0.92,
        metalness: 0.0,
        envMap: pbrKit.envMap,
        envMapIntensity: 0.18,
      }),
    );
    const skinMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x71a66a,
        roughness: 0.72,
        metalness: 0.0,
        envMap: pbrKit.envMap,
        envMapIntensity: 0.24,
      }),
    );
    const noseMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x609259,
        roughness: 0.74,
        metalness: 0.0,
      }),
    );
    const earInnerMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xa8766c,
        roughness: 0.84,
        metalness: 0.0,
        envMap: pbrKit.envMap,
        envMapIntensity: 0.16,
      }),
    );
    const eyeMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x050709,
        roughness: 0.04,
        metalness: 0.15,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMap: pbrKit.envMap,
        envMapIntensity: 1.9,
      }),
    );
    const glintMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));

    // Robe torso
    const robeGeo = trackGeo(new THREE.CylinderGeometry(0.105, 0.145, 0.19, 18));
    const robeMesh = new THREE.Mesh(robeGeo, robeMat);
    robeMesh.position.set(0, 0.04, 0.01);
    this.pramGroup.add(robeMesh);

    // Iconic fluffy oversized robe collar
    const collarGeo = trackGeo(new THREE.TorusGeometry(0.105, 0.036, 12, 22));
    const collarMesh = new THREE.Mesh(collarGeo, collarMat);
    collarMesh.rotation.x = Math.PI / 2;
    collarMesh.position.set(0, 0.125, 0.015);
    collarMesh.scale.set(1.06, 1.02, 0.92);
    this.pramGroup.add(collarMesh);

    // Grogu head group
    this.groguHead.position.set(0, 0.225, 0.025);
    this.pramGroup.add(this.groguHead);

    const headGeo = trackGeo(new THREE.SphereGeometry(1, 22, 16));
    const headMesh = new THREE.Mesh(headGeo, skinMat);
    headMesh.scale.set(0.122, 0.098, 0.112);
    this.groguHead.add(headMesh);

    // Tiny cute nose
    const noseMesh = new THREE.Mesh(headGeo, noseMat);
    noseMesh.position.set(0, -0.018, 0.108);
    noseMesh.scale.set(0.019, 0.013, 0.015);
    this.groguHead.add(noseMesh);

    // Giant glossy black eyes + crisp catchlight glints
    const eyeGeo = trackGeo(new THREE.SphereGeometry(0.032, 16, 12));
    const glintGeo = trackGeo(new THREE.SphereGeometry(0.0105, 10, 8));
    for (const side of [-1, 1] as const) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(side * 0.048, -0.002, 0.092);
      eye.scale.set(1.02, 1.06, 0.85);
      this.groguHead.add(eye);

      const glint = new THREE.Mesh(glintGeo, glintMat);
      glint.position.set(side * 0.048 + 0.01, 0.011, 0.116);
      this.groguHead.add(glint);
    }

    // Iconic HUGE pointy ears (left & right groups so they perk & wiggle)
    const earOuterGeo = trackGeo(new THREE.ConeGeometry(0.046, 0.22, 14));
    const earInnerGeo = trackGeo(new THREE.ConeGeometry(0.027, 0.16, 12));

    this.leftEar.position.set(-0.105, 0.012, -0.005);
    const lOuter = new THREE.Mesh(earOuterGeo, skinMat);
    lOuter.rotation.z = Math.PI / 2;
    lOuter.position.set(-0.095, 0, 0);
    lOuter.scale.set(0.68, 1.0, 0.42);
    this.leftEar.add(lOuter);
    const lInner = new THREE.Mesh(earInnerGeo, earInnerMat);
    lInner.rotation.z = Math.PI / 2;
    lInner.position.set(-0.085, -0.004, 0.014);
    lInner.scale.set(0.55, 1.0, 0.35);
    this.leftEar.add(lInner);
    this.groguHead.add(this.leftEar);

    this.rightEar.position.set(0.105, 0.012, -0.005);
    const rOuter = new THREE.Mesh(earOuterGeo, skinMat);
    rOuter.rotation.z = -Math.PI / 2;
    rOuter.position.set(0.095, 0, 0);
    rOuter.scale.set(0.68, 1.0, 0.42);
    this.rightEar.add(rOuter);
    const rInner = new THREE.Mesh(earInnerGeo, earInnerMat);
    rInner.rotation.z = -Math.PI / 2;
    rInner.position.set(0.085, -0.004, 0.014);
    rInner.scale.set(0.55, 1.0, 0.35);
    this.rightEar.add(rInner);
    this.groguHead.add(this.rightEar);

    // Tiny green Force-channeling arms (cuffed robe sleeve + little green hand)
    const sleeveGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.044, 0.11, 12));
    const handGeo = trackGeo(new THREE.SphereGeometry(0.034, 14, 10));

    // Left arm (inner side toward Mando & keyboard — main Force-reaching hand!)
    this.leftArm.position.set(-0.105, 0.095, 0.06);
    const lSleeve = new THREE.Mesh(sleeveGeo, collarMat);
    lSleeve.rotation.x = Math.PI / 2;
    lSleeve.position.set(0, 0, 0.055);
    this.leftArm.add(lSleeve);
    const lHand = new THREE.Mesh(handGeo, skinMat);
    lHand.position.set(0, 0, 0.125);
    lHand.scale.set(1.05, 0.85, 1.12);
    this.leftArm.add(lHand);
    this.palmAnchor.position.set(0, 0, 0.155);
    this.leftArm.add(this.palmAnchor);
    this.pramGroup.add(this.leftArm);

    // Right arm (supporting / secondary Force hand)
    this.rightArm.position.set(0.105, 0.095, 0.06);
    const rSleeve = new THREE.Mesh(sleeveGeo, collarMat);
    rSleeve.rotation.x = Math.PI / 2;
    rSleeve.position.set(0, 0, 0.055);
    this.rightArm.add(rSleeve);
    const rHand = new THREE.Mesh(handGeo, skinMat);
    rHand.position.set(0, 0, 0.125);
    rHand.scale.set(1.05, 0.85, 1.12);
    this.rightArm.add(rHand);
    this.pramGroup.add(this.rightArm);

    // --- 3) Luminous Cyan-Blue Force Push VFX ---
    const glowOrbGeo = trackGeo(new THREE.SphereGeometry(0.068, 16, 12));
    this.palmGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x72ecff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.palmGlow = new THREE.Mesh(glowOrbGeo, this.palmGlowMat);
    this.palmGlow.visible = false;
    this.vfxMount.add(this.palmGlow);

    const rippleGeo = trackGeo(new THREE.RingGeometry(0.08, 0.14, 28));
    this.keyRippleMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x6ce8ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.keyRipple = new THREE.Mesh(rippleGeo, this.keyRippleMat);
    this.keyRipple.rotation.x = -Math.PI / 2;
    this.keyRipple.visible = false;
    this.vfxMount.add(this.keyRipple);

    const coreGeo = trackGeo(new THREE.CircleGeometry(0.10, 24));
    this.keyCoreMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xb8f6ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.keyCore = new THREE.Mesh(coreGeo, this.keyCoreMat);
    this.keyCore.rotation.x = -Math.PI / 2;
    this.keyCore.visible = false;
    this.vfxMount.add(this.keyCore);

    const moteGeo = trackGeo(new THREE.SphereGeometry(0.028, 10, 8));
    for (let i = 0; i < 5; i++) {
      const mMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0x7ef0ff : 0xd0fbff,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const mote = new THREE.Mesh(moteGeo, mMat);
      mote.visible = false;
      this.motes.push(mote);
      this.moteMats.push(mMat);
      this.vfxMount.add(mote);
    }
  }

  public onForceKey(worldTarget: THREE.Vector3): void {
    const now = performance.now();
    this.forceTargetWorld.copy(worldTarget);
    this.hasForceTarget = true;
    this.forcePulseStart = now;
    this.forceHoldUntil = now + 290;
    // Preserve exact real keycap coordinate (e.g. Spacebar on viewer-facing bottom row)
    // instead of letting catEngine3d's top-2-row clamped tailTargetWorld overwrite it!
    this.exactKeyUntil = now + 750;
  }

  public isAnimating(): boolean {
    return this.forceAmt > 0.03;
  }

  public update(state: Character3DFrameState, dt: number, rootObj: THREE.Object3D, bodyObj: THREE.Object3D): void {
    const now = performance.now();
    const sleepMul = state.sleepAmt > 0.35 ? 0.55 : 1;
    this.hoverPhase = (this.hoverPhase + dt * 2.4 * sleepMul) % (Math.PI * 2);
    this.earPhase = (this.earPhase + dt * 1.9 * sleepMul) % (Math.PI * 2);

    // Hide gracefully during edge-peek so screen edge silhouette stays tidy
    const peekHide = state.peekAmt > 0.35;
    this.bodyMount.visible = !peekHide;
    if (peekHide) {
      this.hideVfx();
      return;
    }

    if (state.tailActive || state.tailReach > 0.12) {
      if (now >= this.exactKeyUntil && state.tailTargetWorld.lengthSq() > 0.001) {
        this.forceTargetWorld.copy(state.tailTargetWorld);
        this.hasForceTarget = true;
      }
      if (state.tailActive) {
        this.forceHoldUntil = Math.max(this.forceHoldUntil, now + 180);
      }
    }

    const forceWanted =
      this.hasForceTarget && (state.tailActive || state.tailReach > 0.12 || now < this.forceHoldUntil) ? 1 : 0;
    const rate = forceWanted > this.forceAmt ? 24 : 9;
    this.forceAmt += (forceWanted - this.forceAmt) * (1 - Math.exp(-rate * dt));

    const f = this.forceAmt;

    // Gentle hover bob + subtle forward lean & turn toward key when channeling the Force
    const hoverBob = Math.sin(this.hoverPhase) * 0.036;
    const hoverSway = Math.cos(this.hoverPhase * 0.5) * 0.018;
    const privacyDuck = state.privacyAmt * 0.07;

    this.pramGroup.position.set(
      this.homePos.x + hoverSway - f * 0.09,
      this.homePos.y + hoverBob - privacyDuck + f * 0.03,
      this.homePos.z + f * 0.16,
    );

    // Aim angle from Grogu toward target key in body-local space
    let forceYaw = -0.35;
    let forcePitch = 0.28;
    if (this.hasForceTarget) {
      this.tmpTargetBody.copy(this.forceTargetWorld);
      bodyObj.worldToLocal(this.tmpTargetBody);
      this.tmpPramPos.copy(this.pramGroup.position);
      const dx = this.tmpTargetBody.x - this.tmpPramPos.x;
      const dy = this.tmpTargetBody.y - (this.tmpPramPos.y + 0.16);
      const dz = Math.max(0.2, this.tmpTargetBody.z - this.tmpPramPos.z);
      forceYaw = clampNum(Math.atan2(dx, dz), -0.95, 0.35);
      forcePitch = clampNum(-Math.atan2(dy, Math.hypot(dx, dz)), -0.35, 0.62);
    }

    this.pramGroup.rotation.set(
      f * 0.12 + Math.sin(this.hoverPhase) * 0.03,
      forceYaw * f * 0.55 - 0.12 * (1 - f),
      Math.cos(this.hoverPhase * 0.7) * 0.045,
      'YXZ',
    );

    // Repulsor ring brightens subtly while using the Force
    this.repulsorMat.opacity = 0.42 + Math.sin(this.hoverPhase * 2) * 0.08 + f * 0.32;

    // Grogu's head tracks mouse cursor when idle, locks sharply onto the keycap when channeling the Force!
    const idleHeadYaw = clampNum(state.lookX * 0.45 - 0.1, -0.55, 0.45);
    const idleHeadPitch = clampNum(-state.lookY * 0.42, -0.42, 0.38) + state.sleepAmt * 0.22;
    this.groguHead.rotation.set(
      idleHeadPitch * (1 - f) + forcePitch * f * 0.72,
      idleHeadYaw * (1 - f) + forceYaw * f * 0.55,
      Math.sin(this.earPhase * 0.5) * 0.05 * (1 - f),
      'YXZ',
    );
    this.groguHead.position.y = 0.225 - privacyDuck * 0.45;

    // Big pointy ears: cute gentle wiggle at idle, perk UP & alert when using the Force!
    const earWiggle = Math.sin(this.earPhase * 1.4) * 0.05;
    const earPerk = f * 0.22 - state.sleepAmt * 0.22;
    this.leftEar.rotation.set(0, -0.1 + f * 0.15, -0.12 - earPerk + earWiggle);
    this.rightEar.rotation.set(0, 0.1 - f * 0.15, 0.12 + earPerk - earWiggle);

    // Grogu's tiny green arms: resting on pram rim at idle -> reaching straight out toward keycap when using the Force!
    const armShake = f > 0.1 ? Math.sin(now * 0.032) * 0.035 * f : 0;
    this.leftArm.rotation.set(
      0.32 * (1 - f) + (forcePitch * 0.75 - 0.12) * f + armShake,
      0.16 * (1 - f) + forceYaw * 0.55 * f,
      0,
      'YXZ',
    );
    this.leftArm.position.set(-0.105, 0.095 + f * 0.035, 0.06 + f * 0.075);

    this.rightArm.rotation.set(
      0.34 * (1 - f) + (forcePitch * 0.55 - 0.06) * f - armShake,
      -0.16 * (1 - f) + forceYaw * 0.38 * f,
      0,
      'YXZ',
    );
    this.rightArm.position.set(0.105, 0.095 + f * 0.025, 0.06 + f * 0.055);

    // --- 4) Force Energy VFX (palm halo -> curved Force motes -> keycap Force Push ripple) ---
    if (f < 0.04 || !this.hasForceTarget) {
      this.hideVfx();
      return;
    }

    this.pramGroup.updateMatrixWorld(true);
    this.palmAnchor.getWorldPosition(this.tmpPalmWorld);

    this.tmpPalmRoot.copy(this.tmpPalmWorld);
    rootObj.worldToLocal(this.tmpPalmRoot);

    this.tmpTargetRoot.copy(this.forceTargetWorld);
    this.tmpTargetRoot.y += 0.025;
    rootObj.worldToLocal(this.tmpTargetRoot);

    const pulseAge = clampNum((now - this.forcePulseStart) / 340, 0, 1);

    // Palm glow right around Grogu's outstretched green hand
    this.palmGlow.visible = true;
    this.palmGlow.position.copy(this.tmpPalmRoot);
    this.palmGlow.scale.setScalar(0.65 + f * 0.65 + Math.sin(now * 0.025) * 0.12);
    this.palmGlowMat.opacity = clampNum(f * 0.72, 0, 0.85);

    // Keycap Force Push expanding ripple ring + core glow
    this.keyRipple.visible = true;
    this.keyRipple.position.copy(this.tmpTargetRoot);
    const rippleScale = 0.65 + pulseAge * 1.45;
    this.keyRipple.scale.setScalar(rippleScale);
    this.keyRippleMat.opacity = clampNum(f * (1 - pulseAge * 0.55) * 0.85, 0, 0.9);

    this.keyCore.visible = true;
    this.keyCore.position.copy(this.tmpTargetRoot);
    this.keyCore.position.y += 0.005;
    this.keyCore.scale.setScalar(0.6 + f * 0.55);
    this.keyCoreMat.opacity = clampNum(f * 0.45, 0, 0.55);

    // 5 luminous Force motes arcing from Grogu's outstretched palm to the exact keycap
    this.tmpCtrl
      .addVectors(this.tmpPalmRoot, this.tmpTargetRoot)
      .multiplyScalar(0.5);
    this.tmpCtrl.y += 0.24;

    const flowPhase = (now * 0.0036) % 1;
    for (let i = 0; i < this.motes.length; i++) {
      const u = (flowPhase + i / this.motes.length) % 1;
      const inv = 1 - u;
      this.tmpPt.set(
        inv * inv * this.tmpPalmRoot.x + 2 * inv * u * this.tmpCtrl.x + u * u * this.tmpTargetRoot.x,
        inv * inv * this.tmpPalmRoot.y + 2 * inv * u * this.tmpCtrl.y + u * u * this.tmpTargetRoot.y,
        inv * inv * this.tmpPalmRoot.z + 2 * inv * u * this.tmpCtrl.z + u * u * this.tmpTargetRoot.z,
      );
      const mote = this.motes[i];
      mote.visible = true;
      mote.position.copy(this.tmpPt);
      const edgeFade = Math.sin(u * Math.PI);
      mote.scale.setScalar(0.55 + edgeFade * 0.85);
      this.moteMats[i].opacity = clampNum(f * edgeFade * 0.92, 0, 0.95);
    }
  }

  private hideVfx(): void {
    this.palmGlow.visible = false;
    this.keyRipple.visible = false;
    this.keyCore.visible = false;
    for (const m of this.motes) m.visible = false;
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.bodyMount.clear();
    this.vfxMount.clear();
  }
}
