import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { DeathReason, Direction, GameSnapshot, Point } from '@snake/shared';
import { armorGeometry, buildWorld, contactTexture, PALETTE } from '../render/ArtKit.js';
import { createScaleGeometry, createSnakeHead } from '../render/SnakeModels.js';

interface Burst { x: number; z: number; at: number; color: THREE.Color; death: boolean }
const MAX_SEGMENTS = 8192, MAX_FOOD = 512, MAX_SPARKS = 512;

/** Rendering is read-only: collisions, inputs and scores stay authoritative. */
export class GameScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-20, 20, 25, -25, 0.1, 160);
  readonly renderer: THREE.WebGLRenderer;
  private readonly parent: HTMLElement;
  private current?: GameSnapshot;
  private previous: GameSnapshot | undefined;
  private localPlayerId?: string;
  private receivedAt = 0;
  private frame = 0;
  private lastFrame = performance.now();
  private elapsed = 0;
  private paused = false;
  private reducedMotion = false;
  private frozenAt = 0;
  private disposed = false;
  private world: THREE.Group;
  private width = 28;
  private height = 38;
  private readonly heads = new Map<string, THREE.Group>();
  private readonly headColors = new Map<string, number>();
  private readonly transform = new THREE.Object3D();
  private readonly scratchColor = new THREE.Color();
  private readonly body: THREE.InstancedMesh;
  private readonly joints: THREE.InstancedMesh;
  private readonly spine: THREE.InstancedMesh;
  private readonly contacts: THREE.InstancedMesh;
  private readonly foodShell: THREE.InstancedMesh;
  private readonly foodCore: THREE.InstancedMesh;
  private readonly foodBase: THREE.InstancedMesh;
  private readonly sparks: THREE.InstancedMesh;
  private readonly bursts: Burst[] = [];
  private readonly observer: ResizeObserver;
  private readonly environmentTarget: THREE.WebGLRenderTarget;
  private readonly frameTimes: number[] = [];

  constructor(parent: HTMLElement) {
    this.parent = parent;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x071418, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute('aria-label', 'Snake arena. Use arrow keys, WASD, swipe, or the direction pad.');
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;';
    parent.append(this.renderer.domElement);
    const pmrem = new THREE.PMREMGenerator(this.renderer), room = new RoomEnvironment();
    this.environmentTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.environmentTarget.texture; this.scene.environmentIntensity = 0.5;
    room.dispose(); pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight(0xc4e9e5, 0x22363b, 0.9));
    const key = new THREE.DirectionalLight(0xffe4b5, 1.6); key.position.set(-14, 26, -10); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.camera.left = -24; key.shadow.camera.right = 24; key.shadow.camera.top = 28; key.shadow.camera.bottom = -28;
    key.shadow.normalBias = 0.08; key.shadow.bias = -0.0002; this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x91d9f0, 1.05); rim.position.set(15, 12, 12); this.scene.add(rim);
    this.camera.position.set(0, 54, 37); this.camera.lookAt(0, 0, 0);
    this.world = buildWorld(this.width, this.height); this.scene.add(this.world);
    const bodyMaterial = new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.43, metalness: 0.15, clearcoat: 0.55, clearcoatRoughness: 0.3 });
    this.body = this.instance(createScaleGeometry(), bodyMaterial, MAX_SEGMENTS, true);
    this.joints = this.instance(armorGeometry(0.72, 0.97, 0.16, 0.08), new THREE.MeshStandardMaterial({ color: 0x132b31, metalness: 0.3, roughness: 0.69 }), MAX_SEGMENTS);
    this.spine = this.instance(armorGeometry(0.14, 0.51, 0.045, 0.025), new THREE.MeshStandardMaterial({ color: 0x557375, metalness: 0.65, roughness: 0.38 }), MAX_SEGMENTS);
    const contactGeometry = new THREE.PlaneGeometry(1.4, 1.4); contactGeometry.rotateX(-Math.PI / 2);
    this.contacts = this.instance(contactGeometry, new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, depthWrite: false, opacity: 0.78 }), MAX_SEGMENTS);
    const foodRing = new THREE.TorusGeometry(0.285, 0.07, 5, 12); foodRing.rotateX(-Math.PI / 2);
    this.foodShell = this.instance(foodRing, new THREE.MeshStandardMaterial({ color: 0xffd184, roughness: 0.27, metalness: 0.66 }), MAX_FOOD);
    this.foodCore = this.instance(new THREE.OctahedronGeometry(0.21, 0), new THREE.MeshStandardMaterial({ color: 0xfff0a7, emissive: 0xffbb55, emissiveIntensity: 1.4, roughness: 0.25, metalness: 0.25 }), MAX_FOOD);
    this.foodBase = this.instance(new THREE.CylinderGeometry(0.36, 0.42, 0.1, 8), new THREE.MeshStandardMaterial({ color: 0x172b31, roughness: 0.62, metalness: 0.55 }), MAX_FOOD);
    this.sparks = this.instance(new THREE.OctahedronGeometry(0.1), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_SPARKS);
    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(parent); this.resize();
    this.frame = requestAnimationFrame(this.animate);
  }

  configure(localPlayerId: string, _sendInput?: (seq: number, direction: Direction) => void): void { this.localPlayerId = localPlayerId; }
  setReducedMotion(enabled: boolean): void { this.reducedMotion = enabled; }

  setSnapshot(snapshot: GameSnapshot): void {
    if (this.current && snapshot.round === this.current.round && snapshot.tick > this.current.tick) {
      const keys = new Set(snapshot.food.map((p) => `${p.x},${p.y}`));
      for (const point of this.current.food) if (!keys.has(`${point.x},${point.y}`)) this.burst(point, PALETTE.gold, false);
      for (const snake of snapshot.snakes) if (!snake.alive && this.current.snakes.find((old) => old.playerId === snake.playerId)?.alive) this.showDeath(snake.playerId, 'WALL');
      this.previous = this.current;
    } else { this.previous = undefined; this.bursts.length = 0; }
    this.current = snapshot; this.receivedAt = this.paused ? this.frozenAt : performance.now();
    if (snapshot.width !== this.width || snapshot.height !== this.height) {
      this.scene.remove(this.world); this.disposeObject(this.world); this.width = snapshot.width; this.height = snapshot.height;
      this.world = buildWorld(this.width, this.height); this.scene.add(this.world); this.resize();
    }
  }

  showDeath(playerId: string, _reason: DeathReason): void {
    const snake = this.current?.snakes.find((item) => item.playerId === playerId); if (!snake) return;
    const color = this.snakeColor(playerId, snake.color);
    for (let i = 0; i < snake.body.length; i += Math.max(1, Math.floor(snake.body.length / 15))) { const cell = snake.body[i]; if (cell) this.burst(cell, color, true); }
  }

  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    if (paused) this.frozenAt = performance.now(); else this.receivedAt += performance.now() - this.frozenAt;
    this.paused = paused;
  }

  resize(): void {
    const width = Math.max(1, this.parent.clientWidth), height = Math.max(1, this.parent.clientHeight), aspect = width / height;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 ? 1.5 : 2));
    this.renderer.setSize(width, height, false);
    const spanY = Math.max((this.height + 5.3) * 0.825, (this.width + 7) / aspect);
    this.camera.left = -spanY * aspect / 2; this.camera.right = spanY * aspect / 2;
    this.camera.top = spanY / 2; this.camera.bottom = -spanY / 2; this.camera.updateProjectionMatrix();
  }

  getDiagnostics(): Record<string, unknown> {
    const info = this.renderer.info, sorted = [...this.frameTimes].sort((a, b) => a - b);
    const materials = new Set<THREE.Material>(); this.scene.traverse((item) => { if (item instanceof THREE.Mesh) for (const mat of Array.isArray(item.material) ? item.material : [item.material]) materials.add(mat); });
    return { engine: 'Three.js', revision: THREE.REVISION, renderer: { render: { calls: info.render.calls, triangles: info.render.triangles, points: info.render.points }, memory: { ...info.memory } }, memory: { ...info.memory }, materials: materials.size, drawCalls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures, postPasses: 0, shadowCastingLights: 1, shadowMapSize: 1024, dpr: this.renderer.getPixelRatio(), frameTimeP50: sorted[Math.floor(sorted.length * 0.5)] ?? 0, frameTimeP95: sorted[Math.floor(sorted.length * 0.95)] ?? 0, canvas: { width: this.renderer.domElement.width, height: this.renderer.domElement.height }, snakes: this.current?.snakes.filter((s) => s.alive).length ?? 0, segments: this.body.count, particles: this.sparks.count, tick: this.current?.tick ?? 0, paused: this.paused, board: { width: this.width, height: this.height }, camera: { projection: 'orthographic', cardinalAligned: true } };
  }

  dispose(): void { this.disposed = true; cancelAnimationFrame(this.frame); this.observer.disconnect(); this.disposeObject(this.scene); this.environmentTarget.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); }

  private instance(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, shadow = false): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, count); mesh.count = 0; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = shadow; this.scene.add(mesh); return mesh;
  }

  private place(mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, angle = 0, scale = 1): void {
    this.transform.position.set(x, y, z); this.transform.rotation.set(0, angle, 0); this.transform.scale.setScalar(scale); this.transform.updateMatrix(); mesh.setMatrixAt(index, this.transform.matrix);
  }

  private snakeColor(id: string, fallback: string): number { return id === this.localPlayerId ? PALETTE.local : this.scratchColor.set(fallback).getHex(); }

  private burst(point: Point, color: number, death: boolean): void { if (this.bursts.length >= 40) this.bursts.shift(); this.bursts.push({ x: point.x + 0.5 - this.width / 2, z: point.y + 0.5 - this.height / 2, at: this.elapsed, color: new THREE.Color(color), death }); }

  private animate = (now: number): void => {
    if (this.disposed) return;
    const delta = Math.min(100, now - this.lastFrame); this.lastFrame = now;
    if (!this.paused) this.elapsed += delta;
    this.frameTimes.push(delta); if (this.frameTimes.length > 180) this.frameTimes.shift();
    this.drawSnapshot(this.paused ? this.frozenAt : now); this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.animate);
  };

  private drawSnapshot(now: number): void {
    const snapshot = this.current; if (!snapshot) return;
    const progress = THREE.MathUtils.clamp((now - this.receivedAt) / (1000 / snapshot.movesPerSecond), 0, 1);
    for (const head of this.heads.values()) head.visible = false;
    let count = 0;
    for (const snake of snapshot.snakes) {
      if (!snake.alive) continue;
      const color = this.snakeColor(snake.playerId, snake.color); this.scratchColor.setHex(color);
      const prior = this.previous?.snakes.find((s) => s.playerId === snake.playerId && s.alive);
      let head = this.heads.get(snake.playerId);
      if (!head || this.headColors.get(snake.playerId) !== color) {
        if (head) { this.scene.remove(head); this.disposeObject(head); }
        head = createSnakeHead(this.scratchColor.clone()); this.heads.set(snake.playerId, head); this.headColors.set(snake.playerId, color); this.scene.add(head);
      }
      const points = snake.body;
      for (let i = 0; i < points.length && count < MAX_SEGMENTS; i++) {
        const cell = points[i]!; const before = prior?.body[Math.min(i, prior.body.length - 1)] ?? cell;
        const x = THREE.MathUtils.lerp(before.x, cell.x, progress) + 0.5 - this.width / 2;
        const z = THREE.MathUtils.lerp(before.y, cell.y, progress) + 0.5 - this.height / 2;
        const toward = i === 0 ? (points[1] ? { x: cell.x - points[1]!.x, y: cell.y - points[1]!.y } : vector(snake.direction)) : { x: points[i - 1]!.x - cell.x, y: points[i - 1]!.y - cell.y };
        const angle = Math.atan2(-toward.x, -toward.y);
        const tailScale = i === 0 ? 1 : Math.max(0.37, Math.min(1, (points.length - i) / 3));
        const bob = this.reducedMotion ? 0 : Math.sin(this.elapsed * 0.007 - i * 0.6) * 0.012;
        this.place(this.contacts, count, x, 0.018, z, 0, tailScale); this.place(this.joints, count, x, 0.12 + bob, z, angle, tailScale);
        this.place(this.body, count, x, 0.23 + bob, z, angle, i === 0 ? 0.001 : tailScale); this.body.setColorAt(count, this.scratchColor);
        this.place(this.spine, count, x, 0.555 + bob, z, angle, i === 0 ? 0.001 : tailScale);
        if (i === 0) { head.visible = true; head.position.set(x, bob, z); head.rotation.y = angle; }
        count++;
      }
    }
    for (const mesh of [this.body, this.joints, this.spine, this.contacts]) { mesh.count = count; mesh.instanceMatrix.needsUpdate = true; }
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
    const foodCount = Math.min(snapshot.food.length, MAX_FOOD);
    for (let i = 0; i < foodCount; i++) {
      const cell = snapshot.food[i]!, x = cell.x + 0.5 - this.width / 2, z = cell.y + 0.5 - this.height / 2;
      const bob = this.reducedMotion ? 0 : Math.sin(this.elapsed * 0.004 + i * 2.3) * 0.055;
      this.place(this.foodBase, i, x, 0.08, z); this.place(this.foodShell, i, x, 0.32 + bob, z, this.reducedMotion ? 0 : this.elapsed * 0.001 + i);
      this.place(this.foodCore, i, x, 0.42 + bob, z, this.reducedMotion ? 0 : this.elapsed * 0.0018 + i);
    }
    for (const mesh of [this.foodShell, this.foodCore, this.foodBase]) { mesh.count = foodCount; mesh.instanceMatrix.needsUpdate = true; }
    let particle = 0;
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i]!, age = (this.elapsed - burst.at) / (burst.death ? 800 : 520);
      if (age >= 1) { this.bursts.splice(i, 1); continue; }
      for (let k = 0; k < (burst.death ? 10 : 7) && particle < MAX_SPARKS; k++) {
        const angle = k * 2.399 + i, distance = age * (this.reducedMotion ? 0.25 : burst.death ? 1.6 : 0.95);
        this.place(this.sparks, particle, burst.x + Math.cos(angle) * distance, 0.3 + Math.sin(age * Math.PI) * (this.reducedMotion ? 0.1 : burst.death ? 1.1 : 0.6), burst.z + Math.sin(angle) * distance, angle + age * 4, (1 - age) * (burst.death ? 1.5 : 1));
        this.sparks.setColorAt(particle++, burst.color);
      }
    }
    this.sparks.count = particle; this.sparks.instanceMatrix.needsUpdate = true; if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true;
  }

  private disposeObject(root: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
    root.traverse((object) => { if (object instanceof THREE.Mesh) { geometries.add(object.geometry); for (const material of Array.isArray(object.material) ? object.material : [object.material]) { materials.add(material); for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value); } } });
    for (const geometry of geometries) geometry.dispose(); for (const material of materials) material.dispose(); for (const texture of textures) texture.dispose();
  }
}

function vector(direction: Direction): Point { return direction === 'UP' ? { x: 0, y: -1 } : direction === 'DOWN' ? { x: 0, y: 1 } : direction === 'LEFT' ? { x: -1, y: 0 } : { x: 1, y: 0 }; }

