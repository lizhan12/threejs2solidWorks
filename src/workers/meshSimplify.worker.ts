/**
 * 网格简化 Worker。
 *
 * 流程：焊接顶点（glTF/STL 常是三角形汤，顶点不共享）→ meshoptimizer 边塌缩
 * → 压缩顶点数组。全部在后台线程完成，主线程只替换几何。
 *
 * 顶点属性只保留 position / normal / uv（贴图需要 uv），其余属性在简化副本里丢弃。
 */
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

interface SimplifyRequest {
  id: number;
  kind: 'simplify';
  ratio: number;
  targetError: number;
  positions: Float32Array;
  normals: Float32Array | null;
  uvs: Float32Array | null;
  indices: Uint32Array | null;
}

type WorkerRequest = SimplifyRequest;

/** Worker 作用域里的 postMessage 支持 transferable 列表（DOM 类型未声明该重载） */
const postWithTransfer = (message: unknown, transfer: Transferable[]) => {
  (self as unknown as { postMessage: (m: unknown, t: Transferable[]) => void }).postMessage(
    message,
    transfer,
  );
};

interface WeldedMesh {
  positions: Float32Array;
  normals: Float32Array | null;
  uvs: Float32Array | null;
  indices: Uint32Array;
  vertexCount: number;
}

/** 按位置 + 法线 + UV 焊接顶点，返回紧凑的顶点数组与索引 */
function weld(request: SimplifyRequest): WeldedMesh {
  const vertexCount = Math.floor(request.positions.length / 3);
  const sourceIndexCount = request.indices ? request.indices.length : vertexCount;

  const positions = new Float32Array(vertexCount * 3);
  positions.set(request.positions);
  const normals = request.normals ? new Float32Array(request.normals) : null;
  const uvs = request.uvs ? new Float32Array(request.uvs) : null;

  const remap = new Uint32Array(vertexCount);
  const buckets = new Map<string, number>();
  let nextVertex = 0;

  const outPositions: number[] = [];
  const outNormals: number[] = [];
  const outUvs: number[] = [];

  const keyOf = (v: number): string => {
    const p = `${Math.round(positions[v * 3] * 1000)},${Math.round(positions[v * 3 + 1] * 1000)},${Math.round(positions[v * 3 + 2] * 1000)}`;
    const n = normals
      ? `${Math.round(normals[v * 3] * 200)},${Math.round(normals[v * 3 + 1] * 200)},${Math.round(normals[v * 3 + 2] * 200)}`
      : '';
    const t = uvs ? `${Math.round(uvs[v * 2] * 2000)},${Math.round(uvs[v * 2 + 1] * 2000)}` : '';
    return `${p}|${n}|${t}`;
  };

  for (let v = 0; v < vertexCount; v++) {
    const key = keyOf(v);
    const existing = buckets.get(key);
    if (existing !== undefined) {
      remap[v] = existing;
      continue;
    }
    const target = nextVertex++;
    buckets.set(key, target);
    remap[v] = target;
    outPositions.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
    if (normals) outNormals.push(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
    if (uvs) outUvs.push(uvs[v * 2], uvs[v * 2 + 1]);
  }

  const indices = new Uint32Array(sourceIndexCount);
  if (request.indices) {
    for (let i = 0; i < request.indices.length; i++) indices[i] = remap[request.indices[i]];
  } else {
    for (let i = 0; i < sourceIndexCount; i++) indices[i] = remap[i];
  }

  return {
    positions: new Float32Array(outPositions),
    normals: normals ? new Float32Array(outNormals) : null,
    uvs: uvs ? new Float32Array(outUvs) : null,
    indices,
    vertexCount: nextVertex,
  };
}

/** 只保留索引实际引用到的顶点，压缩数组 */
function compact(mesh: WeldedMesh, indices: Uint32Array): WeldedMesh {
  const newIds = new Int32Array(mesh.vertexCount).fill(-1);
  const outIndices = new Uint32Array(indices.length);
  let next = 0;
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    let id = newIds[v];
    if (id < 0) {
      id = next++;
      newIds[v] = id;
    }
    outIndices[i] = id;
  }

  const positions = new Float32Array(next * 3);
  const normals = mesh.normals ? new Float32Array(next * 3) : null;
  const uvs = mesh.uvs ? new Float32Array(next * 2) : null;
  for (let v = 0; v < mesh.vertexCount; v++) {
    const id = newIds[v];
    if (id < 0) continue;
    positions[id * 3] = mesh.positions[v * 3];
    positions[id * 3 + 1] = mesh.positions[v * 3 + 1];
    positions[id * 3 + 2] = mesh.positions[v * 3 + 2];
    if (normals && mesh.normals) {
      normals[id * 3] = mesh.normals[v * 3];
      normals[id * 3 + 1] = mesh.normals[v * 3 + 1];
      normals[id * 3 + 2] = mesh.normals[v * 3 + 2];
    }
    if (uvs && mesh.uvs) {
      uvs[id * 2] = mesh.uvs[v * 2];
      uvs[id * 2 + 1] = mesh.uvs[v * 2 + 1];
    }
  }

  return { positions, normals, uvs, indices: outIndices, vertexCount: next };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (!request || request.kind !== 'simplify') return;

  try {
    await MeshoptSimplifier.ready;
    if (!MeshoptSimplifier.supported) {
      throw new Error('当前环境不支持 WebAssembly');
    }
    if (request.positions.length < 36) {
      throw new Error('网格过小');
    }

    const welded = weld(request);
    const originalIndexCount = welded.indices.length;
    if (originalIndexCount < 6) throw new Error('网格索引过少');

    const targetIndexCount = Math.max(
      6,
      Math.floor((originalIndexCount * request.ratio) / 3) * 3,
    );

    let resultIndices = welded.indices;
    let error = 0;
    if (targetIndexCount < originalIndexCount) {
      const [simplified, simplifyError] = MeshoptSimplifier.simplify(
        welded.indices,
        welded.positions,
        3,
        targetIndexCount,
        request.targetError,
        ['LockBorder'],
      );
      resultIndices = simplified;
      error = simplifyError;
      // 已经无法再简化（例如简单长方体），退回焊接结果
      if (resultIndices.length === 0) resultIndices = welded.indices;
    }

    const compacted = compact(welded, resultIndices);
    const transfer: Transferable[] = [
      compacted.positions.buffer,
      compacted.indices.buffer,
    ];
    if (compacted.normals) transfer.push(compacted.normals.buffer);
    if (compacted.uvs) transfer.push(compacted.uvs.buffer);

    postWithTransfer(
      {
        id: request.id,
        ok: true,
        positions: compacted.positions,
        normals: compacted.normals,
        uvs: compacted.uvs,
        indices: compacted.indices,
        indexCount: compacted.indices.length,
        originalIndexCount,
        vertexCount: compacted.vertexCount,
        error,
      },
      transfer,
    );
  } catch (err) {
    self.postMessage({
      id: request.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
