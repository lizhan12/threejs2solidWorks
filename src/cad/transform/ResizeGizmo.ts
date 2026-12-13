import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { CADDocument } from '../model/CADDocument';
import { CADObject } from '../model/types';
import { GeometryFactory } from '../geometry/GeometryFactory';
import { ObjectRenderer } from '../../renderer/ObjectRenderer';

export interface ResizeHandleInfo {
  objectId: string;
  axis: 0 | 1 | 2;
  dir: 1 | -1;
  size: number;
  center: THREE.Vector3;
  axisWorld: THREE.Vector3;
}

const AXIS_COLORS = [0xe25b5b, 0x62c46f, 0x5b8def];

/**
 * 自定义尺寸手柄（T07）。
 * 六面手柄沿物体局部轴拖动，改的是几何参数，并保持对侧面不动。
 */
export class ResizeGizmo {
  readonly root: THREE.Group;
  private handles: THREE.Mesh[] = [];
  private labels: CSS2DObject[] = [];
  private labelEls: HTMLDivElement[] = [];
  private currentId: string | null = null;
  private enabled = false;

  constructor(
    scene: THREE.Scene,
    private doc: CADDocument,
    private objects: ObjectRenderer,
  ) {
    this.root = new THREE.Group();
    this.root.name = 'ResizeGizmo';
    scene.add(this.root);

    for (let axis = 0; axis < 3; axis++) {
      for (const dir of [-1, 1] as const) {
        const mesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(1, 0),
          new THREE.MeshBasicMaterial({
            color: AXIS_COLORS[axis],
            depthTest: false,
            depthWrite: false,
            transparent: true,
            opacity: 0.92,
          }),
        );
        mesh.renderOrder = 1000;
        mesh.userData.resizeHandle = { axis, dir };
        this.root.add(mesh);
        this.handles.push(mesh);
      }
    }

    for (let i = 0; i < 3; i++) {
      const el = document.createElement('div');
      el.className = 'dim-label';
      const obj = new CSS2DObject(el);
      this.root.add(obj);
      this.labels.push(obj);
      this.labelEls.push(el);
    }

    this.root.traverse((o) => {
      if (o instanceof CSS2DObject) return;
      // CSS2D 子对象不参与拾取
    });
    this.root.visible = false;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.refreshVisibility();
  }

  attach(id: string | null): void {
    this.currentId = id;
    this.refreshVisibility();
  }

  private canShow(obj: import('../model/types').CADObject | undefined): boolean {
    if (!this.enabled || !obj) return false;
    if (obj.type === 'group' || obj.type === 'mesh') return false;
    if (!this.doc.isVisibleInHierarchy(obj.id) || this.doc.isLockedInHierarchy(obj.id)) return false;
    return true;
  }

  private refreshVisibility(): void {
    const obj = this.doc.get(this.currentId);
    this.root.visible = this.canShow(obj);
  }

  /** 每帧调用：跟随对象世界矩阵并维持屏幕恒定大小 */
  update(camera: THREE.Camera): void {
    const obj = this.doc.get(this.currentId);
    if (!this.canShow(obj) || !obj) {
      this.root.visible = false;
      return;
    }
    const node = this.objects.nodeFor(obj.id);
    if (!node) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    node.updateWorldMatrix(true, true);

    const center = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const worldScale = new THREE.Vector3();
    node.matrixWorld.decompose(center, quat, worldScale);
    const absScale: [number, number, number] = [
      Math.abs(worldScale.x),
      Math.abs(worldScale.y),
      Math.abs(worldScale.z),
    ];
    const dims = GeometryFactory.extents(obj);
    const dist = camera.position.distanceTo(center);
    const handleScale = Math.max(1.7, dist * 0.0115);

    let index = 0;
    for (let axis = 0; axis < 3; axis++) {
      for (const dir of [-1, 1] as const) {
        const handle = this.handles[index++];
        const localOffset = new THREE.Vector3();
        localOffset.setComponent(axis, (dims[axis] / 2) * absScale[axis] * dir);
        const world = localOffset.clone().applyQuaternion(quat).add(center);
        handle.position.copy(world);
        handle.quaternion.copy(quat);
        handle.scale.setScalar(handleScale);
      }
    }

    // 尺寸标注
    const labels = this.labels;
    const labelDefs: Array<{ axis: 0 | 1 | 2; text: string }> = [];
    if (obj.type === 'box') {
      labelDefs.push({ axis: 0, text: `W ${fmt(obj.geometry?.parameters.width)}` });
      labelDefs.push({ axis: 1, text: `H ${fmt(obj.geometry?.parameters.height)}` });
      labelDefs.push({ axis: 2, text: `D ${fmt(obj.geometry?.parameters.depth)}` });
    } else if (obj.type === 'cylinder') {
      labelDefs.push({ axis: 0, text: `⌀${fmt((obj.geometry?.parameters.radius ?? 0) * 2)}` });
      labelDefs.push({ axis: 1, text: `H ${fmt(obj.geometry?.parameters.height)}` });
      labelDefs.push({ axis: 2, text: `⌀${fmt((obj.geometry?.parameters.radius ?? 0) * 2)}` });
    } else if (obj.type === 'model' && obj.model) {
      labelDefs.push({ axis: 0, text: `W ${fmt(obj.model.sourceSize[0] * absScale[0])}` });
      labelDefs.push({ axis: 1, text: `H ${fmt(obj.model.sourceSize[1] * absScale[1])}` });
      labelDefs.push({ axis: 2, text: `D ${fmt(obj.model.sourceSize[2] * absScale[2])}` });
    } else {
      labelDefs.push({ axis: 0, text: `⌀${fmt((obj.geometry?.parameters.radius ?? 0) * 2)}` });
    }

    for (let i = 0; i < labels.length; i++) {
      const label = labels[i];
      const el = this.labelEls[i];
      const def = labelDefs[i];
      if (!def) {
        // 由 CSS2DRenderer 控制元素可见性，必须同时清空旧文本
        label.visible = false;
        el.textContent = '';
        continue;
      }
      label.visible = true;
      el.textContent = `${def.text} mm`;
      const off = new THREE.Vector3();
      off.setComponent(def.axis, (dims[def.axis] / 2) * absScale[def.axis] + handleScale * 1.2);
      label.position.copy(center).add(off.applyQuaternion(quat));
    }
  }

  /** 返回射线命中的手柄信息 */
  pick(raycaster: THREE.Raycaster): ResizeHandleInfo | null {
    if (!this.root.visible || !this.currentId) return null;
    const hits = raycaster.intersectObjects(this.handles, false);
    if (!hits.length) return null;
    const mesh = hits[0].object as THREE.Mesh;
    const meta = mesh.userData.resizeHandle as { axis: 0 | 1 | 2; dir: 1 | -1 } | undefined;
    const obj = this.doc.get(this.currentId);
    if (!meta || !obj || !this.canShow(obj)) return null;

    const node = this.objects.nodeFor(obj.id);
    if (!node) return null;
    node.updateWorldMatrix(true, true);
    const center = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const worldScale = new THREE.Vector3();
    node.matrixWorld.decompose(center, quat, worldScale);
    const axisWorld = new THREE.Vector3().setComponent(meta.axis, 1).applyQuaternion(quat).normalize();
    const dims = GeometryFactory.extents(obj);

    return {
      objectId: obj.id,
      axis: meta.axis,
      dir: meta.dir,
      size: dims[meta.axis] * Math.abs(worldScale.getComponent(meta.axis)),
      center,
      axisWorld,
    };
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
      if (o instanceof CSS2DObject) o.element.remove();
    });
    this.root.removeFromParent();
  }
}

function fmt(v: number | undefined): string {
  if (v === undefined) return '-';
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
