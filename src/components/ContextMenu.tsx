import { CADApp } from '../app/CADApp';
import { useEditor } from '../app/useEditor';

export function ContextMenu({ app }: { app: CADApp }) {
  const state = useEditor(app);
  const menu = state.contextMenu;
  if (!menu) return null;

  const obj = menu.id ? app.doc.get(menu.id) : undefined;
  const width = app.sceneManager.container.clientWidth;
  const height = app.sceneManager.container.clientHeight;
  const left = Math.max(8, Math.min(menu.x, width - 210));
  const top = Math.max(8, Math.min(menu.y, height - (obj ? 340 : 110)));

  const close = () => app.closeContextMenu();
  const run = (fn: () => void) => {
    app.closeContextMenu();
    fn();
  };

  return (
    <div className="context-layer">
      <div
        className="context-backdrop"
        onPointerDown={close}
        onContextMenu={(e) => {
          // 右键抬起后浏览器还会补发一次 contextmenu；此时菜单刚出现，
          // 只阻止原生菜单，不能把刚打开的菜单关掉。
          e.preventDefault();
        }}
      />
      <div
        className="context-menu"
        style={{ left, top }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {obj ? (
          <>
            <div className="context-title">
              <span>{obj.name}</span>
              <span>{typeLabel(obj.type)}</span>
            </div>
            {obj.type === 'group' && (
              <button onClick={() => run(() => app.enterGroup(obj.id))}>进入组合</button>
            )}
            <button onClick={() => run(() => app.duplicateSelection())}>
              复制 <span>Ctrl+D</span>
            </button>
            <button disabled={state.selection.length < 2} onClick={() => run(() => app.groupSelection())}>
              组合 <span>Ctrl+G</span>
            </button>
            <button disabled={obj.type !== 'group'} onClick={() => run(() => app.ungroupSelection())}>
              解组 <span>Ctrl+Shift+G</span>
            </button>
            <div className="context-sep" />
            <button onClick={() => run(() => app.toggleVisibility(obj.id))}>
              {obj.properties.visible ? '隐藏' : '显示'}
            </button>
            <button onClick={() => run(() => app.toggleLock(obj.id))}>
              {obj.properties.locked ? '解锁' : '锁定'}
            </button>
            <button onClick={() => run(() => app.focusSelection())}>聚焦</button>
            <div className="context-sep" />
            <button
              className="danger"
              onClick={() =>
                run(() => {
                  app.select([obj.id]);
                  app.deleteSelection();
                })
              }
            >
              删除 <span>Del</span>
            </button>
          </>
        ) : (
          <>
            <div className="context-title">
              <span>场景</span>
              <span>根层级</span>
            </div>
            <button onClick={() => run(() => app.select([]))}>取消选择</button>
            <button onClick={() => run(() => app.focusSelection())}>聚焦全部</button>
          </>
        )}
      </div>
    </div>
  );
}

function typeLabel(type: 'box' | 'sphere' | 'cylinder' | 'mesh' | 'model' | 'group'): string {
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
