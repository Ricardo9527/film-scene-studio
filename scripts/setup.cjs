'use strict';
// Check the adapter without opening Studio. Registration is opt-in.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const args = process.argv.slice(2);
const name = 'film_scene';
if (Number(process.versions.node.split('.')[0])<24) throw Error('Install Node.js 24 or newer for MCP.');
if (args.length!==3 || args[0]!=='--server' || !['--register','--remove','--check'].includes(args[2]))
  throw Error('Usage: node scripts/setup.cjs --server <path/to/MCP/server.mjs> --check|--register|--remove');
const server=path.resolve(args[1]);
const exe=process.execPath;
const home = path.resolve(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'));
const config = path.join(home, 'config.toml');
const start = '# BEGIN film_scene (managed by Film Scene)';
const end = '# END film_scene';
const entry = [start,'[mcp_servers.'+name+']','command = '+JSON.stringify(exe),'args = ['+JSON.stringify(server)+']',
  end].join('\n');
function register(remove) {
  const has = fs.existsSync(config);
  if (has && !fs.lstatSync(config).isFile()) throw Error('Check config.toml: expected a regular file.');
  const raw = has ? fs.readFileSync(config,'utf8') : '';
  const old = raw.replace(/\r\n/g,'\n');
  const i = old.indexOf(start), j = old.indexOf(end);
  let next;
  if (i>=0 || j>=0) {
    if (i<0 || j<i || old.lastIndexOf(start)!==i || old.lastIndexOf(end)!==j ||
        old.slice(i,j+end.length)!==entry) throw Error('An existing installation has another path or edited settings. Keep it or remove its entry explicitly.');
    if (!remove) {console.log('MCP already registered.');return}
    next = old.slice(0,i)+old.slice(j+end.length).replace(/^\n/,'');
  } else {
    if (remove) {console.log('No managed entry.');return}
    if (/^\s*(?:\[\s*)?["']?mcp_servers["']?\s*\.\s*["']?film_scene["']?\s*(?:[.\]=]|$)/m.test(old) || /^\s*\[\s*["']?mcp_servers["']?\s*\]/m.test(old) || /^\s*mcp_servers\s*=/m.test(old)) throw Error('Existing MCP settings conflict. No changes made.');
    next = old+(old && !old.endsWith('\n')?'\n':'')+entry+'\n';
  }
  fs.mkdirSync(home,{recursive:true,mode:0o700});
  const temp=config+'.film-scene-'+process.pid;
  fs.writeFileSync(temp,raw.includes('\r\n')?next.replace(/\n/g,'\r\n'):next,{flag:'wx',mode:0o600});
  try {
    if (has) {
      fs.copyFileSync(config,config+'.before-film-scene-'+Date.now(),fs.constants.COPYFILE_EXCL);
      if (fs.readFileSync(config,'utf8')!==raw) throw Error('Config changed during setup. Retry.');
      fs.renameSync(temp,config);
    } else fs.copyFileSync(temp,config,fs.constants.COPYFILE_EXCL);
  } finally { if(fs.existsSync(temp))fs.unlinkSync(temp) }
  console.log(remove?'Removed the managed MCP entry.':'Registered '+name+' in '+config);
}
async function run() {
  if(args[2]==='--remove')return register(true);
  if (!path.isAbsolute(args[1]) || path.basename(server)!=='server.mjs' ||
      fs.readFileSync(path.join(path.dirname(server),'variant'),'utf8').trim()!=='studio')
    throw Error('Use the absolute path to the installed Studio MCP/server.mjs.');
  for (const file of [exe,server,path.join(path.dirname(server),'studio.mjs'),path.join(path.dirname(server),'chisel-original.json')])
    if (!fs.statSync(file).isFile()) throw Error('Incomplete app: '+file);
  const child = spawn(exe,[server],{stdio:['pipe','pipe','inherit'],windowsHide:true});
  const out=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  let sequence=0;
  const timer=setTimeout(()=>{child.kill();console.error('MCP handshake timed out.')},30000);
  async function rpc(method,params={}) {
    const id=++sequence;
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
    const line=await out.next();
    if(line.done)throw Error('MCP stopped before answering.');
    const {id:got,result,error}=JSON.parse(line.value);
    if(got!==id || error || result?.isError) throw Error(error?.message||result?.content?.[0]?.text||'MCP request failed.');
    return result;
  }
  try {
    await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'studio-setup',version:'0.3.13'}});
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const list=(await rpc('tools/list')).tools;
    if(list.length!==43 || !list.some(t=>t.name==='get_film_scene_project'))throw Error('Unexpected MCP tool list.');
    const status=(await rpc('tools/call',{name:'get_film_scene_service_status',arguments:{}})).structuredContent;
    if (status?.adapter?.variant!=='studio') throw Error('Expected Studio tools.');
    console.log('MCP OK: '+list.length+' tools. Desktop: '+(status.running?status.version:'offline'));
    if(status.running && status.version!=='0.3.13')console.warn('Another version is running. Save your work and switch versions before using MCP.');
  } finally { clearTimeout(timer);child.stdin.end() }
  if(args[2]==='--register')register(false);
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
