import assert from 'node:assert/strict'
import {createHistory} from '../work/history.js'
const A={id:'night',next:6,cams:[{id:'05',name:'茶楼',identity:'a',asset:'v01'}]},B={id:'day',next:6,cams:[{id:'05',name:'茶楼',identity:'b',asset:'v02'}]}
const p={id:'tea',favorites:[],hidden:[],scenes:{night:A,day:B}}
const h=createHistory(()=>p)
h.remember('rename',A);A.cams[0].name='夜色';h.finish()
h.remember('star',B,'favorites');p.favorites.push('v02');h.finish()
A.cams[0].asset='v03';A.cams.push({id:'06',identity:'c',name:'后加的机位'})
let next=h.step(true,A).data
assert.equal(next.cams[0].name,'茶楼');assert.equal(next.cams[0].asset,'v03');assert.equal(next.cams[1].identity,'c');assert.equal(next.next,7)
assert.deepEqual(p.favorites,['v02'])
assert(h.can(false,A));h.remember('paste',A);assert(!h.can(false,A))
h.finish();p.favorites.push('v03');h.step(true,B)
assert.deepEqual(p.favorites,['v03'])
console.log('通过：跨场景撤销、同号机位、晚到任务、收藏范围与粘贴后重做栈')
let t={id:'new',cams:[{identity:'x',id:'05',enabled:true}],movie:false,paths:[{id:1,t:0}]}
p.scenes.new=t
h.remember('切换显隐',t);t.cams[0].enabled=false
await Promise.resolve()
t.movie=true;t.paths[0].t=70
let {data}=h.step(true,t)
assert(data.cams[0].enabled&&data.movie&&data.paths[0].t===70)
console.log('通过：自动结束单次编辑，跨页撤销保留播放头')
