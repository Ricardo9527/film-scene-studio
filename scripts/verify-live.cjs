// For clean CI profiles only. Exercise the packaged MCP without reading a project or calling Atlas.
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const assert = require('node:assert/strict');
const exe = process.argv[2];
const service = process.env.FILM_SCENE_SERVICE_FILE;
if (!service || fs.existsSync(service)) throw Error('Provide a fresh test descriptor path.');
const dir = fs.mkdtempSync(path.join(path.dirname(service),'vf-test-'));
const server=path.resolve(path.dirname(exe), process.platform==='darwin'?'../Resources/MCP/server.mjs':'resources/MCP/server.mjs');
const app = spawn(exe,['--user-data-dir='+dir],{stdio:'ignore'});
const child = spawn(exe,[server],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},stdio:['pipe','pipe','inherit']});
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
let id=0;
async function rpc(method,params={}){
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
  const msg=await lines.next();
  assert(!msg.done,'Missing MCP response');
  const reply=JSON.parse(msg.value);
  assert.equal(reply.id,id);
  assert(!reply.error && !reply.result.isError,'MCP error');
  return reply.result;
}
const timeout=setTimeout(()=>{console.error('MCP test timed out');app.kill();child.kill();process.exitCode=1},60000);
(async()=>{
  await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'verify',version:'1'}});
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  assert.equal((await rpc('tools/list')).tools.length,15);
  while(!fs.existsSync(service)){
    assert(app.exitCode===null && app.signalCode===null,'App exited before registering');
    await new Promise(r=>setTimeout(r,250));
  }
  const status=(await rpc('tools/call',{name:'get_film_scene_service_status',arguments:{}})).structuredContent;
  assert(status.running);assert.equal(status.version,'0.2.5');assert.equal(status.variant,'windows');
  console.log('Desktop online. 15 tools. Version '+status.version);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{clearTimeout(timeout);child.stdin.end();app.kill()});
