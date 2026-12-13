import * as THREE from 'three';
import {
  acceleratedRaycast,
  computeBoundsTree,
  disposeBoundsTree,
} from 'three-mesh-bvh';

let installed = false;

/** 在全局安装 three-mesh-bvh 的加速射线拾取（对已有 boundsTree 的几何生效） */
export function installBVH(): void {
  if (installed) return;
  installed = true;
  (THREE.BufferGeometry.prototype as unknown as { computeBoundsTree: typeof computeBoundsTree }).computeBoundsTree =
    computeBoundsTree;
  (THREE.BufferGeometry.prototype as unknown as { disposeBoundsTree: typeof disposeBoundsTree }).disposeBoundsTree =
    disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

export function ensureBVH(geometry: THREE.BufferGeometry): void {
  const target = geometry as unknown as {
    boundsTree?: unknown;
    computeBoundsTree?: () => void;
  };
  if (!target.boundsTree && target.computeBoundsTree) target.computeBoundsTree();
}

export function disposeBVH(geometry: THREE.BufferGeometry): void {
  const target = geometry as unknown as {
    boundsTree?: unknown;
    disposeBoundsTree?: () => void;
  };
  if (target.boundsTree && target.disposeBoundsTree) target.disposeBoundsTree();
}
