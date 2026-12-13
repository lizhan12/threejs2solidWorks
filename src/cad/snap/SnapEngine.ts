import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { CADDocument } from '../model/CADDocument';
import { CADObject, SNAP_LABEL, SNAP_PRIORITY, SnapType } from '../model/types';
import { ObjectRenderer } from '../../renderer/ObjectRenderer';
import { snapTo } from '../units/UnitSystem';

export interface SnapHit {
  position: THREE.Vector3;
  type: SnapType;
  objectId: string | null;
  screenDistance: number;
}

interface SnapCandidate {
  position: THREE.Vector3;
  type: SnapType;
  objectId: string | null;
  key: string;
}

interface MovingAnchor {
  position: THREE.Vector3;
  type: SnapType;
  key: string;
}

interface ScreenPoint {
  x: number;
  y: number;
}

export interface SnapOptions {
  gridStep: number;
  pixelThreshold: number;
  enabled: boolean;
}

/** 平移轴约束：吸附结果只允许落在给定的局部轴 / 平面上 */
export interface SnapConstraint {
  quaternion: THREE.Quaternion;
  mask: [boolean, boolean, boolean];
}

/** 由 TransformControls 的 axis 得到允许移动的局部轴 */
export function axisMask(axis: string | null): [boolean, boolean, boolean] {
  switch (axis) {
    case 'X':
      return [true, false, false];
    case 'Y':
      return [false, true, false];
    case 'Z':
      return [false, false, true];
    case 'XY':
      return [true, true, false];
    case 'YZ':
      return [false, true, true];
    case 'XZ':
      return [true, false, true];
    default:
      return [true, true, true];
  }
}

const MIN_PIXEL_THRESHOLD = 8;

/**
 * 吸附引擎（T08）。
 * 候选点 → 屏幕像素距离筛选 → 按优先级分组 → 组内取最近。
 * 附带视觉标记与吸附迟滞，避免候选点来回跳。
 */
export class SnapEngine {
  private marker: THREE.Group;
  private markerSphere: THREE.Mesh;
  private markerLabelEl: HTMLDivElement;
  private markerLabel: CSS2DObject;
  private candidates: SnapCandidate[] = [];
  private lastPairKey: string | null = null;

  constructor(
    private scene: THREE.Scene,
    private doc: CADDocument,
    private objects: ObjectRenderer,
    private getCamera: () => THREE.Camera,
    private getViewportSize: () => { width: number; height: number },
  ) {
    this.marker = new THREE.Group();
    this.marker.visible = false;

    this.markerSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshBasicMaterial({
        color: 0x36d399,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        opacity: 0.95,
      }),
    );
    this.markerSphere.renderOrder = 999;
    this.marker.add(this.markerSphere);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.7, 0.12, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0x36d399, depthTest: false, depthWrite: false }),
    );
    ring.renderOrder = 999;
    this.marker.add(ring);

    this.markerLabelEl = document.createElement('div');
    this.markerLabelEl.className = 'snap-label';
    this.markerLabel = new CSS2DObject(this.markerLabelEl);
    this.markerLabel.position.set(0, 0.8, 0);
    this.marker.add(this.markerLabel);
    this.marker.traverse((o) => (o.raycast = () => undefined));

    scene.add(this.marker);
  }

  /** 拖动开始时调用：把当前场景的静态候选缓存起来 */
  beginDrag(excludedIds: string[]): void {
    this.lastPairKey = null;
    this.buildCandidates(excludedIds);
  }

  endDrag(): void {
    this.hideMarker();
    this.lastPairKey = null;
  }

  invalidate(): void {
    this.candidates = [];
  }

  private buildCandidates(excludedIds: string[]): void {
    const excluded = new Set<string>();
    for (const id of excludedIds) {
      excluded.add(id);
      const obj = this.doc.get(id);
      if (!obj) continue;
      const collect = (o: CADObject) => {
        excluded.add(o.id);
        o.children.forEach((c) => {
          const child = this.doc.get(c);
          if (child) collect(child);
        });
      };
      collect(obj);
    }

    const candidates: SnapCandidate[] = [];
    for (const obj of this.doc.all()) {
      if (excluded.has(obj.id)) continue;
      if (!this.doc.isVisibleInHierarchy(obj.id)) continue;
      const node = this.objects.nodeFor(obj.id);
      if (!node) continue;
      node.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(node);
      if (box.isEmpty()) continue;

      const push = (pos: THREE.Vector3, type: SnapType, suffix: string) => {
        candidates.push({
          position: pos,
          type,
          objectId: obj.id,
          key: `${obj.id}:${type}:${suffix}`,
        });
      };

      const min = box.min;
      const max = box.max;
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());

      // 顶点（包围盒 8 角；实体本身也是从这些点围出）
      if (obj.type !== 'sphere') {
        let i = 0;
        for (const x of [min.x, max.x]) {
          for (const y of [min.y, max.y]) {
            for (const z of [min.z, max.z]) {
              push(new THREE.Vector3(x, y, z), 'vertex', `c${i++}`);
            }
          }
        }
      } else {
        // 球体用实际几何采样点更自然：上下两极 + 赤道 8 点
        const r = size.y / 2;
        push(new THREE.Vector3(center.x, max.y, center.z), 'vertex', 'top');
        push(new THREE.Vector3(center.x, min.y, center.z), 'vertex', 'bottom');
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          push(
            new THREE.Vector3(center.x + Math.cos(a) * r, center.y, center.z + Math.sin(a) * r),
            'vertex',
            `e${i}`,
          );
        }
      }

      // 边中点（包围盒 12 条边）
      const mx = center.x;
      const my = center.y;
      const mz = center.z;
      const edgeMids: Array<[number, number, number, string]> = [
        [mx, min.y, min.z, 'x0'], [mx, max.y, min.z, 'x1'],
        [mx, min.y, max.z, 'x2'], [mx, max.y, max.z, 'x3'],
        [min.x, my, min.z, 'y0'], [max.x, my, min.z, 'y1'],
        [min.x, my, max.z, 'y2'], [max.x, my, max.z, 'y3'],
        [min.x, min.y, mz, 'z0'], [max.x, min.y, mz, 'z1'],
        [min.x, max.y, mz, 'z2'], [max.x, max.y, mz, 'z3'],
      ];
      for (const [x, y, z, k] of edgeMids) push(new THREE.Vector3(x, y, z), 'midpoint', k);

      // 边上的 1/4、3/4 点（长方体的直边）
      if (obj.type === 'box' || obj.type === 'group') {
        let ei = 0;
        const axisWays: Array<[THREE.Vector3, THREE.Vector3]> = [
          [new THREE.Vector3(min.x, min.y, min.z), new THREE.Vector3(max.x, min.y, min.z)],
          [new THREE.Vector3(min.x, max.y, min.z), new THREE.Vector3(max.x, max.y, min.z)],
          [new THREE.Vector3(min.x, min.y, max.z), new THREE.Vector3(max.x, min.y, max.z)],
          [new THREE.Vector3(min.x, max.y, max.z), new THREE.Vector3(max.x, max.y, max.z)],
          [new THREE.Vector3(min.x, min.y, min.z), new THREE.Vector3(min.x, max.y, min.z)],
          [new THREE.Vector3(max.x, min.y, min.z), new THREE.Vector3(max.x, max.y, min.z)],
          [new THREE.Vector3(min.x, min.y, max.z), new THREE.Vector3(min.x, max.y, max.z)],
          [new THREE.Vector3(max.x, min.y, max.z), new THREE.Vector3(max.x, max.y, max.z)],
          [new THREE.Vector3(min.x, min.y, min.z), new THREE.Vector3(min.x, min.y, max.z)],
          [new THREE.Vector3(max.x, min.y, min.z), new THREE.Vector3(max.x, min.y, max.z)],
          [new THREE.Vector3(min.x, max.y, min.z), new THREE.Vector3(min.x, max.y, max.z)],
          [new THREE.Vector3(max.x, max.y, min.z), new THREE.Vector3(max.x, max.y, max.z)],
        ];
        for (const [a, b] of axisWays) {
          push(a.clone().lerp(b, 0.25), 'edge', `q${ei}_1`);
          push(a.clone().lerp(b, 0.75), 'edge', `q${ei}_2`);
          ei++;
        }
      }

      // 面中心（6 个）
      const faceCenters: Array<[number, number, number, string]> = [
        [max.x, center.y, center.z, '+x'], [min.x, center.y, center.z, '-x'],
        [center.x, max.y, center.z, '+y'], [center.x, min.y, center.z, '-y'],
        [center.x, center.y, max.z, '+z'], [center.x, center.y, min.z, '-z'],
      ];
      for (const [x, y, z, k] of faceCenters) push(new THREE.Vector3(x, y, z), 'face', k);

      // 几何中心
      push(center.clone(), 'center', 'o');
    }

    this.candidates = candidates;
  }

  /**
   * 找到最佳吸附点。
   *
   * 吸附的是“运动物体的包围盒特征点”，而不是物体原点：
   *   - 角点 ↔ 角点（顶点吸附）
   *   - 边中点 / 边四分点 ↔ 同类特征（边吸附）
   *   - 面心 ↔ 面心（面吸附）
   *   - 包围盒中心 ↔ 包围盒中心
   *
   * 两个长方体沿 X 拖动时，移动盒的右侧面会与目标盒的左侧面贴合，
   * 而不是把原点吸进目标内部。
   *
   * @param worldPos 当前枢轴位置（世界坐标，mm）
   * @param movingBox 运动物体（或所选对象整体）的世界包围盒
   */
  findSnap(
    worldPos: THREE.Vector3,
    pointer: { x: number; y: number },
    opts: SnapOptions,
    constraint?: SnapConstraint,
    movingBox?: THREE.Box3,
  ): SnapHit | null {
    void pointer;
    if (!opts.enabled) {
      this.hideMarker();
      return null;
    }

    const { width, height } = this.getViewportSize();
    const camera = this.getCamera();
    camera.updateMatrixWorld();
    const threshold = Math.max(MIN_PIXEL_THRESHOLD, opts.pixelThreshold);
    const mask = constraint?.mask ?? ([true, true, true] as [boolean, boolean, boolean]);
    const invQuat = constraint ? constraint.quaternion.clone().invert() : null;

    const box = movingBox && !movingBox.isEmpty() ? movingBox : new THREE.Box3(worldPos, worldPos);
    const anchors = createMovingAnchors(box);
    const anchorScreens = anchors.map((a) => this.projectPoint(a.position, camera, width, height));
    const candidateScreens = this.candidates.map((c) => this.projectPoint(c.position, camera, width, height));

    // 轴约束下，为每个运动特征点预计算“允许轴上每毫米对应的屏幕位移”。
    // 这样衡量的是沿拖动方向还差多少像素，而不是两个特征点在屏幕上的直线距离；
    // 二者在 X 轴拖动时差别很大——后者会被高度 / 深度的差异撑大，导致几乎吸不上。
    const axisBasis: Array<Array<ScreenPoint | null>> = [];
    if (constraint) {
      const localAxes = [
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 0, 1),
      ];
      const step = 10;
      for (const anchor of anchors) {
        const base = this.projectPoint(anchor.position, camera, width, height);
        const basis: Array<ScreenPoint | null> = [null, null, null];
        if (base) {
          for (let i = 0; i < 3; i++) {
            if (!mask[i]) continue;
            const worldAxis = localAxes[i].clone().applyQuaternion(constraint.quaternion);
            const moved = this.projectPoint(
              anchor.position.clone().addScaledVector(worldAxis, step),
              camera,
              width,
              height,
            );
            if (moved) basis[i] = { x: (moved.x - base.x) / step, y: (moved.y - base.y) / step };
          }
        }
        axisBasis.push(basis);
      }
    }

    const evaluate = (
      anchorIndex: number,
      anchor: MovingAnchor,
      anchorScreen: ScreenPoint,
      cand: SnapCandidate,
      candScreen: ScreenPoint,
    ): { delta: THREE.Vector3; gap: number } | null => {
      // 只做同类型特征吸附：角点→角点、面心→面心、边点→边点、中心→中心
      if (anchor.type !== cand.type) return null;

      const delta = cand.position.clone().sub(anchor.position);
      let gap: number;

      if (!constraint || !invQuat) {
        gap = Math.hypot(anchorScreen.x - candScreen.x, anchorScreen.y - candScreen.y);
      } else {
        const local = delta.applyQuaternion(invQuat);
        const basis = axisBasis[anchorIndex];
        let gx = 0;
        let gy = 0;
        for (let i = 0; i < 3; i++) {
          if (!mask[i]) {
            local.setComponent(i, 0);
            continue;
          }
          const b = basis[i];
          if (!b) return null;
          const v = local.getComponent(i);
          gx += b.x * v;
          gy += b.y * v;
        }
        delta.copy(local.applyQuaternion(constraint.quaternion));
        gap = Math.hypot(gx, gy);
      }
      return { delta, gap };
    };

    // 综合评分：以屏幕距离为主，类型优先级仅作轻量权重；
    // 中心对齐给予小幅加分，避免不同尺寸/形状物体的角点、四分点在接近中心时抢占吸附。
    const scoreOf = (type: SnapType, gap: number): number => {
      if (type === 'center') return gap - 2.0;
      return gap + SNAP_PRIORITY[type] * 0.6;
    };

    let best: (SnapHit & { key: string; score: number }) | null = null;

    for (let ai = 0; ai < anchors.length; ai++) {
      const anchor = anchors[ai];
      const aScreen = anchorScreens[ai];
      if (!aScreen) continue;
      for (let ci = 0; ci < this.candidates.length; ci++) {
        const cand = this.candidates[ci];
        if (anchor.type !== cand.type) continue;
        const cScreen = candidateScreens[ci];
        if (!cScreen) continue;
        const hit = evaluate(ai, anchor, aScreen, cand, cScreen);
        if (!hit || hit.gap > threshold) continue;
        const score = scoreOf(cand.type, hit.gap);
        if (!best || score < best.score - 1e-6) {
          best = {
            position: worldPos.clone().add(hit.delta),
            type: cand.type,
            objectId: cand.objectId,
            screenDistance: hit.gap,
            key: `${anchor.key}|${cand.key}`,
            score,
          };
        }
      }
    }

    // 迟滞：仅在没有明显更优的新候选（如更近的中心点）时保持上一次吸附，避免“卡死”在旧角点上
    if (this.lastPairKey) {
      const [anchorKey, candKey] = this.lastPairKey.split('|');
      const ai = anchors.findIndex((a) => a.key === anchorKey);
      const ci = this.candidates.findIndex((c) => c.key === candKey);
      if (ai >= 0 && ci >= 0 && anchorScreens[ai] && candidateScreens[ci]) {
        const cand = this.candidates[ci];
        const hit = evaluate(ai, anchors[ai], anchorScreens[ai]!, cand, candidateScreens[ci]!);
        if (hit && hit.gap <= threshold * 1.35) {
          const lastScore = scoreOf(cand.type, hit.gap);
          if (!best || lastScore <= best.score + 2.0) {
            this.showMarker(cand.position, cand.type, camera);
            return {
              position: worldPos.clone().add(hit.delta),
              type: cand.type,
              objectId: cand.objectId,
              screenDistance: hit.gap,
            };
          }
        }
      }
      this.lastPairKey = null;
    }

    if (best) {
      this.lastPairKey = best.key;
      // 标记画在目标特征点上（面心 / 角点 / 边中点 / 中心）
      const candKey = best.key.split('|')[1];
      const cand = this.candidates.find((c) => c.key === candKey);
      this.showMarker(cand ? cand.position : best.position, best.type, camera);
      return best;
    }

    // 多轴拖动（平面拖动 XY/XZ/YZ 或自由拖动）时，支持按单轴独立对齐目标物体中心：
    // 例如沿 XZ 平面拖动时，X 可先吸附到目标中心 X，Z 仍可自由移动或吸附到另一目标/网格。
    const enabledCount = (mask[0] ? 1 : 0) + (mask[1] ? 1 : 0) + (mask[2] ? 1 : 0);
    const centerAnchorIdx = anchors.findIndex((a) => a.type === 'center');
    if (enabledCount >= 2 && centerAnchorIdx >= 0) {
      const centerAnchor = anchors[centerAnchorIdx];
      const centerScreen = anchorScreens[centerAnchorIdx];
      const axisQuat = constraint ? constraint.quaternion : new THREE.Quaternion();
      const axisInvQuat = invQuat ?? new THREE.Quaternion();

      // 计算中心锚点沿每个允许轴的屏幕像素灵敏度
      let centerBasis: Array<ScreenPoint | null>;
      if (constraint) {
        centerBasis = axisBasis[centerAnchorIdx];
      } else {
        centerBasis = [null, null, null];
        if (centerScreen) {
          const step = 10;
          const unitAxes = [
            new THREE.Vector3(1, 0, 0),
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(0, 0, 1),
          ];
          for (let i = 0; i < 3; i++) {
            const moved = this.projectPoint(
              centerAnchor.position.clone().addScaledVector(unitAxes[i], step),
              camera,
              width,
              height,
            );
            if (moved) {
              centerBasis[i] = {
                x: (moved.x - centerScreen.x) / step,
                y: (moved.y - centerScreen.y) / step,
              };
            }
          }
        }
      }

      const localDelta = new THREE.Vector3(0, 0, 0);
      const axisSnapped: [boolean, boolean, boolean] = [false, false, false];
      let matchedCand: SnapCandidate | null = null;
      let bestAxisGap = Infinity;

      for (let i = 0; i < 3; i++) {
        if (!mask[i]) continue;
        const b = centerBasis[i];
        if (!b) continue;
        const pxPerMm = Math.hypot(b.x, b.y);
        if (pxPerMm < 1e-4) continue;

        let axisBestGap = Infinity;
        let axisBestLocalDelta = 0;
        let axisBestCand: SnapCandidate | null = null;

        for (let ci = 0; ci < this.candidates.length; ci++) {
          const cand = this.candidates[ci];
          if (cand.type !== 'center') continue;
          const diffLocal = cand.position
            .clone()
            .sub(centerAnchor.position)
            .applyQuaternion(axisInvQuat);
          const v = diffLocal.getComponent(i);
          const pxGap = Math.abs(v) * pxPerMm;
          if (pxGap <= threshold && pxGap < axisBestGap) {
            axisBestGap = pxGap;
            axisBestLocalDelta = v;
            axisBestCand = cand;
          }
        }

        if (axisBestCand) {
          localDelta.setComponent(i, axisBestLocalDelta);
          axisSnapped[i] = true;
          if (axisBestGap < bestAxisGap) {
            bestAxisGap = axisBestGap;
            matchedCand = axisBestCand;
          }
        }
      }

      if (matchedCand) {
        const worldDelta = localDelta.clone().applyQuaternion(axisQuat);
        const snappedPos = worldPos.clone().add(worldDelta);
        // 未对齐到中心的允许轴仍按网格步长吸附
        if (opts.gridStep > 0) {
          for (const i of [0, 1, 2] as const) {
            if (mask[i] && !axisSnapped[i]) {
              snappedPos.setComponent(i, snapTo(snappedPos.getComponent(i), opts.gridStep));
            }
          }
        }
        this.showMarker(matchedCand.position, 'center', camera);
        return {
          position: snappedPos,
          type: 'center',
          objectId: matchedCand.objectId,
          screenDistance: bestAxisGap,
        };
      }
    }

    // 兜底：网格吸附（对枢轴生效，同样遵守轴约束）
    if (opts.gridStep > 0) {
      const snapped = worldPos.clone();
      for (const i of [0, 1, 2] as const) {
        if (mask[i]) snapped.setComponent(i, snapTo(worldPos.getComponent(i), opts.gridStep));
      }
      this.showMarker(snapped, 'grid', camera);
      return {
        position: snapped,
        type: 'grid',
        objectId: null,
        screenDistance: 0,
      };
    }

    this.hideMarker();
    return null;
  }

  private projectPoint(
    pos: THREE.Vector3,
    camera: THREE.Camera,
    width: number,
    height: number,
  ): ScreenPoint | null {
    const p = pos.clone().project(camera);
    if (p.z > 1 || p.z < -1) return null;
    return {
      x: (p.x * 0.5 + 0.5) * width,
      y: (-p.y * 0.5 + 0.5) * height,
    };
  }

  private pixelDistance(
    pos: THREE.Vector3,
    camera: THREE.Camera,
    pointer: { x: number; y: number },
    width: number,
    height: number,
    scratch: THREE.Vector3,
  ): number {
    scratch.copy(pos).project(camera);
    if (scratch.z > 1 || scratch.z < -1) return Infinity;
    const sx = (scratch.x * 0.5 + 0.5) * width;
    const sy = (-scratch.y * 0.5 + 0.5) * height;
    return Math.hypot(sx - pointer.x, sy - pointer.y);
  }

  private showMarker(position: THREE.Vector3, type: SnapType, camera: THREE.Camera): void {
    this.marker.visible = true;
    this.marker.position.copy(position);
    this.markerLabelEl.textContent = SNAP_LABEL[type];
    this.markerLabelEl.dataset.type = type;
    const dist = camera.position.distanceTo(position);
    const scale = Math.max(0.7, dist * 0.0075);
    this.markerSphere.scale.setScalar(scale);
    const ring = this.marker.children[1] as THREE.Mesh;
    ring.scale.setScalar(scale);
    this.markerLabel.position.set(0, scale * 1.4, 0);
  }

  private hideMarker(): void {
    this.marker.visible = false;
  }

  dispose(): void {
    this.marker.removeFromParent();
    this.marker.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
  }
}

/** 运动物体包围盒的特征点：角点、边中点、边四分点、面心、中心 */
function createMovingAnchors(box: THREE.Box3): MovingAnchor[] {
  const min = box.min;
  const max = box.max;
  const center = box.getCenter(new THREE.Vector3());
  const out: MovingAnchor[] = [];
  const push = (x: number, y: number, z: number, type: SnapType, key: string) => {
    out.push({ position: new THREE.Vector3(x, y, z), type, key });
  };

  // 8 个角点
  let vi = 0;
  for (const x of [min.x, max.x]) {
    for (const y of [min.y, max.y]) {
      for (const z of [min.z, max.z]) {
        push(x, y, z, 'vertex', `v${vi++}`);
      }
    }
  }

  // 12 条边：中点 + 1/4、3/4 点
  const edges: Array<[THREE.Vector3, THREE.Vector3]> = [];
  const xs = [min.x, max.x];
  const ys = [min.y, max.y];
  const zs = [min.z, max.z];
  for (const y of ys) for (const z of zs) edges.push([new THREE.Vector3(min.x, y, z), new THREE.Vector3(max.x, y, z)]);
  for (const x of xs) for (const z of zs) edges.push([new THREE.Vector3(x, min.y, z), new THREE.Vector3(x, max.y, z)]);
  for (const x of xs) for (const y of ys) edges.push([new THREE.Vector3(x, y, min.z), new THREE.Vector3(x, y, max.z)]);

  let ei = 0;
  for (const [a, b] of edges) {
    const mid = a.clone().lerp(b, 0.5);
    push(mid.x, mid.y, mid.z, 'midpoint', `m${ei}`);
    const q1 = a.clone().lerp(b, 0.25);
    push(q1.x, q1.y, q1.z, 'edge', `e${ei}a`);
    const q3 = a.clone().lerp(b, 0.75);
    push(q3.x, q3.y, q3.z, 'edge', `e${ei}b`);
    ei++;
  }

  // 6 个面心
  const faceCenters: Array<[number, number, number, string]> = [
    [max.x, center.y, center.z, '+x'],
    [min.x, center.y, center.z, '-x'],
    [center.x, max.y, center.z, '+y'],
    [center.x, min.y, center.z, '-y'],
    [center.x, center.y, max.z, '+z'],
    [center.x, center.y, min.z, '-z'],
  ];
  for (const [x, y, z, k] of faceCenters) push(x, y, z, 'face', `f${k}`);

  // 包围盒中心
  push(center.x, center.y, center.z, 'center', 'o');

  return out;
}
