# 可直接套用的搭景操作

示例中的场景 ID、`REVISION` 和尺寸需换成本次读取的真实值。编辑数组传给 `edit_film_scene_chisel` 的 `operations`，同时传最新顶层 `revision`。同批可用 `@ref`，另一批先读回持久 ID。

## 任务准备

Studio 传 `{"mode":"photo","cameraID":"05","revision":"REVISION"}`，用活动机位 ID 替换示例。辅助原图用 get_film_scene_alignment_sources 传 frameNumbers 和最新 revision。缺少深度时按 Studio 提示报价，在应用内完成估深。

外部参考先用 `add_film_scene_photo` 导入，核对裁切、估深结果和新机位，再按上文读取同源数据。

纯文字任务先传 `{"mode":"text","revision":"REVISION"}`。只借风格的任务用 `style`。创建模型前检查返回的 `ready` 和当前任务归属。

照片任务在创建分组前先用 `review_film_scene_blockout` 的 source 和 plan，粗模完成后 check，修正并 accept 后进入精修。见[从原图校准布局](review.md)。

## 参考照片中有一道开口后墙和一根前柱

假设这张照片的初始估计为宽 6 m 的后墙，柱子离地接触点在世界原点，机高约 1.6 m。以下示例演示创建墙和开口，并粗摆一台机位。已有原始机位时沿用其内外参；此处数值仅作演示。

```json
[
  {"action":"createGroup","ref":"temple","name":"神庙主体"},
  {"action":"addWall","parentID":"@temple","ref":"wall","name":"神庙后墙","position":[0,0,-4],"points":[[-3,0,0],[3,0,0]],"height":3.5,"thickness":0.24},
  {"action":"addOpening","wallID":"@wall","name":"后墙中央门洞","station":3,"width":1.3,"height":2.2,"sill":0,"door":true},
  {"action":"addPrimitive","parentID":"@temple","ref":"frontColumn","name":"左前柱","shape":"cylinder","position":[0,1.5,0]},
  {"action":"addCamera","ref":"frontShot","name":"神庙正面","position":[0,1.6,8],"target":[0,1.5,0],"fov":42}
]
```

场景坐标 Y 向上，世界位置和墙中心线单位均为米。墙的点在墙自身的 XZ 平面中，门洞中心沿墙线从起点量取。检查返回的 `refs` 并读取实际物体。基本体的尺寸和形状参数应按机位核对。

## 精修同一根柱

读取目标节点，确认是可转换的原生形状及其父级锁定状态。假设已确定需要高 3 m、直径 0.56 m 的石柱，原轴心位于柱身高度中心，节点缩放为单位倍率。源程序用 Z 向上，几何范围为 −1.5 至 +1.5 m，在上述高度与轴心条件下，柱脚位于本地 Y = −1.5 m。若原轴心位于柱脚，使用从 0 到 H 的范围。

```json
[
  {"action":"updateProcedural","id":"COLUMN_ID","convertPrimitive":true,"parameters":{"H":3,"R":0.28,"capWidth":0.82},"source":"units(\"m\")\nbase = box(0.82,0.82,0.2,z0=-H/2)\nshaft = cyl(R,H-0.4,segs=32,z0=-H/2+0.2)\ncap = box(capWidth,capWidth,0.2,z0=H/2-0.2)"}
]
```

这次求值保留柱的场景节点 ID。部件键是 `base`、`shaft`、`cap`。名称用于源数据中的部件匹配；`updateNode.id` 使用场景节点 ID。

## 重开场景后继续修改

重开同一工程及场景，用 `get_film_scene_chisel` 重新获取 `COLUMN_ID`、它的变换和 `procedural`。确认参数中存在 `capWidth`，保留创作者后来手动移动的柱子，只把柱头宽度改成 0.9 m。底座和柱身继续使用原尺寸。

```json
[
  {"action":"updateProcedural","id":"COLUMN_ID","parameters":{"capWidth":0.9}}
]
```

完成后比对节点 ID、父级、位置旋转缩放、部件键和局部边界。撤销和重做各自单独提交 `[{"action":"undo"}]` 或 `[{"action":"redo"}]`。

## 柱子分组及阵列

先创建祭坛柱廊组，把已有柱子移入该组，再复制和排列。这里明确需要改变原柱的位置。创作者要保留原柱时，把阵列成员都设为副本。

```json
[
  {"action":"createGroup","ref":"portico","name":"祭坛柱廊"},
  {"action":"reparentNode","id":"COLUMN_ID","parentID":"@portico"},
  {"action":"duplicateNode","id":"COLUMN_ID","name":"柱 02","ref":"col2"},
  {"action":"duplicateNode","id":"COLUMN_ID","name":"柱 03","ref":"col3"},
  {"action":"duplicateNode","id":"COLUMN_ID","name":"柱 04","ref":"col4"},
  {"action":"arrange","ids":["COLUMN_ID","@col2","@col3","@col4"],"layout":"circle","center":[0,1.5,-2],"radius":3,"facing":"center"}
]
```

## 同机位核对

将下列对象作为 `capture_film_scene_camera_layers` 的参数。相机 ID 必须属于当前场景。

```json
{"revision":"REVISION","cameraID":"FRONT_CAMERA_ID","width":1280,"height":720}
```

打开 `manifest`，根据其中 `files` 表定位同目录的 RGB 预览、有效遮罩、深度和 ID 图。深度数据按行从左上角排列，每像素 4 字节，little-endian float32，表示沿相机光轴的米数，无效处为 0。`idMap` 以 `#rrggbb` 为键映射场景节点。取一个柱身像素，先读有效遮罩，再查 ID，最后比较参考图上同坐标的轮廓和深度。可见部位的 ID 应对应柱子，前景挡住柱子处应对应前景。原图尺度未知时优先核对轮廓和遮挡。

镜头、投影尺寸、`revision` 和节点 ID 应与本轮提交匹配。留存结果时复制所需文件及 manifest 至交付目录。
