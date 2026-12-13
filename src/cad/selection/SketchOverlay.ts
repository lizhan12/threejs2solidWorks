import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

/**
 * 草图轮廓预览：在地面（y=0）上显示第一个点、矩形/圆轮廓与尺寸标签。
 */
export class SketchOverlay {
  readonly root = new THREE.Group();
  private labelEl: HTMLDivElement;
  private label: CSS2DObject;
  private content: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene) {
    this.root.name = 'SketchOverlay';
    this.root.visible = false;
    this.root.traverse((o) => (o.raycast = () => undefined));
    scene.add(this.root);

    this.labelEl = document.createElement('div');
    this.labelEl.className = 'sketch-label';
    this.label = new CSS2DObject(this.labelEl);
    this.label.visible = false;
    this.root.add(this.label);
  }

  showPoint(p: THREE.Vector3): void {
    this.clearContent();
    this.root.visible = true;
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(2.5, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x4b8bff, depthTest: false }),
    );
    marker.position.copy(p).setY(0.05);
    marker.renderOrder = 998;
    this.root.add(marker);
    this.content.push(marker);
    this.label.visible = false;
  }

  showRect(a: THREE.Vector3, b: THREE.Vector3): void {
    this.clearContent();
    this.root.visible = true;
    const y = 0.05;
    const points = [
      new THREE.Vector3(a.x, y, a.z),
      new THREE.Vector3(b.x, y, a.z),
      new THREE.Vector3(b.x, y, b.z),
      new THREE.Vector3(a.x, y, b.z),
    ];
    const geometry = new THREE.BufferGeometry().setFromPoints([...points, points[0]]);
    const line = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({ color: 0x4b8bff, depthTest: false }),
    );
    line.renderOrder = 999;
    this.root.add(line);
    this.content.push(line);

    const w = Math.abs(b.x - a.x);
    const d = Math.abs(b.z - a.z);
    this.setLabel(
      new THREE.Vector3((a.x + b.x) / 2, 8, (a.z + b.z) / 2),
      `${w.toFixed(1)} × ${d.toFixed(1)} mm`,
    );
  }

  showCircle(center: THREE.Vector3, radius: number): void {
    this.clearContent();
    this.root.visible = true;
    const y = 0.05;
    const points: THREE.Vector3[] = [];
    const segments = 64;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      points.push(
        new THREE.Vector3(center.x + Math.cos(a) * radius, y, center.z + Math.sin(a) * radius),
      );
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const line = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({ color: 0x4b8bff, depthTest: false }),
    );
    line.renderOrder = 999;
    this.root.add(line);
    this.content.push(line);
    this.setLabel(
      new THREE.Vector3(center.x, 8, center.z),
      `R ${radius.toFixed(1)} mm`,
    );
  }

  private setLabel(position: THREE.Vector3, text: string): void {
    this.labelEl.textContent = text;
    this.label.position.copy(position);
    this.label.visible = true;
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
