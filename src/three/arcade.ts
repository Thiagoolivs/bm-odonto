import * as THREE from "three";
import { CROWN_H } from "./geometry";

/*
 * Arcada superior anterior (canino a canino) + gengiva, para o capítulo "Aplicação".
 * Os dentes reaproveitam a geometria procedural; a gengiva é uma superfície
 * "lofted" ao longo do arco, com margem festonada entre os dentes.
 */

export const ARCH_R = 2.2;

export interface ArchTooth {
  /** escala largura / altura */
  sx: number;
  sy: number;
  /** ângulo no arco (rad) e altura da borda incisal */
  theta: number;
  y: number;
  kind: "central" | "lateral" | "canino";
}

const SPECS: { kind: ArchTooth["kind"]; sx: number; sy: number; y: number }[] = [
  { kind: "canino", sx: 0.9, sy: 1.02, y: 0.03 },
  { kind: "lateral", sx: 0.78, sy: 0.86, y: 0.1 },
  { kind: "central", sx: 1, sy: 1, y: 0 },
  { kind: "central", sx: 1, sy: 1, y: 0 },
  { kind: "lateral", sx: 0.78, sy: 0.86, y: 0.1 },
  { kind: "canino", sx: 0.9, sy: 1.02, y: 0.03 },
];

/** índice do incisivo central que recebe a lente animada */
export const FIT_INDEX = 3;

export function archLayout(): ArchTooth[] {
  const w = SPECS.map((s) => 0.8 * s.sx);
  const total = w.reduce((a, b) => a + b, 0);
  let s = -total / 2;
  return SPECS.map((sp, i) => {
    const center = s + w[i] / 2;
    s += w[i];
    return { ...sp, theta: center / ARCH_R };
  });
}

/** posição/rotação de um dente no arco (espaço local da arcada) */
export function toothTransform(t: ArchTooth, target: THREE.Object3D) {
  target.position.set(Math.sin(t.theta) * ARCH_R, t.y, Math.cos(t.theta) * ARCH_R - ARCH_R);
  target.rotation.set(0.04, t.theta, -t.theta * 0.12);
  target.scale.set(t.sx, t.sy, 0.95 + 0.05 * t.sx);
}

export function createGumGeometry(teeth: ArchTooth[]) {
  const SEG = 180;
  const ROWS = 26;
  const first = teeth[0].theta - (0.8 * teeth[0].sx) / ARCH_R * 0.9;
  const last = teeth[teeth.length - 1].theta + (0.8 * teeth[teeth.length - 1].sx) / ARCH_R * 0.9;
  const pos = new Float32Array((SEG + 1) * ROWS * 3);
  const uv = new Float32Array((SEG + 1) * ROWS * 2);
  const col = new Float32Array((SEG + 1) * ROWS * 3);

  const marginAt = (phi: number) => {
    // dente mais próximo → margem alta no centro do dente, papila baixa entre dentes
    let best = teeth[0];
    let bd = Infinity;
    for (const t of teeth) {
      const d = Math.abs(phi - t.theta);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    const half = (0.8 * best.sx) / ARCH_R / 2;
    const d = Math.min(1, Math.abs(phi - best.theta) / half);
    const cej = best.y + CROWN_H * best.sy * 0.9;
    return cej - 0.3 * best.sy * Math.pow(d, 2.2);
  };

  for (let i = 0; i <= SEG; i++) {
    const phi = first + ((last - first) * i) / SEG;
    const m = marginAt(phi);
    for (let k = 0; k < ROWS; k++) {
      const v = k / (ROWS - 1);
      const y = m + v * 1.25;
      // perfil: borda arredondada encostada no dente, volume logo acima, depois recua
      const curl = Math.sqrt(Math.min(1, v / 0.06));
      const depth = 0.2 + 0.08 * curl + 0.1 * Math.sin(Math.min(1, v / 0.45) * Math.PI * 0.5) - 0.06 * Math.max(0, v - 0.5);
      const r = ARCH_R + depth;
      const o = (i * ROWS + k) * 3;
      pos[o] = Math.sin(phi) * r;
      pos[o + 1] = y;
      pos[o + 2] = Math.cos(phi) * r - ARCH_R;
      uv[(i * ROWS + k) * 2] = (i / SEG) * 6;
      uv[(i * ROWS + k) * 2 + 1] = v * 2;
      // a gengiva escurece para cima (some na penumbra) e nas pontas do arco
      const edge = Math.min(i, SEG - i) / (SEG * 0.12);
      const shade = (1 - 0.8 * Math.min(1, Math.max(0, (v - 0.15) / 0.75))) * Math.min(1, 0.35 + 0.65 * Math.min(1, edge));
      col.set([shade, shade, shade], (i * ROWS + k) * 3);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < SEG; i++)
    for (let k = 0; k < ROWS - 1; k++) {
      const a = i * ROWS + k;
      const b = (i + 1) * ROWS + k;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** relevo pontilhado da gengiva (aspecto de "casca de laranja") */
export function createStippleNormal(size = 256) {
  const h = new Float32Array(size * size);
  let seed = 11;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let n = 0; n < 1400; n++) {
    const cx = rnd() * size;
    const cy = rnd() * size;
    const rad = 1.5 + rnd() * 2.5;
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const px = (Math.floor(cx + x) + size) % size;
        const py = (Math.floor(cy + y) + size) % size;
        h[py * size + px] -= Math.exp(-(x * x + y * y) / (rad * rad));
      }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (h[y * size + ((x + 1) % size)] - h[y * size + ((x - 1 + size) % size)]) * 0.9;
      const dy = (h[((y + 1) % size) * size + x] - h[((y - 1 + size) % size) * size + x]) * 0.9;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * size + x) * 4;
      data[o] = ((-dx / len) * 0.5 + 0.5) * 255;
      data[o + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      data[o + 3] = 255;
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}
