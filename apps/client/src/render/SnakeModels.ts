import * as THREE from 'three';
import { armorGeometry, StaticKit } from './ArtKit.js';

/** A swept, interlocking armor scale with a raised keel and shaded bevels. */
export function createScaleGeometry(): THREE.BufferGeometry {
  const outline = [[0, -0.48], [0.33, -0.33], [0.41, 0.22], [0.27, 0.43], [0, 0.34], [-0.27, 0.43], [-0.41, 0.22], [-0.33, -0.33]];
  const positions: number[] = [], colors: number[] = [];
  const vertex = (x: number, y: number, z: number, tone: number) => { positions.push(x, y, z); colors.push(tone, tone, tone); };
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!, b = outline[(i + 1) % outline.length]!;
    vertex(0, 0.34, 0, 1); vertex(b[0]!, 0.22, b[1]!, 0.88); vertex(a[0]!, 0.22, a[1]!, 0.88);
    vertex(a[0]!, 0.03, a[1]!, 0.5); vertex(a[0]!, 0.22, a[1]!, 0.8); vertex(b[0]!, 0.22, b[1]!, 0.8);
    vertex(a[0]!, 0.03, a[1]!, 0.5); vertex(b[0]!, 0.22, b[1]!, 0.8); vertex(b[0]!, 0.03, b[1]!, 0.5);
  }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); geometry.computeVertexNormals(); return geometry;
}

export function createSnakeHead(color: THREE.Color): THREE.Group {
  const root = new THREE.Group(); root.name = 'armoredSnakeHead';
  const shell = new THREE.MeshPhysicalMaterial({ color, roughness: 0.37, metalness: 0.2, clearcoat: 0.7, clearcoatRoughness: 0.22 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xd6e6ce, metalness: 0.67, roughness: 0.36 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x10232a, metalness: 0.1, roughness: 0.74 });
  const visor = new THREE.MeshPhysicalMaterial({ color: 0x082c36, roughness: 0.12, metalness: 0.55, clearcoat: 1 });
  const eye = new THREE.MeshBasicMaterial({ color: 0xe8ffca });
  const kit = new StaticKit(), plate = armorGeometry(), box = new THREE.BoxGeometry(1, 1, 1);
  kit.add(plate, rubber, 0, 0.1, 0, 0.94, 0.72, 1.03); kit.add(plate, shell, 0, 0.22, 0.025, 1.05, 0.94, 1.1);
  kit.add(plate, visor, 0, 0.51, -0.22, 0.72, 0.35, 0.34); kit.add(plate, shell, 0, 0.47, 0.26, 0.59, 0.24, 0.45);
  for (const s of [-1, 1]) {
    kit.add(box, eye, s * 0.255, 0.615, -0.25, 0.12, 0.045, 0.11);
    kit.add(plate, trim, s * 0.37, 0.27, 0.03, 0.12, 0.48, 0.72); kit.add(box, rubber, s * 0.21, 0.566, 0.14, 0.045, 0.018, 0.17);
  }
  kit.add(box, trim, 0, 0.569, 0.19, 0.085, 0.025, 0.29); kit.finish(root); plate.dispose(); box.dispose();
  root.traverse((object) => { if (object instanceof THREE.Mesh) object.castShadow = true; }); return root;
}
