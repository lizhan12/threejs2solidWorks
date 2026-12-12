import * as THREE from 'three';
import { CADApp } from '../app/CADApp';
import { useEditor } from '../app/useEditor';
import { GeometryFactory } from '../cad/geometry/GeometryFactory';
import { round } from '../cad/units/UnitSystem';

export function ViewportOverlay({ app }: { app: CADApp }) {
  const state = useEditor(app);
  const context = state.editContext ? app.doc.get(state.editContext) : null;
  const single = state.selection.length === 1 ? app.doc.get(state.selection[0]) : null;

  return (
    <div className="viewport-overlay">
      {state.precision && (
        <div className="precision-hud">
          <span className="precision-hint">{state.precision.hint}</span>
          <strong>{state.precision.text}</strong>
          <span className="precision-unit">{state.precision.unit}</span>
          <small>松开鼠标应用 · Esc 取消</small>
        </div>
      )}
      <div className="viewport-top">
        <div className="viewport-badge">
          <span className="badge-dot" />
          {context ? `编辑组合：${context.name}` : '场景：根层级'}
        </div>
        {state.selection.length > 1 && (
          <div className="viewport-badge subtle">{state.selection.length} 个对象</div>
        )}
      </div>

      <div className="viewport-bottom">
        {single && (
          <div className="viewport-card">
            <strong>{single.name}</strong>
            <span>{sizeText(app, single.id)}</span>
          </div>
        )}
        {state.tool === 'resize' && state.selection.length === 1 && single?.type !== 'group' && (
          <div className="viewport-card accent">拖动彩色六面手柄改变尺寸 · 对侧面保持不动</div>
        )}
        {state.tool === 'translate' && state.selection.length > 0 && (
          <div className="viewport-card">
            拖动箭头 / 平面手柄移动 · 物体自身角点、边、面心会吸附到目标的同类特征（面贴面）
          </div>
        )}
        {state.tool === 'rotate' && state.selection.length > 0 && (
          <div className="viewport-card">拖动圆环绕轴旋转 · 吸附开启时按 15° 步进</div>
        )}
        {state.tool === 'measure' && (
          <div className="viewport-card accent">
            测量：点击两次模型表面 / 顶点 / 边，显示直线距离与 ΔX/ΔY/ΔZ；Esc 清除
          </div>
        )}
        {state.elementMode !== 'object' && (
          <div className="viewport-card accent">
            子元素选择：在所选实体上点击
            {state.elementMode === 'face' ? '面' : state.elementMode === 'edge' ? '边' : '顶点'}
            查看几何信息
          </div>
        )}
        {context && (
          <button className="viewport-exit" onClick={() => app.exitGroup()}>
            退出组合编辑
          </button>
        )}
      </div>
    </div>
  );
}

function sizeText(app: CADApp, id: string): string {
  const obj = app.doc.get(id);
  if (!obj) return '';
  if (obj.type !== 'group') return GeometryFactory.sizeLabel(obj);
  const box = app.objectRenderer.getWorldBox(id);
  if (!box) return '';
  const size = box.getSize(new THREE.Vector3());
  return `包围盒 ${round(size.x, 1)} × ${round(size.y, 1)} × ${round(size.z, 1)} mm`;
}
