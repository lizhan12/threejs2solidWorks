import { useRef, useState } from 'react';
import { CADApp } from '../app/CADApp';
import { useEditor } from '../app/useEditor';
import { CADObject } from '../cad/model/types';
import { Icon, IconName } from './Icon';

interface Props {
  app: CADApp;
}

export function FeatureTree({ app }: Props) {
  const state = useEditor(app);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const roots = app.doc.roots();

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const path: CADObject[] = [];
  if (state.editContext) {
    const chain = app.doc.ancestors(state.editContext);
    path.push(...chain.reverse());
  }

  return (
    <aside className="panel left-panel">
      <div className="panel-header">
        <span>特征树</span>
        <span className="panel-badge">{state.objectCount}</span>
      </div>

      <div className="breadcrumb">
        <button
          className={`crumb${state.editContext ? '' : ' current'}`}
          onClick={() => app.setEditContext(null)}
          title="回到根场景"
        >
          根场景
        </button>
        {path.map((obj) => (
          <span key={obj.id} className="crumb-wrap">
            <span className="crumb-sep">/</span>
            <button
              className={`crumb${obj.id === state.editContext ? ' current' : ''}`}
              onClick={() => app.setEditContext(obj.id)}
              title={`编辑 ${obj.name}`}
            >
              {obj.name}
            </button>
          </span>
        ))}
      </div>

      <div className="tree-scroll">
        {!roots.length && <div className="tree-empty">场景为空。使用工具栏添加几何体。</div>}
        {roots.map((obj) => (
          <TreeNode
            key={obj.id}
            app={app}
            obj={obj}
            depth={0}
            selection={state.selection}
            collapsed={collapsed}
            onToggle={toggleCollapse}
          />
        ))}
      </div>

      <ModelLibrarySection app={app} sources={state.modelSources} />

      <div className="tree-footer">
        <span className="muted">双击组合可进入内部编辑</span>
      </div>
    </aside>
  );
}

function ModelLibrarySection({
  app,
  sources,
}: {
  app: CADApp;
  sources: Array<{
    id: string;
    name: string;
    unitScale: number;
    loading: boolean;
    error: string | null;
    runtime: boolean;
    instanceCount: number;
    defaultSimplify: number | undefined;
    sourceSize: [number, number, number];
  }>;
}) {
  const [unitScale, setUnitScale] = useState('auto');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="model-library">
      <div className="model-library-header">
        <span>模型库</span>
        <span>GLB / STL / OBJ / STEP / IGES</span>
      </div>

      <div className="model-import-row">
        <select
          className="mini-select"
          value={unitScale}
          title="导入时 1 个模型单位对应多少 mm"
          onChange={(e) => setUnitScale(e.target.value)}
        >
          <option value="auto">自动（GLB 按米，STL/OBJ 按毫米）</option>
          <option value="1">1 mm / 单位</option>
          <option value="10">10 mm / 单位</option>
          <option value="100">100 mm / 单位</option>
          <option value="1000">1000 mm / 单位（米制）</option>
        </select>
        <button className="small-btn" onClick={() => fileRef.current?.click()}>
          导入文件
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".glb,.gltf,.stl,.obj,.step,.stp,.iges,.igs"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              void app.importModelFile(
                file,
                unitScale === 'auto' ? 'auto' : Number(unitScale),
              );
            }
            e.target.value = '';
          }}
        />
      </div>
      <p className="model-library-hint">
        同一文件重复导入会复用已有源。单位、精度可随时在下方修改；源文件保存在浏览器 IndexedDB。
      </p>

      {sources.map((source) => (
        <div className="model-source" key={source.id}>
          <div className="model-source-row">
            <span className="model-source-icon">
              <Icon name="model" size={14} />
            </span>
            <span className="model-source-meta">
              <strong>{source.name}</strong>
              <small>
                {source.sourceSize.map((v) => Math.round(v)).join(' × ')} mm
                {source.instanceCount > 0 ? ` · ${source.instanceCount} 个实例` : ''}
                {source.loading ? ' · 载入中…' : ''}
              </small>
            </span>
            <button
              className="small-btn"
              disabled={source.loading}
              title="向场景添加一个可编辑的模型实例"
              onClick={() => {
                void app.importModel(source.id);
              }}
            >
              添加
            </button>
          </div>

          <div className="model-source-options">
            <label className="model-source-option">
              <span>单位</span>
              <select
                className="mini-select compact"
                value={source.unitScale}
                title="源文件的单位比例；修改后所有实例按新单位换算尺寸"
                onChange={(e) => {
                  void app.setSourceUnitScale(source.id, Number(e.target.value));
                }}
              >
                {[1, 10, 100, 1000].map((v) => (
                  <option key={v} value={v}>
                    1:{v}
                  </option>
                ))}
              </select>
            </label>
            <label className="model-source-option">
              <span>精度</span>
              <select
                className="mini-select compact"
                value={source.defaultSimplify === undefined ? '1' : String(source.defaultSimplify)}
                title="显示简化比例；修改后同步到所有实例"
                onChange={(e) => {
                  void app.setSourceSimplify(source.id, Number(e.target.value));
                }}
              >
                <option value="1">原始</option>
                <option value="0.5">50%</option>
                <option value="0.25">25%</option>
                <option value="0.1">10%</option>
              </select>
            </label>
            {source.runtime && (
              <button
                className={`model-source-delete${confirmDelete === source.id ? ' confirm' : ''}`}
                title={
                  source.instanceCount > 0
                    ? `删除源会同时删除 ${source.instanceCount} 个实例（对象删除可撤销）`
                    : '删除该模型源'
                }
                onClick={() => {
                  if (confirmDelete !== source.id) {
                    setConfirmDelete(source.id);
                    window.setTimeout(() => setConfirmDelete((current) => (current === source.id ? null : current)), 3000);
                    return;
                  }
                  setConfirmDelete(null);
                  void app.removeModelSource(source.id);
                }}
              >
                {confirmDelete === source.id ? '确认删除' : '删除'}
              </button>
            )}
          </div>
        </div>
      ))}

      {sources.map((source) =>
        source.error ? (
          <div className="reference-error" key={`${source.id}-error`}>
            {source.name} 载入失败：{source.error}
          </div>
        ) : null,
      )}
      <p className="model-library-hint">
        添加后出现在特征树中，可选中、移动、旋转，用尺寸工具或属性面板改尺寸
      </p>
    </div>
  );
}

interface NodeProps {
  app: CADApp;
  obj: CADObject;
  depth: number;
  selection: string[];
  collapsed: Set<string>;
  onToggle: (id: string) => void;
}

function TreeNode({ app, obj, depth, selection, collapsed, onToggle }: NodeProps) {
  // 订阅版本变化，拖动 / 修改后树同步刷新
  useEditor(app);
  const isGroup = obj.type === 'group';
  const isCollapsed = collapsed.has(obj.id);
  const selected = selection.includes(obj.id);
  const children = app.doc.childrenOf(obj.id);

  return (
    <>
      <div
        className={`tree-row${selected ? ' selected' : ''}${obj.properties.visible ? '' : ' hidden'}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={(e) => {
          const additive = e.shiftKey || e.ctrlKey || e.metaKey;
          app.select([obj.id], additive);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (isGroup) app.enterGroup(obj.id);
        }}
        title={`${obj.name} · ${typeLabel(obj.type)}`}
      >
        <span
          className={`tree-chevron${isGroup ? '' : ' empty'}${isCollapsed ? '' : ' open'}`}
          onClick={(e) => {
            e.stopPropagation();
            if (isGroup) onToggle(obj.id);
          }}
        >
          {isGroup && <Icon name="chevron" size={12} />}
        </span>
        <span className={`tree-icon type-${obj.type}`}>
          <Icon name={typeIcon(obj.type)} size={14} />
        </span>
        <span className="tree-name">{obj.name}</span>
        {obj.type === 'model' && obj.model?.simplifyRatio !== undefined && (
          <span className="tree-count" title="显示简化比例">
            {Math.round(obj.model.simplifyRatio * 100)}%
          </span>
        )}
        {isGroup && <span className="tree-count">{obj.children.length}</span>}
        <span className="tree-actions">
          <button
            className="tree-action"
            title={obj.properties.visible ? '隐藏' : '显示'}
            onClick={(e) => {
              e.stopPropagation();
              app.toggleVisibility(obj.id);
            }}
          >
            <Icon name={obj.properties.visible ? 'eye' : 'eye-off'} size={13} />
          </button>
          <button
            className={`tree-action${obj.properties.locked ? ' on' : ''}`}
            title={obj.properties.locked ? '解锁' : '锁定'}
            onClick={(e) => {
              e.stopPropagation();
              app.toggleLock(obj.id);
            }}
          >
            <Icon name={obj.properties.locked ? 'lock' : 'unlock'} size={13} />
          </button>
        </span>
      </div>
      {isGroup && !isCollapsed &&
        children.map((child) => (
          <TreeNode
            key={child.id}
            app={app}
            obj={child}
            depth={depth + 1}
            selection={selection}
            collapsed={collapsed}
            onToggle={onToggle}
          />
        ))}
    </>
  );
}

function typeIcon(type: CADObject['type']): IconName {
  if (type === 'group') return 'folder';
  if (type === 'model') return 'model';
  return type;
}

function typeLabel(type: CADObject['type']): string {
  return type === 'box'
    ? '长方体'
    : type === 'sphere'
      ? '球体'
      : type === 'cylinder'
        ? '圆柱体'
        : type === 'mesh'
          ? '网格体'
          : type === 'model'
            ? '模型'
            : '组合';
}
