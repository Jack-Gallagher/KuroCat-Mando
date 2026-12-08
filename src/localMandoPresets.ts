import { cloneWardrobeData, type PlazaAdoptPackage, type WardrobeState } from './wardrobeTypes';

const LOCAL_MANDO_SEEDED_KEY = 'kurocat_local_mando_seeded_v5';

/**
 * Local offline preset for Jack's custom Mandalorian (`procedural_3d`) character.
 * Kept in its own isolated file so future `git merge upstream/main` stays conflict-free.
 */
export const LOCAL_MANDO_PRESET: PlazaAdoptPackage = {
  schemaVersion: 1,
  kind: 'kurocat_skin_package',
  characterKind: 'procedural_3d',
  shortCode: 'KC3D-MANDO',
  id: 'mandalorian-mando-3d',
  title: '曼达洛人',
  author: 'jack',
  description:
    '曼达洛人经典形象：银灰贝斯卡钢 T 字面罩头盔、侧边测距仪、胸甲与铁心徽记、棕色斜挎弹药带、Z-6 喷气背包与披风，双手前伸自然敲键盘。',
  dimensions: ['3d'],
  preferredMode: '3d',
  skin: {
    id: 'mandalorian-mando-3d',
    name: '曼达洛人',
    furColor: '#bcc6d0',
    furSecondaryColor: '#4b3a30',
    pattern: 'solid',
    eyeColorTop: '#111419',
    eyeColorBottom: '#2b323c',
    accentColor: '#d0ac60',
    accentSideColor: '#9a4a30',
    spots: [],
  },
  accessories: {
    headTop: null,
    face: null,
    neck: null,
    headset: false,
  },
  procedural3d: {
    showKuroKeyboard: true,
    accentColor: '#d0ac60',
    primitives: [
      { mount: 'head', shape: 'ellipsoid', pos: [0.0, 1.32, 0.0], scale: [0.39, 0.34, 0.4], color: '#C2CCD6', roughness: 0.22 },
      { mount: 'head', shape: 'cylinder', pos: [0.0, 1.15, 0.0], scale: [0.76, 0.3, 0.78], color: '#B4BEC9', roughness: 0.24 },
      { mount: 'head', shape: 'roundedBox', pos: [0.0, 1.61, -0.02], scale: [0.08, 0.11, 0.6], color: '#D6DFE8', roughness: 0.19 },
      { mount: 'head', shape: 'roundedBox', pos: [0.0, 1.35, 0.27], scale: [0.68, 0.07, 0.28], color: '#D0D9E3', roughness: 0.2 },
      { mount: 'head', shape: 'roundedBox', pos: [0.0, 1.27, 0.33], scale: [0.62, 0.105, 0.17], color: '#0B0E13', roughness: 0.1 },
      { mount: 'head', shape: 'roundedBox', pos: [0.0, 1.12, 0.35], scale: [0.12, 0.27, 0.14], color: '#0B0E13', roughness: 0.1 },
      { mount: 'head', shape: 'roundedBox', pos: [-0.21, 1.11, 0.3], scale: [0.24, 0.23, 0.16], rot: [0.0, 0.32, 0.0], color: '#B8C3CD', roughness: 0.22 },
      { mount: 'head', shape: 'roundedBox', pos: [0.21, 1.11, 0.3], scale: [0.24, 0.23, 0.16], rot: [0.0, -0.32, 0.0], color: '#B8C3CD', roughness: 0.22 },
      { mount: 'head', shape: 'roundedBox', pos: [-0.39, 1.23, 0.0], scale: [0.1, 0.25, 0.2], color: '#788492', roughness: 0.28 },
      { mount: 'head', shape: 'roundedBox', pos: [0.39, 1.23, 0.0], scale: [0.1, 0.25, 0.2], color: '#788492', roughness: 0.28 },
      { mount: 'head', shape: 'cylinder', pos: [0.43, 1.48, 0.02], scale: [0.026, 0.34, 0.026], color: '#94A0AC', roughness: 0.22 },
      { mount: 'head', shape: 'roundedBox', pos: [0.43, 1.66, 0.07], scale: [0.065, 0.07, 0.14], color: '#343B44', roughness: 0.28 },
      { mount: 'head', shape: 'cylinder', pos: [0.0, 0.98, 0.0], scale: [0.44, 0.12, 0.44], color: '#382B24', roughness: 0.76 },
      { mount: 'body', shape: 'roundedBox', pos: [0.0, 0.59, -0.02], scale: [0.78, 0.62, 0.5], color: '#4B3A30', roughness: 0.78 },
      { mount: 'body', shape: 'roundedBox', pos: [0.0, 0.73, 0.23], scale: [0.66, 0.23, 0.08], color: '#C2CCD6', roughness: 0.22 },
      { mount: 'body', shape: 'roundedBox', pos: [0.0, 0.73, 0.27], scale: [0.095, 0.11, 0.05], rot: [0.0, 0.0, 0.785], color: '#DCE5EE', roughness: 0.18 },
      { mount: 'body', shape: 'roundedBox', pos: [0.0, 0.53, 0.23], scale: [0.58, 0.13, 0.07], color: '#B4BEC9', roughness: 0.24 },
      { mount: 'body', shape: 'box', pos: [0.0, 0.64, 0.26], scale: [0.09, 0.62, 0.04], rot: [0.0, 0.0, -0.62], color: '#694128', roughness: 0.72 },
      { mount: 'body', shape: 'cylinder', pos: [-0.08, 0.76, 0.285], scale: [0.032, 0.08, 0.032], rot: [0.0, 0.0, 0.95], color: '#D4B062', roughness: 0.24 },
      { mount: 'body', shape: 'cylinder', pos: [0.08, 0.55, 0.285], scale: [0.032, 0.08, 0.032], rot: [0.0, 0.0, 0.95], color: '#D4B062', roughness: 0.24 },
      { mount: 'body', shape: 'roundedBox', pos: [0.0, 0.36, 0.0], scale: [0.82, 0.13, 0.56], color: '#6B4329', roughness: 0.72 },
      { mount: 'body', shape: 'roundedBox', pos: [0.0, 0.36, 0.28], scale: [0.17, 0.11, 0.06], color: '#C8D2DC', roughness: 0.22 },
      { mount: 'body', shape: 'roundedBox', pos: [0.0, 0.89, -0.06], scale: [0.84, 0.12, 0.56], color: '#3A332E', roughness: 0.9 },
      { mount: 'body', shape: 'roundedBox', pos: [-0.21, 0.19, 0.04], scale: [0.27, 0.22, 0.32], color: '#43342B', roughness: 0.78 },
      { mount: 'body', shape: 'roundedBox', pos: [-0.21, 0.07, 0.1], scale: [0.28, 0.14, 0.38], color: '#382920', roughness: 0.74 },
      { mount: 'body', shape: 'roundedBox', pos: [-0.21, 0.17, 0.21], scale: [0.19, 0.14, 0.07], color: '#BAC4CE', roughness: 0.24 },
      { mount: 'body', shape: 'roundedBox', pos: [0.21, 0.19, 0.04], scale: [0.27, 0.22, 0.32], color: '#43342B', roughness: 0.78 },
      { mount: 'body', shape: 'roundedBox', pos: [0.21, 0.07, 0.1], scale: [0.28, 0.14, 0.38], color: '#382920', roughness: 0.74 },
      { mount: 'body', shape: 'roundedBox', pos: [0.21, 0.17, 0.21], scale: [0.19, 0.14, 0.07], color: '#8C4A32', roughness: 0.38 },
      { mount: 'body', shape: 'roundedBox', pos: [0.0, 0.65, -0.37], scale: [0.48, 0.4, 0.2], color: '#B8C2CC', roughness: 0.24 },
      { mount: 'body', shape: 'cylinder', pos: [-0.19, 0.67, -0.4], scale: [0.15, 0.44, 0.15], color: '#9EA9B4', roughness: 0.26 },
      { mount: 'body', shape: 'cylinder', pos: [0.19, 0.67, -0.4], scale: [0.15, 0.44, 0.15], color: '#9EA9B4', roughness: 0.26 },
      { mount: 'body', shape: 'cone', pos: [0.0, 0.96, -0.38], scale: [0.12, 0.22, 0.12], color: '#828D99', roughness: 0.26 },
      { mount: 'body', shape: 'cone', pos: [-0.19, 0.42, -0.4], scale: [0.11, 0.1, 0.11], color: '#424A54', roughness: 0.36 },
      { mount: 'body', shape: 'cone', pos: [0.19, 0.42, -0.4], scale: [0.11, 0.1, 0.11], color: '#424A54', roughness: 0.36 },
      { mount: 'leftArm', shape: 'ellipsoid', pos: [-0.45, 0.74, 0.1], scale: [0.15, 0.135, 0.165], color: '#C8D2DC', roughness: 0.2 },
      { mount: 'leftArm', shape: 'cylinder', pos: [-0.43, 0.57, 0.28], scale: [0.155, 0.36, 0.155], rot: [-0.98, 0.0, 0.0], color: '#4B3A30', roughness: 0.78 },
      { mount: 'leftArm', shape: 'sphere', pos: [-0.42, 0.45, 0.44], scale: [0.084, 0.084, 0.084], color: '#43342B', roughness: 0.78 },
      { mount: 'leftArm', shape: 'roundedBox', pos: [-0.4, 0.39, 0.59], scale: [0.155, 0.145, 0.32], rot: [0.38, 0.14, 0.0], color: '#BCC6D0', roughness: 0.22 },
      { mount: 'leftArm', shape: 'ellipsoid', pos: [-0.37, 0.32, 0.8], scale: [0.098, 0.074, 0.115], color: '#3B2D25', roughness: 0.76 },
      { mount: 'leftArm', shape: 'roundedBox', pos: [-0.37, 0.37, 0.79], scale: [0.125, 0.042, 0.125], rot: [0.2, 0.12, 0.0], color: '#C8D2DC', roughness: 0.2 },
      { mount: 'rightArm', shape: 'ellipsoid', pos: [0.45, 0.74, 0.1], scale: [0.15, 0.135, 0.165], color: '#C8D2DC', roughness: 0.2 },
      { mount: 'rightArm', shape: 'cylinder', pos: [0.43, 0.57, 0.28], scale: [0.155, 0.36, 0.155], rot: [-0.98, 0.0, 0.0], color: '#4B3A30', roughness: 0.78 },
      { mount: 'rightArm', shape: 'sphere', pos: [0.42, 0.45, 0.44], scale: [0.084, 0.084, 0.084], color: '#43342B', roughness: 0.78 },
      { mount: 'rightArm', shape: 'roundedBox', pos: [0.4, 0.39, 0.59], scale: [0.155, 0.145, 0.32], rot: [0.38, -0.14, 0.0], color: '#BCC6D0', roughness: 0.22 },
      { mount: 'rightArm', shape: 'roundedBox', pos: [0.475, 0.41, 0.62], scale: [0.045, 0.045, 0.16], rot: [0.38, -0.14, 0.0], color: '#9A4A30', roughness: 0.34 },
      { mount: 'rightArm', shape: 'ellipsoid', pos: [0.37, 0.32, 0.8], scale: [0.098, 0.074, 0.115], color: '#3B2D25', roughness: 0.76 },
      { mount: 'rightArm', shape: 'roundedBox', pos: [0.37, 0.37, 0.79], scale: [0.125, 0.042, 0.125], rot: [0.2, -0.12, 0.0], color: '#C8D2DC', roughness: 0.2 },
      { mount: 'tail', shape: 'roundedBox', pos: [0.0, 0.34, -0.54], scale: [0.72, 0.56, 0.05], rot: [0.22, 0.0, 0.0], color: '#3A332E', roughness: 0.92 },
    ],
  },
};

const MANDO_ALIASES = new Set(['KC3D-MANDO', 'KC-MANDO', 'MANDO', 'KC3D-YCJJSX', 'KC-YCJJSX', 'YCJJSX']);

export function findLocalCustomPreset(code: string): PlazaAdoptPackage | null {
  const upper = code.trim().toUpperCase();
  if (!upper) return null;
  if (MANDO_ALIASES.has(upper)) {
    return cloneWardrobeData(LOCAL_MANDO_PRESET);
  }
  return null;
}

export async function seedLocalMandoIfNeeded(
  _wardrobe: WardrobeState,
  invokeFn: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>,
): Promise<WardrobeState | null> {
  try {
    if (window.localStorage.getItem(LOCAL_MANDO_SEEDED_KEY) === '1') {
      return null;
    }
  } catch {
    // ignore storage errors
  }

  try {
    const res = await invokeFn<{ wardrobe: WardrobeState }>('import_wardrobe_skin', {
      payload: cloneWardrobeData(LOCAL_MANDO_PRESET),
    });
    try {
      window.localStorage.setItem(LOCAL_MANDO_SEEDED_KEY, '1');
    } catch {
      // ignore
    }
    return res.wardrobe;
  } catch (err) {
    console.warn('[KuroCat-Mando] failed to auto-seed local Mandalorian preset:', err);
    return null;
  }
}
