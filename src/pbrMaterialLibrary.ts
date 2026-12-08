import * as THREE from 'three';

export interface ProceduralPbrKit {
  envMap: THREE.CanvasTexture;
  dispose(): void;
}

/**
 * Crisp, noise-free 1024x512 studio softbox equirectangular reflection map.
 * Produces authentic high-contrast Beskar chrome-steel reflections and clean clearcoat
 * specular highlights with zero low-res bump grain.
 */
function createPhotographicStudioEnvMap(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, '#1e242e');
  bg.addColorStop(0.18, '#536275');
  bg.addColorStop(0.36, '#cad6e3');
  bg.addColorStop(0.47, '#eef2f6');
  bg.addColorStop(0.50, '#2a2e36');
  bg.addColorStop(0.62, '#49423c');
  bg.addColorStop(0.82, '#22252c');
  bg.addColorStop(1.0, '#101318');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const softbox = (cx: number, cy: number, rx: number, ry: number, color: string, alpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
    g.addColorStop(0, color);
    g.addColorStop(0.5, color);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Sharp overhead key softbox (sweeping metallic highlight across Beskar helmet & chest)
  softbox(w * 0.24, h * 0.22, 185, 58, '#ffffff', 0.98);
  // Warm side bounce fill
  softbox(w * 0.76, h * 0.34, 155, 62, '#ffeed9', 0.8);
  // Cool rim strip for metallic silhouette definition
  softbox(w * 0.52, h * 0.14, 240, 36, '#d9f0ff', 0.78);
  // Dark negative-fill strips for rich chrome-steel shadow contrast
  softbox(w * 0.42, h * 0.44, 110, 48, '#10141b', 0.72);
  softbox(w * 0.88, h * 0.46, 110, 44, '#14171e', 0.65);

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralPbrKit(): ProceduralPbrKit {
  const envMap = createPhotographicStudioEnvMap();
  return {
    envMap,
    dispose() {
      envMap.dispose();
    },
  };
}
