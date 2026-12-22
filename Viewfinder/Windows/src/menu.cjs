'use strict'
const path=require('node:path')

function template({recent,run,selected,clearRecent}) {
  const sep={type:'separator'}
  const item=(label,code,keys)=>({label,click:()=>run(code),...(keys?{accelerator:keys,registerAccelerator:false}:{})})
  const submenu=(label,items)=>({label,submenu:items})
  const history=recent.length ? recent.map(({path:file})=>({
    label:path.parse(file).name.replaceAll('&','&&'),sublabel:file,click:()=>selected(file)
  })) : [{label:'暂无最近工程',enabled:false}]
  return [
    submenu('文件',[
      item('新建工程','newProject','Ctrl+N'),item('打开工程…','openProject','Ctrl+O'),
      submenu('打开最近工程',[...history,sep,{label:'清除菜单',click:clearRecent}]),
      sep,item('保存统一工作区','saveProject','Ctrl+S'),item('另存工程副本…','saveCopy','Ctrl+Shift+S'),
      item('在资源管理器中显示工程','revealProject'),item('打开备份文件夹','pr:backupFolder'),
      sep,item('导入照片或空间参考…','pr:import','Ctrl+I'),item('文字生图…','job:textStart'),
      item('导入模型或图纸…','md:import'),item('导入相机路径…','pr:path'),
      item('导出…','pr:export'),item('导出布景与机位…','md:exportChisel'),
      sep,item('设置…','preferences','Ctrl+,'),item('Atlas 消耗记录','history'),sep,{label:'关闭',role:'close'}
    ]),
    submenu('编辑',[
      item('撤销','undo','Ctrl+Z'),item('重做','redo','Ctrl+Shift+Z'),sep,
      {role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'},
      sep,item('全选场景物体','md:selectAll'),item('回放场景编辑…','pr:replay')
    ]),
    submenu('场景',[
      item('切换场景','pr:home'),item('新建场景…','pr:new'),item('复制场景…','pr:clone'),
      item('重命名场景…','pr:rename'),item('删除场景…','pr:delete'),sep,
      item('新建运镜…','moNew'),item('自动布置机位…','st:auto')
    ]),
    submenu('视图',[
      item('聚焦所选对象','focus'),item('显示全部','overview','Ctrl+0'),item('重置视角','resetView'),
      item('切换取景框','vw:framing'),sep,item('显示或隐藏左栏','toggleLeft'),item('显示或隐藏右栏','toggleRight'),
      item('显示或隐藏底栏','collapse'),item('切换专注视图','full')
    ]),
    submenu('窗口',[
      {role:'minimize',label:'最小化'},{role:'zoom',label:'缩放'},sep,
      item('工程素材库…','lib:browse'),item('后台任务…','job:jobs'),item('工程生成记录…','job:usage')
    ]),
    submenu('帮助',[
      item('搜索命令…','pr:commands','Ctrl+K'),item('帮助与快捷键…','pr:help'),sep,
      item('打开竹林茶楼示例','example'),item('在空场景载入光廊示例','pr:example')
    ])
  ]
}
module.exports={template}
