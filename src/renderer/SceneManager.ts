import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

export type ViewName = 'iso' | 'front' | 'back' | 'top' | 'bottom' | 'left' | 'right';
export type ProjectionMode = 'perspective' | 'orthographic';

const VIEW_DIR: Record<ViewName, THREE.Vector3> = {
  iso: new THREE.Vector3(1, 0.82, 1).normalize(),
  front: new THREE.Vector3(0, 0, 1),
  back: new THREE.Vector3(0, 0, -1),
  top: new THREE.Vector3(0, 1, 0.0001).normalize(),
  bottom: new THREE.Vector3(0, -1, 0.0001).normalize(),
  left: new THREE.Vector3(-1, 0, 0),
  right: new THREE.Vector3(1, 0, 0),
};

/**
 * Three.js 渲染层：场景、相机、灯光、网格、坐标轴、视图控制。
 * 不参与 CAD 数据管理。
 */
export class SceneManager {
  readonly scene = new THREE.Scene();
  readonly renderer: THREE.WebGLRenderer;
  readonly labelRenderer: CSS2DRenderer;
  readonly container: HTMLElement;

  perspectiveCamera: THREE.PerspectiveCamera;
  orthographicCamera: THREE.OrthographicCamera;
  camera: THREE.Camera;
  projection: ProjectionMode = 'perspective';

  controls: OrbitControls;
  grid: THREE.GridHelper;
  gridMajor: THREE.GridHelper;
  axes: THREE.Group;

  private resizeObserver: ResizeObserver;
  private raf = 0;
  private frameCallbacks: Array<() => void> = [];
  private disposed = false;
  private gridStep = 10;

  constructor(container: HTMLElement) {
    this.container = container;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.scene.background = new THREE.Color(0x22262d);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.outline = 'none';
    container.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(width, height);
    const labelEl = this.labelRenderer.domElement;
    labelEl.style.position = 'absolute';
    labelEl.style.inset = '0';
    labelEl.style.pointerEvents = 'none';
    labelEl.style.overflow = 'hidden';
    container.appendChild(labelEl);

    this.perspectiveCamera = new THREE.PerspectiveCamera(45, width / height, 0.5, 200000);
    this.perspectiveCamera.position.set(520, 430, 640);

    const frustum = 760;
    this.orthographicCamera = new THREE.OrthographicCamera(
      (-frustum * width) / height / 2,
      (frustum * width) / height / 2,
      frustum / 2,
      -frustum / 2,
      0.5,
      200000,
    );
    this.orthographicCamera.position.copy(this.perspectiveCamera.position);

    this.camera = this.perspectiveCamera;

    this.controls = this.createControls();

    this.setupLights();
    this.grid = this.createGrid(10);
    this.scene.add(this.grid);
    this.gridMajor = this.createMajorGrid();
    this.scene.add(this.gridMajor);
    this.axes = this.createAxes();
    this.scene.add(this.axes);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    window.addEventListener('resize', this.resize);

    this.animate();
  }

  private createControls(): OrbitControls {
    const controls = new OrbitControls(this.camera, this.renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = true;
    controls.minDistance = 50;
    controls.maxDistance = 12000;
    controls.mouseButtons = {
      LEFT: null,
      MIDDLE: THREE.MOUSE.ROTATE,
      RIGHT: THREE.MOUSE.PAN,
    };
    controls.target.set(0, 40, 0);
    controls.addEventListener('change', () => this.onCameraChange?.());
    controls.update();
    return controls;
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xf2f6ff, 0x262b33, 1.5);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(600, 900, 700);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0x9db7d8, 0.9);
    fill.position.set(-700, 300, -500);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0xffffff, 0.55);
    rim.position.set(0, -500, -400);
    this.scene.add(rim);
  }

  private createGrid(step: number): THREE.GridHelper {
    const extent = this.gridExtent;
    const divisions = Math.round(extent / step);
    const grid = new THREE.GridHelper(extent, divisions, 0x59657a, 0x3c4553);
    const mat = grid.material as THREE.Material | THREE.Material[];
    (Array.isArray(mat) ? mat : [mat]).forEach((m) => {
      m.transparent = true;
      m.opacity = 0.6;
    });
    grid.userData.isGrid = true;
    return grid;
  }

  private createMajorGrid(): THREE.GridHelper {
    const grid = new THREE.GridHelper(this.gridExtent, this.gridExtent / 100, 0x6f7d95, 0x525e72);
    const mat = grid.material as THREE.Material | THREE.Material[];
    (Array.isArray(mat) ? mat : [mat]).forEach((m) => {
      m.transparent = true;
      m.opacity = 0.55;
      m.depthWrite = false;
    });
    grid.position.y = 0.02;
    grid.userData.isGrid = true;
    return grid;
  }

  get gridExtent(): number {
    return 2000;
  }

  setGridStep(step: number): void {
    if (this.gridStep === step) return;
    this.gridStep = step;
    this.scene.remove(this.grid);
    this.grid.geometry.dispose();
    const mat = this.grid.material as THREE.Material | THREE.Material[];
    (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose());
    this.grid = this.createGrid(step);
    this.scene.add(this.grid);
  }

  setGridVisible(visible: boolean): void {
    this.grid.visible = visible;
    this.gridMajor.visible = visible;
    this.axes.visible = visible;
  }

  private createAxes(): THREE.Group {
    const group = new THREE.Group();
    const len = 180;
    const defs: Array<[THREE.Vector3, number, string]> = [
      [new THREE.Vector3(len, 0, 0), 0xe25b5b, 'X'],
      [new THREE.Vector3(0, len, 0), 0x62c46f, 'Y'],
      [new THREE.Vector3(0, 0, len), 0x5b8def, 'Z'],
    ];
    for (const [end, color, text] of defs) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), end]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
      group.add(line);
      const el = document.createElement('div');
      el.className = 'axis-label';
      el.textContent = text;
      el.style.color = `#${color.toString(16).padStart(6, '0')}`;
      const label = new CSS2DObject(el);
      label.position.copy(end).multiplyScalar(1.08);
      group.add(label);
    }
    return group;
  }

  onCameraChange?: () => void;

  setView(view: ViewName): void {
    const target = this.controls.target.clone();
    const dist = this.camera.position.distanceTo(target) || 900;
    const dir = VIEW_DIR[view].clone();
    this.camera.position.copy(target).addScaledVector(dir, dist);
    this.camera.up.set(0, 1, 0);
    if (view === 'top' || view === 'bottom') {
      this.camera.up.set(0, 0, view === 'top' ? -1 : 1);
    }
    this.camera.lookAt(target);
    this.controls.target.copy(target);
    this.controls.update();
    this.onCameraChange?.();
  }

  setProjection(mode: ProjectionMode): void {
    if (this.projection === mode) return;
    const target = this.controls.target.clone();
    const position = this.camera.position.clone();
    const up = this.camera.up.clone();

    this.projection = mode;
    if (mode === 'orthographic') {
      const size = position.distanceTo(target) * 1.15;
      this.updateOrthoFrustum(size);
      this.orthographicCamera.position.copy(position);
      this.orthographicCamera.up.copy(up);
      this.orthographicCamera.lookAt(target);
      this.camera = this.orthographicCamera;
    } else {
      this.perspectiveCamera.position.copy(position);
      this.perspectiveCamera.up.copy(up);
      this.perspectiveCamera.lookAt(target);
      this.camera = this.perspectiveCamera;
    }

    this.controls.dispose();
    this.controls = this.createControls();
    this.controls.target.copy(target);
    this.controls.update();
    this.onCameraChange?.();
  }

  toggleProjection(): ProjectionMode {
    this.setProjection(this.projection === 'perspective' ? 'orthographic' : 'perspective');
    return this.projection;
  }

  private updateOrthoFrustum(frustumHeight: number): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const aspect = width / height;
    const h = frustumHeight;
    const w = h * aspect;
    this.orthographicCamera.left = -w / 2;
    this.orthographicCamera.right = w / 2;
    this.orthographicCamera.top = h / 2;
    this.orthographicCamera.bottom = -h / 2;
    this.orthographicCamera.updateProjectionMatrix();
  }

  focusOn(box: THREE.Box3): void {
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.85, 80);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.controls.target.copy(center);
    this.camera.position.copy(center).addScaledVector(dir, radius * 2.1);
    if (this.camera === this.orthographicCamera) this.updateOrthoFrustum(radius * 2.4);
    this.controls.update();
    this.onCameraChange?.();
  }

  onFrame(cb: () => void): () => void {
    this.frameCallbacks.push(cb);
    return () => {
      this.frameCallbacks = this.frameCallbacks.filter((c) => c !== cb);
    };
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.animate);
    this.controls.update();
    for (const cb of this.frameCallbacks) cb();
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  };

  private resize = (): void => {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const aspect = width / height;
    this.perspectiveCamera.aspect = aspect;
    this.perspectiveCamera.updateProjectionMatrix();
    this.updateOrthoFrustum(this.orthographicCamera.top - this.orthographicCamera.bottom);
    this.renderer.setSize(width, height);
    this.labelRenderer.setSize(width, height);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.resize);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labelRenderer.domElement.remove();
  }
}
