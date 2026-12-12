import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import * as THREE from 'three';
import { CADApp } from '../app/CADApp';
import { useEditor } from '../app/useEditor';
import { CADObject } from '../cad/model/types';
import { degToRad, radToDeg, round } from '../cad/units/UnitSystem';
import { NumberField } from './NumberField';
import { Icon } from './Icon';

interface Props {
  app: CADApp;
}

export function PropertyPanel({ app }: Props) {
  const state = useEditor(app);
  const count = state.selection.length;

  return (
    <aside className="panel right-panel">
      <div className="panel-header">
        <span>属性</span>
        <span className="panel-badge">{count ? `${count} 选中` : '未选择'}</span>
      </div>
      <div className="panel-body">
        {state.tool === 'measure' && <MeasureSection app={app} />}
        {state.elementMode !== 'object' && <SubElementSection app={app} />}
        {count === 0 && <EmptyState />}
        {count === 1 && <SingleProperties app={app} id={state.selection[0]} />}
        {count > 1 && <MultiProperties app={app} ids={state.selection} />}
        {count > 0 && <ArraySection app={app} />}
        <AssemblySection app={app} />
      </div>
    </aside>
  );
}

function FaceExtrudeRow({ app }: { app: CADApp }) {
  const [distance, setDistance] = useState('10');
  const apply = (mode: 'extrude' | 'cut') => {
    const value = Number(distance);
    if (!Number.isFinite(value) || value <= 0) return;
    app.extrudeSelectedFace(value, mode);
  };
  return (
    <div className="face-extrude">
      <div className="array-row">
        <span className="prop-label">拉伸 / 切除</span>
        <div className="num-field array-num">
          <input
            type="number"
            min={0.1}
            step={1}
            value={distance}
            onChange={(e) => setDistance(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <span className="num-unit">mm</span>
        </div>
      </div>
      <div className="btn-row">
        <button className="small-btn primary" onClick={() => apply('extrude')}>
          拉伸面
        </button>
        <button className="small-btn" onClick={() => apply('cut')}>
          切除面
        </button>
      </div>
    </div>
  );
}

function MeasureSection({ app }: { app: CADApp }) {
  const state = useEditor(app);
  if (state.tool !== 'measure') return null;
  const result = state.measureResult;
  const points = state.measurePoints;

  return (
    <section className="prop-section">
      <div className="prop-title">
        测量 <span className="prop-note">两点距离</span>
      </div>
      {points.length === 0 && (
        <p className="prop-hint">点击模型表面取第一点；靠近顶点或边时会自动吸附。</p>
      )}
      {points.length === 1 && (
        <p className="prop-hint">
          第一点：({points[0].map((n) => round(n, 1)).join(', ')}) mm。点击第二点。
        </p>
      )}
      {result && (
        <div className="param-list">
          <div className="prop-row">
            <span className="prop-label">距离</span>
            <span className="prop-value mono highlight">{round(result.distance, 2)} mm</span>
          </div>
          <div className="prop-row">
            <span className="prop-label">ΔX</span>
            <span className="prop-value mono">{round(result.dx, 2)} mm</span>
          </div>
          <div className="prop-row">
            <span className="prop-label">ΔY</span>
            <span className="prop-value mono">{round(result.dy, 2)} mm</span>
          </div>
          <div className="prop-row">
            <span className="prop-label">ΔZ</span>
            <span className="prop-value mono">{round(result.dz, 2)} mm</span>
          </div>
        </div>
      )}
      {points.length > 0 && (
        <div className="btn-row">
          <button
            className="small-btn"
            onClick={() => {
              app.clearMeasure();
              app.setStatus('已清除测量');
            }}
          >
            重新测量
          </button>
        </div>
      )}
    </section>
  );
}

function AssemblySection({ app }: { app: CADApp }) {
  const state = useEditor(app);
  const constraints = app.doc.constraints;
  const ids = state.selection;
  const [type, setType] = useState<'coincident' | 'concentric' | 'distance'>('coincident');
  const [axis, setAxis] = useState<'x' | 'y' | 'z'>('x');
  const [distance, setDistance] = useState('100');

  const fixedConstraint =
    ids.length === 1 ? constraints.find((c) => c.type === 'fixed' && c.objectA === ids[0]) : undefined;

  const addPairConstraint = () => {
    const value = Number(distance);
    if (type === 'distance' && (!Number.isFinite(value) || value === 0)) return;
    app.addAssemblyConstraint(type, axis, value);
  };

  const kindLabel = (kind: string) =>
    kind === 'fixed' ? '固定' : kind === 'coincident' ? '重合' : kind === 'concentric' ? '同轴' : '距离';

  return (
    <section className="prop-section">
      <div className="prop-title">
        装配约束 <span className="prop-note">中心 / 轴向 · 自动求解</span>
      </div>

      {ids.length === 1 && (
        <button className={`small-btn${fixedConstraint ? ' primary' : ''}`} onClick={() => app.toggleFixedSelected()}>
          {fixedConstraint ? '取消固定所选' : '固定所选对象'}
        </button>
      )}

      {ids.length === 2 && (
        <div className="constraint-form">
          <div className="array-row">
            <span className="prop-label">类型</span>
            <select
              className="mini-select"
              value={type}
              onChange={(e) => setType(e.target.value as 'coincident' | 'concentric' | 'distance')}
            >
              <option value="coincident">重合（中心）</option>
              <option value="concentric">同轴（X/Z）</option>
              <option value="distance">距离</option>
            </select>
          </div>
          {type === 'distance' && (
            <div className="array-row">
              <span className="prop-label">轴向 / 距离</span>
              <span className="constraint-axis">
                <select
                  className="mini-select compact"
                  value={axis}
                  onChange={(e) => setAxis(e.target.value as 'x' | 'y' | 'z')}
                >
                  <option value="x">X</option>
                  <option value="y">Y</option>
                  <option value="z">Z</option>
                </select>
                <div className="num-field array-num">
                  <input
                    type="number"
                    value={distance}
                    onChange={(e) => setDistance(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') addPairConstraint();
                    }}
                  />
                  <span className="num-unit">mm</span>
                </div>
              </span>
            </div>
          )}
          <button className="small-btn primary" onClick={addPairConstraint}>
            添加约束
          </button>
        </div>
      )}

      {ids.length !== 1 && ids.length !== 2 && (
        <p className="prop-hint">选择一个对象可添加固定约束；选择两个对象可添加重合、同轴或距离约束。</p>
      )}

      {constraints.length > 0 ? (
        <div className="constraint-list">
          {constraints.map((c) => {
            const a = app.doc.get(c.objectA);
            const b = c.objectB ? app.doc.get(c.objectB) : null;
            return (
              <div
                key={c.id}
                className="constraint-row"
                title="点击选择约束涉及的对象"
                onClick={() => app.select(c.objectB ? [c.objectA, c.objectB] : [c.objectA])}
              >
                <span className="constraint-kind">{kindLabel(c.type)}</span>
                <span className="constraint-desc">
                  {a?.name ?? '?'}
                  {b ? ` ↔ ${b.name}` : ''}
                  {c.type === 'distance' ? ` · ${c.axis?.toUpperCase()} ${c.value ?? 0} mm` : ''}
                </span>
                <button
                  className="constraint-remove"
                  title="删除约束"
                  onClick={(e) => {
                    e.stopPropagation();
                    app.removeAssemblyConstraint(c.id);
                  }}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="prop-hint">尚未添加约束。拖动结束、属性修改或载入模型时会自动求解。</p>
      )}
    </section>
  );
}

function SubElementSection({ app }: { app: CADApp }) {
  const state = useEditor(app);
  if (state.elementMode === 'object') return null;
  const label = state.elementMode === 'face' ? '面' : state.elementMode === 'edge' ? '边' : '顶点';
  const obj = state.selection.length === 1 ? app.doc.get(state.selection[0]) : undefined;
  const info = state.elementInfo;

  return (
    <section className="prop-section">
      <div className="prop-title">
        子元素 <span className="prop-note">{label}</span>
      </div>
      {!obj && <p className="prop-hint">先选择一个实体，再点击它的{label}。</p>}
      {obj && !info && <p className="prop-hint">在 {obj.name} 上点击{label}进行选择。</p>}
      {obj && info && (
        <div className="param-list">
          <div className="prop-row">
            <span className="prop-label">对象</span>
            <span className="prop-value">{obj.name}</span>
          </div>
          {info.kind === 'face' && (
            <>
              <div className="prop-row">
                <span className="prop-label">面积</span>
                <span className="prop-value mono highlight">{round(info.area ?? 0, 2)} mm²</span>
              </div>
              <div className="prop-row">
                <span className="prop-label">三角面</span>
                <span className="prop-value mono">{info.triangles}</span>
              </div>
              <div className="prop-row">
                <span className="prop-label">法向</span>
                <span className="prop-value mono">
                  {info.normal ? info.normal.map((n) => round(n, 2)).join(', ') : '—'}
                </span>
              </div>
              {obj &&
                ((obj.type === 'box' && info.faceAxis !== undefined) ||
                  (obj.type === 'cylinder' && info.faceAxis === 1) ||
                  obj.type === 'mesh') && <FaceExtrudeRow app={app} />}
            </>
          )}
          {info.kind === 'edge' && (
            <div className="prop-row">
              <span className="prop-label">长度</span>
              <span className="prop-value mono highlight">{round(info.length ?? 0, 2)} mm</span>
            </div>
          )}
          {info.kind === 'vertex' && (
            <>
              <div className="prop-row">
                <span className="prop-label">局部坐标</span>
                <span className="prop-value mono">
                  {info.localPosition ? info.localPosition.map((n) => round(n, 2)).join(', ') : '—'}
                </span>
              </div>
              <div className="prop-row">
                <span className="prop-label">世界坐标</span>
                <span className="prop-value mono highlight">
                  {info.worldPosition ? info.worldPosition.map((n) => round(n, 2)).join(', ') : '—'}
                </span>
              </div>
            </>
          )}
          <p className="prop-hint">子元素目前用于检查与测量；面拉伸等建模操作在后续内核阶段实现。</p>
        </div>
      )}
    </section>
  );
}

function ArraySection({ app }: { app: CADApp }) {
  const [axis, setAxis] = useState<0 | 1 | 2>(0);
  const [countText, setCountText] = useState('3');
  const [spacingText, setSpacingText] = useState('100');

  const apply = () => {
    const n = Math.round(Number(countText));
    const spacing = Number(spacingText);
    if (!Number.isFinite(n) || n < 2 || !Number.isFinite(spacing) || spacing === 0) return;
    app.arraySelection(axis, n, spacing);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Enter') apply();
  };

  return (
    <section className="prop-section">
      <div className="prop-title">
        阵列 <span className="prop-note">线性 · 世界轴</span>
      </div>
      <div className="array-form">
        <div className="array-row">
          <span className="prop-label">方向</span>
          <div className="segmented">
            {(['X', 'Y', 'Z'] as const).map((label, i) => (
              <button
                key={label}
                className={axis === i ? 'active' : ''}
                onClick={() => setAxis(i as 0 | 1 | 2)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="array-row">
          <span className="prop-label">数量</span>
          <div className="num-field array-num">
            <input
              type="number"
              min={2}
              max={50}
              step={1}
              value={countText}
              onChange={(e) => setCountText(e.target.value)}
              onKeyDown={onKeyDown}
            />
          </div>
        </div>
        <div className="array-row">
          <span className="prop-label">间距</span>
          <div className="num-field array-num">
            <input
              type="number"
              step={10}
              value={spacingText}
              onChange={(e) => setSpacingText(e.target.value)}
              onKeyDown={onKeyDown}
            />
            <span className="num-unit">mm</span>
          </div>
        </div>
        <button className="small-btn primary" onClick={apply}>
          生成阵列
        </button>
      </div>
      <p className="prop-hint">沿世界轴等距复制；生成后选中的是新副本。数量上限 50。</p>
    </section>
  );
}

function EmptyState() {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon name="box" size={30} />
      </div>
      <h4>没有选中对象</h4>
      <p>在视口中单击几何体，或从左侧特征树选择。按住 Shift 可多选，拖拽空白处框选。</p>
      <ul className="hint-list">
        <li><kbd>中键拖动</kbd> 旋转视角</li>
        <li><kbd>右键拖动</kbd> 平移视角</li>
        <li><kbd>滚轮</kbd> 缩放</li>
        <li><kbd>Delete</kbd> 删除所选</li>
        <li><kbd>Ctrl</kbd>+<kbd>Z</kbd> 撤销</li>
      </ul>
    </div>
  );
}

function useObject(app: CADApp, id: string): CADObject | undefined {
  return app.doc.get(id);
}

function SingleProperties({ app, id }: { app: CADApp; id: string }) {
  const obj = useObject(app, id);
  if (!obj) return null;
  const world = app.doc.worldPosition(id);
  const isGroup = obj.type === 'group';
  const isMesh = obj.type === 'mesh';
  const isModel = obj.type === 'model';
  const dims = app.objectRenderer.getWorldBox(id)?.getSize(new THREE.Vector3());

  const params: Array<[string, string, number?]> = isGroup || isMesh || isModel
    ? []
    : obj.type === 'box'
      ? [
          ['width', '宽 W (X)'],
          ['height', '高 H (Y)'],
          ['depth', '深 D (Z)'],
          ['fillet', '圆角半径', 0],
          ['chamfer', '倒角尺寸', 0],
        ]
      : obj.type === 'sphere'
        ? [['radius', '半径 R']]
        : [['radius', '半径 R'], ['height', '高 H (Y)']];

  return (
    <>
      <section className="prop-section">
        <div className="prop-title">基本信息</div>
        <NameField app={app} obj={obj} />
        <div className="prop-row">
          <span className="prop-label">类型</span>
          <span className="prop-value">
            {typeLabel(obj.type)}
            <span className="muted"> · {obj.id.slice(4, 12)}</span>
          </span>
        </div>
        <div className="prop-row">
          <span className="prop-label">子对象</span>
          <span className="prop-value">{isGroup ? `${obj.children.length} 个` : '—'}</span>
        </div>
      </section>

      <section className="prop-section">
        {!isGroup && (
          <>
            <div className="prop-title">
              位置 <span className="prop-note">世界坐标</span>
            </div>
            <div className="field-grid three">
              {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                <label key={axis} className="axis-field">
                  <span className={`axis-tag axis-${axis.toLowerCase()}`}>{axis}</span>
                  <NumberField
                    value={round(world.getComponent(i), 3)}
                    onCommit={(v) => app.setWorldPosition(id, i as 0 | 1 | 2, v)}
                    unit="mm"
                    step={1}
                    precision={2}
                    title={`世界坐标 ${axis}（mm）`}
                  />
                </label>
              ))}
            </div>
          </>
        )}

        <div className={`prop-title${isGroup ? '' : ' split'}`}>
          旋转 <span className="prop-note">局部 · 度</span>
        </div>
        <div className="field-grid three">
          {(['X', 'Y', 'Z'] as const).map((axis, i) => (
            <label key={axis} className="axis-field">
              <span className={`axis-tag axis-${axis.toLowerCase()}`}>{axis}</span>
              <NumberField
                value={round(radToDeg(obj.transform.rotation[i]), 2)}
                onCommit={(v) => app.setTransformField(id, 'rotation', i as 0 | 1 | 2, degToRad(v))}
                unit="°"
                step={15}
                precision={2}
                title={`绕 ${axis} 轴旋转（度）`}
              />
            </label>
          ))}
        </div>
      </section>

      {!isGroup && (
        <section className="prop-section">
          <div className="prop-title">
            {isMesh ? '网格数据' : isModel ? '模型尺寸' : '几何尺寸'}{' '}
            <span className="prop-note">
              {isMesh ? '布尔结果 · 非参数化' : isModel ? '通过缩放调整' : '参数化 · mm'}
            </span>
          </div>
          <div className="param-list">
            {isMesh && (
              <>
                <div className="prop-row">
                  <span className="prop-label">三角面</span>
                  <span className="prop-value mono">{obj.geometry?.parameters.triangles ?? '—'}</span>
                </div>
                <div className="prop-row">
                  <span className="prop-label">顶点数</span>
                  <span className="prop-value mono">{obj.geometry?.parameters.vertices ?? '—'}</span>
                </div>
              </>
            )}
            {isModel && obj.model && (
              <>
                <div className="prop-row">
                  <span className="prop-label">模型源</span>
                  <span className="prop-value mono">{obj.model.sourceName}</span>
                </div>
                {(['宽 W (X)', '高 H (Y)', '深 D (Z)'] as const).map((label, i) => (
                  <div className="param-row" key={label}>
                    <span className="prop-label">{label}</span>
                    <NumberField
                      value={round(obj.model!.sourceSize[i] * obj.transform.scale[i], 3)}
                      onCommit={(v) => app.setModelSize(id, i as 0 | 1 | 2, v)}
                      unit="mm"
                      min={1}
                      step={1}
                      precision={2}
                      title={`修改模型 ${label}（通过缩放实现）`}
                    />
                  </div>
                ))}
              </>
            )}
            {params.map(([key, label, minValue]) => (
              <div className="param-row" key={key}>
                <span className="prop-label">{label}</span>
                <NumberField
                  value={round(obj.geometry?.parameters[key] ?? 0, 3)}
                  onCommit={(v) => app.setGeometryParam(id, key, v)}
                  unit="mm"
                  min={minValue ?? 0.5}
                  step={1}
                  precision={2}
                  title={`修改 ${label}（真实几何参数，不是缩放）`}
                />
              </div>
            ))}
            <div className="prop-row">
              <span className="prop-label">包围盒</span>
              <span className="prop-value mono">
                {dims ? `${round(dims.x, 1)} × ${round(dims.y, 1)} × ${round(dims.z, 1)} mm` : '—'}
              </span>
            </div>
          </div>
          <p className="prop-hint">
            {isMesh
              ? '布尔运算结果是网格体，不能用尺寸参数重建；可移动 / 旋转 / 复制 / 阵列。'
              : isModel
                ? '导入模型保留源几何与贴图，尺寸通过缩放调整；切换到尺寸工具拖动六个面可保持对侧面不动。'
                : '尺寸改动直接重建几何，并保持对侧面位置不变。切换到尺寸工具可拖动手柄。圆角与倒角互斥，半径上限为最短边的一半。'}
          </p>
        </section>
      )}

      {isGroup && (
        <>
          <section className="prop-section">
            <div className="prop-title">
              组合枢轴 <span className="prop-note">位置 · mm</span>
            </div>
            <div className="field-grid three">
              {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                <label key={axis} className="axis-field">
                  <span className={`axis-tag axis-${axis.toLowerCase()}`}>{axis}</span>
                  <NumberField
                    value={round(obj.transform.position[i], 3)}
                    onCommit={(v) => app.setTransformField(id, 'position', i as 0 | 1 | 2, v)}
                    unit="mm"
                    precision={2}
                    title={`枢轴局部 ${axis}`}
                  />
                </label>
              ))}
            </div>
            <div className="btn-row">
              <button className="small-btn" onClick={() => app.enterGroup(id)}>
                进入组合编辑
              </button>
              <button className="small-btn" onClick={() => app.centerGroupPivot(id)}>
                枢轴居中
              </button>
            </div>
            <p className="prop-hint">双击组合也可进入内部编辑。组合只建立层级关系，不合并几何。</p>
          </section>

          <section className="prop-section">
            <div className="prop-title">
              整体比例 <span className="prop-note">Group Scale</span>
            </div>
            <div className="field-grid three">
              {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                <label key={axis} className="axis-field">
                  <span className={`axis-tag axis-${axis.toLowerCase()}`}>{axis}</span>
                  <NumberField
                    value={round(obj.transform.scale[i], 4)}
                    onCommit={(v) => app.setTransformField(id, 'scale', i as 0 | 1 | 2, v)}
                    step={0.1}
                    precision={3}
                    min={0.001}
                    title={`整体比例 ${axis}`}
                  />
                </label>
              ))}
            </div>
          </section>
        </>
      )}

      <section className="prop-section">
        <div className="prop-title">显示</div>
        <div className="toggle-row">
          <button
            className={`toggle-btn${obj.properties.visible ? ' on' : ''}`}
            onClick={() => app.toggleVisibility(id)}
          >
            <Icon name={obj.properties.visible ? 'eye' : 'eye-off'} />
            {obj.properties.visible ? '可见' : '已隐藏'}
          </button>
          <button
            className={`toggle-btn${obj.properties.locked ? ' on' : ''}`}
            onClick={() => app.toggleLock(id)}
          >
            <Icon name={obj.properties.locked ? 'lock' : 'unlock'} />
            {obj.properties.locked ? '已锁定' : '未锁定'}
          </button>
        </div>
        <p className="prop-hint">锁定对象不可被选择、变换或删除。</p>
      </section>
    </>
  );
}

function MultiProperties({ app, ids }: { app: CADApp; ids: string[] }) {
  useEditor(app);
  const box = app.objectRenderer.getSelectionWorldBox(ids);
  const size = box?.getSize(new THREE.Vector3());
  const measure = app.geometryOps.measure(ids);

  return (
    <>
      <section className="prop-section">
        <div className="prop-title">多选</div>
        <div className="prop-row">
          <span className="prop-label">对象数</span>
          <span className="prop-value">{ids.length}</span>
        </div>
        <div className="prop-row">
          <span className="prop-label">整体包围盒</span>
          <span className="prop-value mono">
            {size ? `${round(size.x, 1)} × ${round(size.y, 1)} × ${round(size.z, 1)} mm` : '—'}
          </span>
        </div>
        {measure && (
          <div className="prop-row">
            <span className="prop-label">中心距</span>
            <span className="prop-value mono highlight">{round(measure.centerDistance, 2)} mm</span>
          </div>
        )}
        <div className="btn-row">
          <button className="small-btn" disabled={ids.length < 2} onClick={() => app.groupSelection()}>
            组合
          </button>
          <button className="small-btn" disabled={ids.length < 2} onClick={() => app.duplicateSelection()}>
            复制
          </button>
          <button className="small-btn danger" onClick={() => app.deleteSelection()}>
            删除
          </button>
        </div>
      </section>

      <section className="prop-section">
        <div className="prop-title">对齐</div>
        <div className="align-grid">
          <button onClick={() => app.align('x', 'min')}>左对齐</button>
          <button onClick={() => app.align('x', 'center')}>X 居中</button>
          <button onClick={() => app.align('x', 'max')}>右对齐</button>
          <button onClick={() => app.align('y', 'min')}>底对齐</button>
          <button onClick={() => app.align('y', 'center')}>Y 居中</button>
          <button onClick={() => app.align('y', 'max')}>顶对齐</button>
          <button onClick={() => app.align('z', 'min')}>前对齐</button>
          <button onClick={() => app.align('z', 'center')}>Z 居中</button>
          <button onClick={() => app.align('z', 'max')}>后对齐</button>
        </div>
        <div className="btn-row">
          <button className="small-btn" disabled={ids.length < 3} onClick={() => app.distribute('x')}>
            沿 X 分布
          </button>
          <button className="small-btn" disabled={ids.length < 3} onClick={() => app.distribute('y')}>
            沿 Y 分布
          </button>
          <button className="small-btn" disabled={ids.length < 3} onClick={() => app.distribute('z')}>
            沿 Z 分布
          </button>
        </div>
      </section>

      <section className="prop-section">
        <div className="prop-title">测量</div>
        {measure ? (
          <div className="measure-card">
            <div>
              <span>{measure.a}</span>
              <span className="measure-arrow">↔</span>
              <span>{measure.b}</span>
            </div>
            <strong>{round(measure.centerDistance, 2)} mm</strong>
            <small>两对象中心距离</small>
          </div>
        ) : (
          <p className="prop-hint">选择两个对象可查看中心距测量。</p>
        )}
      </section>
    </>
  );
}

function NameField({ app, obj }: { app: CADApp; obj: CADObject }) {
  const [text, setText] = useState(obj.name);
  const cancelled = useRef(false);
  useEffect(() => setText(obj.name), [obj.name]);
  return (
    <label className="name-field">
      <span className="prop-label">名称</span>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={() => (cancelled.current = false)}
        onBlur={() => {
          if (cancelled.current) {
            cancelled.current = false;
            setText(obj.name);
            return;
          }
          app.renameObject(obj.id, text);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            cancelled.current = true;
            setText(obj.name);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </label>
  );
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
