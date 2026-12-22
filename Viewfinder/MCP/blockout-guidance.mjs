// Studio planning hints only. Names and IDs below come from the packaged
// Chisel examples, notes and script catalog (checked in blockout-guidance.test).
// Never run a script, read another project or infer a fit from a name alone.
import {isModelNode} from '../Web/ChiselOriginal/assets/agent-groups.mjs';

const props=(id,...pieces)=>({id:'props:'+id,kind:'freeform',pieces});
const tile=id=>({id:'set:'+id,kind:'tile'});
const topics=[
  {
    category:'chair',match:/(?<!长|躺|公园)椅|凳子|吧凳|\b(?:armchairs?|chairs?|stools?)\b/i,
    sections:['Copies','Measuring'],functions:['create_group','contact','duplicate_nodes'],
    queries:['chair','seat','stool'],
    advice:'先做一把独立可编辑的样椅。从侧面检查椅背与座面或支架连接、座面承托和各脚接地。餐椅再从上方核对座面朝桌、椅背朝外及拉出净距。单件通过后按需要整组复制，逐把校正。'
  },
  {
    category:'table',match:/桌(?!布)|茶几|工作台|吧台|\b(?:tables?|desks?|workbenches?)\b/i,
    sections:['Props and clutter','Measuring'],functions:['create_group','contact','place_on'],
    queries:['table','desk'],
    advice:'桌面、支架与脚保留为组内子件。检查桌面下缘与支架接触、各脚接地、腿部净空和桌上物承托。'
  },
  {
    category:'sofa',match:/沙发|软垫|坐垫|靠垫|\b(?:sofas?|couches|couch|cushions?)\b/i,
    sections:['Junctions','Measuring'],functions:['read_shape_params','create_node','contact'],
    queries:['sofa','couch','cushion'],
    advice:'底架、靠背和软垫分件。先看侧面厚度、承托和前后朝向，再按原生形状参数调圆角、鼓度和受压轮廓。'
  },
  {
    category:'person',match:/人物|人体|人偶|行人|人群|铜像|人像|人形雕塑|飞天|\b(?:persons?|people|humans?|figures?|mannequins?|human statues?)\b/i,
    sections:['Organics','Tubes'],functions:['create_curve','measure'],
    advice:'先核对现有人体资产与姿态。自建时按脊柱、肩胯和四肢关节布置变截面曲线，检查肢体连接、重心、承重点和面向。'
  },
  {
    category:'plant',match:/绿植|植物|盆栽|盆景|灌木|绿篱|树|蕨类|棕榈|\b(?:plants?|trees?|bush(?:es)?|shrubs?|hedges?|ferns?|palms?)\b/i,
    sections:['Trees'],functions:['create_tree','update_tree'],
    advice:'按株形选 create_tree 预设，灌木查 Bush，绿篱查 Hedge。按世界尺寸核对株高与冠幅，盆栽的根部要落在盆土上，容器单独检查。'
  },
  {
    category:'planter',match:/花盆|盆栽|盆景|花箱|花钵|\b(?:planters?|plant pots?|potted|flowerpots?)\b/i,
    sections:['Props and clutter'],functions:['get_kit','contact'],
    builtInKits:[props('street-furniture','planter')],
    advice:'先比对街道花箱 planter 与目标容器的口径、高度和轮廓。盆底接承托面，盆沿与植株分别量。'
  },
  {
    category:'opening',match:/窗(?!帘)|(?<!柜|橱|车)门(?!把|锁|牌)|\b(?:doors?|doorways?|windows?|openings?)\b/i,
    sections:['Openings','Walls'],functions:['create_wall','add_opening','update_opening'],
    advice:'沿宿主墙从首点累计 station，以 sill 定下沿。检查门槛与地面、窗台标高、洞口两侧余墙及内外朝向。'
  },
  {
    category:'bay',match:/凸窗|飘窗|\b(?:bay windows?|oriel)\b/i,
    sections:['Openings'],functions:['get_kit','measure'],
    builtInKits:[props('bay-windows','box bay window','canted bay window','bow bay window','oriel window')],
    advice:'按凸出轮廓选候选，核对进深、与墙洞的连接和朝外方向。'
  },
  {
    category:'stairs',match:/楼梯|台阶|阶梯|梯段|踏步|\b(?:stairs?|stairways?|staircases?|steps?)\b/i,
    sections:['Path structures'],functions:['build_along_path','measure'],
    advice:'用 build_along_path 的 stairs。直梯从首级 from 指向上层接点 to，回读 numbers.riser、numbers.tread，检查首末级接地、转向与平台净空。'
  },
  {
    category:'rail',match:/栏杆|扶手(?!椅)|围栏|栅栏|\b(?:railings?|handrails?|fences?)\b/i,
    sections:['Path structures'],functions:['build_along_path','contact'],
    advice:'按用途选 railing 或 fence，坡折处补路径点。检查立柱落点、扶手连续与转角间隙。'
  },
  {
    category:'column',match:/立柱|廊柱|柱子|柱廊|石柱|圆柱|方柱|支柱|\b(?:columns?|pillars?)\b/i,
    sections:['Kitbash','Measuring'],functions:['get_kit','contact'],
    builtInKits:[props('columns','round column','square column','octagonal column')],
    advice:'先比对截面与层高。核对柱脚落点、柱头承梁和列间通行净距。'
  },
  {
    category:'room',match:/房间|室内|客厅|卧室|厨房|墙|地板|楼板|天花板|\b(?:rooms?|interiors?|walls?|ceilings?|floors?)\b/i,
    sections:['Interiors','Walls'],functions:['create_wall','update_wall','set_room_slab'],
    advice:'房间按墙线闭合，先核对内外尺寸基准、转角和墙底标高，再让楼板与墙相接。'
  },
  {
    category:'roof',match:/屋顶|屋面|屋脊|屋檐|檐口|\b(?:roofs?|rooftops?|eaves?)\b/i,
    sections:['Roofs'],functions:['set_room_cap','create_wall'],
    advice:'闭合房间用 set_room_cap，独立棚顶查 create_wall 的 roofOnly。检查檐口承托、坡向、屋脊和交接线。'
  },
  {
    category:'streetProps',match:/长椅|路灯|灯柱|\b(?:benches|bench|lamp ?posts?|street ?lights?)\b/i,
    sections:['Kitbash'],functions:['get_kit','contact'],
    builtInKits:[props('street-furniture','bench','lamp post')],
    advice:'沿路缘核对朝向和脚座接地，检查行人通道净宽。'
  },
  {
    category:'street',match:/街道|街区|街网|广场|\b(?:streets?|plazas?)\b/i,
    sections:['Tiled layouts'],functions:['street_layout','wfc_layout','get_kit'],
    builtInKits:[tile('streets'),tile('plaza')],
    advice:'先对比路网走向和格距，按目标查街道或广场拼块。检查路口连续、立面朝街及入口通行。'
  },
  {
    category:'cloth',match:/窗帘|桌布|帷幔|布幔|\b(?:curtains?|tablecloths?|drapes?)\b/i,
    sections:['Cloth'],functions:['drape_cloth'],
    advice:'先定固定点和承托面，再检查垂坠方向、下缘离地及与邻近表面的穿插。'
  }
];
const generic={
  category:'other',sections:['Reference to tools','Measuring'],functions:['measure','contact'],
  advice:'按轮廓和支撑方式比对现有对象、套件与原生工具。先核实世界尺寸、接点和正面朝向，再补缺少的结构。'
};

function normalize(value){
  return String(value??'').normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_\d]+/g,' ').trim();
}

export function modelingGuidance(regions,nodes=[],previousCategories=[]){
  const labelsByTopic=new Map();
  for(const item of regions){
    const {label,group}=typeof item==='string'?{label:item}:item;
    const name=normalize(label)+' '+normalize(group);
    const matches=topics.filter(t=>t.match.test(name));
    for(const topic of matches.length?matches:[generic]){
      if(!labelsByTopic.has(topic))labelsByTopic.set(topic,new Set());
      labelsByTopic.get(topic).add(label);
    }
  }
  const previous=new Set(previousCategories);
  const categories=[],suggestions=[];
  for(const [topic,labels] of labelsByTopic){
    const {category,match,builtInKits=[],...details}=topic;
    categories.push(category);
    if(previous.has(category))continue;
    // Return one example per repeated name and kind, preserving a real ID.
    const candidates=new Map();
    for(const node of nodes){
      const {id,name,kind}=node;
      if(!name||(kind!=='group'&&!isModelNode(node)))continue;
      const normalized=normalize(name);
      if(!(match?match.test(normalized):labels.has(name)))continue;
      const key=kind+' '+normalized;
      const found=candidates.get(key);
      if(found)found.count=(found.count??1)+1;
      else candidates.set(key,{id,name,kind});
    }
    suggestions.push({category,labels:[...labels],...details,builtInKits,sceneCandidates:[...candidates.values()]});
  }
  return {categories,suggestions,...suggestions.length&&{
    usage:'sceneCandidates 按本场景名称初筛，同名或仅编号不同的同类节点列举一例。builtInKits 来自随包示例。按需用 search_kits 分查关键词和 mine，get_kit 核对构件，再同尺度比对。章节用 read_design_note 的 section 查，签名用 chisel_guide 的 functions 查。'
  }};
}
