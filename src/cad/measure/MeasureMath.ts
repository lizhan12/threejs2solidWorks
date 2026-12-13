import * as THREE from 'three';

export type MeasureTarget =
  | {
      kind: 'point';
      point: THREE.Vector3;
      objectId: string | null;
      label: string;
      detail: string;
    }
  | {
      kind: 'centerline';
      origin: THREE.Vector3;
      direction: THREE.Vector3;
      halfLength: number;
      objectId: string | null;
      label: string;
      detail: string;
    };

export interface MeasureResultData {
  kind: 'point-point' | 'point-line' | 'line-line';
  kindLabel: string;
  distance: number;
  /** 点到线 / 平行线之间的垂直距离；点对点时为 null */
  perpendicular: number | null;
  /** 沿中心线方向的偏移；点对点时为 null */
  along: number | null;
  dx: number;
  dy: number;
  dz: number;
  aPoint: THREE.Vector3;
  bPoint: THREE.Vector3;
  aLabel: string;
  bLabel: string;
}

/** 计算两类测量目标之间的最短/垂直距离及最近点 */
export function computeMeasure(a: MeasureTarget, b: MeasureTarget): MeasureResultData {
  if (a.kind === 'point' && b.kind === 'point') {
    return {
      kind: 'point-point',
      kindLabel: '点到点',
      distance: a.point.distanceTo(b.point),
      perpendicular: null,
      along: null,
      dx: b.point.x - a.point.x,
      dy: b.point.y - a.point.y,
      dz: b.point.z - a.point.z,
      aPoint: a.point.clone(),
      bPoint: b.point.clone(),
      aLabel: a.label,
      bLabel: b.label,
    };
  }

  if (a.kind === 'point' && b.kind === 'centerline') {
    return pointLine(a.point, b.origin, b.direction, a.label, b.label);
  }
  if (a.kind === 'centerline' && b.kind === 'point') {
    const r = pointLine(b.point, a.origin, a.direction, b.label, a.label);
    const aPoint = r.bPoint.clone();
    const bPoint = r.aPoint.clone();
    return {
      ...r,
      aPoint,
      bPoint,
      aLabel: a.label,
      bLabel: b.label,
      dx: bPoint.x - aPoint.x,
      dy: bPoint.y - aPoint.y,
      dz: bPoint.z - aPoint.z,
    };
  }

  const aLine = a as Extract<MeasureTarget, { kind: 'centerline' }>;
  const bLine = b as Extract<MeasureTarget, { kind: 'centerline' }>;
  const d1 = aLine.direction.clone().normalize();
  const d2 = bLine.direction.clone().normalize();
  const o1 = aLine.origin;
  const o2 = bLine.origin;
  const bDot = d1.dot(d2);
  const denom = 1 - bDot * bDot;

  if (Math.abs(denom) < 1e-8) {
    // 平行：任取中心点向另一条线投影，垂足处为最近点
    const along = o2.clone().sub(o1).dot(d1);
    const p1 = o1.clone();
    const p2 = o2.clone().addScaledVector(d2, o1.clone().sub(o2).dot(d2));
    const delta = p2.clone().sub(p1);
    return {
      kind: 'line-line',
      kindLabel: '平行中心线',
      distance: delta.length(),
      perpendicular: delta.length(),
      along,
      dx: delta.x,
      dy: delta.y,
      dz: delta.z,
      aPoint: p1,
      bPoint: p2,
      aLabel: aLine.label,
      bLabel: bLine.label,
    };
  }

  const w0 = o1.clone().sub(o2);
  const d = d1.dot(w0);
  const e = d2.dot(w0);
  const s = (bDot * e - d) / denom;
  const t = (e - bDot * d) / denom;
  const p1 = o1.clone().addScaledVector(d1, s);
  const p2 = o2.clone().addScaledVector(d2, t);
  const delta = p2.clone().sub(p1);
  return {
    kind: 'line-line',
    kindLabel: '中心线最短距离',
    distance: delta.length(),
    perpendicular: delta.length(),
    along: null,
    dx: delta.x,
    dy: delta.y,
    dz: delta.z,
    aPoint: p1,
    bPoint: p2,
    aLabel: aLine.label,
    bLabel: bLine.label,
  };
}

function pointLine(
  point: THREE.Vector3,
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  pointLabel: string,
  lineLabel: string,
): MeasureResultData {
  const d = direction.clone().normalize();
  const along = point.clone().sub(origin).dot(d);
  const foot = origin.clone().addScaledVector(d, along);
  const delta = point.clone().sub(foot);
  return {
    kind: 'point-line',
    kindLabel: '点到中心线',
    distance: delta.length(),
    perpendicular: delta.length(),
    along,
    dx: foot.x - point.x,
    dy: foot.y - point.y,
    dz: foot.z - point.z,
    aPoint: point.clone(),
    bPoint: foot,
    aLabel: pointLabel,
    bLabel: lineLabel,
  };
}
