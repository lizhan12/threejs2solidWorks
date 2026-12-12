import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CADObject, GeometryDefinition, PrimitiveType, SolidType } from '../model/types';

/** 几何工厂（T04）：参数（mm）→ Three.js BufferGeometry */
export class GeometryFactory {
  static create(geometry: GeometryDefinition): THREE.BufferGeometry {
    const p = geometry.parameters;
    switch (geometry.type) {
      case 'box': {
        const w = Math.max(0.1, p.width ?? 100);
        const h = Math.max(0.1, p.height ?? 50);
        const d = Math.max(0.1, p.depth ?? 30);
        const fillet = Math.max(0, p.fillet ?? 0);
        const chamfer = Math.max(0, p.chamfer ?? 0);
        const requested = Math.max(fillet, chamfer);
        const maxRadius = Math.min(w, h, d) / 2 - 0.001;
        const radius = Math.min(requested, Math.max(0, maxRadius));
        if (radius > 0) {
          // 圆角用多段平滑；倒角用单段近似斜切
          const segments = fillet > 0 ? 4 : 1;
          return new RoundedBoxGeometry(w, h, d, segments, radius);
        }
        return new THREE.BoxGeometry(w, h, d);
      }
      case 'sphere': {
        const r = Math.max(0.1, p.radius ?? 40);
        const segments = r > 200 ? 64 : 48;
        return new THREE.SphereGeometry(r, segments, Math.max(16, Math.round(segments * 0.66)));
      }
      case 'cylinder': {
        const r = Math.max(0.1, p.radius ?? 30);
        const h = Math.max(0.1, p.height ?? 80);
        return new THREE.CylinderGeometry(r, r, h, 64, 1, false);
      }
      case 'mesh': {
        const mesh = geometry.mesh;
        const geo = new THREE.BufferGeometry();
        if (!mesh || mesh.positions.length < 3) return geo;
        geo.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
        if (mesh.normals && mesh.normals.length === mesh.positions.length) {
          geo.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
        }
        if (mesh.index && mesh.index.length) geo.setIndex(mesh.index);
        if (!geo.attributes.normal) geo.computeVertexNormals();
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
        return geo;
      }
      default:
        return new THREE.BoxGeometry(10, 10, 10);
    }
  }

  static geometryKey(geometry: GeometryDefinition): string {
    if (geometry.type === 'mesh') {
      return `mesh:${geometry.parameters.meshRevision ?? 0}:${geometry.mesh?.positions.length ?? 0}`;
    }
    const p = geometry.parameters;
    return `${geometry.type}:${Object.keys(p)
      .sort()
      .map((k) => `${k}=${p[k]}`)
      .join(',')}`;
  }

  /** 显示轮廓线（长方体 / 圆柱体），球体不画 */
  static createEdges(geometry: GeometryDefinition, geo: THREE.BufferGeometry): THREE.BufferGeometry | null {
    if (geometry.type === 'sphere' || geometry.type === 'mesh') return null;
    if (geometry.type === 'box') {
      const p = geometry.parameters;
      if ((p.fillet ?? 0) > 0 || (p.chamfer ?? 0) > 0) return null;
    }
    return new THREE.EdgesGeometry(geo, 25);
  }

  static defaultParams(type: PrimitiveType): Record<string, number> {
    switch (type) {
      case 'box':
        return { width: 100, height: 50, depth: 30 };
      case 'sphere':
        return { radius: 40 };
      case 'cylinder':
        return { radius: 30, height: 80 };
    }
  }

  /** 物体沿三个局部轴的尺寸（mm） */
  static extents(obj: CADObject): [number, number, number] {
    if (obj.type === 'model' && obj.model) {
      return [...obj.model.sourceSize] as [number, number, number];
    }
    const p = obj.geometry?.parameters ?? {};
    if (obj.type === 'box') {
      return [p.width ?? 100, p.height ?? 50, p.depth ?? 30];
    }
    if (obj.type === 'sphere') {
      const d = (p.radius ?? 40) * 2;
      return [d, d, d];
    }
    if (obj.type === 'cylinder') {
      const d = (p.radius ?? 30) * 2;
      return [d, p.height ?? 80, d];
    }
    if (obj.type === 'mesh') return [0, 0, 0];
    return [0, 0, 0];
  }

  /**
   * 用“某一轴尺寸”更新几何参数。返回新的参数对象。
   * 尺寸编辑走真实几何参数，而不是 scale。
   */
  static withAxisSize(obj: CADObject, axis: 0 | 1 | 2, size: number): Record<string, number> | null {
    const p = { ...(obj.geometry?.parameters ?? {}) };
    const value = Math.max(1, size);
    if (obj.type === 'box') {
      if (axis === 0) p.width = value;
      if (axis === 1) p.height = value;
      if (axis === 2) p.depth = value;
      return p;
    }
    if (obj.type === 'sphere') {
      p.radius = value / 2;
      return p;
    }
    if (obj.type === 'cylinder') {
      if (axis === 1) p.height = value;
      else p.radius = value / 2;
      return p;
    }
    return null;
  }

  /** 尺寸标注文本 */
  static sizeLabel(obj: CADObject): string {
    const p = obj.geometry?.parameters ?? {};
    if (obj.type === 'box') {
      return `${fmt(p.width)} × ${fmt(p.height)} × ${fmt(p.depth)} mm`;
    }
    if (obj.type === 'sphere') {
      return `⌀${fmt((p.radius ?? 0) * 2)} mm`;
    }
    if (obj.type === 'cylinder') {
      return `⌀${fmt((p.radius ?? 0) * 2)} × ${fmt(p.height)} mm`;
    }
    if (obj.type === 'mesh') {
      return `网格体 · ${p.triangles ?? 0} 面`;
    }
    if (obj.type === 'model' && obj.model) {
      const s = obj.model.sourceSize.map((v, i) => v * obj.transform.scale[i]);
      return `${s.map((v) => (Number.isInteger(v) ? v : v.toFixed(1))).join(' × ')} mm`;
    }
    return '';
  }
}

function fmt(v: number | undefined): string {
  if (v === undefined) return '-';
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
