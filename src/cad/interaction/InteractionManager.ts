import * as THREE from 'three';
import { CADDocument } from '../model/CADDocument';
import { ObjectRenderer } from '../../renderer/ObjectRenderer';
import { ResizeHandleInfo } from '../transform/ResizeGizmo';

export interface InteractionCallbacks {
  isTransformGizmoActive(): boolean;
  pickResizeHandle(raycaster: THREE.Raycaster): ResizeHandleInfo | null;
  isResizing(): boolean;
  onPick(id: string, additive: boolean, doubleClick: boolean): void;
  onEmptyClick(): void;
  onBoxSelect(ids: string[], additive: boolean): void;
  onResizeStart(info: ResizeHandleInfo, ev: PointerEvent): void;
  onResizeMove(ev: PointerEvent): void;
  onResizeEnd(): void;
  onPointerMove(ev: PointerEvent): void;
  /** 右键单击（非拖拽平移）时触发，坐标为视口容器内坐标 */
  onContextMenu(x: number, y: number, objectId: string | null): void;
  /** 面 / 边 / 顶点拾取；返回 true 表示点击已被子元素消费 */
  pickSubElement(raycaster: THREE.Raycaster, pointer: { x: number; y: number }): boolean;
  /** 测量工具取点；返回 true 表示点击已被测量消费 */
  onMeasureClick(raycaster: THREE.Raycaster, pointer: { x: number; y: number }): boolean;
  /** 草图取点；返回 true 表示点击已被草图消费 */
  onSketchClick(raycaster: THREE.Raycaster, pointer: { x: number; y: number }): boolean;
  /** 草图悬停预览 */
  onSketchMove(raycaster: THREE.Raycaster, pointer: { x: number; y: number }): void;
  /** 面对齐取面；返回 true 表示点击已被面对齐消费 */
  onFaceAlignClick(raycaster: THREE.Raycaster): boolean;
}

/**
 * 交互层（T05）：单选、复选、框选，以及尺寸手柄的指针分发。
 * 只产生操作意图，所有修改都转交 CADApp / Command 系统。
 */
export class InteractionManager {
  private raycaster = new THREE.Raycaster();
  private rubber: HTMLDivElement;
  private start: { x: number; y: number } | null = null;
  private startScreen: { x: number; y: number } | null = null;
  private active = false;
  private moved = false;
  private rightStart: { x: number; y: number } | null = null;
  private rightMoved = false;

  constructor(
    private container: HTMLElement,
    private canvas: HTMLCanvasElement,
    private camera: () => THREE.Camera,
    private doc: CADDocument,
    private objects: ObjectRenderer,
    private context: () => string | null,
    private callbacks: InteractionCallbacks,
  ) {
    this.rubber = document.createElement('div');
    this.rubber.className = 'rubber-band';
    this.rubber.style.display = 'none';
    container.appendChild(this.rubber);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('dblclick', this.onDoubleClick);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onDoubleClick = (ev: MouseEvent): void => {
    if (this.callbacks.isTransformGizmoActive() || this.callbacks.isResizing()) return;
    const rect = this.canvas.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;
    this.raycaster.setFromCamera(
      new THREE.Vector2((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1),
      this.camera(),
    );
    const hitId = this.pickObjectId();
    if (!hitId) return;
    const resolved = this.doc.selectableLevelOf(hitId, this.context());
    this.callbacks.onPick(resolved, false, true);
  };

  getPointer(): { x: number; y: number } {
    return this.pointerPx;
  }

  private pointerPx = { x: 0, y: 0 };

  private onPointerDown = (ev: PointerEvent): void => {
    if (ev.button === 2) {
      // 右键：记录起点，与右键拖拽平移区分；真正打开菜单在 pointerup
      this.rightStart = { x: ev.clientX, y: ev.clientY };
      this.rightMoved = false;
      return;
    }
    if (ev.button !== 0) return;
    const rect = this.canvas.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;
    this.pointerPx = { x: px, y: py };

    this.raycaster.setFromCamera(
      new THREE.Vector2((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1),
      this.camera(),
    );

    // 尺寸手柄优先
    const handle = this.callbacks.pickResizeHandle(this.raycaster);
    if (handle) {
      this.callbacks.onResizeStart(handle, ev);
      return;
    }

    if (this.callbacks.isResizing()) return;
    if (this.callbacks.isTransformGizmoActive()) return;
    if (this.callbacks.pickSubElement(this.raycaster, { x: px, y: py })) return;
    if (this.callbacks.onMeasureClick(this.raycaster, { x: px, y: py })) return;
    if (this.callbacks.onSketchClick(this.raycaster, { x: px, y: py })) return;
    if (this.callbacks.onFaceAlignClick(this.raycaster)) return;

    const hitId = this.pickObjectId();
    if (hitId) {
      const resolved = this.doc.selectableLevelOf(hitId, this.context());
      const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
      this.callbacks.onPick(resolved, additive, ev.detail >= 2);
      return;
    }

    // 空白处：开始框选
    this.start = { x: px, y: py };
    this.startScreen = { x: ev.clientX, y: ev.clientY };
    this.moved = false;
    this.active = true;
    this.rubber.style.display = 'none';
  };

  private onPointerMove = (ev: PointerEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerPx = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    this.callbacks.onPointerMove(ev);

    if (this.rightStart) {
      if (Math.hypot(ev.clientX - this.rightStart.x, ev.clientY - this.rightStart.y) > 4) {
        this.rightMoved = true;
      }
    }

    this.raycaster.setFromCamera(
      new THREE.Vector2((this.pointerPx.x / rect.width) * 2 - 1, -(this.pointerPx.y / rect.height) * 2 + 1),
      this.camera(),
    );
    this.callbacks.onSketchMove(this.raycaster, { x: this.pointerPx.x, y: this.pointerPx.y });

    if (this.callbacks.isResizing()) {
      this.callbacks.onResizeMove(ev);
      return;
    }

    if (!this.active || !this.start || !this.startScreen) return;
    if (Math.hypot(ev.clientX - this.startScreen.x, ev.clientY - this.startScreen.y) < 4) return;
    this.moved = true;

    const x = Math.min(this.start.x, this.pointerPx.x);
    const y = Math.min(this.start.y, this.pointerPx.y);
    const w = Math.abs(this.pointerPx.x - this.start.x);
    const h = Math.abs(this.pointerPx.y - this.start.y);
    this.rubber.style.display = 'block';
    this.rubber.style.left = `${x}px`;
    this.rubber.style.top = `${y}px`;
    this.rubber.style.width = `${w}px`;
    this.rubber.style.height = `${h}px`;
  };

  private onPointerUp = (ev: PointerEvent): void => {
    if (ev.button === 2) {
      const start = this.rightStart;
      this.rightStart = null;
      if (start && !this.rightMoved) {
        const rect = this.canvas.getBoundingClientRect();
        const px = ev.clientX - rect.left;
        const py = ev.clientY - rect.top;
        this.raycaster.setFromCamera(
          new THREE.Vector2((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1),
          this.camera(),
        );
        const hitId = this.pickObjectId();
        const resolved = hitId ? this.doc.selectableLevelOf(hitId, this.context()) : null;
        const containerRect = this.container.getBoundingClientRect();
        this.callbacks.onContextMenu(
          ev.clientX - containerRect.left,
          ev.clientY - containerRect.top,
          resolved,
        );
      }
      return;
    }
    if (this.callbacks.isResizing()) {
      this.callbacks.onResizeEnd();
      return;
    }
    if (!this.active || !this.start) return;
    const rect = this.canvas.getBoundingClientRect();
    const endPx = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;

    this.rubber.style.display = 'none';
    this.active = false;

    if (!this.moved) {
      this.callbacks.onEmptyClick();
    } else {
      const ids = this.boxSelect(
        Math.min(this.start.x, endPx.x),
        Math.min(this.start.y, endPx.y),
        Math.max(this.start.x, endPx.x),
        Math.max(this.start.y, endPx.y),
        rect.width,
        rect.height,
      );
      this.callbacks.onBoxSelect(ids, additive);
    }
    this.start = null;
    this.startScreen = null;
  };

  private pickObjectId(): string | null {
    const meshes = this.objects.getPickMeshes().filter((m) => {
      const id = m.userData.cadId as string | undefined;
      if (!id) return false;
      const o = this.doc.get(id);
      return !!o && o.properties.selectable && this.doc.isVisibleInHierarchy(id) && !this.doc.isLockedInHierarchy(id);
    });
    // 文档刚变化时可能还没渲染下一帧，必须先更新世界矩阵再拾取
    for (const mesh of meshes) mesh.updateWorldMatrix(true, false);
    const hits = this.raycaster.intersectObjects(meshes, false);
    for (const hit of hits) {
      const id = hit.object.userData.cadId as string | undefined;
      if (id) return id;
    }
    return null;
  }

  /** 屏幕矩形框选：将候选对象包围盒投影到屏幕并判断相交 */
  private boxSelect(
    left: number,
    top: number,
    right: number,
    bottom: number,
    width: number,
    height: number,
  ): string[] {
    const result: string[] = [];
    const ctx = this.context();
    const camera = this.camera();
    camera.updateMatrixWorld();
    const v = new THREE.Vector3();

    for (const obj of this.doc.all()) {
      if (this.doc.selectableLevelOf(obj.id, ctx) !== obj.id) continue;
      if (!obj.properties.selectable || obj.properties.locked) continue;
      if (!this.doc.isVisibleInHierarchy(obj.id)) continue;
      const node = this.objects.nodeFor(obj.id);
      if (!node) continue;
      node.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(node);
      if (box.isEmpty()) continue;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const x of [box.min.x, box.max.x]) {
        for (const y of [box.min.y, box.max.y]) {
          for (const z of [box.min.z, box.max.z]) {
            v.set(x, y, z).project(camera);
            if (v.z > 1) continue;
            const sx = (v.x * 0.5 + 0.5) * width;
            const sy = (-v.y * 0.5 + 0.5) * height;
            minX = Math.min(minX, sx);
            maxX = Math.max(maxX, sx);
            minY = Math.min(minY, sy);
            maxY = Math.max(maxY, sy);
          }
        }
      }
      if (!Number.isFinite(minX)) continue;
      const intersects = minX <= right && maxX >= left && minY <= bottom && maxY >= top;
      if (intersects) result.push(obj.id);
    }
    return result;
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.rubber.remove();
  }
}
