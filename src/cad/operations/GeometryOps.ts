import * as THREE from 'three';
import { CADDocument } from '../model/CADDocument';
import { CADObject } from '../model/types';
import { ObjectRenderer } from '../../renderer/ObjectRenderer';

export type Axis = 'x' | 'y' | 'z';
export type AlignMode = 'min' | 'center' | 'max';

export interface MeasureResult {
  a: string;
  b: string;
  centerDistance: number;
  boxDistance: number;
}

/**
 * 常用几何操作（T10）：对齐、均匀分布、测量。
 * 全部基于世界包围盒计算，最终通过世界位移写回模型。
 */
export class GeometryOps {
  constructor(
    private doc: CADDocument,
    private objects: ObjectRenderer,
  ) {}

  private movable(ids: string[]): CADObject[] {
    return ids
      .map((id) => this.doc.get(id))
      .filter((o): o is CADObject => !!o && !this.doc.isLockedInHierarchy(o.id) && this.doc.isVisibleInHierarchy(o.id));
  }

  align(ids: string[], axis: Axis, mode: AlignMode): boolean {
    const objs = this.movable(ids);
    if (objs.length < 2) return false;
    const boxes = objs.map((o) => ({ obj: o, box: this.objects.getWorldBox(o.id) })).filter((b) => !!b.box) as Array<{
      obj: CADObject;
      box: THREE.Box3;
    }>;
    if (boxes.length < 2) return false;

    const union = new THREE.Box3();
    for (const { box } of boxes) union.union(box);
    const target = axisValue(union, axis, mode);

    let moved = false;
    for (const { obj, box } of boxes) {
      const delta = target - axisValue(box, axis, mode);
      if (Math.abs(delta) > 1e-6) {
        this.translateWorld(obj.id, axis, delta);
        moved = true;
      }
    }
    return moved;
  }

  /**
   * 均匀分布：首尾固定，优先让相邻物体的“边缘间隙”相等（不同尺寸也视觉均匀）。
   * 如果物体总宽超过首尾跨度，退化为按中心等距，避免出现负间隙/穿插。
   */
  distribute(ids: string[], axis: Axis): boolean {
    const objs = this.movable(ids);
    if (objs.length < 3) return false;
    const items = objs
      .map((o) => ({ obj: o, box: this.objects.getWorldBox(o.id) }))
      .filter((b) => !!b.box) as Array<{ obj: CADObject; box: THREE.Box3 }>;
    if (items.length < 3) return false;

    items.sort((a, b) => axisValue(a.box, axis, 'min') - axisValue(b.box, axis, 'min'));
    const first = items[0];
    const last = items[items.length - 1];
    const widths = items.map(
      (it) => axisValue(it.box, axis, 'max') - axisValue(it.box, axis, 'min'),
    );
    const span = axisValue(last.box, axis, 'max') - axisValue(first.box, axis, 'min');
    const totalWidth = widths.reduce((sum, w) => sum + w, 0);
    const gap = (span - totalWidth) / (items.length - 1);

    let moved = false;

    if (gap < 0) {
      // 放不下等间隙：退化为中心等距，至少保持排列整齐
      const firstCenter = axisValue(first.box, axis, 'center');
      const lastCenter = axisValue(last.box, axis, 'center');
      const step = (lastCenter - firstCenter) / (items.length - 1);
      for (let i = 1; i < items.length - 1; i++) {
        const it = items[i];
        const delta = firstCenter + step * i - axisValue(it.box, axis, 'center');
        if (Math.abs(delta) > 1e-6) {
          this.translateWorld(it.obj.id, axis, delta);
          moved = true;
        }
      }
      return moved;
    }

    // 首尾固定，按“累计宽度 + 等间隙”重新摆放中间对象
    let cursor = axisValue(first.box, axis, 'min');
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const delta = cursor - axisValue(it.box, axis, 'min');
      if (i > 0 && i < items.length - 1 && Math.abs(delta) > 1e-6) {
        this.translateWorld(it.obj.id, axis, delta);
        moved = true;
      }
      cursor += widths[i] + gap;
    }
    return moved;
  }

  measure(ids: string[]): MeasureResult | null {
    if (ids.length < 2) return null;
    const a = this.doc.get(ids[0]);
    const b = this.doc.get(ids[1]);
    if (!a || !b) return null;
    const ba = this.objects.getWorldBox(a.id);
    const bb = this.objects.getWorldBox(b.id);
    if (!ba || !bb) return null;
    return {
      a: a.name,
      b: b.name,
      centerDistance: ba.getCenter(new THREE.Vector3()).distanceTo(bb.getCenter(new THREE.Vector3())),
      boxDistance: ba.distanceToPoint(bb.getCenter(new THREE.Vector3())),
    };
  }

  private translateWorld(id: string, axis: Axis, delta: number): void {
    const v = new THREE.Vector3();
    v.setComponent(axis === 'x' ? 0 : axis === 'y' ? 1 : 2, delta);
    this.doc.translateWorld(id, v);
  }
}

function axisValue(box: THREE.Box3, axis: Axis, mode: AlignMode): number {
  if (axis === 'x') {
    if (mode === 'min') return box.min.x;
    if (mode === 'max') return box.max.x;
    return (box.min.x + box.max.x) / 2;
  }
  if (axis === 'y') {
    if (mode === 'min') return box.min.y;
    if (mode === 'max') return box.max.y;
    return (box.min.y + box.max.y) / 2;
  }
  if (mode === 'min') return box.min.z;
  if (mode === 'max') return box.max.z;
  return (box.min.z + box.max.z) / 2;
}
