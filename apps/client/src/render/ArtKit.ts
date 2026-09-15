import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PALETTE = { local: 0x55f4c4, coral: 0xff735f, gold: 0xf5bf57, cyan: 0x5cdbdf };

export function armorGeometry(width = 0.82, length = 0.84, height = 0.3, bevel = 0.1): THREE.BufferGeometry {
  const x = width / 2, z = length / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-x + bevel, -z); shape.lineTo(x - bevel, -z); shape.lineTo(x, -z + bevel);
  shape.lineTo(x, z - bevel); shape.lineTo(x - bevel, z); shape.lineTo(-x + bevel, z);
  shape.lineTo(-x, z - bevel); shape.lineTo(-x, -z + bevel); shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: true, bevelSegments: 1, steps: 1, bevelSize: bevel * 0.45, bevelThickness: bevel * 0.5, curveSegments: 1 });
  geometry.rotateX(-Math.PI / 2); geometry.computeVertexNormals(); return geometry;
}

export function floorTexture(width: number, height: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'); canvas.width = width * 48; canvas.height = height * 48;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#253e44'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const px = x * 48, py = y * 48;
    ctx.fillStyle = (x + y) % 2 ? '#294047' : '#2b4248'; ctx.fillRect(px + 1, py + 1, 46, 46);
    ctx.fillStyle = 'rgba(134,179,182,.14)'; ctx.fillRect(px + 2, py + 2, 43, 1);
    if (x % 4 === 0 && y % 4 === 0) {
      ctx.strokeStyle = 'rgba(178,208,197,.34)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px - 5, py); ctx.lineTo(px + 5, py); ctx.moveTo(px, py - 5); ctx.lineTo(px, py + 5); ctx.stroke();
    }
    if ((x * 19 + y * 31) % 17 === 0) { ctx.fillStyle = 'rgba(9,24,29,.16)'; ctx.fillRect(px + 7, py + 34, 21, 2); }
  }
  const cx = canvas.width / 2, cy = canvas.height / 2;
  ctx.save(); ctx.translate(cx, cy); ctx.strokeStyle = 'rgba(178,209,190,.105)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, 0, 158, 0, Math.PI * 2); ctx.stroke(); ctx.rotate(-Math.PI / 4); ctx.strokeRect(-85, -85, 170, 170); ctx.restore();
  ctx.fillStyle = 'rgba(188,219,204,.14)'; ctx.font = '700 40px monospace'; ctx.textAlign = 'center'; ctx.fillText('C O I L   / /   0 1', cx, cy + 240);
  ctx.fillStyle = 'rgba(188,219,204,.24)'; ctx.font = '14px monospace';
  for (let y = 4; y < height; y += 6) { ctx.fillText(String(y).padStart(2, '0'), 23, y * 48 + 27); ctx.fillText(String(y).padStart(2, '0'), canvas.width - 23, y * 48 + 27); }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; return texture;
}

export function contactTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64;
  const ctx = canvas.getContext('2d')!, gradient = ctx.createRadialGradient(32, 32, 5, 32, 32, 31);
  gradient.addColorStop(0, 'rgba(0,8,12,.7)'); gradient.addColorStop(1, 'rgba(0,8,12,0)'); ctx.fillStyle = gradient; ctx.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(canvas);
}

/** Merge repeated authored pieces by material to keep scenery draw calls bounded. */
export class StaticKit {
  private batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0): void {
    const transform = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz));
    const copy = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(transform);
    const bucket = this.batches.get(material) ?? []; bucket.push(copy); this.batches.set(material, bucket);
  }
  finish(parent: THREE.Object3D): void {
    for (const [material, geometries] of this.batches) {
      const geometry = mergeGeometries(geometries, false); for (const part of geometries) part.dispose();
      if (geometry) { const mesh = new THREE.Mesh(geometry, material); mesh.receiveShadow = true; parent.add(mesh); }
    }
    this.batches.clear();
  }
}

export function buildWorld(width: number, height: number): THREE.Group {
  const root = new THREE.Group(); root.name = 'industrialCompetitionPlatform';
  const steel = new THREE.MeshStandardMaterial({ color: 0x37515a, roughness: 0.58, metalness: 0.65 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x142a33, roughness: 0.79, metalness: 0.28 });
  const rim = new THREE.MeshStandardMaterial({ color: 0x9daaa0, roughness: 0.47, metalness: 0.72 });
  const amber = new THREE.MeshStandardMaterial({ color: 0xa2763a, roughness: 0.48, metalness: 0.48 });
  const light = new THREE.MeshStandardMaterial({ color: 0x84ac91, emissive: 0x9fe49c, emissiveIntensity: 0.8 });
  const cyan = new THREE.MeshStandardMaterial({ color: 0x58a5a8, emissive: 0x3a9fa5, emissiveIntensity: 0.75 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map: floorTexture(width, height), roughness: 0.86, metalness: 0.15 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; root.add(floor);
  const kit = new StaticKit(), box = new THREE.BoxGeometry(1, 1, 1), slab = armorGeometry(1, 1, 1, 0.09);
  kit.add(slab, dark, 0, -1.3, 0, width + 2.2, 1, height + 2.2);
  kit.add(slab, steel, 0, -0.42, 0, width + 1.3, 0.3, height + 1.3);
  for (const side of [-1, 1]) {
    kit.add(box, light, side * (width / 2 + 0.12), 0.055, 0, 0.11, 0.09, height + 0.1);
    kit.add(box, light, 0, 0.055, side * (height / 2 + 0.12), width + 0.1, 0.09, 0.11);
    for (let z = -height / 2 + 1.1; z < height / 2; z += 3) {
      const x = side * (width / 2 + 0.55);
      kit.add(slab, steel, x, 0.05, z, 0.65, 0.28, 2.75); kit.add(box, rim, x, 0.35, z, 0.18, 0.06, 2.3);
      kit.add(box, dark, x, 0.39, z - 0.66, 0.4, 0.07, 0.22); kit.add(box, amber, x, 0.39, z + 0.66, 0.4, 0.07, 0.22);
      kit.add(box, cyan, side * (width / 2 + 0.76), -0.71, z, 0.05, 0.12, 1.4);
    }
    for (let x = -width / 2 + 1.2; x < width / 2; x += 3) {
      const z = side * (height / 2 + 0.55);
      kit.add(slab, steel, x, 0.05, z, 2.7, 0.28, 0.65); kit.add(box, rim, x, 0.35, z, 2.1, 0.06, 0.18);
      for (let k = 0; k < 3; k++) kit.add(box, amber, x - 0.55 + k * 0.45, 0.39, z, 0.2, 0.05, 0.36, -0.4);
    }
  }
  for (const xSide of [-1, 1]) for (const zSide of [-1, 1]) {
    const x = xSide * (width / 2 + 0.65), z = zSide * (height / 2 + 0.65);
    kit.add(slab, dark, x, -0.25, z, 1.5, 0.8, 1.5); kit.add(slab, rim, x, 0.5, z, 1.1, 0.22, 1.1);
    kit.add(slab, amber, x, 0.75, z, 0.63, 0.28, 0.63); kit.add(box, light, x, 1.1, z, 0.36, 0.15, 0.36);
    kit.add(box, steel, x + xSide * 1.2, -1.2, z, 2.4, 0.5, 1.05); kit.add(slab, dark, x + xSide * 2, -0.65, z, 0.7, 0.65, 1.55);
  }
  for (const side of [-1, 1]) for (const z of [-height * 0.28, 0, height * 0.28]) {
    const x = side * (width / 2 + 1.7);
    kit.add(slab, dark, x, -1.5, z, 1.45, 1.15, 3.2); kit.add(slab, steel, x, -0.28, z, 1.2, 0.2, 2.85);
    for (let k = -3; k <= 3; k++) kit.add(box, rim, x, -0.025, z + k * 0.3, 0.8, 0.065, 0.085);
    kit.add(box, cyan, x + side * 0.64, -0.64, z, 0.06, 0.13, 1.8);
  }
  kit.finish(root); box.dispose(); slab.dispose(); return root;
}
