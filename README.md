# Web CAD · 浏览器参数化几何编辑器

按 `docs/plan.md` 实现的 Web 端轻量级 CAD 编辑系统：React + TypeScript + Three.js。**CAD 数据模型是唯一真值**，Three.js 只负责显示。长度统一为毫米（mm），坐标系 **Y-up**，内部角度为弧度、UI 显示为度。

## 运行

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 产出 dist/
npm run typecheck
```

首次打开会创建演示场景（100×50×30 mm 长方体、圆柱、球体）；之后自动保存到 localStorage（包括组合、网格体与装配约束）。

## 阶段完成情况

| 阶段 | 状态 |
| --- | --- |
| 1 基础 CAD 场景 | 完成 |
| 2 选择与变换 | 完成 |
| 3 尺寸编辑 | 完成 |
| 4 吸附系统 | 完成（特征点对面吸附） |
| 5 组合与多物体操作 | 完成（Group，含嵌套、整体变换、进入内部编辑） |
| 6 辅助几何操作 | 完成：对齐、分布、镜像、线性阵列、独立测量、隐藏/锁定、右键菜单 |
| 7 命令与持久化 | 完成：快照命令、撤销/重做、localStorage、JSON 导入导出 |
| 8 CAD 几何内核升级 | 部分完成：网格布尔、圆角/倒角、面/边/顶点选择、面拉伸/切除、装配约束、测量、拖动中精确输入、GLB 模型导入与尺寸编辑；B-Rep/OCCT、草图约束、参数化特征历史尚未实现 |

## 已实现

### 核心模块（T01–T12）

| 模块 | 说明 |
| --- | --- |
| T01 场景 | `SceneManager`：透视/正交相机、双层网格、XYZ 轴、灯光、等轴/前/上/右视角 |
| T02 单位 | `UnitSystem`：mm、度/弧度、网格步进、输入解析 |
| T03 模型 | `CADDocument`：对象 / Group / 网格体树、装配约束、世界矩阵、可见/锁定、JSON 序列化 |
| T04 几何工厂 | `GeometryFactory`：Box（含圆角/倒角参数）/ Sphere / Cylinder / Mesh，参数驱动重建 |
| T05 选择 | 单选、Shift 多选、空白框选；组合层级；双击进入组合；面/边/顶点子元素选择 |
| T06 移动/旋转 | `TransformControls`：轴向/平面移动、绕轴旋转；多选代理枢轴整体变换 |
| T07 尺寸编辑 | 自定义 `ResizeGizmo`：六面手柄、固定对侧面、实时尺寸标注、精确参数输入、几何重建 |
| T08 吸附 | 运动物体的包围盒特征点（角点 / 边点 / 面心 / 中心）与目标同类特征互吸；轴约束下按拖动方向投影计算屏幕距离；优先级、迟滞、吸附标记 |
| T09 组合 | 组合、解组、嵌套组合、整体移动/旋转/比例、进入内部编辑、枢轴居中；世界变换保持不变 |
| T10 常用操作 | 九向对齐、中心等距分布、镜像、线性阵列、复制（含子树）、删除、隐藏、锁定、测量 |
| T11 撤销/重做 | `CommandManager`：文档快照事务，一次拖动只产生一条记录 |
| T12 持久化 | 自动保存 + 刷新恢复；JSON 导入/导出；网格体与装配约束随文档保存 |

### 阶段 6 补充

- **镜像**：关于世界坐标平面（X=0 / Y=0 / Z=0）镜像复制。基本体使用位置取反 + 姿态反射；布尔网格体额外把局部反射烘焙进顶点/法线并翻转绕序，非对称网格也能真正镜像。
- **线性阵列**：沿世界 X/Y/Z 轴按数量与间距复制，支持单个对象或整棵组合树。
- **独立测量**：工具条的“测量”工具点击两次，可吸附到顶点 / 边 / 表面，显示直线距离与 ΔX/ΔY/ΔZ。
- **右键菜单**：右键单击对象弹出菜单（进入组合、复制、组合、解组、隐藏、锁定、聚焦、删除）；右键拖拽仍是平移视角。

### 阶段 8 已实现部分（实验性）

- **网格布尔**：并集 / 差集 / 交集，基于 `three-bvh-csg`。操作对象必须是实体（组合请先解组），结果是一个 `mesh` 对象，可继续参与布尔、移动、旋转、复制、阵列、镜像、面/边/顶点检查和面拉伸。
  - 这是**网格 CSG**，不是 OCCT B-Rep；结果不能用尺寸参数重建。
- **圆角 / 倒角（长方体）**：几何参数 `fillet` / `chamfer`，分别用多段圆滑和单段近似；互斥，半径自动限制在最短边一半以内。
- **面 / 边 / 顶点选择**：工具栏“子元素”切换到面、边、顶点模式，点击所选实体高亮并测量：
  - 面：面积、三角面数、世界法向
  - 边：世界长度
  - 顶点：局部 / 世界坐标
- **面拉伸 / 切除**：
  - 基本体轴对齐平面：参数化修改尺寸并保持对面固定（长方体六面、圆柱上下端面）
  - 网格体：把选中平面的三角面沿法向挤出成棱柱，与对象做 CSG 并 / 差，结果仍是网格体；撤销/重做完整
- **装配约束**：`AssemblySolver` 迭代求解
  - fixed：固定对象（不参与约束位移，也隐藏变换手柄）
  - coincident：两个包围盒中心重合
  - concentric：X/Z 对齐、保持 Y 高度
  - distance：沿世界 X/Y/Z 轴保持中心距
  - 在拖动结束、属性修改、添加约束、载入模型时自动求解；约束随文档保存
- **拖动中精确输入**：拖动移动/旋转/尺寸手柄时直接键入数字，松开鼠标应用；单轴移动按位移（mm）、旋转按角度（°）、尺寸为绝对值（mm）。Esc 取消输入。
- **面/边/顶点子元素与网格体**：布尔网格面的选择按同法向三角面集合识别，面拉伸/切除均可用。

### 模型库与可编辑模型（`src/objects`）

启动时模型库会把 `src/objects/nxtr.glb` 作为**可编辑的 CAD 模型对象**导入文档（每个文档只自动导入一次）：

- 特征树中出现 `NXTR`（模型类型），可以像普通对象一样选中、移动、旋转、复制、阵列、组合、加装配约束
- 属性面板有“模型尺寸”：宽 / 高 / 深（mm），通过缩放调整；也可以切到尺寸工具拖动六个面，保持对侧面固定
- 拖动尺寸手柄时可直接键入精确值（mm），松开鼠标应用
- 文档只保存模型源 ID、源尺寸和变换；GLTF 几何与贴图在载入时由模型库渲染，不会把 1.8MB 网格写进 localStorage
- 保留 GLTF 原始材质和贴图；测量工具可以拾取模型表面 / 顶点；吸附按模型包围盒特征参与
- 删除模型后不会在下次启动自动加回（`modelSeedDone`），可从左侧“模型库”重新添加
- 左侧模型库列出 `src/objects` 中的内置源（当前 NXTR，1 个 GLTF 单位 = 100 mm），点“添加”可再放入一个实例
- 布尔运算、面拉伸不适用于链接模型；镜像暂不支持导入模型（会提示使用复制 / 阵列）

新增模型源：把 GLB 放进 `src/objects/`，在 `src/renderer/ModelLibrary.ts` 的 `BUILTIN_MODEL_SOURCES` 中登记 URL、名称和单位比例即可。

### 交互约定

- **左键**：选择 / 框选 / 拖动手柄；**Shift/Ctrl** 多选
- **中键拖动**：旋转视角；**右键拖动**：平移；**滚轮**：缩放；**右键单击**：上下文菜单
- **双击组合**：进入组合内部编辑；空白点击或 Esc 退出
- **Delete** 删除，**Ctrl+D** 复制，**Ctrl+G / Ctrl+Shift+G** 组合/解组
- 尺寸工具六个彩色手柄：拖动改变真实几何参数，对侧面保持不动
- 吸附：拖动的是物体自身的角点 / 边 / 面心，而不是把原点吸到目标点上，两个长方体沿 X 拖动时面贴面
- 子元素模式：先选择一个实体，再点击工具栏“面 / 边 / 顶点”，然后在实体上点击对应元素
- 拖动时直接键入数字，顶部显示精确输入 HUD，松开鼠标应用
- 测量工具：点击两次表面 / 顶点 / 边；Esc 清除（可测导入模型）
- 左侧“模型库”可添加 NXTR 实例；模型出现在特征树中，可改尺寸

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
                    └─ ObjectRenderer     CAD Model → Three.js 显示
```

一次拖动的事务：`pointerdown` 记录快照 → `objectChange` 实时改模型并重绘（不写撤销栈）→ `pointerup` 应用精确输入与约束求解 → 提交一条命令。

## 尚未实现

- **OCCT / B-Rep 精确几何**：真正的实体拓扑、精确布尔、精确倒角；当前布尔/面拉伸是网格 CSG
- **草图与草图约束求解**、由草图轮廓生成的拉伸/切割（当前是面对实体的 push/pull）
- **参数化特征历史树**（当前撤销栈是快照，不是可回放的特征树）
- 装配的旋转类约束（平行 / 垂直 / 角度）与基于面 / 轴的约束（当前基于包围盒中心与世界轴）
- 任意本地文件（GLB / STEP / IGES / STL）的运行时导入与持久化；当前模型库是 `src/objects` 中的静态内置源
- 链接模型的镜像（当前提示使用复制 / 阵列）
- 大规模场景空间索引 / BVH（吸附候选按包围盒生成；实测 300 个盒子单次吸附约 0.3 ms）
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
node tools/boolean-test.mjs          # 布尔并/差/交、体积、撤销/重做、链式布尔、持久化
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
node tools/model-prod-test.mjs       # 生产构建下 GLB 资源与模型库/特征树验证（preview 4173）
```

自动化测试只用于开发验证；生产构建中不会暴露 `window.__cad`。
