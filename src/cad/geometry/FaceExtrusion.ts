import * as THREE from 'three';

/**
 * 由一组世界坐标三角面（被选中的平面区域）构造拉伸 / 切除棱柱。
 *
 * 棱柱包含：
 *   - 底面 / 顶面（原三角面偏移）
 *   - 只沿边界边生成侧壁，避免内部三角面之间产生墙
 *
 * 三角面必须是一致外绕序的（来自可渲染网格）。
 */
export function buildFacePrism(
  worldTriangles: number[],
  distance: number,
  mode: 'extrude' | 'cut',
): THREE.BufferGeometry | null {
  if (worldTriangles.length < 9 || worldTriangles.length % 9 !== 0) return null;
  if (!Number.isFinite(distance) || distance <= 0) return null;

  const a0 = new THREE.Vector3();
  const b0 = new THREE.Vector3();
  const c0 = new THREE.Vector3();
  const ab0 = new THREE.Vector3();
  const ac0 = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();
  for (let i = 0; i + 8 < worldTriangles.length; i += 9) {
    a0.set(worldTriangles[i], worldTriangles[i + 1], worldTriangles[i + 2]);
    b0.set(worldTriangles[i + 3], worldTriangles[i + 4], worldTriangles[i + 5]);
    c0.set(worldTriangles[i + 6], worldTriangles[i + 7], worldTriangles[i + 8]);
    faceNormal.crossVectors(ab0.subVectors(b0, a0), ac0.subVectors(c0, a0));
    if (faceNormal.lengthSq() >= 1e-9) {
      faceNormal.normalize();
      break;
    }
  }
  if (faceNormal.lengthSq() < 1e-9) return null;

  const direction = faceNormal.clone().multiplyScalar(mode === 'extrude' ? 1 : -1);
  const alongFace = direction.dot(faceNormal) > 0;
  const eps = 0.05;
  const baseOffset = -eps;
  const topOffset = distance;

  const verts: number[] = [];
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  // 边表：无向边计数与有向边，用于提取边界
  const edgeMap = new Map<string, { a: THREE.Vector3; b: THREE.Vector3; count: number }>();
  const fmt = (n: number) => (Math.abs(n) < 5e-5 ? 0 : n).toFixed(4);
  const keyOf = (p: THREE.Vector3, q: THREE.Vector3) => {
    const kp = `${fmt(p.x)},${fmt(p.y)},${fmt(p.z)}`;
    const kq = `${fmt(q.x)},${fmt(q.y)},${fmt(q.z)}`;
    return kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
  };

  const triangles = worldTriangles.length / 9;
  for (let t = 0; t < triangles; t++) {
    const i = t * 9;
    const a = new THREE.Vector3(worldTriangles[i], worldTriangles[i + 1], worldTriangles[i + 2]);
    const b = new THREE.Vector3(worldTriangles[i + 3], worldTriangles[i + 4], worldTriangles[i + 5]);
    const c = new THREE.Vector3(worldTriangles[i + 6], worldTriangles[i + 7], worldTriangles[i + 8]);

    const ba = a.clone().addScaledVector(direction, baseOffset);
    const bb = b.clone().addScaledVector(direction, baseOffset);
    const bc = c.clone().addScaledVector(direction, baseOffset);
    const ta = a.clone().addScaledVector(direction, topOffset);
    const tb = b.clone().addScaledVector(direction, topOffset);
    const tc = c.clone().addScaledVector(direction, topOffset);

    if (alongFace) {
      // 顶面法向 = +faceNormal（保持原绕序）；底面反向
      pushTri(ta, tb, tc);
      pushTri(ba, bc, bb);
    } else {
      // 切除：底面朝外保持原绕序，顶面反向
      pushTri(ba, bb, bc);
      pushTri(ta, tc, tb);
    }

    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ] as Array<[THREE.Vector3, THREE.Vector3]>) {
      const key = keyOf(p, q);
      const existing = edgeMap.get(key);
      if (existing) existing.count += 1;
      else edgeMap.set(key, { a: p.clone(), b: q.clone(), count: 1 });
    }
  }

  let boundaryCount = 0;
  for (const edge of edgeMap.values()) {
    if (edge.count !== 1) continue;
    boundaryCount++;
    const p0 = edge.a.clone().addScaledVector(direction, baseOffset);
    const q0 = edge.b.clone().addScaledVector(direction, baseOffset);
    const p1 = edge.a.clone().addScaledVector(direction, topOffset);
    const q1 = edge.b.clone().addScaledVector(direction, topOffset);

    if (alongFace) {
      pushTri(p0, q0, q1);
      pushTri(p0, q1, p1);
    } else {
      pushTri(p0, q1, q0);
      pushTri(p0, p1, q1);
    }
  }
  if (!boundaryCount) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
