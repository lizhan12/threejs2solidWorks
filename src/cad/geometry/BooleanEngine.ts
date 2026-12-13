import * as THREE from 'three';
import {
  ADDITION,
  Brush,
  Evaluator,
  INTERSECTION,
  SUBTRACTION,
} from 'three-bvh-csg';
import { CADDocument } from '../model/CADDocument';
import { CADObject, GeometryDefinition } from '../model/types';
import { ObjectRenderer } from '../../renderer/ObjectRenderer';
import { GeometryFactory } from './GeometryFactory';

export type BooleanOp = 'union' | 'subtract' | 'intersect';

export interface BooleanResult {
  geometry: GeometryDefinition;
  name: string;
  triangles: number;
  /** 结果几何在世界空间的包围盒中心（对象枢轴） */
  center: [number, number, number];
}

let meshRevision = 0;

/**
 * 阶段 8 的网格布尔运算（实验性）。
 *
 * 使用 three-bvh-csg 在渲染网格上求并 / 差 / 交，结果保存为 mesh 对象。
 * 这不是 OCCT B-Rep：结果是固定的三角网格，不能再用尺寸参数重建。
 * 可对基本体、组合后的实体、上一次布尔结果以及面拉伸生成的棱柱继续运算。
 */
export class BooleanEngine {
  private evaluator = new Evaluator();

  constructor(
    private doc: CADDocument,
    private objects: ObjectRenderer,
  ) {
    // 默认还会处理 uv；布尔结果网格不保存 uv，避免拿它继续运算时取到 undefined
    this.evaluator.attributes = ['position', 'normal'];
    this.evaluator.useGroups = false;
    this.evaluator.consolidateMaterials = true;
  }

  evaluate(ids: string[], op: BooleanOp): BooleanResult | null {
    if (ids.length < 2) return null;
    const objs = ids.map((id) => this.doc.get(id));
    if (objs.some((o) => !o || o.type === 'group' || !o.geometry)) return null;
    const solids = objs as CADObject[];

    const brushes: Brush[] = [];
    try {
      let current = this.makeBrush(solids[0], 0);
      if (!current) return null;
      brushes.push(current);

      const operation =
        op === 'union' ? ADDITION : op === 'subtract' ? SUBTRACTION : INTERSECTION;

      for (let i = 1; i < solids.length; i++) {
        const next = this.makeBrush(solids[i], i);
        if (!next) return null;
        brushes.push(next);
        current = this.evaluator.evaluate(current, next, operation);
        brushes.push(current);
      }

      const base = op === 'union' ? 'Union' : op === 'subtract' ? 'Difference' : 'Intersection';
      return this.brushToResult(current, base);
    } catch (err) {
      console.error('布尔运算失败', err);
      return null;
    } finally {
      this.disposeBrushes(brushes);
    }
  }

  /** 用一个外部世界坐标网格（例如面拉伸棱柱）与对象做并 / 差 */
  evaluateWithExtraGeometry(
    objectId: string,
    extraGeometry: THREE.BufferGeometry,
    op: 'union' | 'subtract',
    baseName = 'Mesh',
  ): BooleanResult | null {
    const obj = this.doc.get(objectId);
    if (!obj || obj.type === 'group' || !obj.geometry) return null;
    const brushes: Brush[] = [];
    try {
      const objectBrush = this.makeBrush(obj, 0);
      if (!objectBrush) return null;
      brushes.push(objectBrush);

      const extraBrush = new Brush(extraGeometry.clone(), new THREE.MeshStandardMaterial());
      extraBrush.geometry.translate(0.002, 0.0013, 0.0007);
      extraBrush.updateMatrixWorld(true);
      brushes.push(extraBrush);

      const result = this.evaluator.evaluate(
        objectBrush,
        extraBrush,
        op === 'union' ? ADDITION : SUBTRACTION,
      );
      brushes.push(result);
      return this.brushToResult(result, baseName);
    } catch (err) {
      console.error('面拉伸布尔失败', err);
      return null;
    } finally {
      this.disposeBrushes(brushes);
    }
  }

  private brushToResult(brush: Brush, baseName: string): BooleanResult | null {
    const geometry = brush.geometry;
    const position = geometry.getAttribute('position');
    if (!position || position.count === 0) return null;

    const positions = Array.from(position.array as ArrayLike<number>);
    if (positions.length < 9) return null;
    if (!positions.every((v) => Number.isFinite(v))) return null;

    // 计算世界包围盒中心，并把几何平移到局部原点；对象枢轴放在该中心
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i + 2 < positions.length; i += 3) {
      minX = Math.min(minX, positions[i]);
      maxX = Math.max(maxX, positions[i]);
      minY = Math.min(minY, positions[i + 1]);
      maxY = Math.max(maxY, positions[i + 1]);
      minZ = Math.min(minZ, positions[i + 2]);
      maxZ = Math.max(maxZ, positions[i + 2]);
    }
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const centerZ = (minZ + maxZ) / 2;
    for (let i = 0; i + 2 < positions.length; i += 3) {
      positions[i] -= centerX;
      positions[i + 1] -= centerY;
      positions[i + 2] -= centerZ;
    }

    const indexAttr = geometry.getIndex();
    const index = indexAttr ? Array.from(indexAttr.array as ArrayLike<number>) : undefined;

    let normals: number[] = [];
    const normalAttr = geometry.getAttribute('normal');
    if (normalAttr && normalAttr.array.length === positions.length) {
      normals = Array.from(normalAttr.array as ArrayLike<number>);
    } else {
      const tmp = new THREE.BufferGeometry();
      tmp.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      if (index) tmp.setIndex(index);
      tmp.computeVertexNormals();
      normals = Array.from(tmp.getAttribute('normal').array as ArrayLike<number>);
      tmp.dispose();
    }

    const triangles = Math.floor(index ? index.length / 3 : positions.length / 9);
    if (triangles <= 0) return null;

    meshRevision += 1;
    return {
      geometry: {
        type: 'mesh',
        parameters: {
          triangles,
          vertices: positions.length / 3,
          meshRevision,
        },
        mesh: { positions, normals, index },
      },
      name: this.uniqueName(baseName),
      triangles,
      center: [centerX, centerY, centerZ],
    };
  }

  /**
   * jitterIndex > 0 时给几何加一个微米级偏移，打破与其它操作数的精确共面。
   * three-bvh-csg 在共面（例如圆柱底面与盒子底面同高）时会产生大量碎片三角形，
   * 偏移 2µm 在 mm 精度下不可见，但能避免三角形爆炸。
   */
  private makeBrush(obj: CADObject, jitterIndex = 0): Brush | null {
    if (!obj.geometry || obj.type === 'group') return null;
    const node = this.objects.nodeFor(obj.id);
    if (!node) return null;
    node.updateWorldMatrix(true, true);

    const geometry = GeometryFactory.create(obj.geometry);
    const position = geometry.getAttribute('position');
    if (!position || position.count === 0) {
      geometry.dispose();
      return null;
    }
    // 把对象的世界变换烘焙进几何，Brush 本身保持单位矩阵；结果因此直接是世界坐标
    geometry.applyMatrix4(node.matrixWorld);
    if (jitterIndex > 0) {
      geometry.translate(jitterIndex * 0.002, jitterIndex * 0.0013, jitterIndex * 0.0007);
    }
    ensureOutwardGeometry(geometry);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const material = new THREE.MeshStandardMaterial();
    const brush = new Brush(geometry, material);
    brush.updateMatrixWorld(true);
    return brush;
  }

  private disposeBrushes(brushes: Brush[]): void {
    for (const brush of brushes) {
      brush.geometry?.dispose();
      const material = brush.material;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material?.dispose();
    }
  }

  private uniqueName(base: string): string {
    let max = 0;
    for (const obj of this.doc.all()) {
      const m = obj.name.match(new RegExp(`^${base}(\\d+)$`));
      if (m) max = Math.max(max, Number(m[1]));
    }
    return `${base}${String(max + 1).padStart(3, '0')}`;
  }
}

/**
 * CSG 需要封闭且外向的三角形绕序。镜像/导入网格可能带来负行列式或反面几何，
 * 会让并集表现得像差集。这里用有符号体积检查，必要时翻转绕序与法线。
 */
function ensureOutwardGeometry(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position');
  if (!position) return;
  const index = geometry.getIndex();
  const triangleCount = Math.floor((index ? index.count : position.count) / 3);
  if (triangleCount <= 0) return;

  let signedVolume = 0;
  const ax = new THREE.Vector3();
  const bx = new THREE.Vector3();
  const cx = new THREE.Vector3();
  for (let t = 0; t < triangleCount; t++) {
    const ia = index ? index.getX(t * 3) : t * 3;
    const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    ax.fromBufferAttribute(position, ia);
    bx.fromBufferAttribute(position, ib);
    cx.fromBufferAttribute(position, ic);
    signedVolume += ax.dot(bx.clone().cross(cx)) / 6;
  }
  if (!Number.isFinite(signedVolume) || Math.abs(signedVolume) < 1e-6 || signedVolume > 0) {
    return;
  }

  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');

  if (index) {
    const array = index.array;
    for (let i = 0; i + 2 < array.length; i += 3) {
      const tmp = array[i + 1];
      array[i + 1] = array[i + 2];
      array[i + 2] = tmp;
    }
    index.needsUpdate = true;
  } else {
    const count = Math.floor(position.count / 3);
    const swapAttr = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, a: number, b: number) => {
      for (let k = 0; k < attr.itemSize; k++) {
        const tmp = attr.getComponent(a, k);
        attr.setComponent(a, k, attr.getComponent(b, k));
        attr.setComponent(b, k, tmp);
      }
    };
    for (let t = 0; t < count; t++) {
      const a = t * 3 + 1;
      const b = t * 3 + 2;
      swapAttr(position, a, b);
      if (normal) swapAttr(normal, a, b);
      if (uv) swapAttr(uv, a, b);
    }
    position.needsUpdate = true;
    if (normal) normal.needsUpdate = true;
    if (uv) uv.needsUpdate = true;
  }

  if (normal) {
    // 仅当现有法向与翻转后的外法向相反时才取反（镜像几何经 applyMatrix4 后法向本就朝外，不应再取反）
    let dotSum = 0;
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const gNorm = new THREE.Vector3();
    const vNorm = new THREE.Vector3();
    const triTotal = index ? Math.floor(index.count / 3) : Math.floor(position.count / 3);
    for (let t = 0; t < triTotal; t++) {
      const ia = index ? index.getX(t * 3) : t * 3;
      const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      ax.fromBufferAttribute(position, ia);
      bx.fromBufferAttribute(position, ib);
      cx.fromBufferAttribute(position, ic);
      gNorm.crossVectors(ab.subVectors(bx, ax), ac.subVectors(cx, ax));
      if (gNorm.lengthSq() < 1e-12) continue;
      vNorm.fromBufferAttribute(normal, ia);
      dotSum += gNorm.dot(vNorm);
    }
    if (dotSum < 0) {
      for (let i = 0; i < normal.count * 3; i++) {
        normal.array[i] = -(normal.array[i] as number);
      }
      normal.needsUpdate = true;
    }
  } else {
    geometry.computeVertexNormals();
  }
}
