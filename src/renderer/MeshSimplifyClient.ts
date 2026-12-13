import * as THREE from 'three';

interface SimplifyResponse {
  id: number;
  ok: boolean;
  positions?: Float32Array;
  normals?: Float32Array | null;
  uvs?: Float32Array | null;
  indices?: Uint32Array;
  indexCount?: number;
  originalIndexCount?: number;
  vertexCount?: number;
  error?: number | string;
}

interface Pending {
  resolve: (value: {
    positions: Float32Array;
    normals: Float32Array | null;
    uvs: Float32Array | null;
    indices: Uint32Array;
    indexCount: number;
    originalIndexCount: number;
  }) => void;
  reject: (reason: Error) => void;
}

/**
 * 主线程里的简化客户端：按需启动一个 Worker，把网格发给后台线程焊接 + 简化。
 * 支持 position / normal / uv，其余属性在简化副本里丢弃。
 */
export class MeshSimplifyClient {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private failed = false;

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('../workers/meshSimplify.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<SimplifyResponse>) => {
      const data = event.data;
      const pending = this.pending.get(data.id);
      if (!pending) return;
      this.pending.delete(data.id);
      if (data.ok && data.positions && data.indices && data.indexCount) {
        pending.resolve({
          positions: data.positions,
          normals: data.normals ?? null,
          uvs: data.uvs ?? null,
          indices: data.indices,
          indexCount: data.indexCount,
          originalIndexCount: data.originalIndexCount ?? data.indexCount,
        });
      } else {
        pending.reject(new Error(typeof data.error === 'string' ? data.error : '网格简化失败'));
      }
    };
    worker.onerror = (event) => {
      this.failed = true;
      const error = new Error(event.message || '简化 Worker 运行失败');
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
    };
    this.worker = worker;
    return worker;
  }

  /** 返回简化后的新几何；无法简化时返回 null */
  async simplify(
    geometry: THREE.BufferGeometry,
    ratio: number,
    targetError = 0.02,
  ): Promise<THREE.BufferGeometry | null> {
    if (this.failed) return null;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!position || position.count < 12) return null;
    // 多材质分组依赖索引区间，简化会破坏分组，直接跳过
    if (geometry.groups.length > 1) return null;

    const vertexCount = position.count;
    const positions = new Float32Array(vertexCount * 3);
    for (let i = 0; i < vertexCount; i++) {
      positions[i * 3] = position.getX(i);
      positions[i * 3 + 1] = position.getY(i);
      positions[i * 3 + 2] = position.getZ(i);
    }

    const normalAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    let normals: Float32Array | null = null;
    if (normalAttr && normalAttr.count === vertexCount) {
      normals = new Float32Array(vertexCount * 3);
      for (let i = 0; i < vertexCount; i++) {
        normals[i * 3] = normalAttr.getX(i);
        normals[i * 3 + 1] = normalAttr.getY(i);
        normals[i * 3 + 2] = normalAttr.getZ(i);
      }
    }

    const uvAttr = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
    let uvs: Float32Array | null = null;
    if (uvAttr && uvAttr.count === vertexCount) {
      uvs = new Float32Array(vertexCount * 2);
      for (let i = 0; i < vertexCount; i++) {
        uvs[i * 2] = uvAttr.getX(i);
        uvs[i * 2 + 1] = uvAttr.getY(i);
      }
    }

    const indexAttr = geometry.getIndex();
    let indices: Uint32Array | null = null;
    if (indexAttr) {
      indices = new Uint32Array(indexAttr.count);
      for (let i = 0; i < indexAttr.count; i++) indices[i] = indexAttr.getX(i);
    }

    const worker = this.ensureWorker();
    const id = ++this.seq;

    const result = await new Promise<{
      positions: Float32Array;
      normals: Float32Array | null;
      uvs: Float32Array | null;
      indices: Uint32Array;
      indexCount: number;
      originalIndexCount: number;
    }>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const transfer: Transferable[] = [positions.buffer];
      if (normals) transfer.push(normals.buffer);
      if (uvs) transfer.push(uvs.buffer);
      if (indices) transfer.push(indices.buffer);
      worker.postMessage(
        {
          id,
          kind: 'simplify',
          ratio,
          targetError,
          positions,
          normals,
          uvs,
          indices,
        },
        transfer,
      );
    }).catch((err: unknown) => {
      if (import.meta.env.DEV) {
        console.warn('[mesh simplify]', (err as Error)?.message ?? err);
      }
      return null;
    });

    if (!result) return null;
    const originalCount = indexAttr ? indexAttr.count : vertexCount;
    if (result.indexCount >= originalCount * 0.995) return null;

    const simplified = new THREE.BufferGeometry();
    simplified.setAttribute('position', new THREE.BufferAttribute(result.positions, 3));
    if (result.normals) {
      simplified.setAttribute('normal', new THREE.BufferAttribute(result.normals, 3));
    } else {
      simplified.computeVertexNormals();
    }
    if (result.uvs) simplified.setAttribute('uv', new THREE.BufferAttribute(result.uvs, 2));
    simplified.setIndex(new THREE.BufferAttribute(result.indices, 1));
    simplified.computeBoundingBox();
    simplified.computeBoundingSphere();
    return simplified;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
