import * as THREE from 'three';
import { CADDocument } from '../model/CADDocument';
import { AssemblyConstraint } from '../model/types';
import { ObjectRenderer } from '../../renderer/ObjectRenderer';

/**
 * 轻量装配约束求解器。
 *
 * 约束以对象的世界包围盒中心为基准（尚未接入 B-Rep 的面 / 轴拓扑）：
 *   - fixed：把对象标记为不动
 *   - coincident：两个中心重合
 *   - concentric：X/Z 对齐（保持 Y 高度）
 *   - distance：沿世界 X/Y/Z 轴保持中心距
 *
 * 采用 Gauss-Seidel 式迭代：每条约束优先移动 B，B 被固定时移动 A，
 * 多次迭代处理简单链式约束。它不处理旋转约束，也不做冲突检测。
 */
export class AssemblySolver {
  constructor(
    private doc: CADDocument,
    private objects: ObjectRenderer,
  ) {}

  solve(iterations = 12): boolean {
    const constraints = this.doc.constraints;
    if (!constraints.length) return false;

    const fixed = new Set<string>();
    for (const c of constraints) {
      if (c.type === 'fixed') fixed.add(c.objectA);
    }
    for (const obj of this.doc.all()) {
      if (this.doc.isLockedInHierarchy(obj.id)) fixed.add(obj.id);
    }

    let anyMoved = false;
    for (let i = 0; i < iterations; i++) {
      let moved = false;
      for (const c of constraints) {
        if (this.apply(c, fixed)) moved = true;
      }
      if (!moved) break;
      anyMoved = true;
    }
    if (anyMoved) this.objects.sync(this.doc);
    return anyMoved;
  }

  private apply(c: AssemblyConstraint, fixed: Set<string>): boolean {
    if (c.type === 'fixed') return false;
    const a = this.doc.get(c.objectA);
    const b = c.objectB ? this.doc.get(c.objectB) : null;
    if (!a || !b) return false;
    if (fixed.has(a.id) && fixed.has(b.id)) return false;

    const pa = this.doc.worldPosition(a.id);
    const pb = this.doc.worldPosition(b.id);
    const axisIndex = c.axis === 'x' ? 0 : c.axis === 'y' ? 1 : c.axis === 'z' ? 2 : -1;

    // 默认移动 B；B 被固定时移动 A
    if (!fixed.has(b.id)) {
      const target = pb.clone();
      if (c.type === 'coincident') {
        target.copy(pa);
      } else if (c.type === 'concentric') {
        target.x = pa.x;
        target.z = pa.z;
      } else if (c.type === 'distance') {
        if (axisIndex < 0) return false;
        target.setComponent(axisIndex, pa.getComponent(axisIndex) + (c.value ?? 0));
      }
      const delta = target.sub(pb);
      if (delta.lengthSq() < 1e-8) return false;
      this.doc.translateWorld(b.id, delta);
      return true;
    }

    const target = pa.clone();
    if (c.type === 'coincident') {
      target.copy(pb);
    } else if (c.type === 'concentric') {
      target.x = pb.x;
      target.z = pb.z;
    } else if (c.type === 'distance') {
      if (axisIndex < 0) return false;
      target.setComponent(axisIndex, pb.getComponent(axisIndex) - (c.value ?? 0));
    }
    const delta = target.sub(pa);
    if (delta.lengthSq() < 1e-8) return false;
    this.doc.translateWorld(a.id, delta);
    return true;
  }
}
