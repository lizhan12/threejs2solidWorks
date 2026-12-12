根据你现在补充的需求，我建议不要再把项目定位为一个简单的 Three.js 三维编辑器，而是直接按照 Web 端轻量级参数化 CAD 几何编辑系统 来设计。



你的需求已经涉及 SolidWorks 中比较核心的一部分交互能力：

\- 选中几何体，直接拖动、改变大小。

\- 选中几何体的边、面、顶点进行操作。

\- 鼠标拖动时自动吸附到其他几何体。

\- 多个物体组合成一个整体，整体移动、旋转、缩放。

\- 通过输入毫米、角度精确控制几何。

\- 多物体对齐、分布、复制、删除。

\- 支持视角切换、正交视图、网格、坐标轴。

\- 支持撤销、重做。

\- 后续支持拉伸、切割、布尔运算、倒角、圆角。

我建议采用 Three.js + 自定义 CAD 交互系统 + 参数化模型 + OCCT 几何内核 的技术路线。



下面给出一份可以直接拆分成开发任务的方案。

一、先明确最终要实现的效果

我把你的需求分成六个功能域。





















1\. 几何选择与直接拖动



点击选择物体，出现 XYZ 操作手柄。拖动箭头改变位置，拖动平面改变两个轴的位置，输入精确毫米数。



























2\. 几何尺寸编辑



选中物体后出现尺寸控制手柄，可以拖动长宽高对应的面或边，实时改变几何尺寸，也可以直接输入 100mm。



























3\. 几何吸附系统



移动物体时自动吸附网格、顶点、中点、边、面、中心，以及其他物体的对齐位置。



























4\. 组合与整体操作



多个几何体组成 Group 或 Assembly，统一选择、移动、旋转、复制，内部物体保留各自位置。



























5\. 几何辅助操作



对齐、居中、阵列、镜像、复制、测量、隐藏、锁定、删除。



























6\. 参数化模型管理



每个物体保存真实尺寸、位置、旋转、几何定义和操作历史，支持修改参数后重新生成。







这里有一个非常重要的设计决定：



组合、合并和装配必须是三个不同的概念。

操作	实际含义	几何是否合并

Group 组合	多个物体形成一个操作组	否

Boolean Union	多个实体进行布尔并集	是

Assembly 装配	多个零件建立装配关系	否



例如，一个桌子由桌面和四条桌腿组成：

\- Group：整体拖动，但桌腿和桌面仍然是独立几何。

\- Boolean Union：将实体合成一个几何实体。

\- Assembly：桌腿、桌面仍是独立零件，可以设置固定、同轴、距离等装配约束。

第一阶段优先实现 Group，第二阶段实现 Assembly，布尔运算单独作为几何建模功能。



二、整体技术架构

不要把所有功能都写在 Three.js 的 Scene 操作中，否则后期会非常难维护。



建议建立六个核心模块。

Web CAD 系统架构

CAD UI Layer



工具栏 / 属性面板 / 特征树 / 尺寸输入 / 右键菜单





Interaction Engine



选择 / 拖动 / 缩放 / 框选 / 吸附 / 手势 / 快捷键





Selection Engine



物体、面、边、顶点选择



Snap Engine



网格、顶点、中心、边、面吸附



Transform Engine



平移、旋转、缩放、尺寸修改



Group Engine



组合、解组、层级、整体操作







CAD Model Layer



Geometry / Parameters / Transform / Hierarchy / History





Geometry Kernel



Three.js 基础几何 / OCCT 精确几何



Command System



命令执行 / 撤销 / 重做 / 历史







Three.js Rendering Layer



Scene / Mesh / Camera / Raycaster / Renderer





这套架构的重点是：交互层只负责产生操作意图，CAD Model 才是数据的真实来源，Three.js 负责显示结果。



例如用户拖动一个物体，不应该直接在鼠标事件中随意修改 Mesh，而应该调用 Transform Engine，计算新的模型数据，再同步到 Three.js。



三、核心模块一：几何数据模型

这是整个系统的基础，建议先设计好数据结构。

3.1 统一几何对象定义

interface CADObject {

&#x20; id: string;

&#x20; name: string;



&#x20; type: "box" | "sphere" | "cylinder" | "custom";



&#x20; parentId: string | null;

&#x20; children: string\[];



&#x20; geometry: {

&#x20;   type: string;

&#x20;   parameters: Record<string, number>;

&#x20; };



&#x20; transform: {

&#x20;   position: \[number, number, number];

&#x20;   rotation: \[number, number, number];

&#x20;   scale: \[number, number, number];

&#x20; };



&#x20; properties: {

&#x20;   visible: boolean;

&#x20;   locked: boolean;

&#x20;   selectable: boolean;

&#x20; };

}





所有长度和坐标统一使用 mm，角度统一使用 rad。



例如一个长方体：

const box: CADObject = {

&#x20; id: "box-001",

&#x20; name: "Box001",

&#x20; type: "box",



&#x20; parentId: null,

&#x20; children: \[],



&#x20; geometry: {

&#x20;   type: "box",

&#x20;   parameters: {

&#x20;     width: 100,

&#x20;     height: 50,

&#x20;     depth: 30

&#x20;   }

&#x20; },



&#x20; transform: {

&#x20;   position: \[0, 0, 0],

&#x20;   rotation: \[0, 0, 0],

&#x20;   scale: \[1, 1, 1]

&#x20; },



&#x20; properties: {

&#x20;   visible: true,

&#x20;   locked: false,

&#x20;   selectable: true

&#x20; }

};





注意：geometry.parameters 保存实际几何尺寸，transform 保存物体的空间变换。



建议 CAD 模型层增加统一的单位系统，不能让不同模块各自决定单位。

3.2 Group 数据结构

组合对象不能简单地把多个 Mesh 合成一个 BufferGeometry。



建议采用树状结构：

Scene

&#x20;├── Group001

&#x20;│    ├── Box001

&#x20;│    ├── Box002

&#x20;│    └── Cylinder001

&#x20;│

&#x20;├── Box003

&#x20;│

&#x20;└── Group002

&#x20;     ├── Box004

&#x20;     └── Box005





Group 本身具有：

interface CADGroup {

&#x20; id: string;

&#x20; type: "group";

&#x20; name: string;



&#x20; parentId: string | null;

&#x20; children: string\[];



&#x20; transform: {

&#x20;   position: \[number, number, number];

&#x20;   rotation: \[number, number, number];

&#x20;   scale: \[number, number, number];

&#x20; };

}





这样可以实现：

\- 组合整体移动。

\- 组合整体旋转。

\- 组合整体缩放。

\- 进入组合编辑内部物体。

\- 解散组合。

\- 嵌套组合。

特别注意： Group 需要明确旋转中心和局部坐标系。创建组合时应保持子物体的世界变换不变，只改变它们的父子关系及局部变换。



Three.js 的 Object3D 层级可以辅助实现这一点，但 CAD Model 中必须有独立的数据关系，不能只依赖 Scene Graph。



四、核心模块二：直接拖动与尺寸修改

这是你最重要的交互需求之一。



SolidWorks 类软件的操作手柄通常可以分成三个模式：

1\. 移动模式（Translate）

















devforum.roblox.com





\- X 轴移动。

\- Y 轴移动。

\- Z 轴移动。

\- XY、YZ、XZ 平面移动。

\- 输入精确位移，例如 50mm。



2\. 旋转模式（Rotate）

















devforum.roblox.com





\- X 轴旋转。

\- Y 轴旋转。

\- Z 轴旋转。

\- 指定角度，例如 90°。

\- 指定旋转中心。



3\. 尺寸编辑模式（Resize）

















ironcad.com





\- 拖动 X 方向端面改变长度。

\- 拖动 Y 方向端面改变宽度。

\- 拖动 Z 方向端面改变高度。

\- 拖动角点进行多轴尺寸修改。

\- 支持输入精确尺寸。





4.1 移动操作实现

Three.js 已经有一个很有用的工具：



TransformControls



文档：TransformControls 官方文档



它可以直接实现：

\- 移动。

\- 旋转。

\- 缩放。

\- 轴向限制。

\- 平面操作。

\- 操作手柄。

例如：

const controls = new TransformControls(

&#x20; camera,

&#x20; renderer.domElement

);



controls.setMode("translate");



controls.attach(mesh);



scene.add(controls.getHelper());





但是这里有一个架构问题：



TransformControls 负责交互，不应该成为你的 CAD 数据模型。



你需要监听它的变化，把变化同步到 CAD Model。

controls.addEventListener("objectChange", () => {

&#x20; const object = controls.object;



&#x20; if (!object) return;



&#x20; cadModel.updateTransform(object.userData.cadId, {

&#x20;   position: object.position.toArray(),

&#x20;   rotation: object.rotation.toArray(),

&#x20;   scale: object.scale.toArray()

&#x20; });

});





正式实现时还需要考虑 dragging-changed、拖动开始和结束事件，确保一次拖动只形成一条撤销记录，而不是产生几百条记录。

4.2 尺寸拖动不能直接依赖 TransformControls

这是我特别建议你独立开发的部分。



原因是：



SolidWorks 修改长方体的长度，通常是修改几何尺寸，而不是简单改变物体的缩放比例。



例如原始长方体：

\\\[

W=100mm,\\quad H=50mm,\\quad D=30mm

\\]



用户拖动右侧端面 20mm：

\\\[

W'=120mm

\\]



如果希望左侧端面保持不动，几何体的中心位置也要发生变化：

\\\[

X'=X+\\frac{20}{2}=X+10mm

\\]



这是一个很容易忽略的细节。



建议实现自己的 ResizeGizmo：

interface ResizeOperation {

&#x20; objectId: string;



&#x20; axis: "x" | "y" | "z";



&#x20; direction: -1 | 1;



&#x20; anchor: "center" | "opposite-face";



&#x20; startSize: number;

&#x20; currentSize: number;

}





其核心流程：

1\. 用户点击尺寸手柄。

2\. 记录当前尺寸和固定端面。

3\. 根据鼠标射线与操作平面求交，计算拖动距离。

4\. 根据方向计算新尺寸。

5\. 进行网格和几何吸附。

6\. 更新参数。

7\. 重新生成 Geometry。

8\. 同步模型中心位置。

9\. 更新尺寸标注。

对于长方体，可以很容易实现。对于任意复杂实体，则要交给几何内核或对应特征的参数重建逻辑。



五、核心模块三：吸附系统（Snap Engine）

这是一个非常重要的功能，建议独立成一个 Engine。



不能只做网格吸附。真正好用的 CAD 交互系统，应该支持多种吸附方式。

5.1 吸附类型





















Vertex Snap（顶点吸附）



鼠标拖动时吸附到其他物体的顶点。



























Midpoint Snap（中点吸附）



吸附到一条边的中点。



























Edge Snap（边吸附）



吸附到其他几何体的边或指定位置。



























Face Snap（面吸附）



将物体吸附到其他物体的面上。



























Grid Snap（网格吸附）



按照 1mm、5mm、10mm 等网格间隔吸附。



























Alignment Snap（几何对齐）



自动识别中心、共线、平行、垂直、共面等关系。







5.2 吸附优先级

不要同时让所有吸附规则无差别地竞争，否则会出现鼠标移动时吸附点不断跳动的问题。



建议初始优先级：

优先级	吸附类型

1	显式选中的目标点

2	顶点

3	中点

4	交点

5	边

6	面

7	几何中心、对齐位置

8	网格



这个优先级可以通过配置调整。

5.3 吸附算法设计

建议将吸附分成三个步骤：



第一步：候选点生成



通过 Raycaster 和几何索引，找到鼠标附近可能的顶点、边、面。



第二步：距离计算



不要直接使用世界坐标距离判断吸附。



因为用户感知的是屏幕距离。



例如：

interface SnapCandidate {

&#x20; type: "vertex" | "midpoint" | "edge" | "face" | "grid";



&#x20; worldPosition: THREE.Vector3;



&#x20; screenDistance: number;



&#x20; priority: number;



&#x20; targetObjectId: string;

}





把候选点投影到屏幕空间，计算鼠标与候选点的像素距离。



例如：

const SNAP\_THRESHOLD = 12; // px





当候选点进入 12px 范围时，才进入吸附候选。



第三步：选择最佳吸附点



可以使用：

\\\[

Score = w\_d \\cdot Distance + w\_p \\cdot Priority

\\]



选择评分最低的候选点。



但这里建议将优先级作为分级筛选，而不是简单让低优先级的近距离点永远压过高优先级点。具体可采用：

1\. 先筛选进入像素阈值的候选。

2\. 按优先级分组。

3\. 在最高优先级组中选屏幕距离最近的候选。

4\. 加入吸附迟滞，避免临界位置来回跳动。

吸附时还需要在界面上显示吸附标记，例如顶点显示绿色圆点，中点显示三角形标记，面吸附显示高亮面。

5.4 一个重要的性能问题

如果场景有 1000 个物体，不能在每次鼠标移动时遍历所有物体的所有顶点。



建议：

\- 每个 CADObject 建立空间包围盒。

\- 建立场景级空间索引。

\- 使用 BVH 加速 Mesh 的拾取。

\- 只对附近的候选物体计算顶点和边吸附。

\- 拖动过程中缓存静态几何的空间索引。

可以研究 three-mesh-bvh。



另外，Mesh 的三角形边不等于 CAD 的真实拓扑边。未来接入 OCCT 后，应该优先使用 B-Rep 的 Edge、Vertex、Face 信息，而不是从渲染网格反推全部拓扑。



六、核心模块四：组合、整体移动与装配

这里我建议分成三个迭代。

6.1 第一阶段：Group 组合

用户选中三个物体：

Box001

Box002

Cylinder001





执行组合后：

Group001

&#x20;├── Box001

&#x20;├── Box002

&#x20;└── Cylinder001





此时选中 Group001：

\- 移动：三个物体一起移动。

\- 旋转：围绕组合中心旋转。

\- 缩放：按统一变换缩放。

\- 删除：删除整个组合。

\- 复制：复制整个组合。

这里建议组合时使用包围盒中心作为默认 Pivot。



但要支持用户修改 Pivot，否则整体旋转的体验会比较受限。

6.2 第二阶段：进入组合内部编辑

这点非常重要。



例如：

Group001

&#x20;├── Box001

&#x20;├── Box002

&#x20;└── Group002

&#x20;     ├── Box003

&#x20;     └── Cylinder001





用户可以：

\- 单击选择 Group001。

\- 双击进入 Group001。

\- 选择其中的 Box002。

\- 修改 Box002 的尺寸。

\- 退出 Group001。

这种操作可以借鉴 SolidWorks 的装配体选择逻辑。

6.3 第三阶段：Assembly 装配

这里开始涉及零件之间的关系。



例如：

约束	含义

Fixed	固定

Coincident	重合

Concentric	同轴

Parallel	平行

Perpendicular	垂直

Distance	距离

Angle	角度



例如，两个圆柱需要同轴装配。



不能仅仅把它们的位置移动到相同坐标，而是应该保存一个约束关系：

interface AssemblyConstraint {

&#x20; id: string;



&#x20; type: "fixed" | "coincident" | "concentric" | "distance";



&#x20; objectA: string;

&#x20; objectB: string;



&#x20; parameters: Record<string, number>;

}





装配约束需要求解器处理，这属于后续高级阶段。



七、核心模块五：其他常用几何操作

建议不要把所有操作都混入移动、缩放、吸附模块，而是统一放到 CAD Command 系统。



第一阶段可以实现这些功能：

功能	说明	优先级

Move	移动	P0

Rotate	旋转	P0

Resize	尺寸调整	P0

Copy	复制	P0

Delete	删除	P0

Group	组合	P0

Ungroup	解组	P0

Align	对齐	P1

Distribute	均匀分布	P1

Mirror	镜像	P1

Measure	尺寸测量	P1

Hide/Show	隐藏显示	P1

Lock	锁定	P1

Array	阵列	P1

Boolean Union	布尔并集	P2

Boolean Subtract	布尔差集	P2

Boolean Intersect	布尔交集	P2

Fillet	圆角	P2

Chamfer	倒角	P2



7.1 对齐功能

例如选择三个长方体：

\- 左对齐。

\- 右对齐。

\- 顶部对齐。

\- 底部对齐。

\- 水平居中。

\- 垂直居中。

\- 前后对齐。

实现时可以通过各物体的世界包围盒进行计算。



例如左对齐：

\\\[

X\_i'=X\_{min,target}-B\_{i,min}

\\]



其中：

\- \\(X\_{min,target}\\) 是目标对齐位置。

\- \\(B\_{i,min}\\) 是当前物体包围盒最小 X 坐标。

7.2 测量功能

第一阶段支持：

\- 点到点距离。

\- 边长度。

\- 两面之间距离。

\- 两条边夹角。

\- 两个物体之间最短距离。

\- 长宽高测量。

测量结果应该使用毫米、平方毫米等单位。



八、核心模块六：命令系统与撤销重做

这一部分一定要在早期就实现，不要等功能多了再补。



建议所有 CAD 操作都通过 Command 执行。

interface CADCommand {

&#x20; execute(): void;



&#x20; undo(): void;



&#x20; redo(): void;

}





例如移动：

class MoveCommand implements CADCommand {

&#x20; constructor(

&#x20;   private objectId: string,

&#x20;   private oldPosition: Vector3,

&#x20;   private newPosition: Vector3

&#x20; ) {}



&#x20; execute() {

&#x20;   // 更新模型位置

&#x20; }



&#x20; undo() {

&#x20;   // 恢复旧位置

&#x20; }



&#x20; redo() {

&#x20;   // 恢复新位置

&#x20; }

}





这样：

\- 移动可以撤销。

\- 修改尺寸可以撤销。

\- 组合可以撤销。

\- 删除可以撤销。

\- 布尔操作可以撤销。

建议采用命令事务：

MouseDown

&#x20;  ↓

Begin Transaction

&#x20;  ↓

MouseMove

&#x20;  ↓

Preview Model

&#x20;  ↓

MouseUp

&#x20;  ↓

Commit Command

&#x20;  ↓

Push Undo Stack





这里有一个细节：拖动过程中的实时预览，不应该每一帧都创建一个 Undo Command。只有操作完成时才提交最终结果。



九、项目目录结构

我建议采用 React + TypeScript + Three.js，目录结构如下：

src/

├── app/

│   ├── CADApplication.ts

│   └── CADContext.ts

│

├── cad/

│   ├── model/

│   │   ├── CADDocument.ts

│   │   ├── CADObject.ts

│   │   ├── CADGroup.ts

│   │   ├── CADAssembly.ts

│   │   ├── GeometryDefinition.ts

│   │   └── Transform.ts

│   │

│   ├── interaction/

│   │   ├── InteractionManager.ts

│   │   ├── PointerController.ts

│   │   ├── KeyboardController.ts

│   │   ├── SelectionController.ts

│   │   └── InteractionState.ts

│   │

│   ├── transform/

│   │   ├── TransformEngine.ts

│   │   ├── TranslateGizmo.ts

│   │   ├── RotateGizmo.ts

│   │   ├── ResizeGizmo.ts

│   │   └── PivotManager.ts

│   │

│   ├── snap/

│   │   ├── SnapEngine.ts

│   │   ├── SnapCandidate.ts

│   │   ├── VertexSnap.ts

│   │   ├── EdgeSnap.ts

│   │   ├── FaceSnap.ts

│   │   ├── GridSnap.ts

│   │   └── SpatialIndex.ts

│   │

│   ├── selection/

│   │   ├── ObjectSelection.ts

│   │   ├── FaceSelection.ts

│   │   ├── EdgeSelection.ts

│   │   └── VertexSelection.ts

│   │

│   ├── grouping/

│   │   ├── GroupManager.ts

│   │   ├── GroupTransform.ts

│   │   └── AssemblyManager.ts

│   │

│   ├── geometry/

│   │   ├── GeometryFactory.ts

│   │   ├── BoxBuilder.ts

│   │   ├── CylinderBuilder.ts

│   │   ├── BooleanEngine.ts

│   │   └── GeometryKernel.ts

│   │

│   ├── commands/

│   │   ├── Command.ts

│   │   ├── CommandManager.ts

│   │   ├── MoveCommand.ts

│   │   ├── ResizeCommand.ts

│   │   ├── GroupCommand.ts

│   │   └── DeleteCommand.ts

│   │

│   ├── camera/

│   │   ├── CameraManager.ts

│   │   ├── ViewCube.ts

│   │   └── GridManager.ts

│   │

│   └── units/

│       ├── UnitSystem.ts

│       └── UnitFormatter.ts

│

├── renderer/

│   ├── SceneManager.ts

│   ├── RendererManager.ts

│   ├── MaterialManager.ts

│   └── ObjectRenderer.ts

│

├── components/

│   ├── CADViewport.tsx

│   ├── Toolbar.tsx

│   ├── PropertyPanel.tsx

│   ├── FeatureTree.tsx

│   ├── DimensionInput.tsx

│   ├── StatusBar.tsx

│   └── ContextMenu.tsx

│

└── workers/

&#x20;   ├── GeometryWorker.ts

&#x20;   └── SnapWorker.ts





这只是建议的模块边界，不要求第一天就建立所有文件。按照开发阶段逐步创建即可。



十、可执行开发计划

我建议按照 8 个阶段推进，每个阶段都有明确的验收标准。

开发路线图

1\. 阶段 1：基础 CAD 场景

&#x20;  P0 · 必须先做

&#x20;  - 初始化 Three.js。

&#x20;  - 建立毫米单位坐标系。

&#x20;  - 创建 Box、Sphere、Cylinder。

&#x20;  - 建立 CADObject 数据结构。

&#x20;  - 正交 / 透视相机。

&#x20;  - 网格、坐标轴、视角控制。

&#x20;  验收： 创建一个 100 × 50 × 30mm 的长方体，显示真实尺寸，切换视角后尺寸数据不发生变化。

2\. 阶段 2：选择与变换操作

&#x20;  P0 · 核心交互

&#x20;  - 单选、多选、框选。

&#x20;  - XYZ 移动手柄。

&#x20;  - XYZ 旋转手柄。

&#x20;  - 平面拖动。

&#x20;  - 数值输入。

&#x20;  - 拖动预览和提交。

&#x20;  验收： 能够选中任意物体，拖动到指定位置，并通过输入 100mm 精确移动。

3\. 阶段 3：尺寸编辑系统

&#x20;  P0 · 核心交互

&#x20;  - ResizeGizmo。

&#x20;  - 六个端面方向尺寸控制。

&#x20;  - 多轴尺寸调整。

&#x20;  - 固定端面与中心缩放模式。

&#x20;  - 实时尺寸标注。

&#x20;  - 参数变化后重新生成几何。

&#x20;  验收： 将 100mm 长方体拖动修改为 120mm，固定端面保持不动，几何数据和尺寸标注同步变化。

4\. 阶段 4：吸附系统

&#x20;  P0 · 核心交互

&#x20;  - 网格吸附。

&#x20;  - 顶点吸附。

&#x20;  - 中点吸附。

&#x20;  - 边吸附。

&#x20;  - 面吸附。

&#x20;  - 几何中心吸附。

&#x20;  - 屏幕距离判断。

&#x20;  - 吸附优先级和视觉提示。

&#x20;  验收： 将一个物体拖动到另一个物体附近，可以自动吸附到指定顶点、中点、边或面。

5\. 阶段 5：组合与多物体操作

&#x20;  P0 · 核心交互

&#x20;  - Group / Ungroup。

&#x20;  - 多层组合。

&#x20;  - 整体移动。

&#x20;  - 整体旋转。

&#x20;  - 整体复制。

&#x20;  - 组合内部编辑。

&#x20;  - Pivot 管理。

&#x20;  验收： 三个独立物体组合后，整体移动、旋转，不破坏它们之间的相对位置。

6\. 阶段 6：辅助几何操作

&#x20;  P1 · 常用功能

&#x20;  - 对齐。

&#x20;  - 均匀分布。

&#x20;  - 镜像。

&#x20;  - 阵列。

&#x20;  - 测量。

&#x20;  - 隐藏、显示、锁定。

&#x20;  - 右键菜单。

&#x20;  验收： 可以完成日常零件摆放、对齐和测量操作。

7\. 阶段 7：命令与持久化

&#x20;  P1 · 工程能力

&#x20;  - Command 系统。

&#x20;  - Undo / Redo。

&#x20;  - 操作历史。

&#x20;  - JSON 模型保存。

&#x20;  - 模型恢复。

&#x20;  - 参数数据和渲染对象分离。

&#x20;  验收： 保存后刷新页面，模型位置、尺寸、组合关系均能正确恢复。

8\. 阶段 8：CAD 几何内核升级

&#x20;  P2 · 高级能力

&#x20;  - 接入 OCCT WebAssembly。

&#x20;  - B-Rep 几何。

&#x20;  - 布尔运算。

&#x20;  - 拉伸、切割。

&#x20;  - 倒角、圆角。

&#x20;  - 草图约束。

&#x20;  - 参数化特征树。

&#x20;  验收： 可以创建具备真实几何拓扑的实体，进行布尔操作和参数化重建。



十一、开发时必须提前解决的几个技术问题

这些是我认为最容易导致后期重构的地方。

问题	建议

坐标系	统一毫米，明确 Y-up 或 Z-up，全系统一致

几何尺寸与缩放	参数尺寸优先，避免将 scale 作为主要尺寸编辑手段

Group 变换	使用父子局部坐标，正确维护世界变换

Pivot	单独管理，不要默认依赖几何中心

拖动	使用射线与操作平面求交，不直接用鼠标像素增量换算毫米

吸附	使用屏幕空间距离判断，世界空间应用结果

选择	区分 Object、Face、Edge、Vertex

几何拓扑	不要把 BufferGeometry 的三角形当成 CAD 的真实边面

撤销	命令事务，不要每帧生成撤销记录

性能	空间索引、BVH、几何缓存、Worker



特别强调两个问题：



第一，Group 和 Assembly 不要混用。 你现在要的整体拖动，Group 就足够，不需要提前引入复杂装配约束求解器。



第二，尺寸编辑一定要基于几何参数。 未来当你开始支持圆柱、圆锥、任意多边形、拉伸体、布尔结果时，不能再使用统一的 BoundingBox 缩放方式来冒充真实几何编辑。



十二、建议的第一版开发任务拆分

如果你准备让 AI 编程工具（例如 Codex、Claude Code）按照任务逐步生成代码，我建议先不要让它一次性生成整个项目。



第一版先拆成下面 12 个任务：

编号	开发任务	交付内容

T01	Three.js 场景初始化	CADViewport

T02	毫米单位系统	UnitSystem

T03	CADObject 模型	CADModel

T04	几何工厂	Box / Sphere / Cylinder

T05	选择系统	单选、多选、框选

T06	移动和旋转	TransformEngine

T07	尺寸修改	ResizeGizmo

T08	吸附系统	SnapEngine

T09	Group 系统	GroupManager

T10	常用操作	Align / Copy / Delete

T11	Undo / Redo	CommandManager

T12	模型保存恢复	DocumentSerializer



建议每个任务都有单元测试、交互测试和明确的验收条件。T01～T04 完成后再开发 T05～T09，避免在数据模型还不稳定时堆叠交互功能。



十三、我对这个项目的最终技术建议

我认为你现在最合理的路线不是一开始就引入 OCCT，也不是完全依赖 Three.js。



采用渐进式方案：

技术	第一版	后续

Three.js	核心	保留

TransformControls	使用	可替换为自定义 Gizmo

Raycaster	核心	保留并配合 BVH

自定义 ResizeGizmo	核心	扩展

SnapEngine	自建	扩展

CAD Model	自建	扩展

GroupManager	自建	扩展为 Assembly

OCCT	暂不强制	接入

Sketch Solver	暂不强制	接入



我建议第一版的最终交付目标是：



一个能够在浏览器中使用的三维几何编辑器，用户可以像使用 SolidWorks 一样，通过鼠标选择、拖动、缩放、调整尺寸、吸附、组合和整体移动物体，并且所有尺寸均使用毫米进行控制。



它还不是真正完整的 SolidWorks，但已经具备了一个 CAD 编辑器最重要的交互基础。



还有一个我特别建议你在开发前确定的事情：



你的几何操作应该以哪种方式为主？

\- 直接操作模式： 鼠标选中几何体，出现手柄，直接拖动改变位置和尺寸，接近 Blender / SolidWorks 的操作体验。

\- 精确建模模式： 通过输入尺寸、坐标、角度、约束进行精确建模，鼠标主要用于选择和辅助定位。

\- 混合模式（推荐）： 鼠标直接操作为主，拖动过程中支持键盘输入毫米、角度，吸附系统自动辅助，操作完成后可以在属性面板继续精确修改。

我建议采用第三种，因为它最符合你提出的需求，也最容易逐步演进成一个真正可用的 Web CAD 产品。

