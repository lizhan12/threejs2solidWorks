import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

export interface GuideTarget {
  center: THREE.Vector3;
  size: THREE.Vector3;
  name: string;
}

const AXIS_COLORS = [0xe5645c, 0x5fc47a, 0x5b8def] as const;
const MOVING_COLOR = 0xffb454;
const ALIGN_COLOR = 0x36d399;

/**
 * 中心线对齐参考线：
 * - 拖动时显示附近物体的 X/Y/Z 中心线
 * - 运动物体中心落在某条目标中心线上（另外两个轴在容差内）时高亮
 * - 只用于视觉参考，不参与拾取或吸附结果
 */
export class AlignmentGuides {
  readonly root = new THREE.Group();
  private labelEl: HTMLDivElement;
  private label: CSS2DObject;
  private content: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene) {
    this.root.name = 'AlignmentGuides';
    this.root.visible = false;
    scene.add(this.root);
    this.root.traverse((o) => (o.raycast = () => undefined));

    this.labelEl = document.createElement('div');
    this.labelEl.className = 'guide-label';
    this.label = new CSS2DObject(this.labelEl);
    this.label.visible = false;
    this.root.add(this.label);
  }

  show(
    movingCenter: THREE.Vector3,
    movingSize: THREE.Vector3,
    targets: GuideTarget[],
    tolerance: number,
  ): void {
    this.clearContent();
    this.root.visible = true;

    // 运动物体自身的中心线，只画一次
    const movingLineLength = axisLength(movingSize, movingSize, 1.15, 60);
    for (const axis of [0, 1, 2] as const) {
      this.addAxisLine(movingCenter, axis, movingLineLength * 0.4, MOVING_COLOR, 0.32, true);
    }

    let alignedLabel: { position: THREE.Vector3; text: string } | null = null;

    for (const target of targets) {
      const targetLineLength = axisLength(target.size, movingSize, 1.8, 100);
      const targetMarkerRadius = markerRadius(target.size);

      for (const axis of [0, 1, 2] as const) {
        this.addAxisLine(target.center, axis, targetLineLength * 0.55, AXIS_COLORS[axis], 0.36, true);
      }

      let hasDualAxisAlign = false;
      for (const axis of [0, 1, 2] as const) {
        const a = (axis + 1) % 3;
        const b = (axis + 2) % 3;
        const aligned =
          Math.abs(movingCenter.getComponent(a) - target.center.getComponent(a)) <= tolerance &&
          Math.abs(movingCenter.getComponent(b) - target.center.getComponent(b)) <= tolerance;
        if (!aligned) continue;
        hasDualAxisAlign = true;

        const span =
          Math.abs(movingCenter.getComponent(axis) - target.center.getComponent(axis)) +
          targetLineLength * 0.8 +
          160;
        const mid = target.center.clone().lerp(movingCenter, 0.5);
        this.addAxisLine(mid, axis, span / 2, ALIGN_COLOR, 0.95, false);
        this.addMarker(target.center, targetMarkerRadius * 0.8);
        this.addMarker(movingCenter, targetMarkerRadius * 0.8);
        if (!alignedLabel) {
          const axisLabel = axis === 0 ? 'X' : axis === 1 ? 'Y' : 'Z';
          alignedLabel = {
            position: mid.add(new THREE.Vector3(0, targetMarkerRadius * 3, 0)),
            text: `${target.name} · 中心线对齐（${axisLabel}）`,
          };
        }
      }

      // 单轴中心对齐（例如不同高度的物体同在地面上，只对齐了 X 或 Z 中心）
      if (!hasDualAxisAlign) {
        for (const matchedAxis of [0, 1, 2] as const) {
          if (Math.abs(movingCenter.getComponent(matchedAxis) - target.center.getComponent(matchedAxis)) > tolerance) {
            continue;
          }
          // 找剩余两个轴里距离更大的那个方向画参考连接线
          const otherA = ((matchedAxis + 1) % 3) as 0 | 1 | 2;
          const otherB = ((matchedAxis + 2) % 3) as 0 | 1 | 2;
          const distA = Math.abs(movingCenter.getComponent(otherA) - target.center.getComponent(otherA));
          const distB = Math.abs(movingCenter.getComponent(otherB) - target.center.getComponent(otherB));
          const lineAxis = distA >= distB ? otherA : otherB;
          const projectedTarget = movingCenter.clone();
          projectedTarget.setComponent(lineAxis, target.center.getComponent(lineAxis));
          const span = Math.max(distA, distB) + targetLineLength * 0.6 + 120;
          const mid = projectedTarget.clone().lerp(movingCenter, 0.5);
          this.addAxisLine(mid, lineAxis, span / 2, ALIGN_COLOR, 0.8, false);
          this.addMarker(movingCenter, targetMarkerRadius * 0.7);
          if (!alignedLabel) {
            const axisLabel = matchedAxis === 0 ? 'X' : matchedAxis === 1 ? 'Y' : 'Z';
            alignedLabel = {
              position: mid.add(new THREE.Vector3(0, targetMarkerRadius * 3, 0)),
              text: `${target.name} · ${axisLabel} 中心对齐`,
            };
          }
        }
      }
    }

    if (alignedLabel) {
      this.labelEl.textContent = alignedLabel.text;
      this.label.position.copy(alignedLabel.position);
      this.label.visible = true;
    }
  }

  private addAxisLine(
    center: THREE.Vector3,
    axis: 0 | 1 | 2,
    halfLength: number,
    color: number,
    opacity: number,
    dashed: boolean,
  ): void {
    const a = center.clone();
    const b = center.clone();
    a.setComponent(axis, a.getComponent(axis) - halfLength);
    b.setComponent(axis, b.getComponent(axis) + halfLength);
    const geometry = new THREE.BufferGeometry().setFromPoints([a, b]);
    const material = dashed
      ? new THREE.LineDashedMaterial({
          color,
          dashSize: 8,
          gapSize: 6,
          transparent: true,
          opacity,
          depthTest: false,
          depthWrite: false,
        })
      : new THREE.LineBasicMaterial({
          color,
          transparent: true,
          opacity,
          depthTest: false,
          depthWrite: false,
        });
    const line = new THREE.Line(geometry, material);
    if (dashed) line.computeLineDistances();
    line.renderOrder = 960;
    line.raycast = () => undefined;
    this.root.add(line);
    this.content.push(line);
  }

  private addMarker(position: THREE.Vector3, radius: number): void {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(1, radius), 12, 8),
      new THREE.MeshBasicMaterial({
        color: ALIGN_COLOR,
        depthTest: false,
        depthWrite: false,
      }),
    );
    mesh.position.copy(position);
    mesh.renderOrder = 961;
    mesh.raycast = () => undefined;
    this.root.add(mesh);
    this.content.push(mesh);
  }

  private clearContent(): void {
    for (const child of this.content) {
      this.root.remove(child);
      child.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => m.dispose());
        }
      });
    }
    this.content = [];
    this.label.visible = false;
  }

  clear(): void {
    this.clearContent();
    this.root.visible = false;
  }

  dispose(): void {
    this.clearContent();
    this.labelEl.remove();
    this.root.removeFromParent();
  }
}

function axisLength(a: THREE.Vector3, b: THREE.Vector3, factor: number, extra: number): number {
  return Math.max(a.x, a.y, a.z, b.x, b.y, b.z) * factor + extra;
}

function markerRadius(size: THREE.Vector3): number {
  return Math.max(1.2, Math.min(size.x, size.y, size.z) * 0.02);
}
