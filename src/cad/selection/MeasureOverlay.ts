import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

/** 世界坐标测量覆盖层：端点、连线与距离标签 */
export class MeasureOverlay {
  readonly root = new THREE.Group();
  private labelEl: HTMLDivElement;
  private label: CSS2DObject;

  constructor(scene: THREE.Scene) {
    this.root.name = 'MeasureOverlay';
    this.root.visible = false;
    scene.add(this.root);

    this.labelEl = document.createElement('div');
    this.labelEl.className = 'measure-label';
    this.label = new CSS2DObject(this.labelEl);
    this.label.visible = false;
    this.label.center.set(0.5, 1.4);
    this.root.add(this.label);
  }

  show(
    points: THREE.Vector3[],
    radius: number,
    labelText?: string,
    guides: Array<{ a: THREE.Vector3; b: THREE.Vector3; color: number }> = [],
  ): void {
    this.clearContent();
    this.root.visible = true;

    for (const guide of guides) {
      const geometry = new THREE.BufferGeometry().setFromPoints([guide.a, guide.b]);
      const material = new THREE.LineDashedMaterial({
        color: guide.color,
        dashSize: 10,
        gapSize: 7,
        transparent: true,
        opacity: 0.8,
        depthTest: false,
        depthWrite: false,
      });
      const line = new THREE.Line(geometry, material);
      line.computeLineDistances();
      line.renderOrder = 996;
      line.raycast = () => undefined;
      this.root.add(line);
    }

    for (const p of points) {
      const geometry = new THREE.SphereGeometry(radius, 16, 12);
      const material = new THREE.MeshBasicMaterial({
        color: 0xffd166,
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(p);
      mesh.renderOrder = 998;
      mesh.raycast = () => undefined;
      this.root.add(mesh);
    }

    if (points.length >= 2) {
      const geometry = new THREE.BufferGeometry().setFromPoints([points[0], points[1]]);
      const material = new THREE.LineBasicMaterial({
        color: 0xffd166,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        opacity: 0.95,
      });
      const line = new THREE.Line(geometry, material);
      line.renderOrder = 997;
      line.raycast = () => undefined;
      this.root.add(line);

      if (labelText) {
        this.labelEl.textContent = labelText;
        this.label.position.copy(points[0]).add(points[1]).multiplyScalar(0.5);
        this.label.visible = true;
        if (this.label.parent !== this.root) this.root.add(this.label);
      }
    }
  }

  clear(): void {
    this.clearContent();
    this.root.visible = false;
  }

  private clearContent(): void {
    this.label.visible = false;
    for (const child of [...this.root.children]) {
      if (child === this.label) continue;
      this.root.remove(child);
      child.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => m.dispose());
        }
      });
    }
  }

  dispose(): void {
    this.clearContent();
    this.labelEl.remove();
    this.root.removeFromParent();
  }
}
