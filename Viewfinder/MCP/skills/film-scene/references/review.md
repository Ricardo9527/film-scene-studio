# 从原图校准布局

调用 `review_film_scene_blockout`，所有动作传当前顶层 `revision`。只读取本地已准备的照片，不请求 Atlas。工具不可用时先核对 Studio 运行实例和适配器版本。

## 看原图并列出清单

1. `{"action":"source","revision":"REVISION"}` 返回实际裁切原图、内外参和已有清单。以这张图左上角为原点，单位是像素。不要按缩略图或未经裁切的原文件标点。
2. 从原图按近、中、远景和遮挡顺序逐段看一遍。先找大体量、天际线、负空间、转折点和朝向变化。例如把侧街蓝瓦坡面、后排横向长屋顶、山墙分别标出。楼梯至少看起步、转角、回廊接点。用小框标出可见表面，接点可用多个框。未知背面标为推定。
3. 用 `plan` 一次提交完整清单。每个标签唯一，`group` 填将要创建的普通组名或已有组 ID，多个区域可以共用一组。已知具体节点时可加 `nodeIDs`。坡屋面用 slope，竖墙用 vertical，水平面用 horizontal，混合区域或不确定时用 any。选取真实可见面，洞口应分别检查边缘和洞内可见的后景。示例坐标仅演示格式。

```json
{"revision":"REVISION","action":"plan","regions":[
  {"label":"近排坡面","group":"左侧街屋","box":[210,193,30,122],"surface":"slope","relations":[{"id":"近排屋面","with":"近排檐梁","kind":"contact"}]},
  {"label":"后排长屋顶","group":"北街屋群","box":[366,240,26,14],"surface":"slope","relations":[{"id":"长屋面","with":"北街屋梁","kind":"contact"}]}
]}
```

根据 `samples` 中每个框的中心和四个内侧采样的世界坐标，决定屋脊、檐口、梯脚等的相对落点。无有效深度的点保持未知。先建组，再在组内搭大体块。换图、换参考机位或更换清单均需重新校准。只修改同一清单内的模型时无需重复 plan。

### 只在辅助机位可见的组

支持 objects 的 Studio 在同一次 plan 里补充 `"objects":[{"label":"餐区","group":"餐桌椅","relations":[{"id":"餐桌面","with":"桌腿组一","kind":"contact"}]}]`。用实际部件 ID 或唯一名称，逐对登记。单个独立件可填空数组。无需捏造主图像素框。每次 plan 整体替换清单，保留原 regions 和 objects。accept 的 matched 与 exceptions 只列主图区域。

check 返回 gate.steps 和 gate.objectSteps。gate.inventory.unplanned、ungrouped 影响检查完整性，unpaired 提示仍需核对的部件。给嵌套组单独登记，或在父组内明确列出其部件。gate.layout 保留包围盒初筛，gate.verified 中的 mesh_separating_axis 只证明当前两网格分离，gapLowerBoundMeters 是净距下界。逐项复核 gate.issues，缺图、漏组等不完整项须先补齐。

## 校准并修正

清单中的组都有物件后，首次完整读取 `get_film_scene_chisel` 自动附上一次 `layoutReview` 和对照图。用 `review:true` 也能复核缺组的场景。已有同修订报告时沿用，不重复采集。

- 主体组搭完时执行 `{"revision":"REVISION","action":"check","focus":"后排长屋顶"}`。focus 可省，指定时多返回原分辨率局部对照。每次检查会从参考机位采集整个画面，覆盖所有已登记区域。每个计划步骤完成后执行，批内逐件核对连接，避免重复采集相同修订。
- 先看返回的总览和重点局部，再按需打开 `report`，并排或叠加看轮廓、接地、穿插和遮挡。核对深度差、两侧法线及物件 ID。沿原图扫过未标注区和 `unmarked` 提示，发现清单遗漏就补全 plan。所有像素统计和物件对应见 `manifest`。报告位于本地临时目录，需留档时另存。
- 深度缺失先查漏建、隐藏和相机。距离相近仍要查屋面朝向、前排是否遮住后排。查看可见 ID 及其父组，找出占错位置的物件。优先改组的位置、尺寸、朝向与连接，再 check。一个组未完成时可先继续搭建其他体块，不要提前验收。
- 统计按单目深度有效区计算，原图无效不等于空地。默认相对深度差超过 10%、法线差超过 25° 时标记可疑像素。它们用于筛查，不代表交付精度。细杆、反光、暗部、深度断层和遮挡边界尤其需要看原图。不可仅因全图均值接近就接受。

## 物理关系

每个区域声明 relations，用持久 ID 或唯一名称。新建物件等 ID 可用后补全计划。独立单体无连接要求时才填空数组。不能只登记容易通过的连接。原图外的物体另从可见机位或独立视角检查，不把它塞进无关的照片框。

- 接触用 `{"kind":"contact","id":"左背撑","with":"坐面"}`。将靠背到背撑、背撑到坐面、每根腿到坐面及地板分别登记。允许镂空时沿实际支承路径检查。重复件逐件验证。
- 净距用 `{"kind":"clearance","id":"左前腿","with":"桌腿","minMeters":0.03}`。示例数值仅演示单位，实际按设计与测量决定。另查朝向、尺寸、接地和非预期相交。原版 contact 按三角面判断，2 cm 内可报接触。核对实际缝隙，不能把容差当成允许悬空的距离。measure 的世界包围盒受旋转影响，局部尺寸另核对变换。
- 逐项核对 check 返回的 gate、各机位及报告。对 omitted 分批核对，旋转物件的包围盒重叠要回查表面和侧视。工具异常单独重试，不能吞掉错误。对关系缺失、意外相交或视线受阻，记下对象 ID、距离、证据和修复动作。同一修订复查通过后再验收。

以下为 run_script 诊断示例。换成实际 ID，按关系清单逐对检查，保留原始返回。若某项报错，分别执行剩余检查并记录缺项。

```js
const results = [];
for (const [id, other] of [["左背撑ID","坐面ID"],["左背撑ID","靠背ID"]]) {
  const m = await chisel.measure({id, to: other});
  const c = await chisel.contact({id, with: other});
  results.push({id, other, m, c});
}
const layout = await chisel.check_layout();
const cameras = await chisel.check_cameras();
return {results, layout, cameras};
```

### Studio 1.11.0 适配器

新组首次有几何时完整读取 get_film_scene_chisel，查看自动 layoutReview。每步修改后仍要显式 check。核对 gate.steps 的实际部件、relations 和 distanceMeters 原始距离，gate.layout 的完整列表、gate.cameras 及 gate.views 的机位集合。原版脚本距离按厘米显示，布局各类只展示前 12 项。自动验收读取完整结果。所有已启用照片及指定辅助机位都参与，不能禁用困难机位来过检。缺深度时保留草稿，未经授权不触发付费。

gate.complete 为假时先补齐检查。正常通过要求 gate.passed 为真。gate.verified 记录程序独立核实的误报。其余偏差不能靠文字 exceptions 放行。只有用户明确要求保留全部剩余偏差且检查完整时，才按当次 gate.issues 逐条核对，将全部对应 issueID 和理由传入 userChoice 的 issueIDs、reason。遇到 USER_CONFIRMATION_REQUIRED 等用户在 Studio 确认后原样重试。禁止替用户确认。编辑、切换、重开后重新 check。

## 进入细节

### 偏差复查

逐区记录机位、组、报告原因、可复核证据、修正动作和前后指标。too_near / too_far 查深度和相对位置，normal_mismatch 查表面朝向及边界，missing 查缺失几何与开口，group_occluded 查实际占位 ID 和遮挡顺序。每批修正后重跑同一组参考与独立视角，回退引入明显退化的修改。区分画幅覆盖、有效深度、交集上的误差和物体轮廓。单机位低中位数、节点数量和手动确认均不能替代复查。

仅在同一修订所有可见偏差都已解决时执行 accept。matched 只填实际核验通过的区域。exceptions 只记录经独立证据核实的误报或用户明确指定的取舍，写清机位、像素或对象 ID 和证据。没有证据的估深误差、白模简化、主观可接受均不能作为理由。未解决时停在 check，继续修正或报告阻塞。没有异常的示例：

```json
{"revision":"REVISION","action":"accept","reviewID":"CHECK_RESULT_ID","matched":["后排长屋顶","前柱"],"note":"各参考机位及侧视已复查，原有遮挡错位已修正。"}
```

验收后才加窗格、栏杆、装饰等细节。复核是 Agent 的责任，不需为了这个本地动作向用户请求批准。切换布景、重连、修订变化或报告过期时重新 check。已验收后若再大改布局，重新提交清单并复核。付费操作仍单独确认。
