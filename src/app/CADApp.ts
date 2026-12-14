import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { CADDocument } from '../cad/model/CADDocument';
import {
  AssemblyConstraintType,
  CADDocumentData,
  CADObject,
  ModelRef,
  PrimitiveType,
  SnapType,
  isModelType,
  isPrimitiveType,
  isSolidType,
} from '../cad/model/types';
import { SceneManager, ViewName } from '../renderer/SceneManager';
import { ObjectRenderer } from '../renderer/ObjectRenderer';
import { GeometryFactory } from '../cad/geometry/GeometryFactory';
import { BooleanEngine, BooleanOp } from '../cad/geometry/BooleanEngine';
import { AssemblySolver } from '../cad/assembly/AssemblySolver';
import { MeasureOverlay } from '../cad/selection/MeasureOverlay';
import { SketchOverlay } from '../cad/selection/SketchOverlay';
import { AlignmentGuides } from '../cad/selection/AlignmentGuides';
import { FaceAlignOverlay } from '../cad/selection/FaceAlignOverlay';
import {
  computeFaceAlignDelta,
  computeWorldFaceGeometry,
  FaceAlignMode,
} from '../cad/operations/FaceAlign';
import {
  computeMeasure,
  MeasureResultData,
  MeasureTarget,
} from '../cad/measure/MeasureMath';
import { buildFacePrism } from '../cad/geometry/FaceExtrusion';
import { ModelLibrary } from '../renderer/ModelLibrary';
import { loadDocument as loadStoredDocumentAsync, saveDocument } from '../cad/persistence/DocumentStore';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { ensureBVH } from '../renderer/bvh';
import { CommandManager } from '../cad/commands/CommandManager';
import { SnapEngine, axisMask } from '../cad/snap/SnapEngine';
import { ResizeGizmo, ResizeHandleInfo } from '../cad/transform/ResizeGizmo';
import { GroupManager } from '../cad/grouping/GroupManager';
import { GeometryOps, AlignMode, Axis } from '../cad/operations/GeometryOps';
import { InteractionManager } from '../cad/interaction/InteractionManager';
import {
  SubElementOverlay,
  ElementKind,
  FaceExtraction,
  extractFace,
  getEdges,
  getVertices,
  pickEdge,
  pickVertex,
} from '../cad/selection/SubElementSelection';
import { degToRad, round, snapTo } from '../cad/units/UnitSystem';

export type ToolMode = 'select' | 'translate' | 'rotate' | 'scale' | 'resize' | 'measure' | 'sketch' | 'faceAlign';
export type ProjectionMode = 'perspective' | 'orthographic';
export type ElementMode = 'object' | ElementKind;

interface PrecisionContext {
  kind: 'translate' | 'rotate' | 'resize';
  axisIndex: 0 | 1 | 2;
  objectId: string;
  startMatrix: THREE.Matrix4;
  startPosition: THREE.Vector3;
  startQuaternion: THREE.Quaternion;
  startScale: THREE.Vector3;
}

export interface MeasureSnapshotResult {
  kind: MeasureResultData['kind'];
  kindLabel: string;
  distance: number;
  perpendicular: number | null;
  along: number | null;
  dx: number;
  dy: number;
  dz: number;
  aLabel: string;
  bLabel: string;
}

export interface ElementInfo {
  objectId: string;
  kind: ElementKind;
  index: number;
  area?: number;
  length?: number;
  localPosition?: [number, number, number];
  worldPosition?: [number, number, number];
  normal?: [number, number, number];
  triangles?: number;
  /** 面所在的基本体本地轴（仅轴对齐平面） */
  faceAxis?: 0 | 1 | 2;
  faceSign?: 1 | -1;
}

export interface EditorSnapshot {
  tool: ToolMode;
  selection: string[];
  editContext: string | null;
  snapEnabled: boolean;
  gridStep: number;
  gridVisible: boolean;
  projection: ProjectionMode;
  revision: number;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  status: string;
  measure: string | null;
  snapType: SnapType | null;
  objectCount: number;
  contextMenu: { x: number; y: number; id: string | null } | null;
  elementMode: ElementMode;
  elementInfo: ElementInfo | null;
  measureMode: 'surface' | 'centerline';
  measureAxis: 'x' | 'y' | 'z';
  measureTargets: Array<{ kind: 'point' | 'centerline'; label: string }>;
  measurePoints: Array<[number, number, number]>;
  measureResult: MeasureSnapshotResult | null;
  precision: { text: string; unit: 'mm' | '°'; hint: string } | null;
  modelSources: Array<{
    id: string;
    name: string;
    unitScale: number;
    loading: boolean;
    error: string | null;
    runtime: boolean;
    instanceCount: number;
    defaultSimplify: number | undefined;
    sourceSize: [number, number, number];
  }>;
  sketchShape: 'rect' | 'circle';
  sketchHeight: number;
  sketchPointCount: number;
  guidesEnabled: boolean;
  faceAlign: {
    mode: FaceAlignMode;
    offset: number;
    alignCenter: boolean;
    movingName: string | null;
    targetName: string | null;
    applied: boolean;
  };
}

interface FaceAlignPick {
  objectId: string;
  objectName: string;
  centroid: THREE.Vector3;
  normal: THREE.Vector3;
  worldPositions: number[];
}

interface ResizeDrag {
  info: ResizeHandleInfo;
  before: CADDocumentData;
  startWorldMatrix: THREE.Matrix4;
  startPoint: THREE.Vector3;
  plane: THREE.Plane;
  startSize: number;
  axisWorld: THREE.Vector3;
  objectId: string;
}

const ANGLE_SNAP_DEG = 15;
const SNAP_PX = 12;
let meshMirrorRevision = 1_000_000;

/**
 * 应用控制器（T01 / T05-T12 的装配层）。
 * CAD Model 是唯一真值，Three.js 只负责显示；
 * 所有持久修改通过 CommandManager 进入撤销栈。
 */
export class CADApp {
  readonly sceneManager: SceneManager;
  doc: CADDocument;
  readonly objectRenderer: ObjectRenderer;
  readonly commandManager: CommandManager;
  readonly snapEngine: SnapEngine;
  readonly resizeGizmo: ResizeGizmo;
  readonly groupManager: GroupManager;
  readonly geometryOps: GeometryOps;
  readonly booleanEngine: BooleanEngine;
  readonly assemblySolver: AssemblySolver;
  readonly interaction: InteractionManager;
  readonly transformControls: TransformControls;
  readonly modelLibrary: ModelLibrary;
  private readonly subElementOverlay: SubElementOverlay;
  private readonly measureOverlay: MeasureOverlay;
  private readonly sketchOverlay: SketchOverlay;
  private readonly alignmentGuides: AlignmentGuides;
  private readonly faceAlignOverlay: FaceAlignOverlay;

  private tool: ToolMode = 'translate';
  private selection: string[] = [];
  private editContext: string | null = null;
  private snapEnabled = true;
  private gridStep = 10;
  private gridVisible = true;
  private status = '就绪';
  private snapType: SnapType | null = null;
  private contextMenu: { x: number; y: number; id: string | null } | null = null;
  private elementMode: ElementMode = 'object';
  private elementInfo: ElementInfo | null = null;
  private elementGeometryKey: string | null = null;
  private selectedFace: { objectId: string; extraction: FaceExtraction } | null = null;
  private measureMode: 'surface' | 'centerline' = 'surface';
  private measureAxis: 'x' | 'y' | 'z' = 'z';
  private measureTargets: MeasureTarget[] = [];
  private measurePoints: THREE.Vector3[] = [];
  private measureResult: MeasureResultData | null = null;
  private precisionContext: PrecisionContext | null = null;
  private precisionText = '';
  private modelSourceState = new Map<string, { loading: boolean; error: string | null }>();
  private sketchShape: 'rect' | 'circle' = 'rect';
  private sketchHeight = 50;
  private sketchPoints: THREE.Vector3[] = [];
  private guidesEnabled = true;
  private faceAlignMode: FaceAlignMode = 'mate';
  private faceAlignOffset = 0;
  private faceAlignCenter = false;
  private faceAlignMoving: FaceAlignPick | null = null;
  private faceAlignTarget: FaceAlignPick | null = null;
  private faceAlignStartWorld: THREE.Matrix4 | null = null;
  private faceAlignApplied = false;
  private revision = 0;

  private listeners = new Set<() => void>();
  private snapshot!: EditorSnapshot;

  private proxy: THREE.Object3D | null = null;
  private proxyStartInverse = new THREE.Matrix4();
  private multiStarts = new Map<string, THREE.Matrix4>();
  private draggingBefore: CADDocumentData | null = null;
  private resizeDrag: ResizeDrag | null = null;
  private saveTimer: number | null = null;
  private saveErrorShown = false;
  /** ?demo=1 时首次启动载入演示场景；正常使用默认空画布 */
  private readonly demoMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('demo');
  private pendingEmit: number | null = null;
  private disposed = false;
  private tcHelper: THREE.Object3D;
  private raycaster = new THREE.Raycaster();

  constructor(private container: HTMLElement) {
    this.sceneManager = new SceneManager(container);
    this.modelLibrary = new ModelLibrary();
    this.doc = new CADDocument();

    this.objectRenderer = new ObjectRenderer(this.sceneManager.scene);
    this.commandManager = new CommandManager(this.doc);
    this.groupManager = new GroupManager(this.doc, this.objectRenderer);
    this.geometryOps = new GeometryOps(this.doc, this.objectRenderer);
    this.booleanEngine = new BooleanEngine(this.doc, this.objectRenderer);
    this.assemblySolver = new AssemblySolver(this.doc, this.objectRenderer);

    this.snapEngine = new SnapEngine(
      this.sceneManager.scene,
      this.doc,
      this.objectRenderer,
      () => this.sceneManager.camera,
      () => {
        const el = this.sceneManager.renderer.domElement;
        return { width: el.clientWidth, height: el.clientHeight };
      },
    );

    this.resizeGizmo = new ResizeGizmo(this.sceneManager.scene, this.doc, this.objectRenderer);
    this.subElementOverlay = new SubElementOverlay(this.sceneManager.scene);
    this.measureOverlay = new MeasureOverlay(this.sceneManager.scene);
    this.sketchOverlay = new SketchOverlay(this.sceneManager.scene);
    this.alignmentGuides = new AlignmentGuides(this.sceneManager.scene);
    this.faceAlignOverlay = new FaceAlignOverlay(this.sceneManager.scene);

    this.transformControls = new TransformControls(
      this.sceneManager.camera,
      this.sceneManager.renderer.domElement,
    );
    this.transformControls.setSize(0.85);
    this.transformControls.setSpace('local');
    this.transformControls.setMode('translate');
    this.tcHelper = this.transformControls.getHelper();
    this.sceneManager.scene.add(this.tcHelper);

    this.transformControls.addEventListener('dragging-changed', this.onTcDraggingChanged);
    this.transformControls.addEventListener('objectChange', this.onTcObjectChange);

    this.interaction = new InteractionManager(
      container,
      this.sceneManager.renderer.domElement,
      () => this.sceneManager.camera,
      this.doc,
      this.objectRenderer,
      () => this.editContext,
      {
        isTransformGizmoActive: () => this.transformControls.axis !== null,
        pickResizeHandle: (raycaster) =>
          this.tool === 'resize' ? this.resizeGizmo.pick(raycaster) : null,
        isResizing: () => this.resizeDrag !== null,
        onPick: (id, additive, dbl) => this.handlePick(id, additive, dbl),
        onEmptyClick: () => this.handleEmptyClick(),
        onBoxSelect: (ids, additive) => this.handleBoxSelect(ids, additive),
        onResizeStart: (info, ev) => this.startResize(info),
        onResizeMove: () => this.moveResize(),
        onResizeEnd: () => this.endResize(),
        onPointerMove: () => undefined,
        onContextMenu: (x, y, id) => this.openContextMenu(x, y, id),
        pickSubElement: (raycaster, pointer) => this.pickSubElement(raycaster, pointer),
        onMeasureClick: (raycaster, pointer) => this.handleMeasureClick(raycaster, pointer),
        onSketchClick: (raycaster) => this.handleSketchClick(raycaster),
        onSketchMove: (raycaster) => this.handleSketchMove(raycaster),
        onFaceAlignClick: (raycaster) => this.handleFaceAlignClick(raycaster),
      },
    );

    this.sceneManager.onCameraChange = () => this.updateGridCoverage();

    this.sceneManager.onFrame(() => {
      this.resizeGizmo.update(this.sceneManager.camera);
      if (this.elementInfo) {
        const node = this.objectRenderer.nodeFor(this.elementInfo.objectId);
        if (node) {
          node.updateWorldMatrix(true, false);
          this.subElementOverlay.follow(node.matrixWorld);
        }
      }
    });

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('pagehide', this.onPageHide);

    this.refreshAll(true);
    this.emit();
    void this.modelLibrary.init().then(() => {
      this.emit();
      this.attachModelVisuals();
    });
    void this.initDocument();
  }

  /** 启动时恢复上次文档；没有文档时创建演示场景 */
  private async initDocument(): Promise<void> {
    const stored = await loadStoredDocumentAsync();
    if (stored) {
      this.doc.load(stored);
      this.commandManager.clear();
      this.selection = [];
      this.editContext = null;
      this.refreshAll(true);
      this.updateGridCoverage();
      this.setStatus('已恢复上次的文档');
      return;
    }
    if (this.demoMode) {
      this.seedDemo();
      this.refreshAll(true);
      await this.ensureDefaultModel();
      return;
    }
    // 默认空画布：不自动创建演示对象
    this.refreshAll(true);
    this.updateGridCoverage();
    this.setStatus('新文档（空画布）');
  }

  // ---------------------------------------------------------------- 模型库

  /** 启动时确保 NXTR 已作为可编辑 CAD 对象存在 */
  private async ensureDefaultModel(): Promise<void> {
    if (this.doc.all().some((o) => o.type === 'model')) {
      this.attachModelVisuals();
      return;
    }
    if (this.doc.data.modelSeedDone) return;
    // 首次启动的示例模型放在演示对象后方，保持初始视角不变
    const size = this.modelLibrary.getSource('nxtr')?.sizeHint;
    const placement: [number, number, number] = size
      ? [0, size[1] / 2, -700]
      : [0, 0, -700];
    const id = await this.importModel('nxtr', false, true, placement);
    if (id) {
      this.doc.data.modelSeedDone = true;
      this.emit();
      this.setStatus('模型 NXTR 已载入，可在特征树中选择并修改尺寸');
    }
  }

  /**
   * 从模型库导入一个模型实例。
   * 文档只保存 sourceId / sourceSize / transform，几何与贴图由模型库在载入时提供。
   */
  async importModel(
    sourceId: string,
    undoable = true,
    silent = false,
    placement?: [number, number, number],
  ): Promise<string | null> {
    this.modelSourceState.set(sourceId, { loading: true, error: null });
    this.emit();
    try {
      const def = this.modelLibrary.getSource(sourceId);
      if (!def) throw new Error(`未知模型源：${sourceId}`);
      // 有尺寸提示时可以立即创建 CAD 对象，GLTF 视觉稍后挂载
      let size = def.sizeHint
        ? new THREE.Vector3(...def.sizeHint)
        : (await this.modelLibrary.load(sourceId)).size;
      const existing = this.doc.all().filter((o) => o.type === 'model');
      let name = def.name;
      let n = 2;
      while (this.doc.all().some((o) => o.name === name)) {
        name = `${def.name}${String(n++).padStart(3, '0')}`;
      }
      // 按已有场景包围盒放到右侧，避免与现有物体重叠
      const sceneBox = new THREE.Box3();
      let hasScene = false;
      for (const item of this.doc.all()) {
        if (item.type === 'model' && item.model?.sourceId === sourceId && item.id) continue;
        const box = this.objectRenderer.getWorldBox(item.id);
        if (!box) continue;
        sceneBox.union(box);
        hasScene = true;
      }
      const position: [number, number, number] = placement
        ? placement
        : hasScene && !sceneBox.isEmpty()
          ? [
              sceneBox.max.x + 120 + size.x / 2,
              size.y / 2,
              (sceneBox.min.z + sceneBox.max.z) / 2,
            ]
          : [0, size.y / 2, 0];
      const ref: ModelRef = {
        sourceId: def.id,
        sourceName: def.name,
        sourceSize: [size.x, size.y, size.z],
        simplifyRatio: def.defaultSimplify,
      };

      let newId: string | null = null;
      if (undoable) {
        this.commandManager.run('导入模型', () => {
          const obj = this.doc.createModel(ref, name, position);
          newId = obj.id;
        });
      } else {
        const obj = this.doc.createModel(ref, name, position);
        newId = obj.id;
      }
      if (!silent && newId) this.selection = [newId];
      this.doc.data.modelSeedDone = true;
      this.modelSourceState.set(sourceId, { loading: false, error: null });
      this.refreshAll();
      this.attachModelVisuals();
      if (!silent) {
        this.setStatus(
          `已导入模型 ${name} · 源尺寸 ${size.x.toFixed(1)} × ${size.y.toFixed(1)} × ${size.z.toFixed(1)} mm`,
        );
      }
      return newId;
    } catch (err) {
      this.modelSourceState.set(sourceId, {
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
      this.emit();
      this.setStatus(`模型载入失败：${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  /** 导入本地 GLB / GLTF / STL / OBJ 文件：源文件写入 IndexedDB，文档只引用源 ID */
  /** 修改模型源单位比例：几何不变，按新单位换算所有实例尺寸 */
  async setSourceUnitScale(sourceId: string, unitScale: number): Promise<void> {
    if (!(unitScale > 0)) return;
    const def = await this.modelLibrary.updateSourceUnit(sourceId, unitScale);
    if (!def) return;
    const newSize = this.modelLibrary.getSourceSize(def);

    this.commandManager.run('修改模型单位', () => {
      for (const obj of this.doc.all()) {
        if (obj.type !== 'model' || obj.model?.sourceId !== sourceId) continue;
        const oldSize = obj.model.sourceSize;
        const oldWorldHeight = oldSize[1] * obj.transform.scale[1];
        const newWorldHeight = newSize[1] * obj.transform.scale[1];
        obj.model.sourceSize = [...newSize] as [number, number, number];
        // 保持底面高度不变，避免换单位后模型悬空或陷入地面
        obj.transform.position = [
          obj.transform.position[0],
          obj.transform.position[1] + (newWorldHeight - oldWorldHeight) / 2,
          obj.transform.position[2],
        ];
      }
    });

    // 源模板按新单位重建，实例需要重新挂载
    for (const obj of this.doc.all()) {
      if (obj.type === 'model' && obj.model?.sourceId === sourceId) {
        this.resetModelInstance(obj.id);
      }
    }
    this.modelSourceState.set(sourceId, { loading: true, error: null });
    this.refreshAll();
    this.setStatus(
      `模型源 ${def.name} 单位改为 1:${unitScale} · ${newSize.map((v) => Math.round(v)).join(' × ')} mm`,
    );
  }

  /** 设置模型源的默认简化精度，并同步已有的所有实例 */
  async setSourceSimplify(sourceId: string, ratio: number): Promise<void> {
    const normalized = ratio >= 0.995 ? undefined : ratio;
    await this.modelLibrary.setSourceDefaultSimplify(sourceId, normalized);
    const ids = this.doc
      .all()
      .filter((o) => o.type === 'model' && o.model?.sourceId === sourceId)
      .map((o) => o.id);
    if (ids.length) {
      this.commandManager.run('模型显示精度', () => {
        for (const id of ids) {
          const obj = this.doc.get(id);
          if (!obj?.model) continue;
          if (normalized === undefined) delete obj.model.simplifyRatio;
          else obj.model.simplifyRatio = normalized;
        }
      });
      for (const id of ids) {
        this.resetModelInstance(id);
        this.refreshAll(false);
      }
    }
    this.refreshAll();
    this.setStatus(
      normalized === undefined
        ? '模型源精度：原始'
        : `模型源精度：简化 ${Math.round(normalized * 100)}%`,
    );
  }

  /** 删除运行时模型源；被引用的实例会一并删除（可撤销） */
  async removeModelSource(sourceId: string): Promise<void> {
    const instances = this.doc
      .all()
      .filter((o) => o.type === 'model' && o.model?.sourceId === sourceId);
    if (instances.length) {
      this.commandManager.run('删除模型源', () => {
        for (const obj of instances) this.doc.remove(obj.id);
      });
    }
    const removed = await this.modelLibrary.removeSource(sourceId);
    if (!removed) {
      this.setStatus('内置模型源不可删除');
      return;
    }
    this.selection = [];
    this.refreshAll();
    this.setStatus(
      `已删除模型源${instances.length ? `及 ${instances.length} 个实例（可撤销对象删除）` : ''}`,
    );
  }

  async importModelFile(file: File, unitScale: number | 'auto'): Promise<void> {
    this.setStatus(`正在解析模型 ${file.name}…`);
    this.emit();
    try {
      const beforeCount = this.modelLibrary.getSources().length;
      const def = await this.modelLibrary.registerFile(file, unitScale);
      const reused = this.modelLibrary.getSources().length === beforeCount;
      this.emit();
      const id = await this.importModel(def.id);
      if (!id) return;

      const obj = this.doc.get(id);
      const size = obj?.model?.sourceSize;
      if (obj && size) {
        const p = obj.transform.position;
        const box = new THREE.Box3(
          new THREE.Vector3(p[0] - size[0] / 2, 0, p[2] - size[2] / 2),
          new THREE.Vector3(p[0] + size[0] / 2, size[1], p[2] + size[2] / 2),
        );
        this.sceneManager.focusOn(box);
        this.updateGridCoverage();
      }
      this.refreshAll(false);
      this.setStatus(
        `已导入 ${def.name}` +
          (size ? ` · ${size.map((v) => Math.round(v * 10) / 10).join(' × ')} mm` : '') +
          ` · 解析单位 1:${def.unitScale}（可在左侧模型库改单位后重新导入）`,
      );
    } catch (err) {
      this.setStatus(`模型导入失败：${err instanceof Error ? err.message : String(err)}`);
      this.emit();
    }
  }

  /** 导出当前可见几何为二进制 STL */
  exportStl(): void {
    const root = new THREE.Group();
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    for (const obj of this.doc.all()) {
      if (!this.doc.isVisibleInHierarchy(obj.id)) continue;
      const node = this.objectRenderer.nodeFor(obj.id);
      if (!node) continue;
      node.updateWorldMatrix(true, true);

      if (obj.type === 'model') {
        node.traverse((child) => {
          if (!(child instanceof THREE.Mesh) || !child.geometry) return;
          const geometry = child.geometry.clone();
          geometry.applyMatrix4(child.matrixWorld);
          if (child.matrixWorld.determinant() < 0) reverseGeometryWinding(geometry);
          const material = new THREE.MeshStandardMaterial();
          root.add(new THREE.Mesh(geometry, material));
          geometries.push(geometry);
          materials.push(material);
        });
      } else if (obj.type !== 'group' && obj.geometry) {
        const geometry = GeometryFactory.create(obj.geometry);
        geometry.applyMatrix4(node.matrixWorld);
        if (node.matrixWorld.determinant() < 0) reverseGeometryWinding(geometry);
        const material = new THREE.MeshStandardMaterial();
        root.add(new THREE.Mesh(geometry, material));
        geometries.push(geometry);
        materials.push(material);
      }
    }

    if (!root.children.length) {
      this.setStatus('没有可导出的可见几何');
      return;
    }

    const exporter = new STLExporter();
    const data = exporter.parse(root, { binary: true });
    const blob = new Blob([data as unknown as BlobPart], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `web-cad-${new Date().toISOString().slice(0, 10)}.stl`;
    a.click();
    URL.revokeObjectURL(url);

    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    this.setStatus(`已导出 STL（${root.children.length} 个网格）`);
  }

  /** 设置模型显示简化比例（1 = 原始精度）；只影响渲染，源文件与尺寸不变 */
  setModelSimplify(id: string, ratio: number): void {
    const obj = this.doc.get(id);
    if (!obj || obj.type !== 'model' || !obj.model) return;
    if (!Number.isFinite(ratio)) return;
    const next = ratio >= 0.995 ? undefined : Math.max(0.05, Math.min(0.95, ratio));
    if (obj.model.simplifyRatio === next) return;

    this.commandManager.run('模型显示精度', () => {
      if (next === undefined) delete obj.model!.simplifyRatio;
      else obj.model!.simplifyRatio = next;
    });
    this.resetModelInstance(id);
    this.refreshAll();
    this.setStatus(
      next === undefined ? '模型显示精度：原始' : `模型显示精度：简化 ${Math.round(next * 100)}%`,
    );
  }

  /** 移除已挂载的模型实例，等待按新参数重新生成 */
  private resetModelInstance(id: string): void {
    const node = this.objectRenderer.nodeFor(id);
    if (!(node instanceof THREE.Group)) return;
    for (const child of [...node.children]) {
      if (child.userData.sharedModel) {
        node.remove(child);
      }
    }
    node.userData.modelLoaded = false;
    node.userData.modelLoading = false;
  }

  /** 为所有 model 对象挂载 GLTF 实例（按源缓存，实例共享几何/材质） */
  private attachModelVisuals(): void {
    for (const obj of this.doc.all()) {
      if (obj.type !== 'model' || !obj.model) continue;
      const node = this.objectRenderer.nodeFor(obj.id);
      if (!(node instanceof THREE.Group)) continue;

      // 简化比例 / 镜像变化（含撤销恢复）时重新生成实例
      const signature = `${obj.model.simplifyRatio ?? 1}|${(obj.model.mirror ?? [1, 1, 1]).join(',')}`;
      const applied = node.userData.modelSignature as string | undefined;
      if (applied && applied !== signature) {
        this.resetModelInstance(obj.id);
      }
      if (!applied) node.userData.modelSignature = signature;

      if (node.userData.modelLoading || node.userData.modelLoaded) continue;

      node.userData.modelLoading = true;
      void this.modelLibrary
        .createInstanceAsync(obj.model.sourceId, obj.model.simplifyRatio ?? 1)
        .then((instance) => {
          const still = this.doc.get(obj.id);
          const current = this.objectRenderer.nodeFor(obj.id);
          if (!still || current !== node) return;
          node.userData.modelLoading = false;
          if (node.children.length > 0) {
            node.userData.modelLoaded = true;
            return;
          }
          const mirror = obj.model!.mirror;
          if (mirror && mirror.some((s) => s < 0)) {
            instance.scale.set(mirror[0], mirror[1], mirror[2]);
            instance.traverse((child) => {
              if (child instanceof THREE.Mesh) {
                const materials = Array.isArray(child.material)
                  ? child.material
                  : [child.material];
                const mirrored = materials.map((m) => {
                  const clone = m.clone();
                  clone.side = THREE.DoubleSide;
                  return clone;
                });
                child.material = Array.isArray(child.material) ? mirrored : mirrored[0];
              }
            });
          }
          const bvhSeen = new Set<THREE.BufferGeometry>();
          instance.traverse((child) => {
            child.userData.sharedModel = true;
            if (child instanceof THREE.Mesh) {
              child.userData.cadId = obj.id;
              if (!bvhSeen.has(child.geometry)) {
                bvhSeen.add(child.geometry);
                ensureBVH(child.geometry);
              }
            }
          });
          node.add(instance);
          node.userData.modelLoaded = true;
          node.userData.modelSignature = `${still.model!.simplifyRatio ?? 1}|${(still.model!.mirror ?? [1, 1, 1]).join(',')}`;
          this.objectRenderer.sync(this.doc);
          this.updateGridCoverage();
          this.emit();
        })
        .catch((err) => {
          node.userData.modelLoading = false;
          node.userData.modelError = err instanceof Error ? err.message : String(err);
          this.modelSourceState.set(obj.model!.sourceId, {
            loading: false,
            error: node.userData.modelError,
          });
          this.emit();
        });
    }
  }

  setModelSize(id: string, axis: 0 | 1 | 2, size: number): void {
    const obj = this.doc.get(id);
    if (!obj || obj.type !== 'model' || !obj.model) return;
    if (this.doc.isLockedInHierarchy(id) || this.isFixed(id)) {
      this.setStatus('对象已锁定或固定，无法修改尺寸');
      return;
    }
    if (!Number.isFinite(size) || size <= 0) return;
    const source = obj.model.sourceSize[axis];
    if (!(source > 0)) return;
    this.commandManager.run('修改模型尺寸', () => {
      obj.transform.scale = [...obj.transform.scale] as [number, number, number];
      obj.transform.scale[axis] = size / source;
      this.assemblySolver.solve();
    });
    this.refreshAll();
  }

  // ---------------------------------------------------------------- 基础状态

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): EditorSnapshot => this.snapshot;

  private buildSnapshot(): EditorSnapshot {
    return {
      tool: this.tool,
      selection: [...this.selection],
      editContext: this.editContext,
      snapEnabled: this.snapEnabled,
      gridStep: this.gridStep,
      gridVisible: this.gridVisible,
      projection: this.sceneManager.projection,
      revision: this.revision,
      canUndo: this.commandManager.canUndo(),
      canRedo: this.commandManager.canRedo(),
      undoLabel: this.commandManager.undoLabel(),
      redoLabel: this.commandManager.redoLabel(),
      status: this.status,
      measure: this.measureText(),
      snapType: this.snapType,
      objectCount: this.doc.all().length,
      contextMenu: this.contextMenu ? { ...this.contextMenu } : null,
      elementMode: this.elementMode,
      elementInfo: this.elementInfo ? { ...this.elementInfo } : null,
      measureMode: this.measureMode,
      measureAxis: this.measureAxis,
      measureTargets: this.measureTargets.map((t) => ({ kind: t.kind, label: t.label })),
      measurePoints: this.measurePoints.map((p) => [p.x, p.y, p.z] as [number, number, number]),
      measureResult: this.measureResult
        ? {
            kind: this.measureResult.kind,
            kindLabel: this.measureResult.kindLabel,
            distance: this.measureResult.distance,
            perpendicular: this.measureResult.perpendicular,
            along: this.measureResult.along,
            dx: this.measureResult.dx,
            dy: this.measureResult.dy,
            dz: this.measureResult.dz,
            aLabel: this.measureResult.aLabel,
            bLabel: this.measureResult.bLabel,
          }
        : null,
      modelSources: this.modelLibrary.getSources().map((def) => {
        const state = this.modelSourceState.get(def.id);
        return {
          id: def.id,
          name: def.name,
          unitScale: def.unitScale,
          loading: state?.loading ?? false,
          error: state?.error ?? null,
          runtime: def.runtime === true,
          instanceCount: this.doc
            .all()
            .filter((o) => o.type === 'model' && o.model?.sourceId === def.id).length,
          defaultSimplify: def.defaultSimplify,
          sourceSize: this.modelLibrary.getSourceSize(def),
        };
      }),
      sketchShape: this.sketchShape,
      sketchHeight: this.sketchHeight,
      sketchPointCount: this.sketchPoints.length,
      guidesEnabled: this.guidesEnabled,
      faceAlign: {
        mode: this.faceAlignMode,
        offset: this.faceAlignOffset,
        alignCenter: this.faceAlignCenter,
        movingName: this.faceAlignMoving?.objectName ?? null,
        targetName: this.faceAlignTarget?.objectName ?? null,
        applied: this.faceAlignApplied,
      },
      precision:
        this.precisionContext && this.precisionText
          ? {
              text: this.precisionText,
              unit: this.precisionContext.kind === 'rotate' ? '°' : 'mm',
              hint:
                this.precisionContext.kind === 'translate'
                  ? `沿 ${'XYZ'[this.precisionContext.axisIndex]} 位移`
                  : this.precisionContext.kind === 'rotate'
                    ? `绕 ${'XYZ'[this.precisionContext.axisIndex]} 旋转`
                    : `${'XYZ'[this.precisionContext.axisIndex]} 尺寸（绝对）`,
            }
          : null,
    };
  }

  private emit(): void {
    if (this.disposed) return;
    this.revision += 1;
    this.snapshot = this.buildSnapshot();
    for (const l of this.listeners) l();
    this.scheduleSave();
  }

  /** 拖动过程中按帧合并 UI 更新，避免每个 pointermove 都渲染 React */
  private emitSoon(): void {
    if (this.pendingEmit !== null || this.disposed) return;
    this.pendingEmit = requestAnimationFrame(() => {
      this.pendingEmit = null;
      this.emit();
    });
  }

  setStatus(text: string): void {
    this.status = text;
    this.emit();
  }

  private measureText(): string | null {
    if (this.selection.length !== 2) return null;
    const m = this.geometryOps.measure(this.selection);
    if (!m) return null;
    return `${m.a} ↔ ${m.b}：中心距 ${round(m.centerDistance, 2)} mm`;
  }

  // ---------------------------------------------------------------- 文档 / 演示

  private seedDemo(): void {
    const box = this.doc.createSolid('box', { width: 100, height: 50, depth: 30 }, [0, 25, 0]);
    box.name = 'Box001';
    const cyl = this.doc.createSolid('cylinder', { radius: 30, height: 80 }, [180, 40, 0]);
    cyl.name = 'Cylinder001';
    const sphere = this.doc.createSolid('sphere', { radius: 35 }, [-170, 35, 0]);
    sphere.name = 'Sphere001';
  }

  newDocument(): void {
    this.doc.load(emptyData());
    this.doc.data.modelSeedDone = true;
    this.resetTransientState();
    this.commandManager.clear();
    this.refreshAll();
    this.setStatus('已新建空文档');
  }

  /** 载入演示场景（测试与演示用）：3 个基本体 + 自动导入 NXTR */
  loadDemoScene(): void {
    this.doc.load(emptyData());
    this.seedDemo();
    this.doc.data.modelSeedDone = true;
    this.resetTransientState();
    this.commandManager.clear();
    this.refreshAll();
    this.setStatus('已载入示例场景');
    void this.ensureDefaultModel();
  }

  private resetTransientState(): void {
    this.clearMeasure();
    this.clearSketch();
    this.clearFaceAlign();
    this.closeContextMenu();
    this.selection = [];
    this.editContext = null;
  }

  /** 清空画布：移除所有对象与约束，并阻止自动重新导入示例模型 */
  clearDocument(): void {
    if (!this.doc.all().length) {
      this.setStatus('画布已经是空的');
      return;
    }
    this.commandManager.run('清空画布', () => {
      this.doc.data.objects = {};
      this.doc.data.rootIds = [];
      this.doc.data.constraints = [];
      this.doc.data.modelSeedDone = true;
    });
    this.selection = [];
    this.editContext = null;
    this.clearMeasure();
    this.clearSketch();
    this.clearSubElement();
    this.refreshAll();
    this.setStatus('画布已清空');
  }

  loadDocument(data: CADDocumentData): void {
    this.doc.load(data);
    this.clearMeasure();
    this.clearSketch();
    this.clearFaceAlign();
    this.closeContextMenu();
    this.selection = [];
    this.editContext = null;
    this.assemblySolver.solve();
    this.commandManager.clear();
    this.refreshAll();
    this.setStatus('模型已载入');
  }

  exportJson(): string {
    return JSON.stringify(this.doc.toJSON(), null, 2);
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.persistNow();
    }, 400);
  }

  private async persistNow(): Promise<void> {
    try {
      await saveDocument(this.doc.toJSON());
      this.saveErrorShown = false;
    } catch (err) {
      if (!this.saveErrorShown) {
        this.saveErrorShown = true;
        this.setStatus(`保存失败：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private onPageHide = (): void => {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    void saveDocument(this.doc.toJSON()).catch(() => undefined);
  };

  // ---------------------------------------------------------------- 刷新链

  refreshAll(syncScene = true): void {
    this.selection = this.selection.filter((id) => !!this.doc.get(id));
    if (this.editContext && !this.doc.get(this.editContext)) this.editContext = null;
    if (syncScene) this.objectRenderer.sync(this.doc);
    this.objectRenderer.setSelection(this.selection);
    this.attachTransformControls();
    this.validateSubElement();
    this.attachModelVisuals();
    this.updateGridCoverage();
    this.emit();
  }

  /** 根据场景物体与相机视野扩展网格覆盖范围 */
  private updateGridCoverage(): void {
    const bounds = new THREE.Box3();
    let any = false;
    for (const obj of this.doc.all()) {
      if (!this.doc.isVisibleInHierarchy(obj.id)) continue;
      const box = this.objectRenderer.getWorldBox(obj.id);
      if (!box) continue;
      bounds.union(box);
      any = true;
    }

    const target = this.sceneManager.controls.target;
    const distance = this.sceneManager.camera.position.distanceTo(target);
    const margin = Math.max(600, distance * 1.1);
    const cameraBox = new THREE.Box3(
      new THREE.Vector3(target.x - margin, 0, target.z - margin),
      new THREE.Vector3(target.x + margin, 0, target.z + margin),
    );
    if (!any) bounds.copy(cameraBox);
    else bounds.union(cameraBox);

    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const extent = Math.max(size.x, size.z) * 1.25 + 400;
    this.sceneManager.setGridCoverage(center.x, center.z, extent);
  }

  private validateSubElement(): void {
    if (!this.elementInfo) return;
    const obj = this.doc.get(this.elementInfo.objectId);
    const node = this.objectRenderer.nodeFor(this.elementInfo.objectId);
    const key = obj?.geometry ? GeometryFactory.geometryKey(obj.geometry) : null;
    if (
      !obj ||
      !node ||
      obj.type === 'group' ||
      this.selection.length !== 1 ||
      this.selection[0] !== obj.id ||
      this.elementGeometryKey !== key ||
      !this.doc.isVisibleInHierarchy(obj.id) ||
      this.doc.isLockedInHierarchy(obj.id)
    ) {
      this.clearSubElement();
    }
  }

  /** 场景数据变化后：同步渲染、刷新手柄，不重建撤销栈 */
  private syncScene(): void {
    this.objectRenderer.sync(this.doc);
    this.selection = this.selection.filter((id) => !!this.doc.get(id));
    this.objectRenderer.setSelection(this.selection);
    this.attachTransformControls();
    this.attachModelVisuals();
    this.emit();
  }

  // ---------------------------------------------------------------- 选择

  private handlePick(id: string, additive: boolean, doubleClick: boolean): void {
    const obj = this.doc.get(id);
    if (!obj) return;

    // 在组合编辑上下文中点击外部对象：退出上下文，避免跨层级混选
    if (
      this.editContext &&
      id !== this.editContext &&
      !this.doc.isDescendant(id, this.editContext)
    ) {
      this.exitGroup();
      return;
    }

    if (doubleClick && obj.type === 'group') {
      this.enterGroup(id);
      return;
    }

    if (additive) {
      if (this.selection.includes(id)) {
        this.selection = this.selection.filter((s) => s !== id);
      } else {
        this.selection = [...this.selection, id];
      }
    } else {
      this.selection = [id];
    }
    this.setStatus(`${this.selection.length} 个对象已选择`);
    this.refreshSelection();
  }

  private handleEmptyClick(): void {
    if (this.editContext) {
      this.exitGroup();
      return;
    }
    if (this.selection.length) {
      this.selection = [];
      this.refreshSelection();
      this.setStatus('已取消选择');
    }
  }

  private handleBoxSelect(ids: string[], additive: boolean): void {
    if (additive) {
      const merged = new Set([...this.selection, ...ids]);
      this.selection = [...merged];
    } else {
      this.selection = ids;
    }
    this.setStatus(`框选：${this.selection.length} 个对象`);
    this.refreshSelection();
  }

  select(ids: string[], additive = false): void {
    // 从特征树直接选择上下文之外的对象时，先回到其所在层级
    if (
      this.editContext &&
      ids.some((id) => id !== this.editContext && !this.doc.isDescendant(id, this.editContext!))
    ) {
      this.editContext = null;
    }
    if (additive) {
      const merged = new Set(this.selection);
      if (ids.length === 1 && merged.has(ids[0])) {
        merged.delete(ids[0]);
      } else {
        for (const id of ids) merged.add(id);
      }
      this.selection = [...merged];
    } else {
      this.selection = [...ids];
    }
    this.refreshSelection();
  }

  private refreshSelection(): void {
    this.objectRenderer.setSelection(this.selection);
    this.attachTransformControls();
    this.validateSubElement();
    this.emit();
  }

  private isFixed(id: string): boolean {
    return this.doc.constraints.some((c) => c.type === 'fixed' && c.objectA === id);
  }

  /** 多选时去掉被另一个选中对象包含的后代，避免整体变换重复位移 */
  private topLevelSelection(ids: string[]): string[] {
    const set = new Set(ids);
    return ids.filter((id) => {
      let parentId = this.doc.get(id)?.parentId ?? null;
      let guard = 0;
      while (parentId && guard++ < 1000) {
        if (set.has(parentId)) return false;
        parentId = this.doc.get(parentId)?.parentId ?? null;
      }
      return true;
    });
  }

  enterGroup(groupId: string): void {
    const group = this.doc.get(groupId);
    if (!group || group.type !== 'group') return;
    this.editContext = groupId;
    this.selection = [];
    this.refreshSelection();
    this.setStatus(`进入组合 ${group.name}`);
  }

  exitGroup(): void {
    if (!this.editContext) return;
    const group = this.doc.get(this.editContext);
    this.editContext = group?.parentId ?? null;
    this.selection = group ? [group.id] : [];
    this.refreshSelection();
    this.setStatus('退出组合编辑');
  }

  setEditContext(id: string | null): void {
    this.editContext = id;
    this.selection = [];
    this.refreshSelection();
  }

  // ---------------------------------------------------------------- 右键菜单

  openContextMenu(x: number, y: number, id: string | null): void {
    if (id) {
      const obj = this.doc.get(id);
      if (obj) {
        if (
          this.editContext &&
          id !== this.editContext &&
          !this.doc.isDescendant(id, this.editContext)
        ) {
          this.editContext = null;
        }
        const resolved = this.doc.selectableLevelOf(id, this.editContext);
        if (!this.selection.includes(resolved)) this.selection = [resolved];
        this.objectRenderer.setSelection(this.selection);
        this.attachTransformControls();
        this.validateSubElement();
      }
    }
    this.contextMenu = { x, y, id };
    this.emit();
  }

  closeContextMenu(): void {
    if (!this.contextMenu) return;
    this.contextMenu = null;
    this.emit();
  }

  // ---------------------------------------------------------------- 工具 / 视图

  setTool(tool: ToolMode): void {
    const leavingMeasure = this.tool === 'measure' && tool !== 'measure';
    const leavingSketch = this.tool === 'sketch' && tool !== 'sketch';
    const leavingFaceAlign = this.tool === 'faceAlign' && tool !== 'faceAlign';
    this.tool = tool;
    if (tool !== 'select' && this.elementMode !== 'object') {
      this.elementMode = 'object';
      this.clearSubElement();
    }
    if (tool === 'measure') {
      this.elementMode = 'object';
      this.clearSubElement();
      this.clearMeasure();
    } else if (leavingMeasure) {
      this.clearMeasure();
    }
    if (tool === 'sketch') {
      this.elementMode = 'object';
      this.clearSubElement();
      this.clearMeasure();
    } else if (leavingSketch) {
      this.clearSketch();
    }
    if (tool === 'faceAlign') {
      this.elementMode = 'object';
      this.clearSubElement();
      this.clearMeasure();
      this.clearSketch();
      this.clearFaceAlign();
      this.setStatus('面对齐：请点击要移动物体的一个面');
    } else if (leavingFaceAlign) {
      this.clearFaceAlign();
    }
    this.alignmentGuides.clear();
    this.attachTransformControls();
    this.emit();
  }

  // ---------------------------------------------------------------- 面对齐（类似 SolidWorks 配合）

  setFaceAlignMode(mode: FaceAlignMode): void {
    if (this.faceAlignMode === mode) return;
    this.faceAlignMode = mode;
    if (this.faceAlignApplied) this.applyFaceAlign(false);
    this.emit();
  }

  setFaceAlignOffset(offset: number): void {
    if (!Number.isFinite(offset)) return;
    this.faceAlignOffset = offset;
    if (this.faceAlignApplied) this.applyFaceAlign(false);
    this.emit();
  }

  setFaceAlignCenter(alignCenter: boolean): void {
    if (this.faceAlignCenter === alignCenter) return;
    this.faceAlignCenter = alignCenter;
    if (this.faceAlignApplied) this.applyFaceAlign(false);
    this.emit();
  }

  resetFaceAlign(): void {
    this.clearFaceAlign();
    this.emit();
    this.setStatus('面对齐：请点击要移动物体的一个面');
  }

  cancelFaceAlign(): void {
    this.clearFaceAlign();
    this.setTool('select');
    this.setStatus('已退出面对齐');
  }

  private clearFaceAlign(): void {
    this.faceAlignMoving = null;
    this.faceAlignTarget = null;
    this.faceAlignStartWorld = null;
    this.faceAlignApplied = false;
    this.faceAlignOverlay.clear();
  }

  private handleFaceAlignClick(raycaster: THREE.Raycaster): boolean {
    if (this.tool !== 'faceAlign') return false;

    const meshes = this.objectRenderer.getPickMeshes().filter((m) => {
      const id = m.userData.cadId as string | undefined;
      if (!id) return false;
      const obj = this.doc.get(id);
      return !!obj && obj.properties.selectable && this.doc.isVisibleInHierarchy(id);
    });
    for (const mesh of meshes) mesh.updateWorldMatrix(true, false);

    const hits = raycaster.intersectObjects(meshes, false);
    if (!hits.length) return true;

    const hit = hits[0];
    if (hit.faceIndex == null || !hit.face) return true;
    const mesh = hit.object as THREE.Mesh;
    const rawId = mesh.userData.cadId as string | undefined;
    if (!rawId) return true;
    const objectId = this.doc.selectableLevelOf(rawId, this.editContext);
    const obj = this.doc.get(objectId);
    if (!obj) return true;

    mesh.updateWorldMatrix(true, false);
    const extracted = extractFace(mesh.geometry, hit.faceIndex, hit.face.normal, mesh.matrixWorld);
    if (!extracted) return true;
    const { centroid, worldPositions } = computeWorldFaceGeometry(
      extracted.positions,
      mesh.matrixWorld,
    );
    const normal = new THREE.Vector3(...extracted.normal).normalize();

    const pick: FaceAlignPick = {
      objectId,
      objectName: obj.name,
      centroid,
      normal,
      worldPositions,
    };

    // 尚未选择移动面，或上一组已对齐完成 → 开启新一组，先选移动面
    if (!this.faceAlignMoving || this.faceAlignApplied) {
      if (this.doc.isLockedInHierarchy(objectId) || this.isFixed(objectId)) {
        this.setStatus(`${obj.name} 已锁定或固定，无法作为移动对象`);
        return true;
      }
      this.faceAlignMoving = pick;
      this.faceAlignTarget = null;
      this.faceAlignStartWorld = null;
      this.faceAlignApplied = false;
      this.selection = [objectId];
      this.objectRenderer.setSelection(this.selection);
      this.faceAlignOverlay.show(pick, null);
      this.emit();
      this.setStatus(`已选移动面（${obj.name}），请点击目标物体的参考面`);
      return true;
    }

    // 已选移动面，正在选择目标参考面
    if (pick.objectId === this.faceAlignMoving.objectId) {
      this.setStatus('请点击另一个物体的面作为参考面');
      return true;
    }

    this.faceAlignTarget = pick;
    this.faceAlignStartWorld = this.doc.worldMatrix(this.faceAlignMoving.objectId);
    this.applyFaceAlign(true);
    return true;
  }

  private applyFaceAlign(initial: boolean): void {
    const moving = this.faceAlignMoving;
    const target = this.faceAlignTarget;
    const startWorld = this.faceAlignStartWorld;
    if (!moving || !target || !startWorld) return;
    if (!this.doc.get(moving.objectId) || !this.doc.get(target.objectId)) {
      this.clearFaceAlign();
      this.emit();
      return;
    }

    const delta = computeFaceAlignDelta(
      { centroid: moving.centroid, normal: moving.normal },
      { centroid: target.centroid, normal: target.normal },
      {
        mode: this.faceAlignMode,
        offset: this.faceAlignOffset,
        alignCenter: this.faceAlignCenter,
      },
    );
    const nextWorld = new THREE.Matrix4().multiplyMatrices(delta, startWorld);

    this.commandManager.run(initial ? '面对齐' : '调整面对齐', () => {
      this.doc.setWorldMatrix(moving.objectId, nextWorld);
      this.assemblySolver.solve();
    });

    this.faceAlignApplied = true;
    this.selection = [moving.objectId];
    this.refreshAll();

    // 高亮变换后的移动面与目标参考面
    const movedPositions = new Array<number>(moving.worldPositions.length);
    const v = new THREE.Vector3();
    for (let i = 0; i + 2 < moving.worldPositions.length; i += 3) {
      v.set(moving.worldPositions[i], moving.worldPositions[i + 1], moving.worldPositions[i + 2]).applyMatrix4(delta);
      movedPositions[i] = v.x;
      movedPositions[i + 1] = v.y;
      movedPositions[i + 2] = v.z;
    }
    const movedCentroid = moving.centroid.clone().applyMatrix4(delta);
    const movedNormal = moving.normal.clone().transformDirection(delta).normalize();
    this.faceAlignOverlay.show(
      { worldPositions: movedPositions, centroid: movedCentroid, normal: movedNormal },
      target,
    );

    const modeText = this.faceAlignMode === 'mate' ? '面对面贴合' : '同向齐平';
    const offsetText = this.faceAlignOffset !== 0 ? `，偏移 ${this.faceAlignOffset} mm` : '';
    this.setStatus(`已将 ${moving.objectName} 对齐到 ${target.objectName}（${modeText}${offsetText}）`);
  }

  // ---------------------------------------------------------------- 对齐参考线

  setGuidesEnabled(enabled: boolean): void {
    this.guidesEnabled = enabled;
    if (!enabled) this.alignmentGuides.clear();
    this.emit();
  }

  private updateAlignmentGuides(): void {
    if (!this.guidesEnabled) {
      this.alignmentGuides.clear();
      return;
    }
    const ids = this.topLevelSelection(this.selection).filter((id) => {
      const o = this.doc.get(id);
      return !!o && o.properties.visible && !this.doc.isLockedInHierarchy(id);
    });
    if (!ids.length) {
      this.alignmentGuides.clear();
      return;
    }
    const movingBox = this.objectRenderer.getSelectionWorldBox(ids);
    if (!movingBox) {
      this.alignmentGuides.clear();
      return;
    }
    const movingCenter = movingBox.getCenter(new THREE.Vector3());
    const movingSize = movingBox.getSize(new THREE.Vector3());
    const excluded = new Set(ids);
    const level = this.editContext ? this.doc.childrenOf(this.editContext) : this.doc.roots();
    const radius = movingSize.length() * 2 + 800;
    const targets: Array<{
      center: THREE.Vector3;
      size: THREE.Vector3;
      name: string;
      distance: number;
    }> = [];

    for (const obj of level) {
      if (excluded.has(obj.id) || !this.doc.isVisibleInHierarchy(obj.id)) continue;
      const box = this.objectRenderer.getWorldBox(obj.id);
      if (!box) continue;
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const distance = center.distanceTo(movingCenter);
      if (distance > radius + size.length()) continue;
      targets.push({ center, size, name: obj.name, distance });
    }

    targets.sort((a, b) => a.distance - b.distance);
    const nearest = targets.slice(0, 4);
    if (!nearest.length) {
      this.alignmentGuides.clear();
      return;
    }
    this.alignmentGuides.show(
      movingCenter,
      movingSize,
      nearest,
      Math.max(2, this.gridStep * 0.5),
    );
  }

  // ---------------------------------------------------------------- 草图拉伸

  setSketchShape(shape: 'rect' | 'circle'): void {
    this.sketchShape = shape;
    this.sketchPoints = [];
    this.sketchOverlay.clear();
    this.tool = 'sketch';
    this.elementMode = 'object';
    this.clearSubElement();
    this.clearMeasure();
    this.attachTransformControls();
    this.emit();
    this.setStatus(
      shape === 'rect'
        ? '草图拉伸：在地面点击两个对角点'
        : '草图拉伸：在地面点击圆心，再点击半径点',
    );
  }

  setSketchHeight(height: number): void {
    if (!Number.isFinite(height) || height <= 0) return;
    this.sketchHeight = height;
    this.emit();
  }

  cancelSketch(): void {
    this.clearSketch();
    this.emit();
    this.setStatus('已取消草图');
  }

  private clearSketch(): void {
    this.sketchPoints = [];
    this.sketchOverlay.clear();
  }

  private groundPoint(raycaster: THREE.Raycaster): THREE.Vector3 | null {
    const point = new THREE.Vector3();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    if (!raycaster.ray.intersectPlane(plane, point)) return null;
    return new THREE.Vector3(
      snapTo(point.x, this.gridStep),
      0,
      snapTo(point.z, this.gridStep),
    );
  }

  private handleSketchClick(raycaster: THREE.Raycaster): boolean {
    if (this.tool !== 'sketch') return false;
    const point = this.groundPoint(raycaster);
    if (!point) return true;

    if (this.sketchPoints.length === 0) {
      this.sketchPoints = [point];
      this.sketchOverlay.showPoint(point);
      this.setStatus(
        this.sketchShape === 'rect'
          ? '已确定第一个角点，点击对角点完成矩形'
          : '已确定圆心，点击半径点完成圆',
      );
      this.emit();
      return true;
    }

    const first = this.sketchPoints[0];
    const height = Math.max(1, this.sketchHeight);
    let newId = '';

    if (this.sketchShape === 'rect') {
      const width = Math.abs(point.x - first.x);
      const depth = Math.abs(point.z - first.z);
      if (width < 0.5 || depth < 0.5) {
        this.setStatus('矩形过小，请重新点击对角点');
        return true;
      }
      const cx = (first.x + point.x) / 2;
      const cz = (first.z + point.z) / 2;
      this.commandManager.run('拉伸草图', () => {
        const obj = this.doc.createSolid(
          'box',
          { width, height, depth },
          [cx, height / 2, cz],
        );
        newId = obj.id;
        this.assemblySolver.solve();
      });
      this.setStatus(`已拉伸矩形 ${width.toFixed(1)} × ${depth.toFixed(1)} × ${height} mm`);
    } else {
      const radius = Math.hypot(point.x - first.x, point.z - first.z);
      if (radius < 0.5) {
        this.setStatus('半径过小，请重新点击半径点');
        return true;
      }
      this.commandManager.run('拉伸草图', () => {
        const obj = this.doc.createSolid(
          'cylinder',
          { radius, height },
          [first.x, height / 2, first.z],
        );
        newId = obj.id;
        this.assemblySolver.solve();
      });
      this.setStatus(`已拉伸圆形 R${radius.toFixed(1)} × ${height} mm`);
    }

    this.selection = newId ? [newId] : [];
    this.clearSketch();
    this.refreshAll();
    return true;
  }

  private handleSketchMove(raycaster: THREE.Raycaster): void {
    if (this.tool !== 'sketch' || this.sketchPoints.length !== 1) return;
    const point = this.groundPoint(raycaster);
    if (!point) return;
    if (this.sketchShape === 'rect') {
      this.sketchOverlay.showRect(this.sketchPoints[0], point);
    } else {
      const radius = Math.hypot(
        point.x - this.sketchPoints[0].x,
        point.z - this.sketchPoints[0].z,
      );
      this.sketchOverlay.showCircle(this.sketchPoints[0], radius);
    }
  }

  // ---------------------------------------------------------------- 测量工具

  setMeasureMode(mode: 'surface' | 'centerline'): void {
    this.measureMode = mode;
    this.emit();
    this.setStatus(
      mode === 'centerline'
        ? '中心线测量：选择轴向，然后点击两个物体'
        : '表面测量：点击表面 / 顶点 / 边取两个目标',
    );
  }

  setMeasureAxis(axis: 'x' | 'y' | 'z'): void {
    this.measureAxis = axis;
    this.emit();
    this.setStatus(`中心线轴向：${axis.toUpperCase()}`);
  }

  clearMeasure(): void {
    this.measureTargets = [];
    this.measurePoints = [];
    this.measureResult = null;
    this.measureOverlay.clear();
  }

  private handleMeasureClick(raycaster: THREE.Raycaster, pointer: { x: number; y: number }): boolean {
    if (this.tool !== 'measure') return false;

    const meshes: THREE.Mesh[] = this.objectRenderer.getPickMeshes().filter((m) => {
      const id = m.userData.cadId as string | undefined;
      if (!id) return false;
      const obj = this.doc.get(id);
      return (
        !!obj &&
        obj.properties.selectable &&
        this.doc.isVisibleInHierarchy(id)
      );
    });
    for (const mesh of meshes) mesh.updateWorldMatrix(true, false);

    const hits = raycaster.intersectObjects(meshes, false);
    if (!hits.length) return true;

    const hit = hits[0];
    const node = hit.object as THREE.Mesh;
    const objectId = (node.userData.cadId as string | undefined) ?? null;
    const obj = this.doc.get(objectId ?? '');
    const width = this.sceneManager.renderer.domElement.clientWidth;
    const height = this.sceneManager.renderer.domElement.clientHeight;
    let target: MeasureTarget;

    if (this.measureMode === 'centerline') {
      if (!obj || !objectId) return true;
      const box = this.objectRenderer.getWorldBox(objectId);
      if (!box) return true;
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const axis = this.measureAxis;
      const axisIndex = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
      const direction = new THREE.Vector3(
        axis === 'x' ? 1 : 0,
        axis === 'y' ? 1 : 0,
        axis === 'z' ? 1 : 0,
      );
      const halfLength =
        Math.max(40, size.getComponent(axisIndex) * 0.65) + Math.max(50, size.length() * 0.15);
      target = {
        kind: 'centerline',
        origin: center,
        direction,
        halfLength,
        objectId,
        label: `${obj.name} · ${axis.toUpperCase()} 中心线`,
        detail: axis,
      };
    } else {
      let point = hit.point.clone();
      let pickKind = '表面';
      const vertex = pickVertex(
        getVertices(node.geometry),
        node,
        this.sceneManager.camera,
        width,
        height,
        pointer,
        10,
      );
      if (vertex) {
        point = vertex.world.clone();
        pickKind = '顶点';
      } else {
        const isModelMesh = !!objectId && this.doc.get(objectId)?.type === 'model';
        if (!isModelMesh) {
          const edge = pickEdge(
            getEdges(node.geometry),
            node,
            this.sceneManager.camera,
            width,
            height,
            pointer,
            8,
          );
          if (edge) {
            point = edge.point.clone();
            pickKind = '边';
          }
        }
      }
      target = {
        kind: 'point',
        point,
        objectId,
        label: `${obj?.name ?? '点'} · ${pickKind}`,
        detail: pickKind,
      };
    }

    if (this.measureTargets.length >= 2) this.measureTargets = [];
    this.measureTargets.push(target);

    this.measurePoints = [];
    this.measureResult = null;
    if (this.measureTargets.length === 1) {
      this.measurePoints =
        target.kind === 'point' ? [target.point.clone()] : [target.origin.clone()];
      this.setStatus(`已选：${target.label}，点击第二个目标`);
    } else {
      const result = computeMeasure(this.measureTargets[0], this.measureTargets[1]);
      this.measureResult = result;
      this.measurePoints = [result.aPoint.clone(), result.bPoint.clone()];
      if (result.kind === 'point-point') {
        this.setStatus(`测量距离：${round(result.distance, 2)} mm`);
      } else if (result.perpendicular !== null) {
        this.setStatus(
          `${result.kindLabel}：垂直 ${round(result.perpendicular, 2)} mm` +
            (result.along !== null ? ` · 轴向偏移 ${round(result.along, 2)} mm` : ''),
        );
      } else {
        this.setStatus(`${result.kindLabel}：${round(result.distance, 2)} mm`);
      }
    }

    this.renderMeasureOverlay();
    this.emit();
    return true;
  }

  private renderMeasureOverlay(): void {
    const guides: Array<{ a: THREE.Vector3; b: THREE.Vector3; color: number }> = [];
    for (const target of this.measureTargets) {
      if (target.kind !== 'centerline') continue;
      const index =
        Math.abs(target.direction.x) > 0.5 ? 0 : Math.abs(target.direction.y) > 0.5 ? 1 : 2;
      const color = [0xe5645c, 0x5fc47a, 0x5b8def][index];
      guides.push({
        a: target.origin.clone().addScaledVector(target.direction, -target.halfLength),
        b: target.origin.clone().addScaledVector(target.direction, target.halfLength),
        color,
      });
    }

    const anchor = this.measurePoints[0] ?? new THREE.Vector3();
    const radius = Math.max(
      1,
      this.sceneManager.camera.position.distanceTo(anchor) * 0.0045,
    );

    let label: string | undefined;
    if (this.measureResult) {
      const r = this.measureResult;
      if (r.kind === 'point-point') {
        label = `${round(r.distance, 2)} mm`;
      } else if (r.perpendicular !== null) {
        label =
          `${r.kindLabel} · 垂直 ${round(r.perpendicular, 2)} mm` +
          (r.along !== null ? ` · 轴向 ${round(r.along, 2)} mm` : '');
      } else {
        label = `${r.kindLabel} · ${round(r.distance, 2)} mm`;
      }
    } else if (this.measureTargets.length === 1) {
      label = this.measureTargets[0].label;
    }

    this.measureOverlay.show(this.measurePoints, radius, label, guides);
  }

  // ---------------------------------------------------------------- 子元素

  setElementMode(mode: ElementMode): void {
    this.elementMode = mode;
    if (mode !== 'object') {
      this.tool = 'select';
      this.clearMeasure();
      this.clearSketch();
      this.clearFaceAlign();
      this.alignmentGuides.clear();
    }
    this.clearSubElement();
    this.attachTransformControls();
    this.emit();
    const label = mode === 'face' ? '面' : mode === 'edge' ? '边' : mode === 'vertex' ? '顶点' : '对象';
    this.setStatus(mode === 'object' ? '对象选择模式' : `子元素选择：${label}`);
  }

  private clearSubElement(): void {
    this.elementInfo = null;
    this.elementGeometryKey = null;
    this.selectedFace = null;
    this.subElementOverlay.clear();
  }

  private subElementVisualSize(node: THREE.Object3D): number {
    node.updateWorldMatrix(true, false);
    const center = new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
    const worldSize = Math.max(1.2, this.sceneManager.camera.position.distanceTo(center) * 0.0045);
    const scale = node.matrixWorld.getMaxScaleOnAxis() || 1;
    return worldSize / scale;
  }

  private pickSubElement(raycaster: THREE.Raycaster, pointer: { x: number; y: number }): boolean {
    if (this.elementMode === 'object' || this.selection.length !== 1) return false;
    const id = this.selection[0];
    const obj = this.doc.get(id);
    const node = this.objectRenderer.nodeFor(id);
    if (
      !obj ||
      !node ||
      obj.type === 'group' ||
      !obj.geometry ||
      !(node instanceof THREE.Mesh) ||
      !this.doc.isVisibleInHierarchy(id) ||
      this.doc.isLockedInHierarchy(id)
    ) {
      return false;
    }
    const width = this.sceneManager.renderer.domElement.clientWidth;
    const height = this.sceneManager.renderer.domElement.clientHeight;
    const geometryKey = GeometryFactory.geometryKey(obj.geometry);

    if (this.elementMode === 'face') {
      if (obj.type === 'sphere') {
        this.setStatus('球体没有平面面片，请使用对象或顶点模式');
        return true;
      }
      node.updateWorldMatrix(true, true);
      const hits = raycaster.intersectObject(node, false);
      if (!hits.length) return false;
      const hit = hits[0];
      const localNormal = hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0);
      const face = extractFace(node.geometry, hit.faceIndex ?? -1, localNormal, node.matrixWorld);
      if (!face) return false;
      const ln = new THREE.Vector3(...face.localNormal);
      const absX = Math.abs(ln.x);
      const absY = Math.abs(ln.y);
      const absZ = Math.abs(ln.z);
      const faceAxis: 0 | 1 | 2 = absX >= absY && absX >= absZ ? 0 : absY >= absZ ? 1 : 2;
      const component = ln.getComponent(faceAxis);
      const aligned = Math.abs(component) > 0.95;
      this.elementInfo = {
        objectId: id,
        kind: 'face',
        index: face.index,
        area: face.area,
        normal: face.normal,
        triangles: face.triangles,
        faceAxis: aligned ? faceAxis : undefined,
        faceSign: aligned ? (component >= 0 ? 1 : -1) : undefined,
      };
      this.elementGeometryKey = geometryKey;
      this.selectedFace = { objectId: id, extraction: face };
      this.subElementOverlay.showFace(face.positions);
      this.subElementOverlay.follow(node.matrixWorld);
      this.emit();
      this.setStatus(`已选择面：${round(face.area, 2)} mm²`);
      return true;
    }

    if (this.elementMode === 'edge') {
      const hit = pickEdge(
        getEdges(node.geometry),
        node,
        this.sceneManager.camera,
        width,
        height,
        pointer,
      );
      if (!hit) return false;
      const radius = this.subElementVisualSize(node) * 0.28;
      this.elementInfo = {
        objectId: id,
        kind: 'edge',
        index: hit.index,
        length: hit.length,
      };
      this.elementGeometryKey = geometryKey;
      this.subElementOverlay.showEdge(hit.a, hit.b, Math.max(0.12, radius));
      this.subElementOverlay.follow(node.matrixWorld);
      this.emit();
      this.setStatus(`已选择边：${round(hit.length, 2)} mm`);
      return true;
    }

    const hit = pickVertex(
      getVertices(node.geometry),
      node,
      this.sceneManager.camera,
      width,
      height,
      pointer,
    );
    if (!hit) return false;
    this.elementInfo = {
      objectId: id,
      kind: 'vertex',
      index: hit.index,
      localPosition: [hit.local.x, hit.local.y, hit.local.z],
      worldPosition: [hit.world.x, hit.world.y, hit.world.z],
    };
    this.elementGeometryKey = geometryKey;
    this.subElementOverlay.showVertex(hit.local, this.subElementVisualSize(node));
    this.subElementOverlay.follow(node.matrixWorld);
    this.emit();
    this.setStatus(
      `已选择顶点：(${round(hit.world.x, 2)}, ${round(hit.world.y, 2)}, ${round(hit.world.z, 2)}) mm`,
    );
    return true;
  }

  setSnapEnabled(enabled: boolean): void {
    this.snapEnabled = enabled;
    if (!enabled) this.snapEngine.endDrag();
    this.setStatus(enabled ? '吸附已开启' : '吸附已关闭');
  }

  setGridStep(step: number): void {
    this.gridStep = step;
    this.sceneManager.setGridStep(step);
    this.emit();
  }

  setGridVisible(visible: boolean): void {
    this.gridVisible = visible;
    this.sceneManager.setGridVisible(visible);
    this.emit();
  }

  setView(view: ViewName): void {
    this.sceneManager.setView(view);
    this.emit();
  }

  toggleProjection(): void {
    this.sceneManager.toggleProjection();
    this.syncCameraToControls();
    this.emit();
  }

  setProjection(mode: ProjectionMode): void {
    this.sceneManager.setProjection(mode);
    this.syncCameraToControls();
    this.emit();
  }

  focusSelection(): void {
    const box = this.selection.length
      ? this.objectRenderer.getSelectionWorldBox(this.selection)
      : this.objectRenderer.getSelectionWorldBox(this.doc.data.rootIds);
    if (box) this.sceneManager.focusOn(box);
  }

  private syncCameraToControls(): void {
    this.transformControls.camera = this.sceneManager.camera;
  }

  // ---------------------------------------------------------------- 变换手柄

  private attachTransformControls(): void {
    const tc = this.transformControls;
    tc.detach();
    this.removeProxy();

    const singleSolid = this.selection.length === 1 ? this.doc.get(this.selection[0]) : undefined;
    this.resizeGizmo.attach(
      this.tool === 'resize' &&
        singleSolid &&
        (isPrimitiveType(singleSolid.type) || isModelType(singleSolid.type)) &&
        this.doc.isVisibleInHierarchy(singleSolid.id) &&
        !this.doc.isLockedInHierarchy(singleSolid.id) &&
        !this.isFixed(singleSolid.id)
        ? singleSolid.id
        : null,
    );
    this.resizeGizmo.setEnabled(this.tool === 'resize');

    if (
      this.tool === 'select' ||
      this.tool === 'resize' ||
      this.tool === 'measure' ||
      this.tool === 'sketch' ||
      this.tool === 'faceAlign'
    ) {
      this.tcHelper.visible = false;
      return;
    }

    let ids = this.topLevelSelection(this.selection).filter((id) => {
      const o = this.doc.get(id);
      return (
        !!o &&
        this.doc.isVisibleInHierarchy(id) &&
        !this.doc.isLockedInHierarchy(id) &&
        !this.isFixed(id)
      );
    });
    if (this.tool === 'scale') {
      ids = ids.filter((id) => this.doc.get(id)?.type === 'group');
    }
    if (!ids.length) {
      this.tcHelper.visible = false;
      return;
    }

    tc.setMode(this.tool === 'rotate' ? 'rotate' : this.tool === 'scale' ? 'scale' : 'translate');
    this.tcHelper.visible = true;

    if (ids.length === 1) {
      const node = this.objectRenderer.nodeFor(ids[0]);
      if (node) tc.attach(node);
      return;
    }

    const box = this.objectRenderer.getSelectionWorldBox(ids);
    if (!box) return;
    const center = box.getCenter(new THREE.Vector3());
    const proxy = new THREE.Object3D();
    proxy.position.copy(center);
    proxy.name = 'MultiSelectProxy';
    this.sceneManager.scene.add(proxy);
    this.proxy = proxy;
    tc.attach(proxy);
  }

  private removeProxy(): void {
    if (this.proxy) {
      this.transformControls.detach();
      this.proxy.removeFromParent();
      this.proxy = null;
    }
  }

  private onTcDraggingChanged = (event: { value: unknown }): void => {
    const dragging = !!event.value;
    this.sceneManager.controls.enabled = !dragging;
    if (dragging) {
      this.draggingBefore = this.commandManager.begin();
      let ids = this.topLevelSelection(this.selection).filter((id) => {
        const o = this.doc.get(id);
        return (
          !!o &&
          this.doc.isVisibleInHierarchy(id) &&
          !this.doc.isLockedInHierarchy(id) &&
          !this.isFixed(id)
        );
      });
      if (this.tool === 'scale') {
        ids = ids.filter((id) => this.doc.get(id)?.type === 'group');
      }
      this.capturePrecisionContext(ids);
      this.snapEngine.beginDrag(ids);
      if (this.proxy) {
        this.proxy.updateMatrixWorld(true);
        this.proxyStartInverse.copy(this.proxy.matrixWorld).invert();
        this.multiStarts.clear();
        for (const id of ids) this.multiStarts.set(id, this.doc.worldMatrix(id));
      }
    } else {
      this.snapEngine.endDrag();
      this.alignmentGuides.clear();
      this.applyPrecision();
      this.snapType = null;
      if (this.draggingBefore) {
        // 拖动结束后求解装配约束，让被约束的对象一起进入同一条撤销记录
        this.assemblySolver.solve();
        const label =
          this.tool === 'rotate' ? '旋转' : this.tool === 'scale' ? '缩放' : '移动';
        const changed = this.commandManager.commit(label, this.draggingBefore);
        this.draggingBefore = null;
        if (changed) this.setStatus(`${label}完成`);
      }
      this.refreshAll();
    }
  };

  private onTcObjectChange = (): void => {
    const mode = this.tool;
    if (this.proxy) {
      this.applyMultiTransform(mode);
      if (mode === 'translate') this.updateAlignmentGuides();
      else this.alignmentGuides.clear();
      this.emitSoon();
      return;
    }

    const node = this.transformControls.object;
    if (!node) return;
    const id = node.userData.cadId as string | undefined;
    const obj = this.doc.get(id);
    if (!obj) return;
    if (this.doc.isLockedInHierarchy(id!)) return;

    if (mode === 'rotate' && this.snapEnabled) {
      snapObjectRotation(node);
    }

    if (mode === 'translate' && this.snapEnabled) {
      this.snapSingleNode(node, obj);
    }

    obj.transform.position = [node.position.x, node.position.y, node.position.z];
    obj.transform.rotation = [node.rotation.x, node.rotation.y, node.rotation.z];
    obj.transform.scale = [node.scale.x, node.scale.y, node.scale.z];
    this.objectRenderer.sync(this.doc);
    if (mode === 'translate') this.updateAlignmentGuides();
    else this.alignmentGuides.clear();
    this.emitSoon();
  };

  private snapSingleNode(node: THREE.Object3D, obj: CADObject): void {
    const worldPos = node.getWorldPosition(new THREE.Vector3());
    const quat = node.getWorldQuaternion(new THREE.Quaternion());
    // 用整个物体的包围盒特征点去吸附，而不是只把原点吸到目标点上
    const movingBox = this.objectRenderer.getWorldBox(obj.id) ?? undefined;
    const hit = this.snapEngine.findSnap(
      worldPos,
      this.interaction.getPointer(),
      {
        gridStep: this.gridStep,
        pixelThreshold: SNAP_PX,
        enabled: this.snapEnabled,
      },
      { quaternion: quat, mask: axisMask(this.transformControls.axis) },
      movingBox,
    );
    this.snapType = hit?.type ?? null;
    if (!hit) return;
    const parent = node.parent;
    const local = parent ? parent.worldToLocal(hit.position.clone()) : hit.position.clone();
    node.position.copy(local);
    obj.transform.position = [node.position.x, node.position.y, node.position.z];
  }

  private applyMultiTransform(mode: ToolMode): void {
    const proxy = this.proxy;
    if (!proxy) return;
    if (mode === 'rotate' && this.snapEnabled) snapObjectRotation(proxy);
    proxy.updateMatrixWorld(true);

    const delta = new THREE.Matrix4().multiplyMatrices(proxy.matrixWorld, this.proxyStartInverse);

    // 1) 先应用本帧未吸附的整体变换
    for (const [id, start] of this.multiStarts) {
      const world = new THREE.Matrix4().multiplyMatrices(delta, start);
      this.doc.setWorldMatrix(id, world);
    }
    this.objectRenderer.sync(this.doc);

    // 2) 平移时再用“整体包围盒的特征点”进行吸附
    this.snapType = null;
    if (mode === 'translate' && this.snapEnabled && this.multiStarts.size) {
      const ids = [...this.multiStarts.keys()];
      const box = this.objectRenderer.getSelectionWorldBox(ids);
      if (box) {
        const center = box.getCenter(new THREE.Vector3());
        const quat = proxy.getWorldQuaternion(new THREE.Quaternion());
        const hit = this.snapEngine.findSnap(
          center,
          this.interaction.getPointer(),
          {
            gridStep: this.gridStep,
            pixelThreshold: SNAP_PX,
            enabled: true,
          },
          { quaternion: quat, mask: axisMask(this.transformControls.axis) },
          box,
        );
        this.snapType = hit?.type ?? null;
        if (hit) {
          const correction = hit.position.clone().sub(center);
          if (correction.lengthSq() > 1e-10) {
            for (const id of ids) this.doc.translateWorld(id, correction);
            this.objectRenderer.sync(this.doc);
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- 拖动中的精确输入

  private capturePrecisionContext(ids: string[]): void {
    this.precisionContext = null;
    this.precisionText = '';
    if (ids.length !== 1 || (this.tool !== 'translate' && this.tool !== 'rotate')) return;
    const axis = this.transformControls.axis;
    const axisIndex = axis === 'X' ? 0 : axis === 'Y' ? 1 : axis === 'Z' ? 2 : -1;
    if (axisIndex < 0) return;
    const obj = this.doc.get(ids[0]);
    if (!obj) return;
    const matrix = this.doc.worldMatrix(ids[0]);
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    matrix.decompose(position, quaternion, scale);
    this.precisionContext = {
      kind: this.tool === 'rotate' ? 'rotate' : 'translate',
      axisIndex: axisIndex as 0 | 1 | 2,
      objectId: obj.id,
      startMatrix: matrix,
      startPosition: position,
      startQuaternion: quaternion,
      startScale: scale,
    };
  }

  /** 在拖动结束前应用用户键入的精确值；无输入时保留鼠标结果 */
  private applyPrecision(): void {
    const context = this.precisionContext;
    const text = this.precisionText.trim();
    const value = Number(text);
    const valid = !!context && text !== '' && Number.isFinite(value);
    if (context && valid) {
      if (context.kind === 'translate') {
        const axis = new THREE.Vector3()
          .setComponent(context.axisIndex, 1)
          .applyQuaternion(context.startQuaternion)
          .normalize();
        const target = context.startPosition.clone().addScaledVector(axis, value);
        const matrix = context.startMatrix.clone();
        matrix.elements[12] = target.x;
        matrix.elements[13] = target.y;
        matrix.elements[14] = target.z;
        this.doc.setWorldMatrix(context.objectId, matrix);
        this.objectRenderer.sync(this.doc);
      } else if (context.kind === 'rotate') {
        const axis = new THREE.Vector3()
          .setComponent(context.axisIndex, 1)
          .applyQuaternion(context.startQuaternion)
          .normalize();
        const delta = new THREE.Quaternion().setFromAxisAngle(axis, degToRad(value));
        const quaternion = delta.multiply(context.startQuaternion);
        const matrix = new THREE.Matrix4().compose(
          context.startPosition,
          quaternion,
          context.startScale,
        );
        this.doc.setWorldMatrix(context.objectId, matrix);
        this.objectRenderer.sync(this.doc);
      } else {
        this.applyPrecisionResize(Math.max(1, value));
      }
      this.emit();
    }
    this.precisionContext = null;
    this.precisionText = '';
  }

  private applyPrecisionResize(size: number): void {
    const drag = this.resizeDrag;
    if (!drag) return;
    const obj = this.doc.get(drag.objectId);
    if (!obj) return;

    if (isModelType(obj.type) && obj.model) {
      this.applyModelSizeFromStart(drag, Math.max(1, size));
      this.clearSubElement();
      this.objectRenderer.sync(this.doc);
      return;
    }

    if (!isPrimitiveType(obj.type)) return;
    const params = GeometryFactory.withAxisSize(obj, drag.info.axis, size);
    if (!params) return;
    this.doc.setGeometry(obj.id, { type: obj.geometry!.type, parameters: params });
    const shift = drag.axisWorld
      .clone()
      .multiplyScalar((drag.info.dir * (size - drag.startSize)) / 2);
    const world = drag.startWorldMatrix.clone();
    world.elements[12] += shift.x;
    world.elements[13] += shift.y;
    world.elements[14] += shift.z;
    this.doc.setWorldMatrix(obj.id, world);
    this.clearSubElement();
    this.objectRenderer.sync(this.doc);
  }

  /** 返回 true 表示按键已被精确输入消费 */
  private handlePrecisionKey(ev: KeyboardEvent): boolean {
    if (!this.precisionContext) return false;
    if (!this.transformControls.dragging && !this.resizeDrag) return false;

    const key = ev.key;
    if (/^[0-9]$/.test(key)) {
      ev.preventDefault();
      this.precisionText = (this.precisionText + key).slice(0, 12);
      this.emit();
      return true;
    }
    if (key === '.') {
      ev.preventDefault();
      if (!this.precisionText.includes('.')) this.precisionText += '.';
      this.emit();
      return true;
    }
    if (key === '-') {
      ev.preventDefault();
      if (!this.precisionText) this.precisionText = '-';
      this.emit();
      return true;
    }
    if (key === 'Backspace') {
      ev.preventDefault();
      this.precisionText = this.precisionText.slice(0, -1);
      this.emit();
      return true;
    }
    if (key === 'Enter') {
      ev.preventDefault();
      if (this.precisionText) this.setStatus('松开鼠标应用精确值');
      return true;
    }
    if (key === 'Escape') {
      ev.preventDefault();
      this.precisionText = '';
      this.emit();
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- 尺寸编辑


  /**
   * 模型尺寸拖动/精确输入：始终从拖动起点计算，避免每帧累计位移。
   * 缩放围绕对象枢轴（包围盒中心）进行，再沿轴向平移一半尺寸差，保持对侧面固定。
   */
  private applyModelSizeFromStart(drag: ResizeDrag, newSize: number): void {
    const obj = this.doc.get(drag.objectId);
    if (!obj || !obj.model) return;
    const axis = drag.info.axis;
    const sourceSize = obj.model.sourceSize[axis];
    if (!(sourceSize > 0) || !(drag.startSize > 0)) return;

    const startScale = drag.startSize / sourceSize;
    const newScale = Math.max(0.001, newSize / sourceSize);
    const matrix = drag.startWorldMatrix.clone();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    matrix.decompose(position, quaternion, scale);
    scale.setComponent(axis, scale.getComponent(axis) * (newScale / startScale));
    const shift = drag.axisWorld
      .clone()
      .multiplyScalar((drag.info.dir * (newSize - drag.startSize)) / 2);
    position.add(shift);
    this.doc.setWorldMatrix(
      drag.objectId,
      new THREE.Matrix4().compose(position, quaternion, scale),
    );
  }

  private rayFromPointer(): THREE.Ray {
    const canvas = this.sceneManager.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    const pointer = this.interaction.getPointer();
    this.raycaster.setFromCamera(
      new THREE.Vector2((pointer.x / rect.width) * 2 - 1, -(pointer.y / rect.height) * 2 + 1),
      this.sceneManager.camera,
    );
    return this.raycaster.ray;
  }

  private startResize(info: ResizeHandleInfo): void {
    const obj = this.doc.get(info.objectId);
    const node = this.objectRenderer.nodeFor(info.objectId);
    if (!obj || !node || (!isPrimitiveType(obj.type) && !isModelType(obj.type))) return;
    node.updateWorldMatrix(true, true);

    const startWorldMatrix = this.doc.worldMatrix(obj.id);
    const startPoint = info.center
      .clone()
      .addScaledVector(info.axisWorld, info.size * 0.5 * info.dir);

    // 操作平面：包含拖动轴、并尽量朝向相机。
    // 直接使用与轴垂直的平面会让射线交点永远落在该平面上，投影到轴的位移恒为 0。
    const viewDir = this.sceneManager.camera.position.clone().sub(info.center).normalize();
    const axis = info.axisWorld.clone().setLength(1);
    let normal = viewDir.clone().sub(axis.clone().multiplyScalar(viewDir.dot(axis)));
    if (normal.lengthSq() < 1e-6) {
      normal = new THREE.Vector3(1, 0, 0).cross(axis);
    }
    if (normal.lengthSq() < 1e-6) {
      normal = new THREE.Vector3(0, 0, 1).cross(axis);
    }
    normal.normalize();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, startPoint);

    // 以按下瞬间的射线交点作为拖动原点，避免点击手柄边缘时尺寸跳变
    const ray = this.rayFromPointer();
    const clickHit = new THREE.Vector3();
    const anchor = ray.intersectPlane(plane, clickHit) ? clickHit : startPoint;

    this.sceneManager.controls.enabled = false;
    this.draggingBefore = null;
    this.resizeDrag = {
      info,
      before: this.commandManager.begin(),
      startWorldMatrix,
      startPoint: anchor,
      plane,
      startSize: info.size,
      axisWorld: info.axisWorld.clone(),
      objectId: obj.id,
    };
    this.snapEngine.beginDrag([obj.id]);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    startWorldMatrix.decompose(pos, quat, scale);
    this.precisionContext = {
      kind: 'resize',
      axisIndex: info.axis,
      objectId: obj.id,
      startMatrix: startWorldMatrix.clone(),
      startPosition: pos,
      startQuaternion: quat,
      startScale: scale,
    };
    this.precisionText = '';
    this.setStatus(`尺寸编辑：${info.axis === 0 ? 'X' : info.axis === 1 ? 'Y' : 'Z'} 轴`);
  }

  private moveResize(): void {
    const drag = this.resizeDrag;
    if (!drag) return;
    const ray = this.rayFromPointer();
    const hitPoint = new THREE.Vector3();
    if (!ray.intersectPlane(drag.plane, hitPoint)) return;

    const delta = hitPoint.clone().sub(drag.startPoint).dot(drag.axisWorld) * drag.info.dir;
    let newSize = Math.max(1, drag.startSize + delta);
    if (this.snapEnabled) {
      const step = this.gridStep >= 5 ? this.gridStep : 1;
      newSize = Math.max(1, snapTo(newSize, step));
    }
    this.snapType = this.snapEnabled ? 'grid' : null;

    const obj = this.doc.get(drag.objectId);
    if (!obj) return;

    if (isModelType(obj.type) && obj.model) {
      this.applyModelSizeFromStart(drag, newSize);
      this.clearSubElement();
      this.objectRenderer.sync(this.doc);
      this.emitSoon();
      return;
    }

    const params = GeometryFactory.withAxisSize(obj, drag.info.axis, newSize);
    if (!params) return;
    this.doc.setGeometry(obj.id, { type: obj.geometry!.type, parameters: params });
    this.clearSubElement();

    // 保持对侧面不动：中心沿拖动方向移动尺寸差的一半
    const shift = drag.axisWorld.clone().multiplyScalar((drag.info.dir * (newSize - drag.startSize)) / 2);
    const world = drag.startWorldMatrix.clone();
    world.elements[12] += shift.x;
    world.elements[13] += shift.y;
    world.elements[14] += shift.z;
    this.doc.setWorldMatrix(obj.id, world);

    this.objectRenderer.sync(this.doc);
    this.emitSoon();
  }

  private endResize(): void {
    const drag = this.resizeDrag;
    if (!drag) return;
    this.applyPrecision();
    this.resizeDrag = null;
    this.sceneManager.controls.enabled = true;
    this.snapEngine.endDrag();
    this.snapType = null;
    this.assemblySolver.solve();
    const changed = this.commandManager.commit('尺寸调整', drag.before);
    if (changed) this.setStatus('尺寸已更新');
    this.refreshAll(false);
    this.objectRenderer.sync(this.doc);
    this.emit();
  }

  // ---------------------------------------------------------------- 几何操作

  addSolid(type: PrimitiveType): void {
    const defaults = GeometryFactory.defaultParams(type);
    const halfHeight =
      type === 'box' ? defaults.height / 2 : type === 'sphere' ? defaults.radius : defaults.height / 2;
    const target = this.sceneManager.controls.target;
    const index = this.doc.all().length;
    const worldPos = new THREE.Vector3(
      snapTo(target.x + (index % 5) * 40, this.gridStep),
      halfHeight,
      snapTo(target.z, this.gridStep),
    );

    let newId = '';
    this.commandManager.run(`添加${labelOf(type)}`, () => {
      const obj = this.doc.createSolid(type, defaults, [0, 0, 0]);
      if (this.editContext) {
        this.doc.addObject(obj, this.editContext);
        const parentWorld = this.doc.worldMatrix(this.editContext);
        const local = worldPos.clone().applyMatrix4(parentWorld.clone().invert());
        obj.transform.position = [local.x, local.y, local.z];
      } else {
        obj.transform.position = [worldPos.x, worldPos.y, worldPos.z];
      }
      newId = obj.id;
    });
    this.selection = newId ? [newId] : [];
    this.setTool('translate');
    this.refreshAll();
    this.setStatus(`已添加${labelOf(type)}`);
  }

  deleteSelection(): void {
    if (!this.selection.length) return;
    const ids = this.topLevelSelection(this.selection).filter((id) => !this.doc.isLockedInHierarchy(id));
    if (!ids.length) {
      this.setStatus('所选对象已锁定，无法删除');
      return;
    }
    this.commandManager.run('删除', () => {
      for (const id of ids) this.doc.remove(id);
      if (this.editContext && !this.doc.get(this.editContext)) this.editContext = null;
    });
    this.selection = [];
    this.refreshAll();
    this.setStatus('已删除');
  }

  duplicateSelection(): void {
    if (!this.selection.length) return;
    const source = this.topLevelSelection(this.selection);
    let newIds: string[] = [];
    this.commandManager.run('复制', () => {
      newIds = this.groupManager.duplicate(source, [this.gridStep * 3, 0, 0]);
    });
    this.selection = newIds;
    this.refreshAll();
    this.setStatus(`已复制 ${newIds.length} 个对象`);
  }

  groupSelection(): void {
    const source = this.topLevelSelection(this.selection);
    if (source.length < 2) {
      this.setStatus('组合需要至少选择 2 个对象');
      return;
    }
    let groupId: string | null = null;
    this.commandManager.run('组合', () => {
      groupId = this.groupManager.group(source);
    });
    if (groupId) {
      this.selection = [groupId];
      this.refreshAll();
      this.setStatus('已组合');
    } else {
      this.setStatus('组合失败：对象需处于同一层级且未锁定');
      this.refreshAll(false);
    }
  }

  ungroupSelection(): void {
    const allGroups = this.topLevelSelection(this.selection).filter(
      (id) => this.doc.get(id)?.type === 'group',
    );
    if (!allGroups.length) {
      this.setStatus('请选择一个组合');
      return;
    }
    const groups = allGroups.filter((id) => !this.doc.isLockedInHierarchy(id));
    if (!groups.length) {
      this.setStatus('所选组合已锁定，无法解组');
      return;
    }
    const freed: string[] = [];
    this.commandManager.run('解组', () => {
      for (const g of groups) {
        const result = this.groupManager.ungroup(g);
        freed.push(...result);
      }
      if (this.editContext && !this.doc.get(this.editContext)) this.editContext = null;
    });
    this.selection = freed;
    this.refreshAll();
    this.setStatus('已解组');
  }

  align(axis: Axis, mode: AlignMode): void {
    const ids = this.topLevelSelection(this.selection);
    if (ids.length < 2) {
      this.setStatus('对齐需要至少 2 个对象');
      return;
    }
    let ok = false;
    this.commandManager.run('对齐', () => {
      ok = this.geometryOps.align(ids, axis, mode);
      if (ok) this.assemblySolver.solve();
    });
    this.refreshAll();
    this.setStatus(ok ? '已对齐' : '对齐无变化');
  }

  distribute(axis: Axis): void {
    const ids = this.topLevelSelection(this.selection);
    if (ids.length < 3) {
      this.setStatus('分布需要至少 3 个对象');
      return;
    }
    let ok = false;
    this.commandManager.run('分布', () => {
      ok = this.geometryOps.distribute(ids, axis);
      if (ok) this.assemblySolver.solve();
    });
    this.refreshAll();
    this.setStatus(ok ? '已均匀分布' : '分布无变化');
  }

  /** 阶段 8：网格布尔并集 / 差集 / 交集（实验性，非 B-Rep） */
  booleanSelection(op: BooleanOp): void {
    const ids = this.topLevelSelection(this.selection);
    if (ids.length < 2) {
      this.setStatus('布尔运算需要至少选择 2 个实体');
      return;
    }
    const objs = ids.map((id) => this.doc.get(id)!);
    if (objs.some((o) => !o || o.type === 'group' || !o.geometry)) {
      this.setStatus('布尔运算仅支持实体（组合请先解组）');
      return;
    }
    if (objs.some((o) => this.doc.isLockedInHierarchy(o.id))) {
      this.setStatus('所选对象已锁定，无法进行布尔运算');
      return;
    }

    // 数学运算依赖最新的世界矩阵
    this.objectRenderer.sync(this.doc);
    const before = this.commandManager.begin();
    const result = this.booleanEngine.evaluate(ids, op);
    if (!result) {
      this.setStatus('布尔运算失败或结果为空');
      return;
    }

    try {
      const obj = this.doc.createMesh(result.geometry, result.name, result.center);
      for (const id of ids) this.doc.remove(id);
      const label = op === 'union' ? '布尔并集' : op === 'subtract' ? '布尔差集' : '布尔交集';
      this.commandManager.commit(label, before);
      this.selection = [obj.id];
      this.refreshAll();
      this.setStatus(`${label}完成：${result.triangles} 个三角面（网格体）`);
    } catch (err) {
      console.error(err);
      this.doc.load(before);
      this.refreshAll();
      this.setStatus('布尔运算失败');
    }
  }

  /** 对选中的面做拉伸 / 切除：基本体走参数化，网格体走网格布尔棱柱 */
  extrudeSelectedFace(distance: number, mode: 'extrude' | 'cut'): void {
    const info = this.elementInfo;
    if (!info || info.kind !== 'face') {
      this.setStatus('请先在面模式下选择一个面');
      return;
    }
    if (!Number.isFinite(distance) || distance <= 0) {
      this.setStatus('请输入大于 0 的拉伸 / 切除距离');
      return;
    }
    const obj = this.doc.get(info.objectId);
    if (!obj) return;

    if (obj.type === 'mesh') {
      this.extrudeMeshFace(obj.id, distance, mode);
      return;
    }

    if (info.faceAxis === undefined || info.faceSign === undefined) {
      this.setStatus('请选择一个轴对齐平面');
      return;
    }
    if (!isPrimitiveType(obj.type) || obj.type === 'sphere') {
      this.setStatus('面拉伸目前支持长方体与圆柱体的平面 / 端面');
      return;
    }
    if (obj.type === 'cylinder' && info.faceAxis !== 1) {
      this.setStatus('圆柱体只有上下端面可拉伸；侧面不是平面');
      return;
    }

    const axis = info.faceAxis;
    const faceSign = info.faceSign;
    const sizes = GeometryFactory.extents(obj);
    const current = sizes[axis];
    const signedDelta = mode === 'extrude' ? distance : -distance;
    const newSize = Math.max(1, current + signedDelta);
    const actualDelta = newSize - current;
    if (Math.abs(actualDelta) < 1e-6) {
      this.setStatus('尺寸已到下限，无法继续切除');
      return;
    }

    this.commandManager.run(mode === 'extrude' ? '拉伸面' : '切除面', () => {
      const params = GeometryFactory.withAxisSize(obj, axis, newSize);
      if (!params) return;
      this.doc.setGeometry(obj.id, { type: obj.geometry!.type, parameters: params });

      const worldQuat = this.doc.worldQuaternion(obj.id);
      const localAxis = new THREE.Vector3().setComponent(axis, 1);
      const worldAxis = localAxis.applyQuaternion(worldQuat).normalize();
      // 选中的面朝 faceSign 方向；中心沿该方向移动尺寸变化量的一半，保持对面固定
      const shift = worldAxis.clone().multiplyScalar(faceSign * (actualDelta / 2));
      this.doc.translateWorld(obj.id, shift);
      this.assemblySolver.solve();
    });
    this.clearSubElement();
    this.refreshAll();
    this.setStatus(
      `${mode === 'extrude' ? '拉伸' : '切除'}面 ${round(Math.abs(actualDelta), 2)} mm`,
    );
  }

  /** 网格体：把选中面的三角面沿法向挤出成棱柱，再与对象做并 / 差 */
  private extrudeMeshFace(objectId: string, distance: number, mode: 'extrude' | 'cut'): void {
    const face = this.selectedFace;
    const node = this.objectRenderer.nodeFor(objectId);
    if (!face || face.objectId !== objectId || !node) {
      this.setStatus('请重新选择网格体上的面');
      return;
    }
    node.updateWorldMatrix(true, true);
    const local = new THREE.Vector3();
    const worldTriangles: number[] = [];
    for (let i = 0; i + 2 < face.extraction.positions.length; i += 3) {
      local
        .set(
          face.extraction.positions[i],
          face.extraction.positions[i + 1],
          face.extraction.positions[i + 2],
        )
        .applyMatrix4(node.matrixWorld);
      worldTriangles.push(local.x, local.y, local.z);
    }

    const prism = buildFacePrism(worldTriangles, distance, mode);
    if (!prism) {
      this.setStatus('无法从该面生成拉伸棱柱');
      return;
    }

    const before = this.commandManager.begin();
    let result;
    try {
      result = this.booleanEngine.evaluateWithExtraGeometry(
        objectId,
        prism,
        mode === 'extrude' ? 'union' : 'subtract',
        mode === 'extrude' ? 'Extrusion' : 'Cut',
      );
    } finally {
      prism.dispose();
    }
    if (!result) {
      this.setStatus('网格面拉伸失败（结果为空或布尔失败）');
      return;
    }

    try {
      const newObj = this.doc.createMesh(result.geometry, result.name, result.center);
      this.doc.remove(objectId);
      this.assemblySolver.solve();
      this.commandManager.commit(mode === 'extrude' ? '拉伸面' : '切除面', before);
      this.selection = [newObj.id];
      this.clearSubElement();
      this.refreshAll();
      this.setStatus(
        `${mode === 'extrude' ? '拉伸' : '切除'}网格面 ${round(distance, 2)} mm（${result.triangles} 面）`,
      );
    } catch (err) {
      console.error(err);
      this.doc.load(before);
      this.refreshAll();
      this.setStatus('网格面拉伸失败');
    }
  }

  // ---------------------------------------------------------------- 装配约束

  addAssemblyConstraint(type: AssemblyConstraintType, axis?: 'x' | 'y' | 'z', value?: number): void {
    const ids = this.topLevelSelection(this.selection);

    if (type === 'fixed') {
      if (ids.length !== 1) {
        this.setStatus('固定约束需要选择一个对象');
        return;
      }
      const id = ids[0];
      if (this.doc.constraints.some((c) => c.type === 'fixed' && c.objectA === id)) {
        this.setStatus('该对象已固定');
        return;
      }
      this.commandManager.run('固定', () => {
        this.doc.addConstraint('fixed', id, null);
      });
      this.refreshAll();
      this.setStatus('已添加固定约束');
      return;
    }

    if (ids.length !== 2) {
      this.setStatus('装配约束需要选择两个对象');
      return;
    }
    if (this.doc.isLockedInHierarchy(ids[0]) && this.doc.isLockedInHierarchy(ids[1])) {
      this.setStatus('两个对象都已锁定 / 固定，约束不会产生变化');
      return;
    }
    if ((type === 'distance' || type === 'angle') && (!axis || !Number.isFinite(value))) {
      this.setStatus(type === 'distance' ? '距离约束需要轴与数值' : '角度约束需要轴与角度');
      return;
    }
    if (type === 'perpendicular' && !axis) {
      this.setStatus('垂直约束需要选择旋转轴');
      return;
    }

    const useAxis =
      type === 'distance' || type === 'angle' || type === 'perpendicular'
        ? axis ?? 'y'
        : undefined;
    const useValue = type === 'distance' || type === 'angle' ? value : undefined;

    this.commandManager.run('添加装配约束', () => {
      this.doc.addConstraint(type, ids[0], ids[1], useAxis, useValue);
      this.assemblySolver.solve();
    });
    this.refreshAll();
    const label =
      type === 'coincident'
        ? '重合'
        : type === 'concentric'
          ? '同轴'
          : type === 'distance'
            ? '距离'
            : type === 'parallel'
              ? '平行'
              : type === 'perpendicular'
                ? '垂直'
                : '角度';
    this.setStatus(`已添加${label}约束`);
  }

  removeAssemblyConstraint(id: string): void {
    let removed = false;
    this.commandManager.run('删除装配约束', () => {
      removed = this.doc.removeConstraint(id);
    });
    this.refreshAll();
    if (removed) this.setStatus('已删除装配约束');
  }

  toggleFixedSelected(): void {
    const ids = this.topLevelSelection(this.selection);
    if (ids.length !== 1) {
      this.setStatus('固定 / 取消固定需要选择一个对象');
      return;
    }
    const id = ids[0];
    const existing = this.doc.constraints.find((c) => c.type === 'fixed' && c.objectA === id);
    if (existing) {
      this.commandManager.run('取消固定', () => {
        this.doc.removeConstraint(existing.id);
      });
      this.refreshAll();
      this.setStatus('已取消固定');
    } else {
      this.commandManager.run('固定', () => {
        this.doc.addConstraint('fixed', id, null);
      });
      this.refreshAll();
      this.setStatus('已固定所选对象');
    }
  }

  /** 阶段 6：沿世界坐标平面（X=0 / Y=0 / Z=0）镜像复制所选对象 */
  mirrorSelection(axis: 0 | 1 | 2): void {
    const ids = this.topLevelSelection(this.selection);
    if (!ids.length) {
      this.setStatus('请先选择要镜像的对象');
      return;
    }
    let newIds: string[] = [];
    this.commandManager.run('镜像', () => {
      const copies = this.groupManager.duplicate(ids, [0, 0, 0]);
      const order: CADObject[] = [];
      const collect = (id: string) => {
        const o = this.doc.get(id);
        if (!o) return;
        order.push(o); // 父级先于子级，保证 setWorldMatrix 的父级世界矩阵已更新
        o.children.forEach(collect);
      };
      copies.forEach(collect);
      const mirrored = new Map<string, THREE.Matrix4>();
      for (const obj of order) mirrored.set(obj.id, mirrorWorldMatrix(this.doc.worldMatrix(obj.id), axis));
      for (const obj of order) this.doc.setWorldMatrix(obj.id, mirrored.get(obj.id)!);
      // 基本体是镜像对称的，纯变换即可；布尔网格体需要把反射烘焙进局部几何
      for (let i = 0; i < ids.length; i++) {
        if (copies[i]) this.bakeMirroredMesh(ids[i], copies[i], axis);
      }
      newIds = copies;
    });
    this.selection = newIds;
    this.refreshAll();
    this.setStatus(`已镜像（${axis === 0 ? 'X' : axis === 1 ? 'Y' : 'Z'} = 0 平面）`);
  }

  /**
   * 对于网格体（尤其是布尔结果），对称基本体的“旋转镜像”不成立。
   * 这里计算局部反射 L = W_copy⁻¹ · S · W_src，把 L 烘焙进副本的顶点/法线，
   * 并翻转三角形绕序，从而得到真正的世界空间镜像。
   */
  private bakeMirroredMesh(srcId: string, copyId: string, axis: 0 | 1 | 2): void {
    const src = this.doc.get(srcId);
    const copy = this.doc.get(copyId);
    if (!src || !copy) return;

    if (copy.type === 'model' && copy.model) {
      const signs: [number, number, number] = copy.model.mirror
        ? [...copy.model.mirror]
        : [1, 1, 1];
      signs[axis] = -signs[axis];
      copy.model.mirror = signs;
    }

    if (
      copy.type === 'mesh' &&
      copy.geometry?.mesh &&
      src.geometry?.mesh &&
      copy.geometry.mesh.positions.length === src.geometry.mesh.positions.length
    ) {
      const worldSrc = this.doc.worldMatrix(srcId);
      const worldCopy = this.doc.worldMatrix(copyId);
      const reflection = new THREE.Matrix4().makeScale(
        axis === 0 ? -1 : 1,
        axis === 1 ? -1 : 1,
        axis === 2 ? -1 : 1,
      );
      const localReflection = new THREE.Matrix4().multiplyMatrices(
        worldCopy.clone().invert(),
        new THREE.Matrix4().multiplyMatrices(reflection, worldSrc),
      );
      const linear = new THREE.Matrix3().setFromMatrix4(localReflection);
      const normalMatrix = new THREE.Matrix3().getNormalMatrix(localReflection);
      const flipsWinding = linear.determinant() < 0;

      const mesh = copy.geometry.mesh;
      const p = new THREE.Vector3();
      for (let i = 0; i + 2 < mesh.positions.length; i += 3) {
        p.set(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]).applyMatrix4(localReflection);
        mesh.positions[i] = p.x;
        mesh.positions[i + 1] = p.y;
        mesh.positions[i + 2] = p.z;
      }
      if (mesh.normals.length === mesh.positions.length) {
        const n = new THREE.Vector3();
        for (let i = 0; i + 2 < mesh.normals.length; i += 3) {
          n.set(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]).applyMatrix3(normalMatrix).normalize();
          mesh.normals[i] = n.x;
          mesh.normals[i + 1] = n.y;
          mesh.normals[i + 2] = n.z;
        }
      }

      if (flipsWinding) {
        if (mesh.index && mesh.index.length >= 3) {
          for (let i = 0; i + 2 < mesh.index.length; i += 3) {
            const tmp = mesh.index[i + 1];
            mesh.index[i + 1] = mesh.index[i + 2];
            mesh.index[i + 2] = tmp;
          }
        } else {
          for (let i = 0; i + 8 < mesh.positions.length; i += 9) {
            for (let k = 0; k < 3; k++) {
              const pi = i + 3 + k;
              const pj = i + 6 + k;
              const tmpP = mesh.positions[pi];
              mesh.positions[pi] = mesh.positions[pj];
              mesh.positions[pj] = tmpP;
              if (mesh.normals.length === mesh.positions.length) {
                const tmpN = mesh.normals[pi];
                mesh.normals[pi] = mesh.normals[pj];
                mesh.normals[pj] = tmpN;
              }
            }
          }
        }
      }

      copy.geometry.parameters.meshRevision = ++meshMirrorRevision;
    }

    const srcChildren = src.children;
    const copyChildren = copy.children;
    for (let i = 0; i < srcChildren.length && i < copyChildren.length; i++) {
      this.bakeMirroredMesh(srcChildren[i], copyChildren[i], axis);
    }
  }

  /** 阶段 6：线性阵列，沿世界坐标轴等距复制 */
  arraySelection(axis: 0 | 1 | 2, count: number, spacing: number): void {
    const ids = this.topLevelSelection(this.selection);
    const n = Math.min(50, Math.floor(count));
    if (!ids.length) {
      this.setStatus('请先选择要阵列的对象');
      return;
    }
    if (n < 2) {
      this.setStatus('阵列数量至少为 2');
      return;
    }
    if (!Number.isFinite(spacing) || spacing === 0) {
      this.setStatus('阵列间距不能为 0');
      return;
    }
    const newIds: string[] = [];
    this.commandManager.run('阵列', () => {
      for (let i = 1; i < n; i++) {
        const copies = this.groupManager.duplicate(ids, [0, 0, 0]);
        const offset = new THREE.Vector3();
        offset.setComponent(axis, spacing * i);
        for (const id of copies) this.doc.translateWorld(id, offset);
        newIds.push(...copies);
      }
    });
    this.selection = newIds;
    this.refreshAll();
    this.setStatus(`已阵列 ${n - 1} 个副本`);
  }

  toggleVisibility(id: string): void {
    const obj = this.doc.get(id);
    if (!obj) return;
    this.commandManager.run('显示/隐藏', () => {
      obj.properties.visible = !obj.properties.visible;
    });
    this.selection = this.selection.filter((s) => s !== id || obj.properties.visible);
    this.refreshAll();
  }

  toggleLock(id: string): void {
    const obj = this.doc.get(id);
    if (!obj) return;
    this.commandManager.run('锁定/解锁', () => {
      obj.properties.locked = !obj.properties.locked;
    });
    this.refreshAll(false);
    this.objectRenderer.sync(this.doc);
    this.setStatus(obj.properties.locked ? `${obj.name} 已锁定` : `${obj.name} 已解锁`);
  }

  renameObject(id: string, name: string): void {
    const obj = this.doc.get(id);
    if (!obj || !name.trim() || name === obj.name) return;
    this.commandManager.run('重命名', () => {
      this.doc.rename(id, name);
    });
    this.refreshAll();
  }

  setTransformField(id: string, field: 'position' | 'rotation' | 'scale', axis: 0 | 1 | 2, value: number): void {
    const obj = this.doc.get(id);
    if (!obj || !Number.isFinite(value)) return;
    if (this.doc.isLockedInHierarchy(id) || this.isFixed(id)) {
      this.setStatus('对象已锁定或固定，无法修改变换');
      return;
    }
    this.commandManager.run('修改变换', () => {
      obj.transform[field][axis] = value;
      this.assemblySolver.solve();
    });
    this.refreshAll();
  }

  /** 以世界坐标修改单轴位置（属性面板显示世界坐标） */
  setWorldPosition(id: string, axis: 0 | 1 | 2, value: number): void {
    const obj = this.doc.get(id);
    if (!obj || !Number.isFinite(value)) return;
    if (this.doc.isLockedInHierarchy(id) || this.isFixed(id)) {
      this.setStatus('对象已锁定或固定，无法移动');
      return;
    }
    this.commandManager.run('移动', () => {
      const m = this.doc.worldMatrix(id);
      m.elements[12 + axis] = value;
      this.doc.setWorldMatrix(id, m);
      this.assemblySolver.solve();
    });
    this.refreshAll();
  }

  centerGroupPivot(id: string): void {
    if (this.doc.isLockedInHierarchy(id)) {
      this.setStatus('组合已锁定，无法修改枢轴');
      return;
    }
    let ok = false;
    this.commandManager.run('枢轴居中', () => {
      ok = this.groupManager.centerPivot(id);
    });
    this.refreshAll();
    this.setStatus(ok ? '枢轴已居中' : '枢轴无变化');
  }

  setGeometryParam(id: string, key: string, value: number): void {
    const obj = this.doc.get(id);
    if (!obj || !obj.geometry || !Number.isFinite(value)) return;
    if (this.doc.isLockedInHierarchy(id)) {
      this.setStatus('对象已锁定，无法修改尺寸');
      return;
    }
    if (['width', 'height', 'depth', 'radius'].includes(key) && value <= 0) return;

    if (key === 'fillet' || key === 'chamfer') {
      const p = obj.geometry.parameters;
      const maxRadius = Math.max(
        0,
        Math.min(p.width ?? 100, p.height ?? 50, p.depth ?? 30) / 2 - 0.001,
      );
      value = Math.max(0, Math.min(value, maxRadius));
    }

    this.commandManager.run('修改尺寸', () => {
      const p = obj.geometry!.parameters;
      p[key] = value;
      if (key === 'fillet' && value > 0) p.chamfer = 0;
      if (key === 'chamfer' && value > 0) p.fillet = 0;
      if (key === 'width' || key === 'height' || key === 'depth') {
        const maxRadius = Math.max(
          0,
          Math.min(p.width ?? 100, p.height ?? 50, p.depth ?? 30) / 2 - 0.001,
        );
        if ((p.fillet ?? 0) > maxRadius) p.fillet = maxRadius;
        if ((p.chamfer ?? 0) > maxRadius) p.chamfer = maxRadius;
      }
      this.assemblySolver.solve();
    });
    this.refreshAll();
  }

  // ---------------------------------------------------------------- 撤销 / 重做

  undo(): void {
    const label = this.commandManager.undo();
    if (label) {
      this.clearMeasure();
      this.clearSketch();
      this.clearFaceAlign();
      this.refreshAll();
      this.setStatus(`撤销：${label}`);
    }
  }

  redo(): void {
    const label = this.commandManager.redo();
    if (label) {
      this.clearMeasure();
      this.clearSketch();
      this.clearFaceAlign();
      this.refreshAll();
      this.setStatus(`重做：${label}`);
    }
  }

  // ---------------------------------------------------------------- 键盘

  private onKeyDown = (ev: KeyboardEvent): void => {
    const target = ev.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return;
    }
    if (this.transformControls.dragging || this.resizeDrag) {
      if (this.handlePrecisionKey(ev)) return;
      // 拖动过程中屏蔽其它快捷键，避免误删 / 撤销
      return;
    }
    if (ev.key === 'Escape' && this.contextMenu) {
      this.closeContextMenu();
      return;
    }
    const ctrl = ev.ctrlKey || ev.metaKey;
    if (ctrl && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (ctrl && ev.key.toLowerCase() === 'y') {
      ev.preventDefault();
      this.redo();
      return;
    }
    if (ctrl && ev.key.toLowerCase() === 'g') {
      ev.preventDefault();
      if (ev.shiftKey) this.ungroupSelection();
      else this.groupSelection();
      return;
    }
    if (ctrl && ev.key.toLowerCase() === 'd') {
      ev.preventDefault();
      this.duplicateSelection();
      return;
    }
    if (ctrl && ev.key.toLowerCase() === 'a') {
      ev.preventDefault();
      const ctx = this.editContext;
      this.selection = this.doc
        .all()
        .filter(
          (o) =>
            this.doc.selectableLevelOf(o.id, ctx) === o.id &&
            o.properties.selectable &&
            o.properties.visible &&
            !this.doc.isLockedInHierarchy(o.id),
        )
        .map((o) => o.id);
      this.refreshSelection();
      return;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      this.deleteSelection();
      return;
    }
    if (ev.key === 'Escape') {
      if (this.tool === 'sketch') {
        if (this.sketchPoints.length) {
          this.clearSketch();
          this.emit();
          this.setStatus('已取消草图轮廓');
        } else {
          this.setTool('select');
        }
        return;
      }
      if (this.tool === 'faceAlign') {
        if (this.faceAlignMoving) {
          this.resetFaceAlign();
        } else {
          this.cancelFaceAlign();
        }
        return;
      }
      if (this.tool === 'measure' && this.measureTargets.length) {
        this.clearMeasure();
        this.emit();
        this.setStatus('已清除测量');
        return;
      }
      if (this.editContext) this.exitGroup();
      else if (this.selection.length) {
        this.selection = [];
        this.refreshSelection();
      }
    }
  };

  // ---------------------------------------------------------------- 保存 / 导入

  downloadJson(): void {
    const blob = new Blob([this.exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `web-cad-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.setStatus('已导出 JSON');
  }

  async importJsonFile(file: File): Promise<void> {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<CADDocumentData> | null;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !parsed.objects ||
        typeof parsed.objects !== 'object' ||
        !Array.isArray(parsed.rootIds)
      ) {
        this.setStatus('导入失败：文件不是有效的 CAD JSON');
        return;
      }
      this.loadDocument(parsed as CADDocumentData);
    } catch {
      this.setStatus('导入失败：文件不是有效的 CAD JSON');
    }
  }

  // ---------------------------------------------------------------- 清理

  dispose(): void {
    this.disposed = true;
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    if (this.pendingEmit !== null) cancelAnimationFrame(this.pendingEmit);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('pagehide', this.onPageHide);
    this.transformControls.removeEventListener('dragging-changed', this.onTcDraggingChanged);
    this.transformControls.removeEventListener('objectChange', this.onTcObjectChange);
    this.transformControls.detach();
    this.transformControls.dispose();
    this.snapEngine.dispose();
    this.resizeGizmo.dispose();
    this.subElementOverlay.dispose();
    this.measureOverlay.dispose();
    this.sketchOverlay.dispose();
    this.alignmentGuides.dispose();
    this.faceAlignOverlay.dispose();
    this.objectRenderer.dispose();
    this.interaction.dispose();
    this.sceneManager.dispose();
    this.listeners.clear();
  }
}

function snapObjectRotation(obj: THREE.Object3D): void {
  const step = degToRad(ANGLE_SNAP_DEG);
  const e = new THREE.Euler().setFromQuaternion(obj.quaternion, 'XYZ');
  e.x = Math.round(e.x / step) * step;
  e.y = Math.round(e.y / step) * step;
  e.z = Math.round(e.z / step) * step;
  obj.quaternion.setFromEuler(e);
}

/**
 * 关于世界坐标平面（通过原点）镜像一个世界矩阵。
 * 位置取反；姿态用 S·R·S 反射（结果仍是纯旋转），尺寸保持为正。
 * 适用于对称基本体；非对称几何在接入 B-Rep 前无法严格镜像。
 */
function mirrorWorldMatrix(world: THREE.Matrix4, axis: 0 | 1 | 2): THREE.Matrix4 {
  const position = new THREE.Vector3().setFromMatrixPosition(world);
  position.setComponent(axis, -position.getComponent(axis));

  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  world.decompose(new THREE.Vector3(), quat, scale);

  const reflection = new THREE.Matrix4().makeScale(
    axis === 0 ? -1 : 1,
    axis === 1 ? -1 : 1,
    axis === 2 ? -1 : 1,
  );
  const rotation = new THREE.Matrix4().makeRotationFromQuaternion(quat);
  const mirroredRotation = new THREE.Matrix4()
    .multiplyMatrices(reflection, rotation)
    .multiply(reflection);
  const mirroredQuat = new THREE.Quaternion().setFromRotationMatrix(mirroredRotation);

  return new THREE.Matrix4().compose(position, mirroredQuat, scale);
}

function reverseGeometryWinding(geometry: THREE.BufferGeometry): void {
  const index = geometry.getIndex();
  if (index) {
    const arr = index.array;
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    index.needsUpdate = true;
    return;
  }
  const pos = geometry.getAttribute('position');
  if (!pos) return;
  const norm = geometry.getAttribute('normal');
  const count = Math.floor(pos.count / 3);
  for (let t = 0; t < count; t++) {
    const a = t * 3 + 1;
    const b = t * 3 + 2;
    for (let k = 0; k < 3; k++) {
      const tmp = pos.getComponent(a, k);
      pos.setComponent(a, k, pos.getComponent(b, k));
      pos.setComponent(b, k, tmp);
      if (norm) {
        const nt = norm.getComponent(a, k);
        norm.setComponent(a, k, norm.getComponent(b, k));
        norm.setComponent(b, k, nt);
      }
    }
  }
  pos.needsUpdate = true;
  if (norm) norm.needsUpdate = true;
}

function labelOf(type: PrimitiveType): string {
  return type === 'box' ? '长方体' : type === 'sphere' ? '球体' : '圆柱体';
}

function emptyData(): CADDocumentData {
  return {
    version: 1,
    unit: 'mm',
    up: 'Y',
    objects: {},
    rootIds: [],
    counter: 0,
    constraints: [],
    modelSeedDone: true,
  };
}


