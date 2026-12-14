# Web CAD · 浏览器参数化几何编辑器

按 `docs/plan.md` 实现的 Web 端轻量级 CAD 编辑系统：React + TypeScript + Three.js。**CAD 数据模型是唯一真值**，Three.js 只负责显示。长度统一为毫米（mm），坐标系 **Y-up**，内部角度为弧度、UI 显示为度。

## 运行

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 产出 dist/
npm run typecheck
```

首次打开是**空画布**；需要演示场景时访问 `http://localhost:5173/?demo=1`（3 个基本体 + 自动导入 NXTR）。文档自动保存到 IndexedDB 并在刷新后恢复；顶栏“清空”立即清空画布（可撤销），不再弹确认框。

## 阶段完成情况

| 阶段 | 状态 |
| --- | --- |
| 1 基础 CAD 场景 | 完成 |
| 2 选择与变换 | 完成 |
| 3 尺寸编辑 | 完成 |
| 4 吸附系统 | 完成（特征点对面吸附） |
| 5 组合与多物体操作 | 完成（Group，含嵌套、整体变换、进入内部编辑） |
| 6 辅助几何操作 | 完成：对齐、分布、镜像、线性阵列、独立测量、隐藏/锁定、右键菜单 |
| 7 命令与持久化 | 完成：快照命令、撤销/重做、IndexedDB 文档存储、JSON 导入导出 |
| 8 CAD 几何内核升级 | 部分完成：网格布尔、圆角/倒角、面/边/顶点选择、面拉伸/切除、矩形/圆形轮廓草图拉伸、装配位置/旋转约束、测量、拖动中精确输入、模型导入（GLB/GLTF/STL/OBJ/STEP/IGES）与尺寸编辑、链接模型镜像、STL 导出、BVH 加速拾取；B-Rep/OCCT 精确几何、STEP/IGES 导出、草图约束求解、参数化特征历史尚未实现 |

## 已实现

### 核心模块（T01–T12）

| 模块 | 说明 |
| --- | --- |
| T01 场景 | `SceneManager`：透视/正交相机、自适应双层网格（随场景物体与相机视野扩展并重新居中）、XYZ 轴、灯光、等轴/前/上/右视角 |
| T02 单位 | `UnitSystem`：mm、度/弧度、网格步进、输入解析 |
| T03 模型 | `CADDocument`：对象 / Group / 网格体树、装配约束、世界矩阵、可见/锁定、JSON 序列化 |
| T04 几何工厂 | `GeometryFactory`：Box（含圆角/倒角参数）/ Sphere / Cylinder / Mesh，参数驱动重建 |
| T05 选择 | 单选、Shift 多选、空白框选；组合层级；双击进入组合；面/边/顶点子元素选择 |
| T06 移动/旋转 | `TransformControls`：轴向/平面移动、绕轴旋转；多选代理枢轴整体变换 |
| T07 尺寸编辑 | 自定义 `ResizeGizmo`：六面手柄、固定对侧面、实时尺寸标注、精确参数输入、几何重建 |
| T08 吸附 | 运动物体的包围盒特征点（角点 / 边点 / 面心 / 中心）与目标同类特征互吸；轴约束下按拖动方向投影计算屏幕距离；优先级、迟滞、吸附标记；拖动时显示目标中心线对齐参考 |
| T09 组合 | 组合、解组、嵌套组合、整体移动/旋转/比例、进入内部编辑、枢轴居中；世界变换保持不变 |
| T10 常用操作 | 九向对齐、中心等距分布、镜像、线性阵列、复制（含子树）、删除、隐藏、锁定、表面点/中心线测量 |
| T11 撤销/重做 | `CommandManager`：文档快照事务，一次拖动只产生一条记录 |
| T12 持久化 | 默认空画布；自动保存到 **IndexedDB**（可容纳大网格，避开 localStorage ~5MB 配额）+ 刷新恢复；JSON 导入/导出；网格体与装配约束随文档保存；顶栏“清空”立即清空画布（可撤销，无确认框）；`?demo=1` 载入演示场景 |

### 阶段 6 补充

- **镜像**：关于世界坐标平面（X=0 / Y=0 / Z=0）镜像复制。基本体使用位置取反 + 姿态反射；布尔网格体额外把局部反射烘焙进顶点/法线并翻转绕序，非对称网格也能真正镜像。
- **线性阵列**：沿世界 X/Y/Z 轴按数量与间距复制，支持单个对象或整棵组合树。
- **测量**：工具条“测量”支持两种模式
  - 表面点：点击两次，可吸附到顶点 / 边 / 表面，显示直线距离与 ΔX/ΔY/ΔZ
  - 中心线：选择 X/Y/Z 轴向后点击两个物体，测量中心线到中心线、点到中心线
  - 平行中心线显示垂直距离 + 轴向偏移；空间异面中心线显示最短距离；同时显示最近点连线与 ΔX/ΔY/ΔZ
- **右键菜单**：右键单击对象弹出菜单（进入组合、复制、组合、解组、隐藏、锁定、聚焦、删除）；右键拖拽仍是平移视角。

### 阶段 8 已实现部分（实验性）

- **网格布尔**：并集 / 差集 / 交集，基于 `three-bvh-csg`。运算前会给操作数加微米级偏移，打破精确共面，避免“圆柱底面与盒子底面同高”时三角形爆炸（实测 26,200 → 490 面）；操作对象必须是实体（组合请先解组），结果是一个 `mesh` 对象，可继续参与布尔、移动、旋转、复制、阵列、镜像、面/边/顶点检查和面拉伸。
  - 结果是包围盒中心为枢轴的网格体：几何在局部坐标居中，对象位置等于原世界包围盒中心，移动/旋转手柄不会与几何分离
  - 布尔前会检查输入网格的有符号体积，自动翻转反向绕序/法线，避免“反向几何让并集变成切除”
  - 这是**网格 CSG**，不是 OCCT B-Rep；结果不能用尺寸参数重建。
- **圆角 / 倒角（长方体）**：几何参数 `fillet` / `chamfer`，分别用多段圆滑和单段近似；互斥，半径自动限制在最短边一半以内。
- **面 / 边 / 顶点选择**：工具栏“子元素”切换到面、边、顶点模式，点击所选实体高亮并测量：
  - 面：面积、三角面数、世界法向
  - 边：世界长度
  - 顶点：局部 / 世界坐标
- **面拉伸 / 切除**：
  - 基本体轴对齐平面：参数化修改尺寸并保持对面固定（长方体六面、圆柱上下端面）
  - 网格体：把选中平面的三角面沿法向挤出成棱柱，与对象做 CSG 并 / 差，结果仍是网格体；撤销/重做完整
- **草图轮廓拉伸（基础版）**：工具条“草图”中选择矩形或圆形，在地面（网格平面）取点，向上拉伸为长方体 / 圆柱体
  - 矩形：两个对角点；圆形：圆心 + 半径点；高度在属性面板设置
  - 取点吸附网格；生成的是参数化基本体，可继续改尺寸、组合、装配
  - 任意多边形轮廓、草图约束求解、用草图轮廓做切割尚未实现
- **装配约束**：`AssemblySolver` 迭代求解
  - fixed：固定对象（不参与约束位移/旋转，也隐藏变换手柄）
  - coincident：两个包围盒中心重合
  - concentric：X/Z 对齐、保持 Y 高度
  - distance：沿世界 X/Y/Z 轴保持中心距
  - parallel / perpendicular / angle：按世界 X/Y/Z 轴对齐或相对旋转
  - 在拖动结束、属性修改、添加约束、载入模型时自动求解；约束随文档保存
- **拖动中精确输入**：拖动移动/旋转/尺寸手柄时直接键入数字，松开鼠标应用；单轴移动按位移（mm）、旋转按角度（°）、尺寸为绝对值（mm）。Esc 取消输入。
- **面/边/顶点子元素与网格体**：布尔网格面的选择按同法向三角面集合识别，面拉伸/切除均可用。

### 模型库与可编辑模型（`src/objects`）

内置模型库包含两个 MES / SMT 产线设备源，均可在左侧“模型库”点“添加”放入场景；其中只有 NXTR 会在首次启动时自动导入文档：

| 源 ID | 名称 | 源文件 | 1 单位 | 源尺寸（mm） |
| --- | --- | --- | --- | --- |
| `nxtr` | NXTR 贴片机 | `src/objects/nxtr.glb` | 100 mm | ≈459 × 155 × 248 |
| `reflow-oven` | 回流焊炉 | `src/objects/reflow-oven.glb` | 100 mm | ≈3708 × 1460 × 1245 |

回流焊炉由 `tools/generate-reflow-oven.mjs` 程序化生成（炉体隧道、控制柜、传送带、支腿、排气筒、警示灯等），可重新运行脚本覆盖生成。

启动时模型库会把 `src/objects/nxtr.glb` 作为**可编辑的 CAD 模型对象**导入文档（每个文档只自动导入一次）：

- 特征树中出现 `NXTR`（模型类型），可以像普通对象一样选中、移动、旋转、复制、阵列、组合、加装配约束
- 属性面板有“模型尺寸”：宽 / 高 / 深（mm），通过缩放调整；也可以切到尺寸工具拖动六个面，保持对侧面固定
- 拖动尺寸手柄时可直接键入精确值（mm），松开鼠标应用
- 文档只保存模型源 ID、源尺寸和变换；GLTF 几何与贴图在载入时由模型库渲染，不会把 1.8MB 网格写进 localStorage
- 保留 GLTF 原始材质和贴图；测量工具可以拾取模型表面 / 顶点；吸附按模型包围盒特征参与
- 删除模型后不会在下次启动自动加回（`modelSeedDone`），可从左侧“模型库”重新添加
- 链接模型支持镜像：镜像副本使用局部反射 + 双面材质，位置/姿态按世界平面反射；属于视觉/变换级镜像，非 B-Rep 拓扑镜像
- 左侧模型库列出内置源和已导入的运行时源；每一行都可以：
  - **添加**：再放入一个实例
  - **单位**：1:1 / 1:10 / 1:100 / 1:1000 随时切换，所有实例按新单位换算尺寸，并保持底面高度不变
  - **精度**：原始 / 50% / 25% / 10%，修改后同步到该源的所有实例，并作为新实例默认值
  - **删除**：运行时源可删除（二次点击确认）；被引用的实例会一并删除，对象删除可撤销
- 同一文件重复导入会按 SHA-256 复用已有源，不再累积同名条目
- 默认启动为空画布；`?demo=1` 进入演示场景；顶栏“清空”立即清空
- 顶部“导入”与左侧“导入文件”都可以导入模型：顶部按钮同时支持 CAD JSON 与 GLB / GLTF / STL / OBJ / STEP / IGES
- 支持运行时导入 GLB / GLTF / STL / OBJ，以及 STEP / IGES（通过 occt-import-js 三角化为网格）
  - 源文件保存在浏览器 IndexedDB，刷新后模型对象自动恢复
  - STEP / IGES 按毫米导入，0.5mm 绝对弦高控制三角化精度；`occt-import-js` 的 7.3MB WASM 只在首次导入时加载；导入结果是可编辑网格模型，不是 B-Rep
  - 默认按格式推断单位：GLB/GLTF 按 glTF 规范的米（×1000），STL/OBJ 按毫米，STEP/IGES 固定毫米；可在模型库下拉里手动指定
  - 导入后自动选中、把相机聚焦到新模型，并在状态栏显示尺寸与解析单位；新模型放在已有场景右侧，不重叠
  - 模型属性面板顶部的“显示精度”可在 原始 / 50% / 25% / 10% 面数之间切换（特征树同步显示简化比例标签）：简化在独立 Web Worker 中运行（meshoptimizer WASM，先焊接顶点再边塌缩），只影响渲染，源文件、尺寸和测量数据不改写；对简化模型取顶点/边测量会有近似误差
- 顶栏“STL”按钮可以把当前可见的 CAD 实体与模型实例一起导出为二进制 STL
- 布尔运算、面拉伸不适用于链接模型

新增内置模型源：把 GLB 放进 `src/objects/`，在 `src/renderer/ModelLibrary.ts` 的 `BUILTIN_MODEL_SOURCES` 中登记 URL、名称和单位比例即可。

运行时导入说明：GLB 推荐使用；GLTF 需自包含资源（外部 .bin / 贴图暂不解析）。GLB 常见的米制单位选 1000，STL / OBJ 常见的毫米单位选 1，STEP / IGES 固定按毫米。导入后在属性面板仍可修改宽/高/深。

### 交互约定

- **左键**：选择 / 框选 / 拖动手柄；**Shift/Ctrl** 多选
- **中键拖动**：旋转视角；**右键拖动**：平移；**滚轮**：缩放；**右键单击**：上下文菜单
- **双击组合**：进入组合内部编辑；空白点击或 Esc 退出
- **Delete** 删除，**Ctrl+D** 复制，**Ctrl+G / Ctrl+Shift+G** 组合/解组
- 尺寸工具六个彩色手柄：拖动改变真实几何参数，对侧面保持不动
- 吸附：拖动的是物体自身的角点 / 边 / 面心，而不是把原点吸到目标点上，两个长方体沿 X 拖动时面贴面
- 中心线参考线：拖动时显示附近物体的 X/Y/Z 包围盒中心线（运动物体中心线为橙色）；当中心在另外两个轴对齐时，对应中心线高亮为绿色并显示“中心线对齐”标签。工具栏“参考线”可开关
- 子元素模式：先选择一个实体，再点击工具栏“面 / 边 / 顶点”，然后在实体上点击对应元素
- 拖动时直接键入数字，顶部显示精确输入 HUD，松开鼠标应用
- 测量工具：表面点模式点击两次表面/顶点/边；中心线模式选择 X/Y/Z 轴后点击两个物体；Esc 清除（可测导入模型）
- 左侧“模型库”可添加内置/运行时模型实例；模型出现在特征树中，可改尺寸
- 网格会随物体摆放位置和相机视野自动扩大并重新居中，物体放到远处也不会露出网格边缘
- 顶栏 STL：导出当前可见几何；JSON 仍然是完整 CAD 文档导出
- 拖动时“参考线”显示附近物体中心线；中心线对齐时绿色高亮
- 草图：选择“矩形 / 圆形”，在地面点两个点，按属性面板的高度向上拉伸成实体

### 数据与渲染分层

```
UI (React)  ←→  CADApp（状态 / 命令 / 交互装配）
                    ├─ CADDocument        模型真值（mm，含 mesh 与约束）
                    ├─ CommandManager     快照撤销栈
                    ├─ InteractionManager 指针意图 → 对象 / 子元素 / 测量
                    ├─ SnapEngine         包围盒特征点 → 轴向屏幕距离 → 优先级
                    ├─ ResizeGizmo        自定义尺寸手柄
                    ├─ GroupManager       层级组合 / 复制
                    ├─ AssemblySolver     固定 / 重合 / 同轴 / 距离约束迭代求解
                    ├─ BooleanEngine      网格布尔（three-bvh-csg）
                    ├─ FaceExtrusion      面拉伸棱柱（网格体）
                    ├─ SubElementOverlay  面 / 边 / 顶点高亮
                    ├─ MeasureOverlay     测量线 / 端点 / 距离标签
                    ├─ SketchOverlay      草图轮廓 / 尺寸预览
                    ├─ ModelLibrary       内置源 + IndexedDB 运行时模型源
                    └─ ObjectRenderer     CAD Model → Three.js 显示
```

一次拖动的事务：`pointerdown` 记录快照 → `objectChange` 实时改模型并重绘（不写撤销栈）→ `pointerup` 应用精确输入与约束求解 → 提交一条命令。

## 尚未实现

- **OCCT / B-Rep 精确几何**：真正的实体拓扑、精确布尔、精确倒角；当前布尔/面拉伸是网格 CSG，STEP/IGES 导入会被三角化
- 任意轮廓 / 多边形的草图、草图约束求解、由草图轮廓生成的切割（当前支持矩形/圆形轮廓拉伸与面对实体 push/pull）
- **参数化特征历史树**（当前撤销栈是快照，不是可回放的特征树）
- 基于面 / 轴拓扑的装配约束（当前位置约束基于包围盒中心，旋转约束基于世界轴）
- STEP / IGES 导入导出（需要 OCCT）
- 吸附候选仍按包围盒生成（拾取已接入 three-mesh-bvh；300 个盒子单次吸附约 0.3 ms）
- 吸附特征基于世界 AABB 包围盒；接入 OCCT 后应改用真实 B-Rep 的顶点、边、面

这些功能没有用“看起来完整”的近似实现冒充：网格布尔和网格面拉伸明确标注为 mesh 结果而非 B-Rep，Group 与布尔合并严格区分，尺寸编辑修改真实几何参数而不是缩放，装配约束只做中心/轴对齐并明确说明边界。

## 开发自检

`tools/` 下有基于 `playwright-core` 的浏览器回归脚本（需先启动 dev server，使用本机 Chrome）：

```bash
node tools/smoke.mjs                 # 启动/渲染/对象检查
node tools/interact.mjs              # 选择、尺寸拖动、撤销、组合、吸附、JSON 往返
node tools/transform-tests.mjs       # 移动手柄、框选、进入组合
node tools/ops-tests.mjs             # 多选整体移动、旋转、属性输入、对齐/分布、持久化
node tools/group-tests.mjs           # 嵌套组合、整体旋转、圆柱/球尺寸、隐藏对象
node tools/group-move-test.mjs       # 组合整体移动与撤销
node tools/persist-group-test.mjs    # 组合层级/尺寸/旋转的刷新恢复
node tools/snap-face-test.mjs        # 沿 X 面贴面吸附（含端到端拖动）
node tools/snap-more-tests.mjs       # Z 轴面吸附、不同尺寸 + 网格优先关系
node tools/snap-multi-test.mjs       # 多选整体包围盒的面吸附
node tools/snap-bench.mjs            # 300 对象吸附性能基准
node tools/snap-shot.mjs             # 拖动中的吸附标记截图
node tools/mirror-array-test.mjs     # 镜像、阵列、组合镜像/阵列、撤销
node tools/mirror-mesh-test.mjs      # 布尔网格体的精确镜像（反射烘焙）
node tools/mirror-group-mesh-test.mjs# 含网格体的组合整体镜像
node tools/context-menu-test.mjs     # 右键菜单、右键拖拽不弹菜单、Esc 关闭
node tools/fillet-test.mjs           # 圆角/倒角参数、互斥、超限收缩、撤销
node tools/boolean-test.mjs          # 布尔并/差/交、体积、枢轴、撤销/重做、链式布尔、持久化
node tools/boolean-orientation-test.mjs # 反向绕序输入自动修正后的并集体积
node tools/boolean-display-test.mjs  # 远距球体+圆柱并集、枢轴中心、差集对照
node tools/subelement-test.mjs       # 面/边/顶点选择、球体提示、模式切换清理
node tools/subelement-mesh-test.mjs  # 布尔网格体上的面选择
node tools/subelement-rotated-test.mjs # 旋转对象上的面/边/顶点选择
node tools/feature-ui-test.mjs       # 工具栏布尔、阵列、圆角、镜像、子元素 UI
node tools/measure-test.mjs          # 独立测量工具（顶点吸附、距离、ΔXYZ、Esc）
node tools/precision-test.mjs        # 拖动中精确输入：移动 50、旋转 90°、尺寸 150
node tools/assembly-test.mjs         # 固定/距离/重合/同轴、撤销、持久化、UI
node tools/assembly-drag-test.mjs    # 拖动结束求解约束与撤销
node tools/face-extrude-test.mjs     # 长方体/圆柱面拉伸与切除、UI、撤销
node tools/mesh-extrude-test.mjs     # 网格体面拉伸/切除（CSG 棱柱）、体积、撤销
node tools/model-object-test.mjs     # NXTR 作为 CAD 对象：选中、移动、数字/手柄改尺寸、复制、持久化
node tools/model-seed-test.mjs       # 删除模型后刷新不自动加回，可从模型库重新添加
node tools/model-runtime-test.mjs    # 运行时 GLB/STL 导入、IndexedDB 恢复、尺寸修改、STL 导出
node tools/model-prod-test.mjs       # 生产构建下 GLB 资源与模型库/特征树验证（preview 4173）
node tools/assembly-rotation-test.mjs# 平行/垂直/角度约束、固定 B 时旋转 A、撤销、UI
node tools/sketch-test.mjs           # 矩形/圆形轮廓草图拉伸、UI、撤销
node tools/step-import-test.mjs      # STEP/IGES 导入、IndexedDB 恢复、尺寸修改（需样例文件）
node tools/step-prod-test.mjs        # 生产构建下 STEP 导入与 OCCT WASM 加载
node tools/model-mirror-test.mjs     # 链接模型镜像、双面材质、撤销、持久化
node tools/bvh-test.mjs              # CAD/模型网格 BVH 与拾取
node tools/alignment-guides-test.mjs # 中心线参考线显示、对齐高亮、松手隐藏、开关
node tools/measure-centerline-test.mjs # 中心线到中心线、点到中心线的垂直/最短距离与轴向偏移
node tools/grid-coverage-test.mjs    # 远处物体/相机缩放时网格自动扩展与居中
node tools/grid-alignment-test.mjs   # 主/次网格线严格重合、间距均匀
node tools/simplify-worker-test.mjs  # Worker 简化：面数下降、撤销恢复、刷新持久化
node tools/simplify-perf-test.mjs    # 88 个网格的简化吞吐
node tools/simplify-step-perf.mjs    # 真实 STEP 装配导入 + 简化 (5,108 → 1,404 面)
node tools/ui-model-flow-test.mjs    # UI 路径：属性面板改精度、顶部按钮导入 STEP/GLB
node tools/demo-workflow-test.mjs    # 清空 → 导入 STEP+GLB → 移动/改尺寸/布尔/组合/对齐/镜像/阵列/测量/装配/撤销/刷新
node tools/clear-reload-test.mjs     # 清空画布后刷新仍为空（不会被示例场景覆盖）
node tools/persistence-large-test.mjs# 55万字符级文档经 IndexedDB 保存与恢复
node tools/empty-default-test.mjs    # 默认空画布、清空无确认、刷新仍为空、?demo=1 有示例
node tools/reflow-oven-test.mjs      # 内置回流焊炉模型导入与尺寸
node tools/library-controls-test.mjs # 模型库：去重、改单位、改精度、删除源
```

自动化测试只用于开发验证；生产构建中不会暴露 `window.__cad`。
