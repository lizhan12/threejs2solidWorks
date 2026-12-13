import * as THREE from 'three';
import {
  CADDocumentData,
  AssemblyConstraint,
  AssemblyConstraintType,
  CADObject,
  GeometryDefinition,
  ModelRef,
  PrimitiveType,
  SolidType,
  Vec3,
  DEFAULT_GEOMETRY,
  isPrimitiveType,
  isSolidType,
} from './types';

const UP = new THREE.Vector3(0, 1, 0);
const _parentInv = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();

export function emptyDocument(): CADDocumentData {
  return {
    version: 1,
    unit: 'mm',
    up: 'Y',
    objects: {},
    rootIds: [],
    counter: 0,
    constraints: [],
    modelSeedDone: false,
  };
}

export function cloneDocumentData(data: CADDocumentData): CADDocumentData {
  return structuredClone(data);
}

/**
 * CAD 模型层（T03）。
 * 数据的唯一真实来源；Three.js 场景只是它的显示结果。
 */
export class CADDocument {
  data: CADDocumentData;

  constructor(data?: CADDocumentData) {
    this.data = data ? normalizeDocument(data) : emptyDocument();
  }

  get objects(): Record<string, CADObject> {
    return this.data.objects;
  }

  get(id: string | null | undefined): CADObject | undefined {
    if (!id) return undefined;
    return this.data.objects[id];
  }

  require(id: string): CADObject {
    const obj = this.data.objects[id];
    if (!obj) throw new Error(`CADObject not found: ${id}`);
    return obj;
  }

  all(): CADObject[] {
    return Object.values(this.data.objects);
  }

  roots(): CADObject[] {
    return this.data.rootIds.map((id) => this.data.objects[id]).filter(Boolean);
  }

  getIdByPrefix(prefix: string): number {
    let max = 0;
    for (const obj of this.all()) {
      const m = obj.name.match(new RegExp(`^${prefix}(\\d+)$`));
      if (m) max = Math.max(max, Number(m[1]));
    }
    return max + 1;
  }

  nextName(type: import('./types').CADType): string {
    const prefix =
      type === 'group' ? 'Group' : type === 'model' ? 'Model' : type[0].toUpperCase() + type.slice(1);
    return `${prefix}${String(this.getIdByPrefix(prefix)).padStart(3, '0')}`;
  }

  newId(): string {
    this.data.counter += 1;
    const rand =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
    return `cad-${this.data.counter}-${rand}`;
  }

  createSolid(
    type: PrimitiveType,
    parameters?: Record<string, number>,
    position?: Vec3,
  ): CADObject {
    const params = { ...DEFAULT_GEOMETRY[type], ...(parameters ?? {}) };
    const obj: CADObject = {
      id: this.newId(),
      name: this.nextName(type),
      type,
      parentId: null,
      children: [],
      transform: {
        position: position ? [...position] : [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      geometry: { type, parameters: params },
      properties: { visible: true, locked: false, selectable: true },
    };
    this.addObject(obj);
    return obj;
  }

  /** 用一段网格几何创建对象（布尔运算结果）；坐标应已在世界空间，位置保持原点 */
  createMesh(geometry: GeometryDefinition, name: string, position: Vec3 = [0, 0, 0]): CADObject {
    const obj: CADObject = {
      id: this.newId(),
      name,
      type: 'mesh',
      parentId: null,
      children: [],
      transform: {
        position: [...position],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      geometry: {
        type: 'mesh',
        parameters: { ...geometry.parameters },
        mesh: geometry.mesh
          ? {
              positions: [...geometry.mesh.positions],
              normals: [...geometry.mesh.normals],
              index: geometry.mesh.index ? [...geometry.mesh.index] : undefined,
            }
          : undefined,
      },
      properties: { visible: true, locked: false, selectable: true },
    };
    this.addObject(obj);
    return obj;
  }

  /** 链接式模型对象：只保存源、尺寸与变换，几何由模型库在载入时提供 */
  createModel(
    model: ModelRef,
    name: string,
    position: Vec3 = [0, 0, 0],
    rotation: Vec3 = [0, 0, 0],
  ): CADObject {
    const obj: CADObject = {
      id: this.newId(),
      name,
      type: 'model',
      parentId: null,
      children: [],
      transform: {
        position: [...position],
        rotation: [...rotation],
        scale: [1, 1, 1],
      },
      model: {
        sourceId: model.sourceId,
        sourceName: model.sourceName,
        sourceSize: [...model.sourceSize],
      },
      properties: { visible: true, locked: false, selectable: true },
    };
    this.addObject(obj);
    return obj;
  }

  createGroup(name?: string): CADObject {
    const obj: CADObject = {
      id: this.newId(),
      name: name ?? this.nextName('group'),
      type: 'group',
      parentId: null,
      children: [],
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      properties: { visible: true, locked: false, selectable: true },
    };
    this.addObject(obj);
    return obj;
  }

  addObject(obj: CADObject, parentId: string | null = obj.parentId): void {
    this.data.objects[obj.id] = obj;
    obj.parentId = parentId;
    if (parentId) {
      this.data.rootIds = this.data.rootIds.filter((id) => id !== obj.id);
      const parent = this.require(parentId);
      if (!parent.children.includes(obj.id)) parent.children.push(obj.id);
    } else if (!this.data.rootIds.includes(obj.id)) {
      this.data.rootIds.push(obj.id);
    }
  }

  detach(id: string): void {
    const obj = this.require(id);
    if (obj.parentId) {
      const parent = this.get(obj.parentId);
      if (parent) parent.children = parent.children.filter((c) => c !== id);
    } else {
      this.data.rootIds = this.data.rootIds.filter((c) => c !== id);
    }
    obj.parentId = null;
  }

  /** 删除对象及其所有后代，返回被删除的 id 列表 */
  remove(id: string): string[] {
    const obj = this.get(id);
    if (!obj) return [];
    const removed: string[] = [];
    const walk = (oid: string) => {
      const o = this.get(oid);
      if (!o) return;
      for (const child of [...o.children]) walk(child);
      removed.push(oid);
    };
    walk(id);
    this.detach(id);
    for (const rid of removed) delete this.data.objects[rid];
    if (removed.length) {
      const gone = new Set(removed);
      this.data.constraints = this.data.constraints.filter(
        (c) => !gone.has(c.objectA) && (!c.objectB || !gone.has(c.objectB)),
      );
    }
    return removed;
  }

  childrenOf(id: string | null): CADObject[] {
    if (!id) return this.roots();
    return (this.get(id)?.children ?? []).map((c) => this.require(c));
  }

  /** 从自身到根的对象路径（不含根以上的 null） */
  ancestors(id: string): CADObject[] {
    const list: CADObject[] = [];
    let cur = this.get(id);
    while (cur) {
      list.push(cur);
      cur = cur.parentId ? this.get(cur.parentId) : undefined;
    }
    return list;
  }

  /** id 是否为 ancestorId 的后代（含自身） */
  isDescendant(id: string, ancestorId: string): boolean {
    let cur = this.get(id);
    while (cur) {
      if (cur.id === ancestorId) return true;
      cur = cur.parentId ? this.get(cur.parentId) : undefined;
    }
    return false;
  }

  topLevelOf(id: string): string {
    const chain = this.ancestors(id);
    return chain[chain.length - 1]?.id ?? id;
  }

  /** 相对 contextId 的直接子级；未进入上下文时返回最顶层 */
  selectableLevelOf(id: string, contextId: string | null): string {
    if (!contextId) return this.topLevelOf(id);
    if (id === contextId) return contextId;
    let cur = this.get(id);
    while (cur && cur.parentId) {
      if (cur.parentId === contextId) return cur.id;
      cur = this.get(cur.parentId);
    }
    return this.topLevelOf(id);
  }

  localMatrix(obj: CADObject, target = new THREE.Matrix4()): THREE.Matrix4 {
    _pos.fromArray(obj.transform.position);
    _quat.setFromEuler(new THREE.Euler(obj.transform.rotation[0], obj.transform.rotation[1], obj.transform.rotation[2], 'XYZ'));
    _scale.fromArray(obj.transform.scale);
    return target.compose(_pos, _quat, _scale);
  }

  parentWorldMatrix(obj: CADObject): THREE.Matrix4 {
    if (!obj.parentId) return new THREE.Matrix4();
    return this.worldMatrix(obj.parentId);
  }

  /** 世界矩阵。场景规模有限，直接从数据递归计算，保证模型是唯一真实来源。 */
  worldMatrix(id: string, target = new THREE.Matrix4()): THREE.Matrix4 {
    const obj = this.get(id);
    if (!obj) return target.identity();
    if (!obj.parentId) return this.localMatrix(obj, target);
    _parentInv.copy(this.worldMatrix(obj.parentId));
    _local.copy(this.localMatrix(obj));
    return target.multiplyMatrices(_parentInv, _local);
  }

  worldPosition(id: string, target = new THREE.Vector3()): THREE.Vector3 {
    return target.setFromMatrixPosition(this.worldMatrix(id));
  }

  worldQuaternion(id: string, target = new THREE.Quaternion()): THREE.Quaternion {
    this.worldMatrix(id).decompose(_pos, target, _scale);
    return target;
  }

  /** 用世界矩阵写回对象（自动换算到父级局部坐标） */
  setWorldMatrix(id: string, worldMatrix: THREE.Matrix4): void {
    const obj = this.get(id);
    if (!obj) return;
    const parentWorld = this.parentWorldMatrix(obj);
    _parentInv.copy(parentWorld).invert();
    _local.multiplyMatrices(_parentInv, worldMatrix);
    _local.decompose(_pos, _quat, _scale);
    const euler = new THREE.Euler().setFromQuaternion(_quat, 'XYZ');
    obj.transform.position = [_pos.x, _pos.y, _pos.z];
    obj.transform.rotation = [euler.x, euler.y, euler.z];
    obj.transform.scale = [_scale.x, _scale.y, _scale.z];
  }

  /** 以父级坐标系表示的位移（用于多选整体移动） */
  translateWorld(id: string, delta: THREE.Vector3): void {
    const m = this.worldMatrix(id);
    m.elements[12] += delta.x;
    m.elements[13] += delta.y;
    m.elements[14] += delta.z;
    this.setWorldMatrix(id, m);
  }

  /** 父级坐标系中的世界位移向量 */
  worldToParentDirection(id: string, dir: THREE.Vector3): THREE.Vector3 {
    const obj = this.get(id);
    if (!obj) return dir.clone();
    const parentWorld = this.parentWorldMatrix(obj);
    const rot = new THREE.Matrix3().setFromMatrix4(parentWorld);
    const inv = rot.clone().invert();
    return dir.clone().applyMatrix3(inv);
  }

  translateWorldDirection(id: string, dir: THREE.Vector3): void {
    const obj = this.get(id);
    if (!obj) return;
    const d = this.worldToParentDirection(id, dir);
    obj.transform.position = [
      obj.transform.position[0] + d.x,
      obj.transform.position[1] + d.y,
      obj.transform.position[2] + d.z,
    ];
  }

  /** Parent 的 up 方向（目前固定 Y-up） */
  get up(): THREE.Vector3 {
    return UP.clone();
  }

  get constraints(): AssemblyConstraint[] {
    return this.data.constraints;
  }

  addConstraint(
    type: AssemblyConstraintType,
    objectA: string,
    objectB: string | null,
    axis?: 'x' | 'y' | 'z',
    value?: number,
  ): AssemblyConstraint {
    const constraint: AssemblyConstraint = {
      id: `con-${this.data.counter++}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      objectA,
      objectB,
      axis,
      value,
    };
    this.data.constraints.push(constraint);
    return constraint;
  }

  removeConstraint(id: string): boolean {
    const before = this.data.constraints.length;
    this.data.constraints = this.data.constraints.filter((c) => c.id !== id);
    return this.data.constraints.length !== before;
  }

  toJSON(): CADDocumentData {
    return cloneDocumentData(this.data);
  }

  load(data: CADDocumentData): void {
    this.data = normalizeDocument(data);
  }

  /** 把一个对象重新挂到新父级下，保持世界变换不变 */
  reparentKeepWorld(id: string, newParentId: string | null): void {
    const obj = this.require(id);
    const world = this.worldMatrix(id);
    this.detach(id);
    if (newParentId) {
      const parent = this.require(newParentId);
      obj.parentId = newParentId;
      parent.children.push(id);
    } else {
      obj.parentId = null;
      this.data.rootIds.push(id);
    }
    this.setWorldMatrix(id, world);
  }

  /** 更新实体几何参数 */
  setGeometry(id: string, geometry: GeometryDefinition): void {
    const obj = this.get(id);
    if (!obj || !isSolidType(obj.type)) return;
    obj.geometry = { type: geometry.type, parameters: { ...geometry.parameters } };
  }

  rename(id: string, name: string): void {
    const obj = this.get(id);
    if (obj && name.trim()) obj.name = name.trim();
  }

  isVisibleInHierarchy(id: string): boolean {
    let cur: CADObject | undefined = this.get(id);
    while (cur) {
      if (!cur.properties.visible) return false;
      cur = cur.parentId ? this.get(cur.parentId) : undefined;
    }
    return true;
  }

  isLockedInHierarchy(id: string): boolean {
    let cur: CADObject | undefined = this.get(id);
    while (cur) {
      if (cur.properties.locked) return true;
      cur = cur.parentId ? this.get(cur.parentId) : undefined;
    }
    return false;
  }
}

function normalizeDocument(input: CADDocumentData): CADDocumentData {
  const data: CADDocumentData = {
    version: 1,
    unit: 'mm',
    up: 'Y',
    objects: {},
    rootIds: [],
    counter: input?.counter ?? 0,
    constraints: [],
    modelSeedDone: input?.modelSeedDone === true,
  };
  if (!input || typeof input !== 'object' || !input.objects) return data;

  for (const [id, raw] of Object.entries(input.objects)) {
    if (!raw || typeof raw !== 'object') continue;
    const type = raw.type;
    if (
      type !== 'box' &&
      type !== 'sphere' &&
      type !== 'cylinder' &&
      type !== 'mesh' &&
      type !== 'group' &&
      type !== 'model'
    ) {
      continue;
    }

    let geometry: GeometryDefinition | undefined;
    let model: ModelRef | undefined;
    if (type === 'model') {
      const m = raw.model;
      if (!m || typeof m.sourceId !== 'string' || !m.sourceId) continue;
      const sourceSize = vec3(m.sourceSize, [100, 100, 100]);
      if (sourceSize.some((n) => !(n > 0))) continue;
      const mirror =
        Array.isArray(m.mirror) && m.mirror.length === 3
          ? (m.mirror.map((v) => (Number(v) < 0 ? -1 : 1)) as [number, number, number])
          : undefined;
      const rawRatio = Number(m.simplifyRatio);
      const simplifyRatio =
        Number.isFinite(rawRatio) && rawRatio > 0 && rawRatio < 1
          ? Math.max(0.05, Math.min(0.95, rawRatio))
          : undefined;
      model = {
        sourceId: m.sourceId,
        sourceName: typeof m.sourceName === 'string' && m.sourceName ? m.sourceName : m.sourceId,
        sourceSize,
        mirror,
        simplifyRatio,
      };
    } else if (isPrimitiveType(type)) {
      geometry = {
        type,
        parameters: {
          ...DEFAULT_GEOMETRY[type],
          ...(raw.geometry?.parameters ?? {}),
        },
      };
    } else if (type === 'mesh') {
      const g = raw.geometry?.mesh;
      if (!g || !Array.isArray(g.positions) || g.positions.length < 9 || g.positions.length % 3 !== 0) {
        continue;
      }
      const positions = g.positions.map(Number);
      if (!positions.every((n) => Number.isFinite(n))) continue;
      const normals =
        Array.isArray(g.normals) && g.normals.length === positions.length ? g.normals.map(Number) : [];
      let index: number[] | undefined;
      if (Array.isArray(g.index) && g.index.length % 3 === 0) {
        const vertexCount = positions.length / 3;
        if (g.index.every((n) => Number.isInteger(n) && n >= 0 && n < vertexCount)) {
          index = g.index.map(Number);
        }
      }
      geometry = {
        type: 'mesh',
        parameters: { ...(raw.geometry?.parameters ?? {}) },
        mesh: { positions, normals, index },
      };
    }
    const obj: CADObject = {
      id,
      name: typeof raw.name === 'string' && raw.name ? raw.name : id,
      type,
      parentId: null,
      children: [],
      transform: {
        position: vec3(raw.transform?.position, [0, 0, 0]),
        rotation: vec3(raw.transform?.rotation, [0, 0, 0]),
        scale: vec3(raw.transform?.scale, [1, 1, 1]),
      },
      geometry,
      model,
      properties: {
        visible: raw.properties?.visible !== false,
        locked: raw.properties?.locked === true,
        selectable: raw.properties?.selectable !== false,
      },
    };
    data.objects[id] = obj;
  }

  // 重建父子关系，忽略悬空引用
  for (const obj of Object.values(data.objects)) {
    const rawParent = input.objects[obj.id]?.parentId ?? null;
    if (rawParent && data.objects[rawParent] && rawParent !== obj.id) {
      obj.parentId = rawParent;
      if (!data.objects[rawParent].children.includes(obj.id)) {
        data.objects[rawParent].children.push(obj.id);
      }
    } else {
      data.rootIds.push(obj.id);
    }
  }
  // 防止循环父子引用，并清理非法 children
  for (const obj of Object.values(data.objects)) {
    let cur = obj.parentId ? data.objects[obj.parentId] : undefined;
    let guard = 0;
    while (cur && guard++ < 1000) {
      if (cur.id === obj.id) {
        if (obj.parentId) {
          const parent = data.objects[obj.parentId];
          if (parent) parent.children = parent.children.filter((c) => c !== obj.id);
        }
        obj.parentId = null;
        break;
      }
      cur = cur.parentId ? data.objects[cur.parentId] : undefined;
    }
  }
  // children 必须与 parentId 双向一致
  for (const obj of Object.values(data.objects)) {
    obj.children = obj.children.filter((cid) => data.objects[cid]?.parentId === obj.id && cid !== obj.id);
  }
  const roots = Object.values(data.objects).filter((o) => o.parentId === null);
  data.rootIds = roots.map((o) => o.id);

  // 装配约束：忽略悬空引用
  if (Array.isArray(input.constraints)) {
    for (const raw of input.constraints) {
      if (!raw || typeof raw !== 'object') continue;
      const type = raw.type;
      if (
        type !== 'fixed' &&
        type !== 'coincident' &&
        type !== 'concentric' &&
        type !== 'distance' &&
        type !== 'parallel' &&
        type !== 'perpendicular' &&
        type !== 'angle'
      ) {
        continue;
      }
      if (!data.objects[raw.objectA]) continue;
      let objectB: string | null = null;
      if (type !== 'fixed') {
        if (!raw.objectB || !data.objects[raw.objectB] || raw.objectB === raw.objectA) continue;
        objectB = raw.objectB;
      }
      const axis =
        raw.axis === 'x' || raw.axis === 'y' || raw.axis === 'z' ? raw.axis : undefined;
      const value = Number(raw.value);
      data.constraints.push({
        id: typeof raw.id === 'string' && raw.id ? raw.id : `con-load-${data.constraints.length}`,
        type,
        objectA: raw.objectA,
        objectB,
        axis,
        value: Number.isFinite(value) ? value : undefined,
      });
    }
  }
  return data;
}

function vec3(v: unknown, fallback: Vec3): Vec3 {
  if (!Array.isArray(v) || v.length < 3) return [...fallback];
  const out: Vec3 = [Number(v[0]), Number(v[1]), Number(v[2])];
  return out.every((n) => Number.isFinite(n)) ? out : [...fallback];
}
