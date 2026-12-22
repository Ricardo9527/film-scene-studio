# Film Scene 搭景

先确认用户想拍什么、已有哪张图或哪个场景。需要移动机位、重摆道具、改变空间或细化模型时，在当前工程操作。若目标是直接改照片，阅读[局部改图流程](local-edit.md)。

## Studio 统一工作区

在 `film_scene` 连接中先读 get_film_scene_project。核对 instance、projectPath、sessionID、active.cameras 的 identity、assetID、enabled 和 active。工程副本也可能共享工程 ID。用户指定当前场景时直接在这里搭建。只读存档没有可写 revision。

1. 已有照片优先以 `{"mode":"photo","cameraID":"04","revision":"…"}` 准备。传 cameraIDs 可指定辅助机位。以实际机位号替换示例。核对返回的标定、世界坐标采样、当前机位变换和比例。观察视角、保存在机位上的照片与素材原始位姿分开检查。
2. 命中同源 EXR 后走 source、plan、check、accept。source 只传 action 与最新 revision。首次自动保存可能更新 revision，遇到 STALE_REVISION 重新读取 get_film_scene_project，核实仍为同一工程与机位后再试。辅助原图用 get_film_scene_alignment_sources，传最新 revision 及 active.cameras 中的 frameNumbers（逐个取 frameNumber），空场景也可用。直接用这组配准图，不解包工程。capture_film_scene_camera_layers 仅在已有白模后用于核对。未命中先查版本、裁片与启用状态，遇到 needsConfirmation 先报价。Studio 需要估深时使用其照片导入或重新估深入口。
3. 按需调用 read_design_note 查询原章，chisel_guide 查函数。保留[原版搭景手册](manual/Chisel原版搭景手册.html)和[分章原文](manual/Chisel-分章原文.zip)。用 get_film_scene_chisel_controls 检查实际可用控件。脚本报错后立即查场景与历史，核实部分写入。
4. 拍摄检查优先用固定机位分层采集，保持用户视角。跨多个参考核对轮廓、遮挡和尺寸。主动修改机位时使用最新 revision，先展示配准预览，待用户确认再应用。

### RSI 复盘与复用

按文末试用记录及 [Kit 复核口径](references/kits.md)执行，场景交付后只记录实际观察。先定位错误，再在新场景对照验证。可复现的字段和坐标错误补进测试。复用构件保留可调参数，记录适用范围、反例和复验结果。只在跨场景复验后建议推广。单场例子、特殊阈值和失败尝试留在实验记录。偏好需用户确认，保留原章，不能把模型建议直接写成用户偏好。

## 接手现场

1. 对同一个连接调用 `get_film_scene_service_status`、`get_film_scene_project`。核对 Studio 实例、工程、场景和 `ready`。根据实际注册的工具及编辑动作判断能否执行。工具定义仍是旧版时刷新连接，再核对一次。
2. 原版桥接可用时，用 `get_scene` 看全局，`check_view` 确认用户指向，`check_edits` 查近期改动。需要精确参数、父级、镜头或原版桥接不可用时，用 `get_film_scene_chisel`。同名对象按 ID、父级和视图确认。重开后按持久 ID 重新读取。信息足够就跳过重复查询。
3. 写入时把最新 `revision` 随 `edit_film_scene_chisel` 提交。用批内短名 `ref` 和 `@ref` 串起父子关系，下一批使用持久节点 ID。当用户同时编辑或切换工程导致修订过期时，重读并重新核对修改范围。保留用户锁定项和手动变换。

## 接到需求先比对内置资产

确认目标和场景后，在第一笔几何写入前完成[候选比对](references/kits.md#内置候选)。新建、接手旧模型、复修和脚本批建都适用。按目标物件查 Chisel 内置库、原生生成器和已有场景，优先复用匹配的成品，先调参再补缺件。不能默认沿用旧模型。先查已有可复核的对照记录，来源、版本、尺寸和用途一致时直接复用结论。

## 第一个物件之前

1. 按照片还原时先传 cameraID。外部参考先用 `add_film_scene_photo` 进入 Studio 导入流程，按实际报价确认裁切和估深，再读取该机位的标定。
2. 等待 `ready:true`，先读 `cameraID`、相机、裁切、深度统计和空间采样，以参考机位、可见表面和已知标尺规划尺寸。估深失败、未确认或结果不明时停止创建，保留现场。用时目标只调整细节优先级。禁止用目测或白模投影替代原图估深。
3. 照片准备就绪后，用 `review_film_scene_blockout` 的 source 查看实际裁切原图，从原图逐区找主要体量、轮廓、转折点和遮挡。用 plan 在第一组之前登记完整清单与预期组名，用返回的世界坐标定位。
4. 纯文字用 `text`，只借外观用 `style`。这两种模式不上传、不收费。仅当用户明确改变已有照片任务的目的，才能用 `confirmModeChange:true` 切换。每次新任务或更换原图重新明确输入，同一任务沿用准备结果。
5. 按场景用途先设计并创建有意义的组，例如「折返楼梯」「阅览区／西列桌椅」。先建父组，再建子组，再放物件。原生批量用 `createGroup` 和 `parentID`（可引用同批前序 `@ref`），脚本用 `create_group` 和 `parentId`。同组物件应能一起选择、移动和显隐。相机、路径和焦点独立，门窗等从属结构跟随宿主。禁止先铺满根层再补组。
6. 只读快照不提供写入修订。需要写入时回到已核对的活动工程。[分组和准备示例](references/operations.md)

## 先核对样件

Studio 照片 plan 返回 modelingGuidance。纯文字或风格准备可用 subjects 传物件名称。按建议核实同场景候选、内置套件、原文章节和脚本签名，查到后将实际尺寸、结构与目标对照。先做一个样件，检查后再复制。换了类别再补查。

根据真实构造决定拆件。先看轮廓、开口、厚度、曲率、支承和接点。弯曲形体用曲线、变截面或连续网格，软垫要有受力形变，枝叶按生长方向分层，人物核对关节与重心。优先细化改变遮挡或轮廓的部分。用原机位、侧面、背面、俯视及近景观察无材质样件，逐项比对比例、结构、支撑与负空间，修正后再看。保持同一套几何，不为不同机位另造物件。

## 照片粗模进入细节前

组或子组首次出现几何后，完整读取 `get_film_scene_chisel` 自动附上一次 `layoutReview` 和对照图。用 `review:true` 也能复核缺组的场景。已有同修订报告时沿用，不重复采集。

每完成一个主要区域或整体粗模，用 `review_film_scene_blockout` 的 check 查看同机位总览和重点局部。按原图清单逐项找相应体块，扫过未标注区，检查轮廓、距离、表面朝向、物体 ID 及遮挡。漏掉横向屋顶、斜面变山墙或楼梯接点偏移时先修正再 check。几何和多机位检查都通过后才能用 accept 记录结论，再细化。未确定的背面保留推定。无需逐件采集。参见[校准参数和示例](references/review.md)。

## 每个计划步骤都要检查

1. 动手前按可独立移动的物件分组，保留子件。先列出支承、连接、接地、净距、朝向和允许的嵌合，再把物理关系随 [plan 登记](references/review.md#物理关系)。已有模型也要补登记。Studio 支持 objects 时，主图看不见的组另列 objects，保留所有已登记项。对照 gate.inventory 查未登记组、散件和缺少明确配对的部件，查看 objectSteps 的辅助对象检查。多件同名时按持久 ID 区分。
2. 每个计划步骤完成后重读实际节点和修订。执行 check，核实 measure、contact、check_layout 和 check_cameras 的检查范围与结果。脚本批处理、套件、手动接手和原生编辑执行同一流程。未完成的步骤可保存草稿。发现问题先修正并复测，不得勾选完成。
3. 照片任务另做多机位偏差复查。几何和影像两项必须同时通过。缺项、截断、工具报错、修订过期或仍有未解释的异常，保留未验收状态。不得把编辑成功、自动 layoutReview、set_plan 的勾选或自写统计当成验收。修改后重跑，最终重开工程核对。
4. 旧包缺少自动检查时通过 run_script 逐项调用原版函数，见[检查示例](references/review.md#物理关系)。只用于定位与修复，缺少可信检查结果时不得 accept。纯文字场景同样检查结构与可见性，不虚构照片数据。

## 工具选择（试行）

先复用场景里合适的物件或套件。修改已有物件优先沿用它的创建方式，保留可编辑参数和用户变换。按是否需要中途读取结果选工具，数量只作参考。

- 改动已明确、需要整批撤销时，用 `edit_film_scene_chisel`。例如十二根柱子统一加高，先读取实际高度，再按各自原高度加一米。
- 需要边算边摆时，用 `run_script` 调专用函数。先用 `search_kits` 查套件。沿街排房屋用 `street_layout`，按连接规则拼模块用 `wfc_layout`。用 `measure`、`contact`、`check_layout` 和 `check_cameras` 核对尺寸、接触、遮挡与机位。
- 特殊造型或参数化精修用 Forma。现有构件和工具组合仍有缺口时再写新程序。工程管理、Viewfinder 和生成沿用 Film Scene 的专用入口。
- 看白模构图用 `capture`，看用户当前视口用 `capture_film_scene_chisel`，精确核对机位、深度与物体 ID 用 `capture_film_scene_camera_layers`。

原版入口须核对 `adapter.originalChisel` 和应用协议。用 `read_design_note` 按任务选章，照片搭景看 Reference images 和 Reference depth，出图排查看 Output。用 `chisel_guide` 的 `functions` 查所需签名。`run_script` 传最新顶层 `revision`，逐次 await。脚本出错可能已写入部分改动，先读回再补做。见[原版桥接](references/original.md)。

## 跨布景复用

先用 `search_kits` 查构件名，再用 `list_project_kits` 核对工程、布景和来源 ID。需要精修的 Forma 物件，用 `import_kit_piece` 返回的名称放置，再按新 ID 改参。取件前核对来源，避免同名误用。[示例与边界](references/kits.md)按需读。

## 原生编辑

查阅[原生动作与例子](references/native.md)。优先保留已有原生参数、控制点、父级和开口。要改圆角、圆柱、房间、树等，用原生动作，避免先改造成导入模型。先取 `selectedOnly:true` 或 `nodeIDs`，从节点看参数、范围、单位和实例来源。写后重读实际值并按需截图。编辑链接实例之前核对是否要共享修改。仅改副本时先解除实例。

读取当前面板用 `get_film_scene_chisel_controls`，按原生面板操作用 `control_film_scene_chisel`。仅在用户明确要求后准备付费渲染，由用户在 App 确认。不得将准备、报价或取消表述为完成渲染。

## 从照片搭景

- 用已有的机位及配准深度确定可见表面。缺少标尺时说清采用的尺寸基准。背面、遮挡和结构连接按推测处理。找出决定轮廓、负空间和遮挡的几件物体。
- 优先用原生墙、开口、屋顶、基本体和可编辑的组，先摆主体，再补细节。以创作者希望单独移动的物件为单位命名。需要修改的局部部件可做成独立节点。Forma 输出中的命名部件供进一步改方程和重新求值，节点层级以实际读回为准。
- 在目标机位复核轮廓、比例、接地、遮挡及物体间距。必要时另找一处可见视角辨别穿插。记录参考图和机位名称，涉及已有渲染的修改保留原版本。

## 精修与复核

改已有程序化节点先核对 `procedural.source`、`parameters`、`parts` 和 `bounds`，再用 `updateProcedural`。只改参数时提交参数补丁。重写源时保留现有部件键、原点和父级，按用户明确的部件移除意图使用 `allowPartRemoval`。简单、无附属关系的原生形状可以用 `convertPrimitive` 按同一 ID 转为程序化物件。先核对原轴心、尺寸和缩放，再确定建模源的局部坐标。批量阵列时明确是修改指定实例还是整组。

用 `capture_film_scene_camera_layers` 捕获固定机位。打开返回的本地 manifest、RGB、深度和 ID，检查目标物体的像素和遮挡。当前视口 PNG 可用于检查用户的自由视角。交付时指出已改对象、所用机位、推测部分，以及能怎样继续编辑。

对照当前 Chisel 场景中的旧成图时，从 `get_film_scene_chisel` 的 `references` 选择 `iterationID`、`cameraID`。两项一起传入采集接口，读取 `files.reference` 和原拍摄位姿下的现有几何。只传机位 ID 采集当前构图。用 `setReference` 给节点关联本地成图，保留同一对 ID 与可选的 `semanticType`、`note`。若 `reference.current` 为 false，先重查来源。用 `clearReference` 解除。

[操作示例](references/operations.md)含照片搭景、同 ID 精修、阵列、重开后继续和分层验收。

## 试用记录

在启用了试用记录的项目，最终核对时给 `get_film_scene_chisel` 加 `review:true`，按本次复用和失败情况判断下次应沿用或改变哪一步。交付后在已有的 `实测/白模工具试用.md` 按场景更新一行。耗时、MCP 次数、返工和选择理由据实记录，缺失写「未测」。同场景换机位、种子或贴合度沿用原行。不为填表额外调用。重复的 Forma 源可列入候选，跨场景复验后再决定是否推广。[统计口径](references/kits.md#试用复核)

## 多机位建模与纠偏（含接手已有白模）

1. 先保留原档、照片版本、用户调整、机位和对象 ID。检查旧验收是否有未解决项。有则重新打开检查，用最新清单重新 plan。不要继承错误结论。
2. 按启用的参考、裁切、标定、世界位姿、比例和置信度逐张验证。用有效表面反投影，排除无效深度、低置信和遮挡边界。先拟合地面和墙面，验证方向、交线、房间边界和开口，再定位成组家具与构件。多视角联合约束同一套几何。保留不同版本间的冲突证据。
3. 修改前后对每个有效机位采集同位 RGB、Z、ID 和有效掩码，比较轮廓、深度、表面方向、接地与遮挡。至少另从参考视野外检查穿帮、空洞、悬空与交叉。对见不到的部分标明推定，不用模型自身的深度作参考真值。
4. 执行[偏差复查](references/review.md#偏差复查)。存在未解决偏差时禁止调用 accept。报告未通过就继续定位、修改和复测；如受客观条件阻塞，保留未验收状态并明确交付限制。不得批量生成 exceptions、降低阈值、缩框或删除困难区域来通过。通过后再精修，重开核验。此规则也适用于原版工具、脚本和离线路径。
