import * as THREE from 'three';

export type FaceAlignMode = 'mate' | 'flush';

export interface FacePlane {
  /** 面的世界坐标质心（mm） */
  centroid: THREE.Vector3;
  /** 面的世界坐标单位外法向 */
  normal: THREE.Vector3;
}

export interface FaceAlignOptions {
  /** mate: 面对面贴合（法向相反）；flush: 同向齐平（法向相同） */
  mode: FaceAlignMode;
  /** 沿目标面法向的偏移距离（mm）；0 表示紧贴/共面 */
  offset: number;
  /** 是否同时对齐两个面的质心（false 时仅旋转并沿目标面法向平移，不产生额外侧移） */
  alignCenter: boolean;
}

/**
 * 计算将“移动面”对齐到“目标面”所需的世界刚体变换矩阵（左乘到移动对象原世界矩阵上）。
 *
 * 1) 绕移动面质心旋转，使移动面法向对齐目标方向（mate 时为 -N2，flush 时为 +N2）；
 * 2) 若 alignCenter=true，将移动面质心直接平移到目标面质心 + offset·N2；
 *    否则仅沿 N2 方向平移使两面共面（并保持 offset 间距）。
 */
export function computeFaceAlignDelta(
  moving: FacePlane,
  target: FacePlane,
  opts: FaceAlignOptions,
): THREE.Matrix4 {
  const n1 = moving.normal.clone().normalize();
  const n2 = target.normal.clone().normalize();
  const desiredNormal = opts.mode === 'mate' ? n2.clone().negate() : n2.clone();

  const q = new THREE.Quaternion();
  const dot = n1.dot(desiredNormal);
  if (dot < -0.999999) {
    // 180° 翻转：优先选用与法向不共线的世界坐标轴，避免产生任意倾斜
    const ref = Math.abs(n1.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const axis = new THREE.Vector3().crossVectors(n1, ref).normalize();
    q.setFromAxisAngle(axis, Math.PI);
  } else if (dot < 0.999999) {
    q.setFromUnitVectors(n1, desiredNormal);
  }

  const p1 = moving.centroid.clone();
  const goal = target.centroid.clone().addScaledVector(n2, opts.offset);

  const translation = new THREE.Vector3();
  if (opts.alignCenter) {
    translation.subVectors(goal, p1);
  } else {
    const signedDist = goal.clone().sub(p1).dot(n2);
    translation.copy(n2).multiplyScalar(signedDist);
  }

  // M_delta = T(translation) * T(p1) * R(q) * T(-p1)
  const mToOrigin = new THREE.Matrix4().makeTranslation(-p1.x, -p1.y, -p1.z);
  const mRot = new THREE.Matrix4().makeRotationFromQuaternion(q);
  const mBackAndMove = new THREE.Matrix4().makeTranslation(
    p1.x + translation.x,
    p1.y + translation.y,
    p1.z + translation.z,
  );
  return new THREE.Matrix4().multiplyMatrices(mBackAndMove, mRot).multiply(mToOrigin);
}

/**
 * 根据 extractFace 返回的本地三角顶点数组计算面的面积加权世界质心与世界三角顶点。
 */
export function computeWorldFaceGeometry(
  localPositions: number[],
  meshWorldMatrix: THREE.Matrix4,
): { centroid: THREE.Vector3; worldPositions: number[] } {
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();
  const centroid = new THREE.Vector3();
  const worldPositions: number[] = new Array(localPositions.length);

  let totalArea = 0;
  for (let i = 0; i + 8 < localPositions.length; i += 9) {
    a.set(localPositions[i], localPositions[i + 1], localPositions[i + 2]).applyMatrix4(meshWorldMatrix);
    b.set(localPositions[i + 3], localPositions[i + 4], localPositions[i + 5]).applyMatrix4(meshWorldMatrix);
    c.set(localPositions[i + 6], localPositions[i + 7], localPositions[i + 8]).applyMatrix4(meshWorldMatrix);

    worldPositions[i] = a.x;
    worldPositions[i + 1] = a.y;
    worldPositions[i + 2] = a.z;
    worldPositions[i + 3] = b.x;
    worldPositions[i + 4] = b.y;
    worldPositions[i + 5] = b.z;
    worldPositions[i + 6] = c.x;
    worldPositions[i + 7] = c.y;
    worldPositions[i + 8] = c.z;

    ab.subVectors(b, a);
    ac.subVectors(c, a);
    const area = cross.crossVectors(ab, ac).length() * 0.5;
    if (area > 1e-10) {
      centroid.x += ((a.x + b.x + c.x) / 3) * area;
      centroid.y += ((a.y + b.y + c.y) / 3) * area;
      centroid.z += ((a.z + b.z + c.z) / 3) * area;
      totalArea += area;
    }
  }

  if (totalArea > 1e-10) {
    centroid.divideScalar(totalArea);
  } else if (worldPositions.length >= 3) {
    centroid.set(worldPositions[0], worldPositions[1], worldPositions[2]);
  }

  return { centroid, worldPositions };
}
