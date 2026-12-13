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
            拖动箭头 / 平面手柄移动 · 角点/边/面心吸附 · 中心线对齐参考
          </div>
        )}
        {state.tool === 'rotate' && state.selection.length > 0 && (
          <div className="viewport-card">拖动圆环绕轴旋转 · 吸附开启时按 15° 步进</div>
        )}
        {state.tool === 'sketch' && (
          <div className="viewport-card accent">
            {state.sketchShape === 'rect'
              ? '草图拉伸：点击两个对角点确定矩形'
              : '草图拉伸：点击圆心，再点击半径点'}
            {' · 高度 '}
            {state.sketchHeight} mm
            {state.sketchPointCount === 1 ? ' · 已取 1 点，点击第二点' : ''}
            {' · Esc 取消'}
          </div>
        )}
        {state.tool === 'faceAlign' && (
          <div className="viewport-card accent">
            {!state.faceAlign.movingName
              ? '面对齐：第 1 步，点击要移动物体的一个面'
              : !state.faceAlign.applied
                ? `面对齐：第 2 步，已选 ${state.faceAlign.movingName}，点击目标物体的参考面`
                : `已对齐 ${state.faceAlign.movingName} → ${state.faceAlign.targetName} · 可在右侧切换贴合/齐平或继续点击新面`}
            {' · Esc 退出'}
          </div>
        )}
        {state.tool === 'measure' && (
          <div className="viewport-card accent">
            {state.measureMode === 'centerline'
              ? `中心线测量：轴向 ${state.measureAxis.toUpperCase()}，点击两个物体，显示垂直/最短距离与轴向偏移`
              : '测量：点击两次模型表面 / 顶点 / 边；也可在属性面板切换中心线测量'}
            {state.measureTargets.length === 1 ? ' · 已选 1 个目标' : ''}
            {' · Esc 清除'}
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
