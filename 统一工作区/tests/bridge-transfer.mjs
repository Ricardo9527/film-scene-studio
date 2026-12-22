// Offline WebKit protocol checks. Each simulated host owns only its transfers.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from './model-run.mjs'
const {attachStudio,connect,download}=await bundle("export {attachStudio,connect,download} from '../host/bridge.js'")
const block=768*1024
const meta=bytes=>({size:bytes.length,count:Math.ceil(bytes.length/block)})
const part=(bytes,i)=>bytes.subarray(i*block,(i+1)*block).toString('base64')
test('原生与旧版 WebKit 编码都只处理当前分片的视图范围和尾字节',async()=>{
 const {base64}=await bundle("export {base64} from '../work/resources.js'")
 let calls=0
 class NativeBytes extends Uint8Array{
   toBase64(){ calls++;return Buffer.from(this).toString('base64') }
 }
 class LegacyBytes extends Uint8Array{ get toBase64(){return undefined} }
 const data=Buffer.alloc(block+9)
 for(let i=0;i<data.length;i++)data[i]=i%251
 for(const size of [0,1,2,0x6001,block-1,block]){
   const expected=data.subarray(3,3+size).toString('base64')
   for(const Type of [NativeBytes,LegacyBytes,Uint8Array]){
     assert.equal(base64(new Type(data.buffer,data.byteOffset+3,size)),expected)
   }
 }
 assert.equal(calls,6)
})

const noop=()=>{}
async function fixture(handler,load={kind:'sample'}){
 const events=[],notices=[],S={id:'scene',name:'来源',cams:[],paths:[],photoPose:{}}
 const project={id:'project',name:'测试',scenes:{scene:S},current:'scene'}
 const api={project,S,U:{},thumbs:new Map(),startFlow:noop,toastMsg:m=>notices.push(m)}
 globalThis.document={documentElement:{classList:{toggle:noop}}}
 globalThis.window={filmStudio:true,webkit:{messageHandlers:{workspace:{postMessage:async m=>{
   events.push(m)
   if(m.op==='load')return load
   if(m.op==='begin')return 'upload'
   if(m.op==='part')return true
   return handler(m,api)
 }}}}}
 attachStudio(api)
 await connect(api,{})
 api.persistAtlas=async()=>true
 return {api,project,notices,events,ops:op=>events.filter(m=>m.op===op)}
}

test('后台返回的 ZIP 字节按视图边界发送，不复制成整包 Blob',async()=>{
 const {ops}=await fixture(()=>true)
 const bytes=Buffer.alloc(2*block+8,0x52)
 bytes[3]=0;bytes[block+3]=127;bytes[2*block+3]=255
 const view=bytes.subarray(3,-4)
 await download(view,'test.zip')
 const parts=ops('part')
 assert.equal(ops('begin')[0].size,view.byteLength)
 assert.equal(parts.length,3)
 assert.deepEqual(Buffer.concat(parts.map(m=>Buffer.from(m.bytes,'base64'))),view)
 assert.equal(ops('discard').length,1)
})

test('清理持续失败只附上同场景的旧操作编号，授权和请求参数不变',async()=>{
 const {api,project,ops}=await fixture(m=>{
   if(m.op==='status')return {configured:true}
   if(m.op==='atlas'){
     const packet=JSON.parse(Buffer.from(ops('part').at(-1).bytes,'base64'))
     if(packet.action==='release')throw Error('只读目录')
     assert.deepEqual(packet.savedOperations,['previous'])
     assert.deepEqual(packet.body,{prompt:'test'})
     assert.equal(packet.approval,'ok')
     return {id:'new'}
   }
   return true
 })
 project.atlasReleases=[{scene:'scene',operation:'previous'},{scene:'other',operation:'elsewhere'}]
 const result=await api.atlas({action:'submit',body:{prompt:'test'}},{approval:'ok'})
 assert.equal(result.id,'new')
 assert.equal(project.atlasReleases.length,2)
 assert.equal(ops('atlas').length,3)
})

test('空文件和整块导出不多发一片，跨块摄取按原顺序还原',async()=>{
 for(const n of [0,block,2*block,2*block+1]){
   const data=Buffer.alloc(n,0xab)
   const {api,ops}=await fixture(({op,i})=>{
     if(op==='pickFiles')return [{token:'file',name:'frame.png',type:'image/png',...meta(data)}]
     if(op==='pickedPart')return part(data,i)
     return true
   })
   await download(new Blob([data]),'frame.png')
   const parts=ops('part')
   assert.equal(parts.length,meta(data).count)
   assert.deepEqual(Buffer.concat(parts.map(m=>Buffer.from(m.bytes,'base64'))),data)
   assert.equal(ops('discard').length,1)
   const [picked]=await api.pickFiles('.png')
   assert.equal(picked.size,n)
   assert.deepEqual(Buffer.from(await picked.arrayBuffer()),data)
   assert.equal(ops('pickedDone').length,1)
 }
})

test('JSON 跨片汉字在改图、Seedream、Atlas 三条回路均完整，上传和回执各释放一次',async()=>{
 const value={bytes:'a'.repeat(block-11)+'照片',assetCache:{rgb:'token'}}
 const data=Buffer.from(JSON.stringify(value))
 assert.equal(data[block-1],Buffer.from('照')[0])
 for(const op of ['editHandoff','seedreamGenerate','atlas']){
   const {api,ops,events}=await fixture(m=>{
     if(m.op===op)return {stream:'reply',...meta(data)}
     if(m.op==='readAtlas')return part(data,m.i)
     return true
   })
   const result=await (op==='editHandoff'?api.editTransfer({action:'poll'}):op==='atlas'?
      api.atlas({action:'output',asset:'asset',operation:'test'}):api.seedream.generate({},api.project,api.S))
   assert.equal(result.bytes,value.bytes)
   assert.deepEqual(ops('readAtlas').map(m=>[m.token,m.i]),[['reply',0],['reply',1]])
   assert.deepEqual(ops('discardAtlas'),[{op:'discardAtlas',token:'reply'}])
   assert.deepEqual(ops('discard'),[{op:'discard',token:'upload'}])
   assert.ok(events.indexOf(ops('discard')[0])<events.indexOf(ops('readAtlas')[0]))
   assert.equal(events.at(-1).op,'discardAtlas')
   assert.equal(api.project.atlasAssetCache?.rgb,op==='atlas'?'token':undefined)
 }
})

for(const issue of ['空流','错误数量','坏编码','截断首片','截断尾片','无效 JSON','读取中断','上传清理失败']){
 test(issue+'时丢弃对应回执，不合并缓存',async()=>{
   const data=Buffer.from(JSON.stringify({bytes:'x'.repeat(block),assetCache:{rgb:'bad'}}))
   const {api,ops}=await fixture(m=>{
     if(m.op==='atlas')return {stream:'reply',...meta(data),...(issue==='空流'?{size:0,count:0}:issue==='错误数量'?{count:-1}:{})}
     if(m.op==='discard'&&issue==='上传清理失败')throw Error('discard failed')
     if(m.op==='readAtlas'){
       if(issue==='读取中断'&&m.i===1)throw Error('interrupted')
       if(issue==='坏编码')return '%%%!'
       if(issue==='截断首片'&&!m.i||issue==='截断尾片'&&m.i)return 'YQ=='
       if(issue==='无效 JSON')data[0]=33
       return part(data,m.i)
     }
     return true
   })
   await assert.rejects(api.atlas({action:'output',asset:'a',operation:'op'}))
   assert.deepEqual(ops('discardAtlas'),[{op:'discardAtlas',token:'reply'}])
   assert.equal(api.project.atlasAssetCache,undefined)
 })
}

test('同 ID 新工程在读取途中替换，立即停止读后续块并释放旧流',async()=>{
 const data=Buffer.from(JSON.stringify({bytes:'a'.repeat(block),assetCache:{rgb:'bad'}}))
 const {api,project,ops}=await fixture((m,a)=>{
   if(m.op==='atlas')return {stream:'old',...meta(data)}
   if(m.op==='readAtlas'){a.project=structuredClone(a.project);return part(data,m.i)}
   return true
 })
 await assert.rejects(api.atlas({action:'output',asset:'a',operation:'op'}),/原工程已关闭/)
 assert.equal(ops('readAtlas').length,1)
 assert.deepEqual(ops('discardAtlas'),[{op:'discardAtlas',token:'old'}])
 assert.equal(api.project.atlasAssetCache,undefined)
 assert.equal(project.atlasAssetCache,undefined)
})

test('Atlas 允许在同工程切场景，改图和 Seedream 在切场景时停止读流',async()=>{
 for(const op of ['atlas','seedreamGenerate','editHandoff']){
   const {api,ops}=await fixture((m,a)=>{
     if(m.op===op)return {stream:'reply',count:1}
     if(m.op==='readAtlas'){a.S={...a.S};return btoa('{"bytes":"ok"}')}
     return true
   })
   if(op==='atlas')assert.equal((await api.atlas({action:'output',asset:'a',operation:'op'})).bytes,'ok')
   else await assert.rejects(op==='editHandoff'?api.editTransfer({action:'poll'}):api.seedream.generate({},api.project,api.S),/场景已切换/)
   assert.equal(ops('discardAtlas').length,1)
 }
})

test('工程中途读取失败，释放输入且不进入存档解析',async()=>{
 const events=[]
 await assert.rejects(fixture(({op,i})=>{
   events.push(op)
   if(op==='read')return i?'AQ==':Buffer.alloc(block).toString('base64')
   return true
 },{kind:'archive',count:2,size:block+3}),/分片长度/)
 assert.deepEqual(events,['read','read','release'])
})

test('任一文件截断仍等另一文件读完再释放所有选择令牌',async()=>{
 const data=Buffer.alloc(block+1,7)
 const {api,events,ops}=await fixture(m=>{
   if(m.op==='pickFiles')return ['a','b'].map(token=>({token,name:token+'.png',type:'image/png',...meta(data)}))
   if(m.op==='pickedPart')return m.token==='a'?'YQ==':part(data,m.i)
   return true
 })
 await assert.rejects(api.pickFiles('.png',true),/重新选择/)
 assert.deepEqual(ops('pickedDone').map(m=>m.token),['a','b'])
 assert.deepEqual(events.slice(-3).map(m=>m.op),['pickedPart','pickedDone','pickedDone'])
})

test('非分片改图回执保留原样，无需读取或释放不存在的流',async()=>{
 const ticket={taskID:'draft',opened:true}
 const {api,ops}=await fixture(m=>m.op==='editHandoff'?ticket:true)
 assert.equal(await api.editTransfer({action:'open'}),ticket)
 assert.equal(ops('discard').length,1)
 assert.equal(ops('readAtlas').length+ops('discardAtlas').length,0)
})
