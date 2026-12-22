# 复用其他布景的构件

适用于 Film Scene Studio。以实际连接的 chisel_guide 和工程范围为准。先读服务状态、当前工程和活动场景。以下脚本分别作为 `run_script` 的 code，每次使用最新顶层 revision。

## 内置候选

1. 按需求列出物件、主要轮廓、结构和目标尺寸。先在 run_script 调用 `await chisel.search_kits({type:"freeform"})` 和 `await chisel.search_kits({type:"tile"})`，查看 more。未列全时按类别、英文名称、同义词和标签分查。用 `await chisel.get_kit({id})` 核对实际 pieces 与用途。一次关键词未命中不能排除现成构件。内置库和用户工程分别查，隔离副本的 mine 清单不能代表原工程。
2. 用 chisel_guide 核对原生预设与生成器。活体植物优先查 create_tree 和 update_tree；花盆与植株分别核对。桌椅先看成品的支承、靠背、座面、腿与朝向。示例画面需确认底层资产可用和可编辑。
3. 先读参数和尺寸，对可能匹配的候选在隔离副本中按同尺度、同视角对照轮廓、接地、遮挡、支撑和可编辑性。核实局部坐标与世界坐标、父级缩放、生成器实际边界和重开表现。修改后再次比对。优先采用可调整匹配的成品，只有确认差异后才自建缺少的部分，试件不混入交付工程。
4. 在计划或随附检查记录中按类别简记来源、候选、实测差异、采用项与需补的部分。检索失败和样式不符分开记录。未做比对不得将「不像」写作弃用依据。不要为此添加界面说明或要求用户逐件确认。

## 找到来源

输入已保存的模型名称。指定 `mine` 优先查本地，省略时也能找到原版内置示例。先看已有结果，名称不清时再查清单。

```js
return await chisel.search_kits({source:'mine',query:'喷泉'});
```

```js
return await chisel.list_project_kits({});
```

范围包括同工程其他已保存的 Chisel 布景，以及当前 App 项目目录内的其他本地工程。当前布景中的对象直接查询即可。常用来源为 Forma 程序化节点、套件中的自包含模型和可独立移植的原生节点。原始街网、铺排规则、照片、相机和渲染历史留在源布景。工程和布景可重名，按清单里的 scene ID 与构件名选取。对已变更、丢失或无法确认的来源重新查询，避免按名称猜测。

## 放置和改参

```js
const court = await chisel.create_group({name:'喷泉庭院'});
const part = await chisel.import_kit_piece({scene:'填入 scene ID',name:'八角喷泉'});
const placed = await chisel.place_kit({parentId:court.id,name:part.name,at:[[0,0,0],[12,0,0]]});
return {name:part.name,ids:placed.ids};
```

使用导入结果里的实际名称，避免同名覆盖。按返回 ID 读取 `get_film_scene_chisel` 的 nodeIDs 子集，核对对应的 `procedural.parameters`、`parts` 和局部边界。只改目标副本，使用 `edit_film_scene_chisel` 传入 `updateProcedural` 及实际存在的参数。普通网格没有建模源。优先选可独立移植的单件和原生组。FBX、外链资产、脚本型 Kit 配方、关联实例及包含外部模型的混合组暂不支持。跨场景放置原生组合用 at 或 placements 变换，暂不支持 onto。导入和摆放是不同步骤，遇错先检查目标场景与已导入列表，再补做缺少的一步。

## 试用复核

把 `review:true` 和最终一次查场景合并。若只需复核数据可带 `nodeIDs:[]`，候选仍按全景统计。常规调用无需携带。

- `calls` 和 `callsByTool` 是本次 Chisel 绑定期间已到达 App 的布景工具调用，含最后这次读取及失败。脚本中的子调用不重复计入。服务发现、工程查询、客户端校验失败和云端任务不在其中。换景或重开时重新计数。
- `failed`、`failuresByTool` 和 `partialScriptErrors` 用于回看失败与部分写入。用户取消或测试性拒绝也可能计入，结合实际任务判断。
- `nativeActions` 是已成功提交的原生编辑动作数。累计 `serviceMs` 包括等待时间和可能并发的请求，不能代替建模用时。
- `formaCandidates` 只列出同一引擎版本和相同建模源的多个独立对象，给出对象 ID 与参数组合数。重复使用可以提示复用机会，不能单独证明节省时间。检查是否已经有同等构件，再判断是沿用、改进、待验证还是仅保留在原场景。

## 本场复盘

Studio 的 get_film_scene_chisel 在 review:true 时返回 review.reuseCandidates 和 formaCandidates。前者只筛选组内局部变换、参数和基本形状相符的多件原生组，后者按程序来源聚合。复核同尺度样件、连接与适用范围，在另一场景验证后再建议沉淀。重复出现不会自动入库或改写偏好。
