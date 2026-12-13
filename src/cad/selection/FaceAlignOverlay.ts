import * as THREE from 'three';

const MOVING_FACE_COLOR = 0xff9f43;
const TARGET_FACE_COLOR = 0x36d399;

/**
 * 面对齐工具的 3D 覆盖层：高亮显示已选的移动面（橙色）与目标参考面（绿色），并绘制法向箭头。
 */
export class FaceAlignOverlay {
  readonly root = new THREE.Group();
  private content: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene) {
    this.root.name = 'FaceAlignOverlay';
    this.root.visible = false;
    scene.add(this.root);
    this.root.traverse((o) => (o.raycast = () => undefined));
  }

  show(
    moving: { worldPositions: number[]; centroid: THREE.Vector3; normal: THREE.Vector3 } | null,
    target: { worldPositions: number[]; centroid: THREE.Vector3; normal: THREE.Vector3 } | null,
  ): void {
    this.clear();
    if (!moving && !target) return;
    this.root.visible = true;
    if (moving) this.addFaceHighlight(moving.worldPositions, moving.centroid, moving.normal, MOVING_FACE_COLOR);
    if (target) this.addFaceHighlight(target.worldPositions, target.centroid, target.normal, TARGET_FACE_COLOR);
  }

  private addFaceHighlight(
    worldPositions: number[],
    centroid: THREE.Vector3,
    normal: THREE.Vector3,
    color: number,
  ): void {
    if (worldPositions.length >= 9) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(worldPositions, 3));
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 970;
      mesh.raycast = () => undefined;
      this.root.add(mesh);
      this.content.push(mesh);
    }

    const dir = normal.clone().normalize();
    const arrowLen = 36;
    const arrow = new THREE.ArrowHelper(dir, centroid, arrowLen, color, 10, 6);
    arrow.traverse((o) => {
      o.renderOrder = 971;
      o.raycast = () => undefined;
      if (o instanceof THREE.Line || o instanceof THREE.Mesh) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          m.depthTest = false;
          m.depthWrite = false;
        });
      }
    });
    this.root.add(arrow);
    this.content.push(arrow);
  }

  clear(): void {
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
    this.root.visible = false;
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
  }
}
