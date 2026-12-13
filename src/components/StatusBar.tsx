import { CADApp } from '../app/CADApp';
import { useEditor } from '../app/useEditor';
import { SNAP_LABEL } from '../cad/model/types';

interface Props {
  app: CADApp;
}

const TOOL_LABEL: Record<string, string> = {
  select: '选择',
  translate: '移动',
  rotate: '旋转',
  scale: '比例',
  resize: '尺寸',
  measure: '测量',
  sketch: '草图',
  faceAlign: '面对齐',
};

export function StatusBar({ app }: Props) {
  const state = useEditor(app);
  return (
    <footer className="statusbar">
      <div className="status-left">
        <span className="status-dot" />
        <span>{state.status}</span>
      </div>

      <div className="status-center">
        <span>左键选择 / 框选</span>
        <span>中键旋转</span>
        <span>右键平移</span>
        <span>滚轮缩放</span>
        <span className="status-sep">|</span>
        <span className={state.snapEnabled ? 'status-strong' : ''}>
          {state.snapEnabled
            ? state.snapType
              ? `吸附：${SNAP_LABEL[state.snapType]}`
              : '吸附：待命'
            : '吸附：关闭'}
        </span>
      </div>

      <div className="status-right">
        {state.elementMode !== 'object' && (
          <span className="status-strong">
            元素：{state.elementMode === 'face' ? '面' : state.elementMode === 'edge' ? '边' : '顶点'}
          </span>
        )}
        <span>工具：{state.elementMode !== 'object' ? '对象选择' : TOOL_LABEL[state.tool]}</span>
        <span>网格：{state.gridStep} mm</span>
        <span>选中：{state.selection.length}</span>
        <span>{state.projection === 'orthographic' ? '正交' : '透视'}</span>
        <span className="status-strong">mm</span>
      </div>
    </footer>
  );
}
