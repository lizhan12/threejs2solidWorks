import * as THREE from 'three';
import { CADDocument } from '../cad/model/CADDocument';
import { CADObject, SolidType } from '../cad/model/types';
import { GeometryFactory } from '../cad/geometry/GeometryFactory';
import { disposeBVH, ensureBVH, installBVH } from './bvh';

interface NodeRecord {
  node: THREE.Object3D;
  geoKey: string;
  isSolid: boolean;
}

const TYPE_COLOR: Record<SolidType, number> = {
  box: 0x7d8da3,
  sphere: 0xd4a15e,
  cylinder: 0x6fb394,
  mesh: 0x8b9bb4,
};

const EDGE_COLOR = 0x11151c;
const SELECT_COLOR = new THREE.Color(0x2f7dff);

/**
 * CAD Model → Three.js 的同步层。
 * 只负责“把模型数据渲染出来”，不保存任何几何真值。
 */
export class ObjectRenderer {
  readonly root: THREE.Group;
  private records = new Map<string, NodeRecord>();
  private selected = new Set<string>();
  private groupHelpers: THREE.BoxHelper[] = [];

  constructor(scene: THREE.Scene) {
    installBVH();
    this.root = new THREE.Group();
    this.root.name = 'CADRoot';
    scene.add(this.root);
  }

  sync(doc: CADDocument): void {
    const seen = new Set<string>();

    for (const obj of doc.all()) {
      seen.add(obj.id);
      const rec = this.records.get(obj.id);
      const isSolid = obj.type !== 'group' && obj.type !== 'model';
      if (!rec || rec.isSolid !== isSolid) {
        if (rec) this.disposeRecord(rec);
        this.records.set(obj.id, this.createNode(obj));
      } else if (isSolid && obj.geometry) {
        this.updateGeometry(rec, obj);
      }
    }

    for (const [id, rec] of [...this.records]) {
      if (!seen.has(id) || !doc.get(id)) {
        this.disposeRecord(rec);
        this.records.delete(id);
      }
    }

    // 父子关系
    for (const obj of doc.all()) {
      const rec = this.records.get(obj.id);
      if (!rec) continue;
      const parentNode = obj.parentId ? this.records.get(obj.parentId)?.node : this.root;
      const target = parentNode ?? this.root;
      if (rec.node.parent !== target) {
        target.add(rec.node);
      }
    }

    // 变换 / 可见性
    for (const obj of doc.all()) {
      const rec = this.records.get(obj.id);
      if (!rec) continue;
      applyTransform(rec.node, obj);
      rec.node.visible = obj.properties.visible;
      rec.node.userData.cadId = obj.id;
      if (rec.isSolid) this.applyHighlight(rec, obj);
    }
    const selectedGroups = [...this.selected].filter((id) => {
      const rec = this.records.get(id);
      return !!rec && !rec.isSolid && rec.node.visible && doc.isVisibleInHierarchy(id);
    });
    if (selectedGroups.length !== this.groupHelpers.length) {
      this.rebuildGroupHelpers();
    } else {
      for (const helper of this.groupHelpers) helper.update();
    }
  }

  private createNode(obj: CADObject): NodeRecord {
    if (obj.type === 'group' || obj.type === 'model') {
      const group = new THREE.Group();
      group.name = obj.name;
      group.userData.cadId = obj.id;
      group.userData.isModel = obj.type === 'model';
      return { node: group, geoKey: '', isSolid: false };
    }

    const geometryDef: import('../cad/model/types').GeometryDefinition = obj.geometry ?? {
      type: 'box',
      parameters: GeometryFactory.defaultParams('box'),
    };
    const key = GeometryFactory.geometryKey(geometryDef);
    const geometry = GeometryFactory.create(geometryDef);
    const material = new THREE.MeshStandardMaterial({
      color: TYPE_COLOR[obj.type],
      metalness: 0.12,
      roughness: 0.58,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    ensureBVH(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = obj.name;
    mesh.userData.cadId = obj.id;
    mesh.userData.isSolidNode = true;

    const edges = this.makeEdges(obj.type, geometry);
    if (edges) mesh.add(edges);

    this.applyHighlightToMesh(mesh, this.selected.has(obj.id));

    return { node: mesh, geoKey: key, isSolid: true };
  }

  private makeEdges(type: SolidType, geometry: THREE.BufferGeometry): THREE.LineSegments | null {
    if (type === 'sphere' || type === 'mesh') return null;
    const edgeGeo = new THREE.EdgesGeometry(geometry, 20);
    const mat = new THREE.LineBasicMaterial({
      color: EDGE_COLOR,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(edgeGeo, mat);
    lines.userData.isEdgeOverlay = true;
    return lines;
  }

  private updateGeometry(rec: NodeRecord, obj: CADObject): void {
    if (obj.type === 'group' || obj.type === 'model' || !obj.geometry) return;
    const key = GeometryFactory.geometryKey(obj.geometry);
    if (rec.geoKey === key) return;
    const mesh = rec.node as THREE.Mesh;
    disposeBVH(mesh.geometry);
    mesh.geometry.dispose();
    const geo = GeometryFactory.create(obj.geometry);
    ensureBVH(geo);
    mesh.geometry = geo;

    const oldEdges = mesh.children.find((c) => c.userData.isEdgeOverlay);
    if (oldEdges) {
      mesh.remove(oldEdges);
      (oldEdges as THREE.LineSegments).geometry.dispose();
      ((oldEdges as THREE.LineSegments).material as THREE.Material).dispose();
    }
    const edges = this.makeEdges(obj.type, geo);
    if (edges) mesh.add(edges);
    rec.geoKey = key;
  }

  private applyHighlight(rec: NodeRecord, obj: CADObject): void {
    if (!rec.isSolid) return;
    this.applyHighlightToMesh(rec.node as THREE.Mesh, this.selected.has(obj.id));
  }

  private applyHighlightToMesh(mesh: THREE.Mesh, selected: boolean): void {
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (!mat || !('emissive' in mat)) return;
    if (selected) {
      mat.emissive.copy(SELECT_COLOR);
      mat.emissiveIntensity = 0.22;
    } else {
      mat.emissive.setHex(0x000000);
      mat.emissiveIntensity = 0;
    }
  }

  setSelection(ids: string[]): void {
    this.selected = new Set(ids);
    for (const [id, rec] of this.records) {
      if (rec.isSolid) {
        this.applyHighlightToMesh(rec.node as THREE.Mesh, this.selected.has(id));
      }
    }
    this.rebuildGroupHelpers();
  }

  /** 组合没有材质，选中时用蓝色包围框提示 */
  private rebuildGroupHelpers(): void {
    for (const helper of this.groupHelpers) {
      helper.removeFromParent();
      helper.geometry.dispose();
      const mat = helper.material as THREE.Material | THREE.Material[];
      (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose());
    }
    this.groupHelpers = [];

    for (const id of this.selected) {
      const rec = this.records.get(id);
      if (!rec || rec.isSolid) continue;
      let node: THREE.Object3D | null = rec.node;
      let visible = true;
      while (node) {
        if (!node.visible) {
          visible = false;
          break;
        }
        node = node.parent;
      }
      if (!visible) continue;
      const helper = new THREE.BoxHelper(rec.node, 0x4b8bff);
      const mat = helper.material as THREE.LineBasicMaterial;
      mat.transparent = true;
      mat.opacity = 0.85;
      mat.depthTest = false;
      helper.renderOrder = 900;
      helper.traverse((o) => (o.raycast = () => undefined));
      this.root.add(helper);
      this.groupHelpers.push(helper);
    }
  }

  nodeFor(id: string): THREE.Object3D | undefined {
    return this.records.get(id)?.node;
  }

  getSolidNodes(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const rec of this.records.values()) {
      if (rec.isSolid) out.push(rec.node as THREE.Mesh);
    }
    return out;
  }

  /** 拾取用网格：CAD 实体 + 链接模型实例内部的网格 */
  getPickMeshes(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const rec of this.records.values()) {
      if (rec.isSolid) {
        out.push(rec.node as THREE.Mesh);
      } else if (rec.node.userData.isModel) {
        rec.node.traverse((child) => {
          if (child instanceof THREE.Mesh && child.userData.cadId) out.push(child);
        });
      }
    }
    return out;
  }

  getWorldBox(id: string): THREE.Box3 | null {
    const node = this.nodeFor(id);
    if (!node) return null;
    node.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(node);
    return box.isEmpty() ? null : box;
  }

  getSelectionWorldBox(ids: string[]): THREE.Box3 | null {
    const box = new THREE.Box3();
    let any = false;
    for (const id of ids) {
      const b = this.getWorldBox(id);
      if (b) {
        box.union(b);
        any = true;
      }
    }
    return any ? box : null;
  }

  /** 模型对象的世界包围盒角点（用于选择框选、吸附、组合中心） */
  getWorldCorners(id: string): THREE.Vector3[] {
    const node = this.nodeFor(id);
    if (!node) return [];
    node.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(node);
    if (box.isEmpty()) return [];
    const min = box.min;
    const max = box.max;
    const corners: THREE.Vector3[] = [];
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        for (const z of [min.z, max.z]) {
          corners.push(new THREE.Vector3(x, y, z));
        }
      }
    }
    return corners;
  }

  dispose(): void {
    for (const rec of this.records.values()) this.disposeRecord(rec);
    this.records.clear();
    for (const helper of this.groupHelpers) {
      helper.geometry.dispose();
      const mat = helper.material as THREE.Material | THREE.Material[];
      (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose());
    }
    this.groupHelpers = [];
    this.root.removeFromParent();
  }

  private disposeRecord(rec: NodeRecord): void {
    rec.node.traverse((child) => {
      if (child.userData.sharedModel) return;
      if (child instanceof THREE.Mesh) {
        disposeBVH(child.geometry);
        child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => m.dispose());
      } else if (child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => m.dispose());
      }
    });
    rec.node.removeFromParent();
  }
}

function applyTransform(node: THREE.Object3D, obj: CADObject): void {
  node.position.set(...obj.transform.position);
  node.rotation.set(...obj.transform.rotation, 'XYZ');
  node.scale.set(...obj.transform.scale);
}
