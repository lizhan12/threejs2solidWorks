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
      let current = this.makeBrush(solids[0]);
      if (!current) return null;
      brushes.push(current);

      const operation =
        op === 'union' ? ADDITION : op === 'subtract' ? SUBTRACTION : INTERSECTION;

      for (let i = 1; i < solids.length; i++) {
        const next = this.makeBrush(solids[i]);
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
      const objectBrush = this.makeBrush(obj);
      if (!objectBrush) return null;
      brushes.push(objectBrush);

      const extraBrush = new Brush(extraGeometry.clone(), new THREE.MeshStandardMaterial());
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
    };
  }

  private makeBrush(obj: CADObject): Brush | null {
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
