/**
 * CAD 核心数据模型。
 *
 * 约定：
 *  - 长度单位统一为毫米（mm），与 Three.js 世界单位 1:1；
 *  - 旋转使用弧度（rad），欧拉角 XYZ 顺序；
 *  - 角度输入/展示在 UI 层转换为度。
 */

export type Vec3 = [number, number, number];

export type PrimitiveType = 'box' | 'sphere' | 'cylinder';
export type SolidType = PrimitiveType | 'mesh';
export type CADType = SolidType | 'group' | 'model';

/** 链接式模型：文档只保存源与变换，几何/贴图在载入时由模型库提供 */
export interface ModelRef {
  sourceId: string;
  sourceName: string;
  /** 源模型在 mm 下的包围盒尺寸（已应用导入单位比例） */
  sourceSize: Vec3;
  /** 模型实例的局部镜像符号（-1 表示该轴镜像）；用于链接模型镜像 */
  mirror?: [number, number, number];
  /** 显示用简化比例（1 = 原始精度）；只影响渲染，源文件保持不变 */
  simplifyRatio?: number;
}

export interface TransformData {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export interface PropertiesData {
  visible: boolean;
  locked: boolean;
  selectable: boolean;
}

/** 布尔运算等网格几何的序列化数据（世界坐标，mm） */
export interface MeshGeometryData {
  positions: number[];
  normals: number[];
  index?: number[];
}

export interface GeometryDefinition {
  type: SolidType;
  parameters: Record<string, number>;
  mesh?: MeshGeometryData;
}

export interface CADObject {
  id: string;
  name: string;
  type: CADType;
  parentId: string | null;
  children: string[];

  transform: TransformData;

  /** 仅实体拥有；group / model 没有 geometry */
  geometry?: GeometryDefinition;

  /** 仅 model 拥有 */
  model?: ModelRef;

  properties: PropertiesData;
}

export type AssemblyConstraintType =
  | 'fixed'
  | 'coincident'
  | 'concentric'
  | 'distance'
  | 'parallel'
  | 'perpendicular'
  | 'angle';

/** 装配约束（按世界包围盒中心应用；后续 B-Rep 阶段可升级为面/轴约束） */
export interface AssemblyConstraint {
  id: string;
  type: AssemblyConstraintType;
  objectA: string;
  objectB: string | null;
  /** distance 使用 */
  axis?: 'x' | 'y' | 'z';
  value?: number;
}

export interface CADDocumentData {
  version: 1;
  unit: 'mm';
  up: 'Y';
  objects: Record<string, CADObject>;
  rootIds: string[];
  /** 名称计数器，保证 Box001、Box002… 连续 */
  counter: number;
  constraints: AssemblyConstraint[];
  /** 是否已在首次启动时自动导入过内置模型（用户删除后不再自动加回） */
  modelSeedDone?: boolean;
}

export interface SnapResult {
  position: [number, number, number];
  type: SnapType;
  objectId: string | null;
}

export type SnapType = 'vertex' | 'midpoint' | 'edge' | 'face' | 'center' | 'grid';

export const SNAP_LABEL: Record<SnapType, string> = {
  vertex: '顶点',
  midpoint: '中点',
  edge: '边',
  face: '面',
  center: '中心',
  grid: '网格',
};

export const SNAP_PRIORITY: Record<SnapType, number> = {
  center: 1,
  vertex: 2,
  midpoint: 3,
  face: 4,
  edge: 5,
  grid: 8,
};

/** 显示用默认参数与体积描述 */
export const DEFAULT_GEOMETRY: Record<PrimitiveType, Record<string, number>> = {
  box: { width: 100, height: 50, depth: 30, fillet: 0, chamfer: 0 },
  sphere: { radius: 40 },
  cylinder: { radius: 30, height: 80 },
};

export const SOLID_LABEL: Record<CADType, string> = {
  box: '长方体',
  sphere: '球体',
  cylinder: '圆柱体',
  mesh: '网格体',
  group: '组合',
  model: '模型',
};

export function isPrimitiveType(type: CADType): type is PrimitiveType {
  return type === 'box' || type === 'sphere' || type === 'cylinder';
}

export function isSolidType(type: CADType): type is SolidType {
  return type === 'box' || type === 'sphere' || type === 'cylinder' || type === 'mesh';
}

export function isModelType(type: CADType): type is 'model' {
  return type === 'model';
}

export function makeTransform(): TransformData {
  return {
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  };
}
