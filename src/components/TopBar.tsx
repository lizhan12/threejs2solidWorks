import { useRef } from 'react';
import { CADApp, ToolMode } from '../app/CADApp';
import { isSolidType } from '../cad/model/types';
import { useEditor } from '../app/useEditor';
import { Icon, IconName } from './Icon';

interface Props {
  app: CADApp;
}

export function TopBar({ app }: Props) {
  const state = useEditor(app);
  const fileRef = useRef<HTMLInputElement>(null);
  const oneSelected = state.selection.length === 1;
  const selectedObj = oneSelected ? app.doc.get(state.selection[0]) : undefined;
  const hasGroupSelected = state.selection.some((id) => app.doc.get(id)?.type === 'group');
  const selectedObjects = state.selection.map((id) => app.doc.get(id)).filter(Boolean);
  const singleSolidObject =
    selectedObjects.length === 1 && selectedObjects[0] && isSolidType(selectedObjects[0].type)
      ? selectedObjects[0]
      : undefined;
  const canSubElement =
    !!singleSolidObject &&
    app.doc.isVisibleInHierarchy(singleSolidObject.id) &&
    !app.doc.isLockedInHierarchy(singleSolidObject.id);
  const canBoolean =
    selectedObjects.length >= 2 &&
    selectedObjects.every((o) => o && o.type !== 'group' && !!o.geometry) &&
    !selectedObjects.some((o) => o && app.doc.isLockedInHierarchy(o.id));

  const toolBtn = (tool: ToolMode, icon: IconName, label: string, hint: string) => (
    <button
      className={`tool-btn${state.tool === tool ? ' active' : ''}`}
      title={hint}
      onClick={() => app.setTool(tool)}
    >
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );

  return (
    <header className="topbar">
      <div className="topbar-main">
        <div className="brand">
          <span className="brand-mark">◆</span>
          <div className="brand-text">
            <strong>Web CAD</strong>
            <small>参数化几何编辑器</small>
          </div>
        </div>

        <div className="topbar-group">
          <button
            className="plain-btn"
            onClick={() => {
              if (
                app.doc.all().length > 0 &&
                !window.confirm('新建场景将重置为演示模型，当前场景会被覆盖。继续？')
              ) {
                return;
              }
              app.newDocument();
            }}
            title="新建场景"
          >
            <Icon name="file" /> 新建
          </button>
          <button
            className="plain-btn"
            onClick={() => fileRef.current?.click()}
            title="导入：CAD JSON 文档，或 GLB / GLTF / STL / OBJ / STEP / IGES 模型"
          >
            <Icon name="upload" /> 导入
          </button>
          <button
            className="plain-btn"
            onClick={() => {
              if (app.doc.all().length === 0) return;
              if (!window.confirm('清空画布会删除当前所有对象与约束。继续？')) return;
              app.clearDocument();
            }}
            title="清空画布（可撤销）"
          >
            <Icon name="trash" /> 清空
          </button>
          <button className="plain-btn" onClick={() => app.downloadJson()} title="导出 JSON 模型">
            <Icon name="download" /> 导出
          </button>
          <button className="plain-btn" onClick={() => app.exportStl()} title="导出当前可见几何为二进制 STL">
            <Icon name="download" /> STL
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.glb,.gltf,.stl,.obj,.step,.stp,.iges,.igs"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              const ext = (file.name.split('.').pop() ?? '').toLowerCase();
              if (ext === 'json') {
                if (
                  app.doc.all().length > 0 &&
                  !window.confirm('导入 JSON 将替换当前场景，继续？')
                ) {
                  return;
                }
                void app.importJsonFile(file);
                return;
              }
              const modelExts = ['glb', 'gltf', 'stl', 'obj', 'step', 'stp', 'iges', 'igs'];
              if (!modelExts.includes(ext)) {
                app.setStatus(`不支持的文件类型：.${ext}`);
                return;
              }
              // 模型文件按格式自动推断单位，导入为可编辑模型对象
              void app.importModelFile(file, 'auto');
            }}
          />
        </div>

        <div className="topbar-sep" />

        <div className="topbar-group">
          <button
            className="plain-btn"
            disabled={!state.canUndo}
            title={state.undoLabel ? `撤销：${state.undoLabel} (Ctrl+Z)` : '撤销 (Ctrl+Z)'}
            onClick={() => app.undo()}
          >
            <Icon name="undo" /> 撤销
          </button>
          <button
            className="plain-btn"
            disabled={!state.canRedo}
            title={state.redoLabel ? `重做：${state.redoLabel} (Ctrl+Shift+Z)` : '重做 (Ctrl+Shift+Z)'}
            onClick={() => app.redo()}
          >
            <Icon name="redo" /> 重做
          </button>
        </div>

        <div className="topbar-spacer" />
        <div className="topbar-meta">
          <span>单位 mm</span>
          <span>Y-up</span>
          <span>{state.objectCount} 个对象</span>
        </div>
      </div>

      <div className="toolbar">
        <div className="tool-group">
          <span className="tool-group-label">添加</span>
          <button className="tool-btn" title="添加长方体" onClick={() => app.addSolid('box')}>
            <Icon name="box" />
            <span>长方体</span>
          </button>
          <button className="tool-btn" title="添加球体" onClick={() => app.addSolid('sphere')}>
            <Icon name="sphere" />
            <span>球体</span>
          </button>
          <button className="tool-btn" title="添加圆柱体" onClick={() => app.addSolid('cylinder')}>
            <Icon name="cylinder" />
            <span>圆柱体</span>
          </button>
        </div>

        <div className="tool-sep" />

        <div className="tool-group">
          <span className="tool-group-label">操作</span>
          {toolBtn('select', 'select', '选择', '选择模式：左键选择、空白拖拽框选')}
          {toolBtn('translate', 'move', '移动', '移动手柄：拖动轴向箭头或平面，物体角点/边/面心自动吸附到目标同类特征')}
          {toolBtn('rotate', 'rotate', '旋转', '旋转手柄：绕轴旋转，开启吸附时按 15° 步进')}
          <button
            className={`tool-btn${state.tool === 'scale' ? ' active' : ''}`}
            title="整体比例：仅用于组合，实体请使用“尺寸”工具"
            disabled={!hasGroupSelected && state.tool !== 'scale'}
            onClick={() => app.setTool('scale')}
          >
            <Icon name="scale" />
            <span>比例</span>
          </button>
          {toolBtn('resize', 'resize', '尺寸', '尺寸手柄：拖动六个面改变真实几何尺寸')}
          {toolBtn('measure', 'ruler', '测量', '测量工具：点击两点测量距离，可吸附顶点与边')}
        </div>

        <div className="tool-sep" />

        <div className="tool-group">
          <span className="tool-group-label">子元素</span>
          <button
            className={`chip-btn${state.elementMode === 'object' ? ' active' : ''}`}
            onClick={() => app.setElementMode('object')}
            title="对象选择模式"
          >
            对象
          </button>
          <button
            className={`chip-btn${state.elementMode === 'face' ? ' active' : ''}`}
            disabled={!canSubElement}
            onClick={() => app.setElementMode('face')}
            title="选择所选实体的平面 / 面片并测量面积"
          >
            面
          </button>
          <button
            className={`chip-btn${state.elementMode === 'edge' ? ' active' : ''}`}
            disabled={!canSubElement}
            onClick={() => app.setElementMode('edge')}
            title="选择所选实体的边并测量长度"
          >
            边
          </button>
          <button
            className={`chip-btn${state.elementMode === 'vertex' ? ' active' : ''}`}
            disabled={!canSubElement}
            onClick={() => app.setElementMode('vertex')}
            title="选择所选实体的顶点并查看坐标"
          >
            顶点
          </button>
        </div>

        <div className="tool-sep" />

        <div className="tool-group">
          <span className="tool-group-label">草图</span>
          <button
            className={`chip-btn${state.tool === 'sketch' && state.sketchShape === 'rect' ? ' active' : ''}`}
            title="矩形拉伸：在地面点击两个对角点，向上拉伸出长方体"
            onClick={() => app.setSketchShape('rect')}
          >
            矩形
          </button>
          <button
            className={`chip-btn${state.tool === 'sketch' && state.sketchShape === 'circle' ? ' active' : ''}`}
            title="圆形拉伸：在地面点击圆心和半径点，向上拉伸出圆柱体"
            onClick={() => app.setSketchShape('circle')}
          >
            圆形
          </button>
        </div>

        <div className="tool-sep" />

        <div className="tool-group">
          <span className="tool-group-label">编辑</span>
          <button
            className="tool-btn"
            disabled={state.selection.length < 2}
            title="组合 (Ctrl+G)"
            onClick={() => app.groupSelection()}
          >
            <Icon name="group" />
            <span>组合</span>
          </button>
          <button
            className="tool-btn"
            disabled={!hasGroupSelected}
            title="解组 (Ctrl+Shift+G)"
            onClick={() => app.ungroupSelection()}
          >
            <Icon name="ungroup" />
            <span>解组</span>
          </button>
          <button
            className="tool-btn"
            disabled={!state.selection.length}
            title="复制 (Ctrl+D)"
            onClick={() => app.duplicateSelection()}
          >
            <Icon name="copy" />
            <span>复制</span>
          </button>
          <button
            className="tool-btn danger"
            disabled={!state.selection.length}
            title="删除 (Delete)"
            onClick={() => app.deleteSelection()}
          >
            <Icon name="trash" />
            <span>删除</span>
          </button>
        </div>

        <div className="tool-sep" />

        <div className="tool-group">
          <span className="tool-group-label">布尔</span>
          <button
            className="tool-btn"
            disabled={!canBoolean}
            title="布尔并集（网格运算，结果不可参数化重建）"
            onClick={() => app.booleanSelection('union')}
          >
            并集
          </button>
          <button
            className="tool-btn"
            disabled={!canBoolean}
            title="布尔差集：第一个选中对象减去其余对象"
            onClick={() => app.booleanSelection('subtract')}
          >
            差集
          </button>
          <button
            className="tool-btn"
            disabled={!canBoolean}
            title="布尔交集（网格运算）"
            onClick={() => app.booleanSelection('intersect')}
          >
            交集
          </button>
        </div>

        <div className="tool-sep" />

        <div className="tool-group">
          <span className="tool-group-label">对齐</span>
          <button
            className={`chip-btn${state.tool === 'faceAlign' ? ' active' : ''}`}
            title="面对齐（类似 SolidWorks 配合）：依次点选移动物体的面和目标参考面，自动旋转并贴合"
            onClick={() => app.setTool(state.tool === 'faceAlign' ? 'select' : 'faceAlign')}
          >
            面对齐
          </button>
          <select
            className="mini-select"
            value=""
            disabled={state.selection.length < 2}
            title="对齐所选对象"
            onChange={(e) => {
              const [axis, mode] = e.target.value.split(':') as ['x' | 'y' | 'z', 'min' | 'center' | 'max'];
              if (axis && mode) app.align(axis, mode);
              e.target.value = '';
            }}
          >
            <option value="">对齐…</option>
            <optgroup label="X 轴">
              <option value="x:min">左对齐</option>
              <option value="x:center">X 居中</option>
              <option value="x:max">右对齐</option>
            </optgroup>
            <optgroup label="Y 轴">
              <option value="y:min">底对齐</option>
              <option value="y:center">Y 居中</option>
              <option value="y:max">顶对齐</option>
            </optgroup>
            <optgroup label="Z 轴">
              <option value="z:min">前对齐</option>
              <option value="z:center">Z 居中</option>
              <option value="z:max">后对齐</option>
            </optgroup>
          </select>
          <select
            className="mini-select"
            value=""
            disabled={state.selection.length < 3}
            title="等间距分布"
            onChange={(e) => {
              const axis = e.target.value as 'x' | 'y' | 'z';
              if (axis) app.distribute(axis);
              e.target.value = '';
            }}
          >
            <option value="">分布…</option>
            <option value="x">沿 X 分布</option>
            <option value="y">沿 Y 分布</option>
            <option value="z">沿 Z 分布</option>
          </select>
          <select
            className="mini-select"
            value=""
            disabled={!state.selection.length}
            title="关于世界坐标平面镜像并复制"
            onChange={(e) => {
              const axis = Number(e.target.value);
              if (e.target.value !== '') app.mirrorSelection(axis as 0 | 1 | 2);
              e.target.value = '';
            }}
          >
            <option value="">镜像…</option>
            <option value="0">关于 X 平面</option>
            <option value="1">关于 Y 平面</option>
            <option value="2">关于 Z 平面</option>
          </select>
        </div>

        <div className="toolbar-spacer" />

        <div className="tool-group">
          <span className="tool-group-label">视图</span>
          <button className="chip-btn" onClick={() => app.setView('iso')} title="等轴测视图">等轴</button>
          <button className="chip-btn" onClick={() => app.setView('front')} title="前视图">前</button>
          <button className="chip-btn" onClick={() => app.setView('top')} title="俯视图">上</button>
          <button className="chip-btn" onClick={() => app.setView('right')} title="右视图">右</button>
          <button
            className={`chip-btn${state.projection === 'orthographic' ? ' active' : ''}`}
            onClick={() => app.toggleProjection()}
            title="切换透视 / 正交投影"
          >
            {state.projection === 'orthographic' ? '正交' : '透视'}
          </button>
          <button
            className={`icon-btn${state.gridVisible ? ' active' : ''}`}
            onClick={() => app.setGridVisible(!state.gridVisible)}
            title="显示 / 隐藏网格与坐标轴"
          >
            <Icon name="grid" />
          </button>
          <button
            className={`icon-btn${state.snapEnabled ? ' active' : ''}`}
            onClick={() => app.setSnapEnabled(!state.snapEnabled)}
            title="开启 / 关闭吸附（网格、顶点、中点、边、面、中心）"
          >
            <Icon name="magnet" />
          </button>
          <button
            className={`chip-btn${state.guidesEnabled ? ' active' : ''}`}
            onClick={() => app.setGuidesEnabled(!state.guidesEnabled)}
            title="拖动时显示附近物体的中心线，中心线对齐时高亮"
          >
            参考线
          </button>
          <select
            className="mini-select compact"
            value={state.gridStep}
            title="网格 / 吸附步长"
            onChange={(e) => app.setGridStep(Number(e.target.value))}
          >
            {[1, 5, 10, 25, 50, 100].map((s) => (
              <option key={s} value={s}>
                {s} mm
              </option>
            ))}
          </select>
          <button
            className="icon-btn"
            onClick={() => app.focusSelection()}
            title={oneSelected ? '聚焦所选对象' : '聚焦全部'}
          >
            <Icon name="focus" />
          </button>
        </div>
      </div>
    </header>
  );
}
