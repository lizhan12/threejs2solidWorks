import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import modelUrl from '../objects/nxtr.glb?url';

export type ModelFormat = 'glb' | 'gltf' | 'stl' | 'obj';

export interface ModelSourceDef {
  id: string;
  name: string;
  url?: string;
  /** 1 个模型单位对应多少 mm */
  unitScale: number;
  /** 已知源尺寸（mm），用于对象在视觉载入前就能创建/显示尺寸 */
  sizeHint?: [number, number, number];
  format: ModelFormat;
  runtime?: boolean;
  fileName?: string;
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
];

const DB_NAME = 'web-cad-model-library';
const DB_VERSION = 1;
const DEF_STORE = 'defs';
const DATA_STORE = 'data';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DEF_STORE)) db.createObjectStore(DEF_STORE);
      if (!db.objectStoreNames.contains(DATA_STORE)) db.createObjectStore(DATA_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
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
        if (def && def.id && (def.format === 'glb' || def.format === 'gltf' || def.format === 'stl' || def.format === 'obj')) {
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
      const promise = this.loadSource(def);
      this.cache.set(sourceId, promise);
      return promise;
    });
  }

  /** 导入本地文件：解析一次计算尺寸，并把源文件写入 IndexedDB 以便刷新后恢复 */
  async registerFile(file: File, unitScale: number): Promise<ModelSourceDef> {
    const ext = (file.name.split('.').pop() ?? '').toLowerCase();
    if (ext !== 'glb' && ext !== 'gltf' && ext !== 'stl' && ext !== 'obj') {
      throw new Error('仅支持 GLB / GLTF / STL / OBJ 文件');
    }
    const buffer = await file.arrayBuffer();
    const format = ext as ModelFormat;
    const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const name = file.name.replace(/\.[^.]+$/, '') || 'Model';
    const def: ModelSourceDef = {
      id,
      name,
      unitScale: Number.isFinite(unitScale) && unitScale > 0 ? unitScale : 1,
      format,
      runtime: true,
      fileName: file.name,
    };

    const object = await this.parseData(format, buffer);
    const prepared = this.prepareTemplate(def, object);
    def.sizeHint = [prepared.size.x, prepared.size.y, prepared.size.z];
    this.sources.set(id, def);
    this.cache.set(id, Promise.resolve(prepared));
    await putStoredSource(def, buffer);
    return def;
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
    const text = new TextDecoder().decode(data);
    return new OBJLoader().parse(text);
  }

  private prepareTemplate(def: ModelSourceDef, object: THREE.Object3D): LoadedModelSource {
    object.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(object);
    if (rawBox.isEmpty()) throw new Error('模型没有可渲染几何');
    const center = rawBox.getCenter(new THREE.Vector3());
    const size = rawBox.getSize(new THREE.Vector3()).multiplyScalar(def.unitScale);

    object.scale.setScalar(def.unitScale);
    object.position.set(
      -center.x * def.unitScale,
      -center.y * def.unitScale,
      -center.z * def.unitScale,
    );
    const template = new THREE.Group();
    template.name = `${def.name}_template`;
    template.add(object);
    template.updateMatrixWorld(true);
    return { def, template, size };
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
}
