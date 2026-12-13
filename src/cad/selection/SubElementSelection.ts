import * as THREE from 'three';

export type ElementKind = 'face' | 'edge' | 'vertex';

export interface FaceExtraction {
  /** 本地坐标，供高亮网格使用 */
  positions: number[];
  /** 世界坐标面积 mm² */
  area: number;
  triangles: number;
  /** 世界坐标法向 */
  normal: [number, number, number];
  /** 本地坐标法向（基本体可据此确定拉伸轴） */
  localNormal: [number, number, number];
  /** 本地坐标下的逻辑索引：几何 group 下标，或回退时的三角面序号 */
  index: number;
}

const edgeCache = new WeakMap<THREE.BufferGeometry, Array<[THREE.Vector3, THREE.Vector3]>>();
const vertexCache = new WeakMap<THREE.BufferGeometry, THREE.Vector3[]>();
const MAX_EDGES = 8000;
const MAX_VERTICES = 6000;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _wa = new THREE.Vector3();
const _wb = new THREE.Vector3();
const _wc = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m = new THREE.Vector3();
const _tri = new THREE.Triangle();

/**
 * 面选择：优先使用几何自带的 groups（Box 6 个面、Cylinder 侧面 + 两个盖），
 * 没有 groups 的几何（布尔结果、球体）回退为“同法向三角面集合”。
 */
export function extractFace(
  geometry: THREE.BufferGeometry,
  faceIndex: number,
  localNormal: THREE.Vector3,
  worldMatrix: THREE.Matrix4,
): FaceExtraction | null {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!position) return null;
  const index = geometry.getIndex();
  const sourceCount = index ? index.count : position.count;
  const triangleCount = Math.floor(sourceCount / 3);
  if (triangleCount <= 0) return null;

  let triangles: number[] = [];
  let logicalIndex = faceIndex;

  if (geometry.groups.length > 1) {
    const offset = faceIndex * 3;
    const groupIndex = geometry.groups.findIndex((g) => offset >= g.start && offset < g.start + g.count);
    if (groupIndex < 0) return null;
    const group = geometry.groups[groupIndex];
    logicalIndex = groupIndex;
    const end = Math.min(group.start + group.count, sourceCount);
    for (let i = group.start; i + 2 < end; i += 3) triangles.push(i / 3);
  } else {
    const target = localNormal.clone().normalize();
    // 使用被点击三角形所在平面的偏移，确保只选中同一共面区域，不误选不同高度的平行面
    readTriangle(position, index, faceIndex, _a, _b, _c);
    const seedCross = _n.subVectors(_b, _a).cross(_m.subVectors(_c, _a));
    if (seedCross.lengthSq() >= 1e-12) target.copy(seedCross).normalize();
    const planeD = _a.dot(target);
    const planeTol = 1e-2;
    for (let t = 0; t < triangleCount; t++) {
      readTriangle(position, index, t, _a, _b, _c);
      _n.subVectors(_b, _a).cross(_m.subVectors(_c, _a));
      if (_n.lengthSq() < 1e-12) continue;
      _n.normalize();
      if (_n.dot(target) > 0.9995 && Math.abs(_a.dot(target) - planeD) <= planeTol) {
        triangles.push(t);
      }
    }
    if (!triangles.length) triangles = [faceIndex];
  }

  const positions: number[] = [];
  let area = 0;
  const worldNormal = new THREE.Vector3();
  const localNormalOut = localNormal.clone().normalize();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(worldMatrix);
  let normalFound = false;

  for (const t of triangles) {
    readTriangle(position, index, t, _a, _b, _c);
    positions.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z);

    _wa.copy(_a).applyMatrix4(worldMatrix);
    _wb.copy(_b).applyMatrix4(worldMatrix);
    _wc.copy(_c).applyMatrix4(worldMatrix);
    _tri.set(_wa, _wb, _wc);
    area += _tri.getArea();

    if (!normalFound) {
      _n.subVectors(_b, _a).cross(_m.subVectors(_c, _a));
      if (_n.lengthSq() >= 1e-12) {
        _n.normalize();
        worldNormal.copy(_n).applyMatrix3(normalMatrix).normalize();
        normalFound = true;
      }
    }
  }
  if (!normalFound) {
    worldNormal.copy(localNormalOut).applyMatrix3(normalMatrix).normalize();
  }

  if (!positions.length) return null;
  return {
    positions,
    area,
    triangles: triangles.length,
    normal: [worldNormal.x, worldNormal.y, worldNormal.z],
    localNormal: [localNormalOut.x, localNormalOut.y, localNormalOut.z],
    index: logicalIndex,
  };
}

function readTriangle(
  position: THREE.BufferAttribute,
  index: THREE.BufferAttribute | null,
  triangle: number,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
): void {
  if (index) {
    a.fromBufferAttribute(position, index.getX(triangle * 3));
    b.fromBufferAttribute(position, index.getX(triangle * 3 + 1));
    c.fromBufferAttribute(position, index.getX(triangle * 3 + 2));
  } else {
    a.fromBufferAttribute(position, triangle * 3);
    b.fromBufferAttribute(position, triangle * 3 + 1);
    c.fromBufferAttribute(position, triangle * 3 + 2);
  }
}

export function getEdges(geometry: THREE.BufferGeometry): Array<[THREE.Vector3, THREE.Vector3]> {
  const cached = edgeCache.get(geometry);
  if (cached) return cached;

  const source = new THREE.EdgesGeometry(geometry, 20);
  const position = source.getAttribute('position');
  const edges: Array<[THREE.Vector3, THREE.Vector3]> = [];
  if (position) {
    for (let v = 0; v + 1 < position.count && edges.length < MAX_EDGES; v += 2) {
      edges.push([
        new THREE.Vector3(position.getX(v), position.getY(v), position.getZ(v)),
        new THREE.Vector3(position.getX(v + 1), position.getY(v + 1), position.getZ(v + 1)),
      ]);
    }
  }
  source.dispose();
  edgeCache.set(geometry, edges);
  return edges;
}

export function getVertices(geometry: THREE.BufferGeometry): THREE.Vector3[] {
  const cached = vertexCache.get(geometry);
  if (cached) return cached;

  const position = geometry.getAttribute('position');
  const vertices: THREE.Vector3[] = [];
  if (position) {
    const seen = new Set<string>();
    for (let i = 0; i < position.count && vertices.length < MAX_VERTICES; i++) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      vertices.push(new THREE.Vector3(x, y, z));
    }
  }
  vertexCache.set(geometry, vertices);
  return vertices;
}

/** 屏幕空间拾取边：返回最近边的局部端点 */
export function pickEdge(
  edges: Array<[THREE.Vector3, THREE.Vector3]>,
  node: THREE.Object3D,
  camera: THREE.Camera,
  width: number,
  height: number,
  pointer: { x: number; y: number },
  threshold = 9,
): {
  index: number;
  a: THREE.Vector3;
  b: THREE.Vector3;
  length: number;
  /** 世界坐标中离指针最近的点 */
  point: THREE.Vector3;
} | null {
  node.updateWorldMatrix(true, false);
  camera.updateMatrixWorld();
  let best: {
    index: number;
    a: THREE.Vector3;
    b: THREE.Vector3;
    length: number;
    point: THREE.Vector3;
  } | null = null;
  let bestDist = threshold;

  for (let i = 0; i < edges.length; i++) {
    const [la, lb] = edges[i];
    const wa = _a.copy(la).applyMatrix4(node.matrixWorld).project(camera);
    if (wa.z > 1 || wa.z < -1) continue;
    const ax = (wa.x * 0.5 + 0.5) * width;
    const ay = (-wa.y * 0.5 + 0.5) * height;

    const wb = _b.copy(lb).applyMatrix4(node.matrixWorld).project(camera);
    if (wb.z > 1 || wb.z < -1) continue;
    const bx = (wb.x * 0.5 + 0.5) * width;
    const by = (-wb.y * 0.5 + 0.5) * height;

    const closest = closestOnSegment(pointer.x, pointer.y, ax, ay, bx, by);
    if (closest.distance < bestDist) {
      bestDist = closest.distance;
      _wa.copy(la).applyMatrix4(node.matrixWorld);
      _wb.copy(lb).applyMatrix4(node.matrixWorld);
      best = {
        index: i,
        a: la.clone(),
        b: lb.clone(),
        length: _wa.distanceTo(_wb),
        point: _wa.clone().lerp(_wb, closest.t),
      };
    }
  }
  return best;
}

export function pickVertex(
  vertices: THREE.Vector3[],
  node: THREE.Object3D,
  camera: THREE.Camera,
  width: number,
  height: number,
  pointer: { x: number; y: number },
  threshold = 10,
): { index: number; local: THREE.Vector3; world: THREE.Vector3 } | null {
  node.updateWorldMatrix(true, false);
  camera.updateMatrixWorld();
  let best: { index: number; local: THREE.Vector3; world: THREE.Vector3 } | null = null;
  let bestDist = threshold;

  for (let i = 0; i < vertices.length; i++) {
    const local = vertices[i];
    _a.copy(local).applyMatrix4(node.matrixWorld).project(camera);
    if (_a.z > 1 || _a.z < -1) continue;
    const sx = (_a.x * 0.5 + 0.5) * width;
    const sy = (-_a.y * 0.5 + 0.5) * height;
    const dist = Math.hypot(sx - pointer.x, sy - pointer.y);
    if (dist < bestDist) {
      bestDist = dist;
      const world = local.clone().applyMatrix4(node.matrixWorld);
      best = { index: i, local: local.clone(), world };
    }
  }
  return best;
}

function closestOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { distance: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq < 1e-9) return { distance: Math.hypot(px - ax, py - ay), t: 0 };
  let t = ((px - ax) * dx + (py - ay) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  return { distance: Math.hypot(px - (ax + dx * t), py - (ay + dy * t)), t };
}

/** 子元素高亮层：在场景中跟随父对象的世界矩阵，几何使用对象本地坐标 */
export class SubElementOverlay {
  readonly root = new THREE.Group();
  private selected = new Set<THREE.Object3D>();

  constructor(scene: THREE.Scene) {
    this.root.name = 'SubElementOverlay';
    scene.add(this.root);
  }

  follow(matrixWorld: THREE.Matrix4): void {
    this.root.matrix.copy(matrixWorld);
    this.root.matrix.decompose(this.root.position, this.root.quaternion, this.root.scale);
  }

  showFace(positions: number[]): void {
    this.clear();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshBasicMaterial({
      color: 0x4b8bff,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 980;
    mesh.raycast = () => undefined;
    this.root.add(mesh);
    this.selected.add(mesh);
  }

  showEdge(a: THREE.Vector3, b: THREE.Vector3, radius: number): void {
    this.clear();
    const direction = b.clone().sub(a);
    const length = direction.length();
    if (length < 1e-6) return;
    const geometry = new THREE.CylinderGeometry(radius, radius, length, 12, 1);
    const material = new THREE.MeshBasicMaterial({
      color: 0x45e0ff,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.95,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    mesh.renderOrder = 990;
    mesh.raycast = () => undefined;
    this.root.add(mesh);
    this.selected.add(mesh);
  }

  showVertex(position: THREE.Vector3, radius: number): void {
    this.clear();
    const geometry = new THREE.SphereGeometry(radius, 18, 14);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    mesh.renderOrder = 995;
    mesh.raycast = () => undefined;
    this.root.add(mesh);
    this.selected.add(mesh);
  }

  clear(): void {
    for (const child of [...this.root.children]) {
      this.root.remove(child);
      child.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => m.dispose());
        }
      });
    }
    this.selected.clear();
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
  }
}
