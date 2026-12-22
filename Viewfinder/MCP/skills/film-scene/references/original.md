# 原版 Chisel 工具

Studio 统一工作区直接使用当前场景。先确认连接、当前工程和布景。

| 入口 | 用途 |
|---|---|
| `get_scene`、`check_view`、`check_edits` | 读取场景、当前视角、用户和 Agent 的近期编辑 |
| `capture` | 读白模图，可传 camera 或 view |
| `read_design_note` | 无参数给出目录，传 section 读取一章 |
| `chisel_guide` | 无参数查看原版简表，传 functions 数组获取目标签名 |
| `run_script` | 传 code 和 revision，运行原版 QuickJS 异步脚本 |
| `answer_errand` | 按返回的待办 ID 和 schema 提供回答，再原样执行原请求 |
| `download` | 从当前场景导出到系统临时目录，以返回的 file 路径为准 |
| `set_plan` | 给当前布景设置步骤，不产生付款授权 |
| `ask_user` | 在布景中显示选择面板，等待本人选择或取消 |
| `propose_memory` | 用户原话须能从当前布景内的回复核对，显示保存范围和内容，由本人确认 |
| `read_attachment` | 通过当前会话已有的附件 ID 读取，无法替代任意文件读取 |
| `export_chat` | 返回本次布景连接的调用记录，不采集其他应用的聊天 |

## 使用方法

脚本、计划、回答待办、向用户提问及提议记忆都要传入刚读到的顶层 revision。每次调用都检查 isError 和返回的新修订。脚本可能在抛出错误前已修改场景，先用 get_scene、check_edits 和 capture 查看再补做。已有的 edit_film_scene_chisel 继续接受原子批量编辑。切换场景后重新读取上下文。

查设计方法时，先传 `{"section":"Reference depth"}` 给 read_design_note。按词搜索则把以下代码交给 run_script，使用英文关键词。

```js
return await chisel.search_notes({query:'gothic arch'});
```

选取套件和布局前先查能用的模型与参数。用同一脚本内的结果继续操作。

```js
const kits = await chisel.search_kits({query:'streets'});
return kits;
```

```js
const district = await chisel.create_group({name:'北街街屋'});
const block = await chisel.create_node({parentId:district.id,
  kind:'box',name:'House mass',position:[0,3,0],params:{width:6,height:6,depth:6}
});
const layout = await chisel.street_layout({parentId:district.id,
  areas:[{min:[-48,-48],max:[48,48],pattern:'radial',spacing:24,innerRadius:14,rings:2,spokes:6}],
  districts:[{name:'Town',fill:'lots',node:block.id,lot:[10,10]}],roadWidth:4,seed:41
});
return {count:layout.ids.length,check:await chisel.check_layout()};
```

## 边界

原版外部入口与脚本的函数表有重叠。网页说明中的频道、浏览器账号、费用和计时按当时的网页环境编写。Film Scene 使用自己的会话、修订和文件路径。导出不接受传输地址。脚本不开放宿主 JavaScript、任意网络访问、真实地理数据下载或付费操作。先用独立的 prepare_film_scene_blockout 完成任务准备。原版 read_reference_depth 不会直接联网，照片模式由原生服务核验估深与相机。跨布景的本地构件按[构件说明](kits.md)取用。现有相机白模深度可用 capture_film_scene_camera_layers。没有原版附件时可以读取当前场景的已保存图片，先查 get_iterations，再按版本和相机调用 read_iteration_image。
