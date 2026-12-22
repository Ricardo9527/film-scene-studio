---
name: film-scene
description: 用 Film Scene Studio 和 film_scene MCP 操作当前工程。适用于三维白模、按照片搭景、Forma、机位与运镜、局部改图、拍摄和验收。软件开发、MCP 安装、产品讨论、Film Space 和一般图像生成不触发。
---

# Film Scene Studio

只用 `film_scene` 连接。先调 `get_film_scene_service_status`，检查运行实例、`studio` 标识、适配器和版本提示。再用 `get_film_scene_project` 核对当前工程、场景、活动机位和就绪状态。版本警告时重连核对。尊重已有编辑、选区和锁定项，默认在当前工程继续。切换工程或修订过期时先重读。每批写入用最新顶层 `revision`。

## 按任务读取随包资料

- 建模与布局复核先读服务状态中的 `adapter.workflow`。在第一个物件之前调用 `prepare_film_scene_blockout`。照片还原先复用同源同裁切的 cameraID、EXR 和标定，缺失时先完成估深。就绪后看原图，登记主辅机位、物体与接触关系。文字或仅借风格选相应模式。
- 先核对可复用资产和内置构件。先建语义组，再在组内建可编辑部件。核实一个样件再复制。按真实构造、比例与支撑建模。从原机位、侧后、俯视和近景复核白模，纠偏复测。按随包流程验收，报告缺口和推定部分。
- 局部改图读 `adapter.localEditWorkflow`，通过 `get_film_scene_edit_source` 取得原图和任务。用户确认采用后再回传。
- 调机位、运镜或拍摄时读取当前工程和工具定义，先核对目标，保留未指定的相机和轨迹。查设计细节用 `read_design_note` 或 `adapter.handbook`，脚本签名用 `chisel_guide`。

付费步骤先报价，取得本次授权再提交。结果不明时查任务状态，避免重复扣费。
