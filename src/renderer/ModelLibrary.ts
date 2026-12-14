import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import occtimportjs, { OcctImportResult } from 'occt-import-js';
import occtWasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';
import modelUrl from '../objects/nxtr.glb?url';
import reflowOvenUrl from '../objects/reflow-oven.glb?url';
import { MeshSimplifyClient } from './MeshSimplifyClient';

export type ModelFormat = 'glb' | 'gltf' | 'stl' | 'obj' | 'step' | 'iges';

export interface ModelSourceDef {
  id: string;
  name: string;
  url?: string;
  /** 1 个模型单位对应多少 mm */
  unitScale: number;
  /** 已知源尺寸（mm），用于对象在视觉载入前就能创建/显示尺寸 */
  sizeHint?: [number, number, number];
  /** 源文件原始尺寸（文件单位），用于切换单位时保持几何不变、只改尺寸 */
  rawSize?: [number, number, number];
  /** 新实例的默认显示精度（1 = 原始） */
  defaultSimplify?: number;
  format: ModelFormat;
  runtime?: boolean;
  fileName?: string;
  /** 文件内容哈希，用于去重 */
  hash?: string;
}

export interface LoadedModelSource {
  def: ModelSourceDef;
  /** 已居中、已缩放到 mm 的模板；每个实例 clone 一份 */
  template: THREE.Group;
  /** 源模型 mm 尺寸 */
  size: THREE.Vector3;
}

/** 内置模型库：src/objects 下的 GLB 资源 */
export const BUILTIN_MODEL_SOURCES: ModelSourceDef[] = [
  {
    id: 'nxtr',
    name: 'NXTR',
    url: modelUrl,
    unitScale: 100,
    sizeHint: [459.10841488838196, 154.70000509172678, 247.80000042915344],
    format: 'glb',
  },
  {
    id: 'reflow-oven',
    name: '回流焊炉',
    url: reflowOvenUrl,
    unitScale: 100,
    sizeHint: [3708, 1460, 1245],
    format: 'glb',
  },
];

let occtPromise: Promise<import('occt-import-js').OcctModule> | null = null;

function getOcct(): Promise<import('occt-import-js').OcctModule> {
  if (!occtPromise) {
    occtPromise = occtimportjs({
      locateFile: (path: string) => (path.endsWith('.wasm') ? occtWasmUrl : path),
    }).catch((err: unknown) => {
      occtPromise = null;
      throw err;
    });
  }
  return occtPromise;
}

const DB_NAME = 'web-cad-model-library';
const DB_VERSION = 1;
const DEF_STORE = 'defs';
const DATA_STORE = 'data';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DEF_STORE)) db.createObjectStore(DEF_STORE);
      if (!db.objectStoreNames.contains(DATA_STORE)) db.createObjectStore(DATA_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

async function putStoredDef(def: ModelSourceDef): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(DEF_STORE, 'readwrite');
    tx.objectStore(DEF_STORE).put(def, def.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function putStoredSource(def: ModelSourceDef, data: ArrayBuffer): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([DEF_STORE, DATA_STORE], 'readwrite');
    tx.objectStore(DEF_STORE).put(def, def.id);
    tx.objectStore(DATA_STORE).put(data, def.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteStoredSource(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([DEF_STORE, DATA_STORE], 'readwrite');
    tx.objectStore(DEF_STORE).delete(id);
    tx.objectStore(DATA_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function hashBuffer(buffer: ArrayBuffer): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', buffer.slice(0));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

async function getAllStoredDefs(): Promise<ModelSourceDef[]> {
  const db = await openDb();
  return new Promise<ModelSourceDef[]>((resolve, reject) => {
    const tx = db.transaction(DEF_STORE, 'readonly');
    const req = tx.objectStore(DEF_STORE).getAll();
    req.onsuccess = () => resolve((req.result as ModelSourceDef[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function getStoredData(id: string): Promise<ArrayBuffer | null> {
  const db = await openDb();
  return new Promise<ArrayBuffer | null>((resolve, reject) => {
    const tx = db.transaction(DATA_STORE, 'readonly');
    const req = tx.objectStore(DATA_STORE).get(id);
    req.onsuccess = () => resolve((req.result as ArrayBuffer) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export class ModelLibrary {
  private sources = new Map<string, ModelSourceDef>();
  private cache = new Map<string, Promise<LoadedModelSource>>();
  private initPromise: Promise<void> | null = null;
  private simplifyClient = new MeshSimplifyClient();
  private simplifiedTemplates = new Map<string, Promise<THREE.Group>>();

  constructor() {
    for (const def of BUILTIN_MODEL_SOURCES) this.sources.set(def.id, def);
  }

  /** 载入 IndexedDB 中注册过的运行时模型源 */
  init(): Promise<void> {
    if (!this.initPromise) this.initPromise = this.loadRuntimeSources();
    return this.initPromise;
  }

  private async loadRuntimeSources(): Promise<void> {
    try {
      const defs = await getAllStoredDefs();
      for (const def of defs) {
        if (
          def &&
          def.id &&
          (def.format === 'glb' ||
            def.format === 'gltf' ||
            def.format === 'stl' ||
            def.format === 'obj' ||
            def.format === 'step' ||
            def.format === 'iges')
        ) {
          this.sources.set(def.id, def);
        }
      }
    } catch {
      /* IndexedDB 不可用时仅使用内置源 */
    }
  }

  getSources(): ModelSourceDef[] {
    return [...this.sources.values()];
  }

  getSource(sourceId: string): ModelSourceDef | undefined {
    return this.sources.get(sourceId);
  }

  load(sourceId: string): Promise<LoadedModelSource> {
    return this.init().then(() => {
      const cached = this.cache.get(sourceId);
      if (cached) return cached;
      const def = this.sources.get(sourceId);
      if (!def) return Promise.reject(new Error(`未知模型源：${sourceId}`));
      const promise = this.loadSource(def).catch((err) => {
        this.cache.delete(sourceId);
        throw err;
      });
      this.cache.set(sourceId, promise);
      return promise;
    });
  }

  /** 按文件格式推断单位：glTF 规范以米为单位；STL / OBJ 常见为毫米 */
  static resolveUnitScale(format: ModelFormat, unitScale: number | 'auto'): number {
    if (format === 'step' || format === 'iges') return 1;
    if (unitScale !== 'auto') {
      return Number.isFinite(unitScale) && unitScale > 0 ? unitScale : 1;
    }
    return format === 'glb' || format === 'gltf' ? 1000 : 1;
  }

  /** 导入本地文件：解析一次计算尺寸，并把源文件写入 IndexedDB 以便刷新后恢复 */
  async registerFile(
    file: File,
    unitScale: number | 'auto',
  ): Promise<ModelSourceDef> {
    const ext = (file.name.split('.').pop() ?? '').toLowerCase();
    const formats: Record<string, ModelFormat> = {
      glb: 'glb',
      gltf: 'gltf',
      stl: 'stl',
      obj: 'obj',
      step: 'step',
      stp: 'step',
      iges: 'iges',
      igs: 'iges',
    };
    const format = formats[ext];
    if (!format) {
      throw new Error('仅支持 GLB / GLTF / STL / OBJ / STEP / IGES 文件');
    }
    const buffer = await file.arrayBuffer();
    const hash = await hashBuffer(buffer);

    // 同一份文件只保留一个源，避免重复导入累积一堆同名条目
    if (hash) {
      for (const existing of this.sources.values()) {
        if (existing.runtime && existing.hash === hash) {
          return existing;
        }
      }
    }

    const effectiveScale = ModelLibrary.resolveUnitScale(format, unitScale);
    const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const name = file.name.replace(/\.[^.]+$/, '') || 'Model';
    const def: ModelSourceDef = {
      id,
      name,
      unitScale: Number.isFinite(effectiveScale) && effectiveScale > 0 ? effectiveScale : 1,
      format,
      runtime: true,
      fileName: file.name,
      hash: hash || undefined,
    };

    const object = await this.parseData(format, buffer);
    const prepared = this.prepareTemplate(def, object);
    def.sizeHint = [prepared.size.x, prepared.size.y, prepared.size.z];
    def.rawSize = [
      prepared.size.x / def.unitScale,
      prepared.size.y / def.unitScale,
      prepared.size.z / def.unitScale,
    ];
    this.sources.set(id, def);
    this.cache.set(id, Promise.resolve(prepared));
    await putStoredSource(def, buffer);
    return def;
  }

  /** 修改模型源的单位比例；调用方负责更新引用它的实例尺寸 */
  async updateSourceUnit(id: string, unitScale: number): Promise<ModelSourceDef | null> {
    const def = this.sources.get(id);
    if (!def || !(unitScale > 0)) return null;
    if (!def.rawSize) {
      const mmSize = def.sizeHint ?? [100, 100, 100];
      def.rawSize = [
        mmSize[0] / def.unitScale,
        mmSize[1] / def.unitScale,
        mmSize[2] / def.unitScale,
      ];
    }
    def.unitScale = unitScale;
    def.sizeHint = [
      def.rawSize[0] * unitScale,
      def.rawSize[1] * unitScale,
      def.rawSize[2] * unitScale,
    ];
    this.invalidate(id);
    if (def.runtime) {
      try {
        await putStoredDef(def);
      } catch {
        /* 持久化失败不影响当前会话 */
      }
    }
    return def;
  }

  /** 设置该源新建实例的默认显示精度，并持久化 */
  async setSourceDefaultSimplify(id: string, ratio: number | undefined): Promise<void> {
    const def = this.sources.get(id);
    if (!def) return;
    if (ratio === undefined || ratio >= 0.995) delete def.defaultSimplify;
    else def.defaultSimplify = Math.max(0.05, Math.min(0.95, ratio));
    this.clearSimplified(id);
    if (def.runtime) {
      try {
        await putStoredDef(def);
      } catch {
        /* ignore */
      }
    }
  }

  /** 删除运行时模型源（内置源不可删） */
  async removeSource(id: string): Promise<boolean> {
    const def = this.sources.get(id);
    if (!def || !def.runtime) return false;
    this.sources.delete(id);
    this.invalidate(id);
    try {
      await deleteStoredSource(id);
    } catch {
      /* ignore */
    }
    return true;
  }

  /** 源尺寸（mm） */
  getSourceSize(def: ModelSourceDef): [number, number, number] {
    if (def.rawSize) {
      return [
        def.rawSize[0] * def.unitScale,
        def.rawSize[1] * def.unitScale,
        def.rawSize[2] * def.unitScale,
      ];
    }
    return def.sizeHint ?? [100, 100, 100];
  }

  private invalidate(id: string): void {
    this.cache.delete(id);
    this.clearSimplified(id);
  }

  private clearSimplified(id: string): void {
    for (const key of [...this.simplifiedTemplates.keys()]) {
      if (key.startsWith(`${id}@`)) this.simplifiedTemplates.delete(key);
    }
  }

  private async loadSource(def: ModelSourceDef): Promise<LoadedModelSource> {
    let object: THREE.Object3D;
    if (def.url) {
      const gltf = await new GLTFLoader().loadAsync(def.url);
      object = gltf.scene;
    } else {
      const data = await getStoredData(def.id);
      if (!data) throw new Error(`模型源文件丢失：${def.name}`);
      object = await this.parseData(def.format, data);
    }
    return this.prepareTemplate(def, object);
  }

  private async parseData(format: ModelFormat, data: ArrayBuffer): Promise<THREE.Object3D> {
    if (format === 'glb') {
      const gltf = await new GLTFLoader().parseAsync(data.slice(0), '');
      return gltf.scene;
    }
    if (format === 'gltf') {
      const text = new TextDecoder().decode(data);
      const gltf = await new GLTFLoader().parseAsync(text, '');
      return gltf.scene;
    }
    if (format === 'stl') {
      const geometry = new STLLoader().parse(data.slice(0));
      if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
      const material = new THREE.MeshStandardMaterial({
        color: 0x8b9bb4,
        metalness: 0.1,
        roughness: 0.6,
      });
      return new THREE.Mesh(geometry, material);
    }
    if (format === 'step' || format === 'iges') {
      const occt = await getOcct();
      const result =
        format === 'step'
          ? occt.ReadStepFile(new Uint8Array(data), {
              linearUnit: 'millimeter',
              // 从源头控制三角化精度：0.5mm 绝对偏差，兼顾细节与面数
              linearDeflectionType: 'absolute_value',
              linearDeflection: 0.5,
            })
          : occt.ReadIgesFile(new Uint8Array(data), {
              linearUnit: 'millimeter',
              linearDeflectionType: 'absolute_value',
              linearDeflection: 0.5,
            });
      if (!result.success || !result.meshes || result.meshes.length === 0) {
        throw new Error('OCCT 未能从该文件读取几何');
      }
      return this.occtMeshesToObject(result);
    }
    const text = new TextDecoder().decode(data);
    return new OBJLoader().parse(text);
  }

  /** 把 occt-import-js 的网格 JSON 转成 Three.js 层级 */
  private occtMeshesToObject(result: OcctImportResult): THREE.Object3D {
    const group = new THREE.Group();
    for (let i = 0; i < (result.meshes?.length ?? 0); i++) {
      const mesh = result.meshes![i];
      const geometry = new THREE.BufferGeometry();
      const positions = mesh.attributes?.position?.array ?? [];
      if (positions.length < 9) continue;
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      const normals = mesh.attributes?.normal?.array;
      if (normals && normals.length === positions.length) {
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      }
      if (mesh.index?.array?.length) geometry.setIndex(mesh.index.array);
      if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
      geometry.computeBoundingSphere();

      let color = new THREE.Color(0x8b9bb4);
      if (mesh.color && mesh.color.length === 3) {
        const values = mesh.color.map((v) =>
          v > 1.5 ? Math.min(1, Math.max(0, v / 255)) : Math.min(1, Math.max(0, v)),
        );
        color = new THREE.Color(values[0], values[1], values[2]);
      }
      const material = new THREE.MeshStandardMaterial({
        color,
        metalness: 0.1,
        roughness: 0.6,
      });
      const object = new THREE.Mesh(geometry, material);
      object.name = mesh.name || `Mesh${i + 1}`;
      group.add(object);
    }
    if (!group.children.length) throw new Error('OCCT 导入结果为空');
    return group;
  }

  private prepareTemplate(def: ModelSourceDef, object: THREE.Object3D): LoadedModelSource {
    object.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(object);
    if (rawBox.isEmpty()) throw new Error('模型没有可渲染几何');
    const center = rawBox.getCenter(new THREE.Vector3());
    const size = rawBox.getSize(new THREE.Vector3()).multiplyScalar(def.unitScale);

    // 用容器节点施加单位缩放和居中平移，保留源模型根节点可能自带的变换
    const pivot = new THREE.Group();
    pivot.scale.setScalar(def.unitScale);
    pivot.position.set(
      -center.x * def.unitScale,
      -center.y * def.unitScale,
      -center.z * def.unitScale,
    );
    pivot.add(object);

    const template = new THREE.Group();
    template.name = `${def.name}_template`;
    template.add(pivot);
    template.updateMatrixWorld(true);
    return { def, template, size };
  }

  /** 取指定简化比例下的模板；比例 >= 1 时返回原始模板 */
  async getTemplate(sourceId: string, ratio = 1): Promise<LoadedModelSource> {
    const source = await this.load(sourceId);
    if (!Number.isFinite(ratio) || ratio <= 0 || ratio >= 0.995) return source;

    const key = `${sourceId}@${ratio.toFixed(3)}`;
    let promise = this.simplifiedTemplates.get(key);
    if (!promise) {
      promise = this.buildSimplifiedTemplate(source, ratio);
      this.simplifiedTemplates.set(key, promise);
    }
    try {
      const template = await promise;
      return { ...source, template };
    } catch {
      this.simplifiedTemplates.delete(key);
      return source;
    }
  }

  /** 后台简化模板里的每个网格，按几何 UUID 去重 */
  private async buildSimplifiedTemplate(
    source: LoadedModelSource,
    ratio: number,
  ): Promise<THREE.Group> {
    const template = source.template.clone(true);
    const meshes: THREE.Mesh[] = [];
    template.traverse((obj) => {
      if (obj instanceof THREE.Mesh) meshes.push(obj);
    });
    const unique = new Map<string, THREE.BufferGeometry>();
    for (const mesh of meshes) unique.set(mesh.geometry.uuid, mesh.geometry);

    const entries = await Promise.all(
      [...unique.entries()].map(async ([uuid, geometry]) => {
        const simplified = await this.simplifyClient.simplify(geometry, ratio);
        return [uuid, simplified] as const;
      }),
    );
    const replacements = new Map(entries);
    let changed = false;
    for (const mesh of meshes) {
      const simplified = replacements.get(mesh.geometry.uuid);
      if (simplified) {
        mesh.geometry = simplified;
        changed = true;
      }
    }
    if (!changed) throw new Error('没有可简化的网格');
    template.userData.sharedModel = true;
    return template;
  }

  /** 按简化比例异步创建实例 */
  async createInstanceAsync(sourceId: string, ratio = 1): Promise<THREE.Group> {
    const source = await this.getTemplate(sourceId, ratio);
    return this.createInstance(source);
  }

  /** 创建一个实例（共享几何/材质），网格标记为共享资源以免误释放 */
  createInstance(source: LoadedModelSource): THREE.Group {
    const instance = source.template.clone(true);
    instance.userData.sharedModel = true;
    instance.traverse((obj) => {
      obj.userData.sharedModel = true;
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
      }
    });
    return instance;
  }

  dispose(): void {
    this.simplifyClient.dispose();
    this.simplifiedTemplates.clear();
  }
}
