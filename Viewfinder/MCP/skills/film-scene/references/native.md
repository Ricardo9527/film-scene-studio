# Studio 中的 Chisel 原生编辑

从 `get_film_scene_service_status` 检查版本与适配器。服务状态提供 `adapter.chiselActions`、`controlActions` 和 `controlSections`。正在运行的旧进程若缺少新动作，重新连接对应试用包的 MCP。保持同一工程和场景，用最新顶层 revision。

## 先读，再定位

1. `get_film_scene_chisel` 可用 `{"selectedOnly":true}` 或 `{"nodeIDs":["…"]}`。再看 `shapeParameters`、`construction`、`modeling`、`lens`。为空时检查模式、隐藏和锁定来源。
2. `get_film_scene_chisel_controls` 的 section 缺省为 summary。properties 给出当前选中对象的属性 key 与范围，modeling 是新建时默认形状与预设目录。viewport 包含投影、当前观察姿态和有效设置。scene 列出层级和菜单，look 列出当前风格及可调项。picture 包含提示词、机位、版本、可用成图、预计费用与阻塞原因。video 在视频模式下返回实时轨道行 ID、帧与选择状态。
3. `edit_film_scene_chisel` 接收 revision 与 operations 数组。批内以 ref 命名，再以 @ref 引用。每批可整体撤销。参数名按返回的 key，距离米、角度度、百分比用小数，切换项使用 options 中的值。主轴与副轴按当前 writes 映射，勿给同一轴两次赋值。修改实例参数会作用到关联源，先确认范围。

```json
[
  {"action":"setShapeParameters","id":"BOX_ID","parameters":{"majorAxisFillet":0.09,"minorAxisFillet":0.04,"thickness":0.065,"taper":0.12,"bulge":0.11,"lean":4,"shading":"Hard"}}
]
```

```json
[
  {"action":"createGroup","ref":"hall","name":"内殿主体"},
  {"action":"addRoom","parentID":"@hall","name":"内殿","ref":"room","points":[[-3,0,2],[3,0,2],[3,0,-2],[-3,0,-2]],"height":3},
  {"action":"addOpening","ref":"window","wallID":"@room","station":3,"width":1.1,"height":1.2,"sill":0.8},
  {"action":"setOpeningParameters","id":"@window","profile":"roundedArch","archFields":[{"key":"sweep","numberValue":150}],"frame":{"width":0.08}},
  {"action":"setRoofParameters","id":"@room","preset":"Gable","pitch":0.65}
]
```

房间、墙、独立屋顶均可能是 wall 节点。看 construction.type 区分，points 为局部米，station 沿宿主中心线累计。新增曲线点可用 afterID。先读取并保留原有地貌、印章和路径依赖，替换列表前确认影响范围。布尔先分组再设角色。镜像、径向重复与散布由来源控制，复制可独立编辑，实例共享来源。方向关键帧用 setPathDirectionKey，普通标量用 setPathKey。

## 原生面板

`control_film_scene_chisel` 接收 revision 和一个 operation。以下分别是 operation 示例。按实际选区、版本与路径替换 ID，每次操作后重新读状态。

```json
{"action":"select","ids":["BOX_ID"]}
```

```json
{"action":"property","ids":["BOX_ID"],"key":"shapeParams/size","axis":0,"value":2.5}
```

```json
{"action":"viewSetting","key":"setting.gizmo.gizmoSpace.local"}
```

```json
{"action":"picture","iterationID":"ITERATION_ID","key":"adherence","value":50}
```

```json
{"action":"look","key":"grade.exposure","value":1.2}
```

```json
{"action":"timeline","pathID":"PATH_ID","key":"keyAt","rowID":"fov","value":12}
```

- properties 使用本次查询的完整选区，axis 从零开始。优先使用专用批量动作。自绘字段根据 custom 类型设置。选择、视口、播放和 Look 的撤销行为与 App 相同。
- 视口设置只传当前列出的 key。开关必须给目标 on，选择项按返回的完整 ID。自由取景 moveView 用世界位置、目标及可选 fov、roll。图像、LUT 只读用户指定的本地文件。导出沿用原生保存界面，等待实际落盘再报告。
- 准备图片渲染前给出机位和积分预估，使用 prepareImageRender 的 all、empty 或 camera。该动作只开启原生倒计时，不能通过重复请求确认。未开启费用确认时拒绝。cancelPreparation 可取消。额外的云端任务、账号、系统权限和任意脚本不经本地控件入口开放。
