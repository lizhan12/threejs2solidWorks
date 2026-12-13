import * as THREE from 'three';
import { CADDocument } from '../model/CADDocument';
import { CADObject } from '../model/types';
import { ObjectRenderer } from '../../renderer/ObjectRenderer';

/**
 * Group 系统（T09）。
 * Group 是操作组：只改变父子关系和局部变换，绝不合并几何。
 */
export class GroupManager {
  constructor(
    private doc: CADDocument,
    private objects: ObjectRenderer,
  ) {}

  /** 将同一父级下的一组对象组合，保持世界变换与视图位置不变 */
  group(ids: string[]): string | null {
    if (ids.length < 2) return null;
    const objs = ids.map((id) => this.doc.get(id)).filter((o): o is CADObject => !!o);
    if (objs.length !== ids.length) return null;

    const parentId = objs[0].parentId;
    if (!objs.every((o) => o.parentId === parentId)) return null;
    if (objs.some((o) => this.doc.isLockedInHierarchy(o.id))) return null;

    const box = this.objects.getSelectionWorldBox(ids);
    if (!box) return null;
    const center = box.getCenter(new THREE.Vector3());

    // 先记录每个孩子的世界矩阵
    const worldMatrices = new Map<string, THREE.Matrix4>();
    for (const o of objs) worldMatrices.set(o.id, this.doc.worldMatrix(o.id));

    const group = this.doc.createGroup();
    if (parentId) {
      const parent = this.doc.require(parentId);
      parent.children = parent.children.filter((c) => !ids.includes(c));
      this.doc.addObject(group, parentId);
    } else {
      this.doc.data.rootIds = this.doc.data.rootIds.filter((c) => !ids.includes(c));
      this.doc.addObject(group, null);
    }

    // 组合枢轴放在包围盒中心（相对父级的局部坐标）
    const parentWorld = parentId ? this.doc.worldMatrix(parentId) : new THREE.Matrix4();
    const localCenter = center.clone().applyMatrix4(parentWorld.clone().invert());
    group.transform.position = [localCenter.x, localCenter.y, localCenter.z];
    group.transform.rotation = [0, 0, 0];
    group.transform.scale = [1, 1, 1];

    const groupWorld = this.doc.worldMatrix(group.id);
    for (const o of objs) {
      o.parentId = group.id;
      group.children.push(o.id);
      this.doc.setWorldMatrix(o.id, worldMatrices.get(o.id)!);
    }
    void groupWorld;
    return group.id;
  }

  /** 解散组合：孩子回到组合的父级下，世界变换保持不变 */
  ungroup(groupId: string): string[] {
    const group = this.doc.get(groupId);
    if (!group || group.type !== 'group') return [];
    if (this.doc.isLockedInHierarchy(groupId)) return [];
    const parentId = group.parentId;
    const children = [...group.children];
    const removable: string[] = [];

    for (const childId of children) {
      const child = this.doc.get(childId);
      if (!child) continue;
      const world = this.doc.worldMatrix(childId);
      this.doc.detach(childId);
      if (parentId) {
        child.parentId = parentId;
        this.doc.require(parentId).children.push(childId);
      } else {
        child.parentId = null;
        this.doc.data.rootIds.push(childId);
      }
      this.doc.setWorldMatrix(childId, world);
      removable.push(childId);
    }

    this.doc.detach(groupId);
    delete this.doc.objects[groupId];
    this.doc.data.constraints = this.doc.data.constraints.filter(
      (c) => c.objectA !== groupId && c.objectB !== groupId,
    );
    return removable;
  }

  /** 把 Group 的枢轴重新放到当前包围盒中心（不移动孩子） */
  centerPivot(groupId: string): boolean {
    const group = this.doc.get(groupId);
    if (!group || group.type !== 'group') return false;
    if (this.doc.isLockedInHierarchy(groupId)) return false;
    const children = this.doc.childrenOf(groupId);
    if (!children.length) return false;
    const box = this.objects.getSelectionWorldBox(children.map((c) => c.id));
    if (!box) return false;
    const center = box.getCenter(new THREE.Vector3());

    // 记录每个直接孩子的世界变换，移动枢轴后再按世界变换写回，
    // 这样即使 Group 已旋转 / 缩放，孩子也不会漂移。
    const worldMatrices = children.map((child) => ({ id: child.id, matrix: this.doc.worldMatrix(child.id) }));

    const parentWorld = group.parentId ? this.doc.worldMatrix(group.parentId) : new THREE.Matrix4();
    const local = center.clone().applyMatrix4(parentWorld.clone().invert());
    const delta = local.clone().sub(new THREE.Vector3(...group.transform.position));
    if (delta.lengthSq() < 1e-9) return false;
    group.transform.position = [local.x, local.y, local.z];

    for (const item of worldMatrices) {
      this.doc.setWorldMatrix(item.id, item.matrix);
    }
    return true;
  }

  /**
   * 复制对象子树（含嵌套组合），返回新根 id。
   * 偏移量以父级局部单位计。
   */
  duplicate(ids: string[], offset: [number, number, number] = [30, 0, 0]): string[] {
    const newRootIds: string[] = [];
    const idMap = new Map<string, string>();

    const cloneTree = (id: string, newParentId: string | null): string | null => {
      const src = this.doc.get(id);
      if (!src) return null;
      if (idMap.has(id)) return idMap.get(id)!;

      const copy: CADObject = structuredClone(src);
      copy.id = this.doc.newId();
      copy.name = this.doc.nextName(src.type);
      copy.parentId = newParentId;
      copy.children = [];
      idMap.set(id, copy.id);
      this.doc.addObject(copy, newParentId);

      for (const childId of src.children) {
        // addObject 会把新孩子挂到 copy.children，这里不能再 push 一次
        cloneTree(childId, copy.id);
      }
      return copy.id;
    };

    const idSet = new Set(ids);
    const topIds = ids.filter((id) => {
      let parentId = this.doc.get(id)?.parentId ?? null;
      let guard = 0;
      while (parentId && guard++ < 1000) {
        if (idSet.has(parentId)) return false;
        parentId = this.doc.get(parentId)?.parentId ?? null;
      }
      return true;
    });

    for (const id of topIds) {
      const src = this.doc.get(id);
      if (!src) continue;
      const newId = cloneTree(id, src.parentId);
      if (!newId) continue;
      const copy = this.doc.require(newId);
      if (src.parentId) {
        const parent = this.doc.require(src.parentId);
        if (!parent.children.includes(newId)) parent.children.push(newId);
      } else if (!this.doc.data.rootIds.includes(newId)) {
        this.doc.data.rootIds.push(newId);
      }
      copy.transform.position = [
        copy.transform.position[0] + offset[0],
        copy.transform.position[1] + offset[1],
        copy.transform.position[2] + offset[2],
      ];
      newRootIds.push(newId);
    }
    return newRootIds;
  }
}
