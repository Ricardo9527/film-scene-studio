// Check the packaged Windows app in a temporary offline profile on a clean runner.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {setTimeout: delay} = require('node:timers/promises');
const assert = require('node:assert/strict');

async function run() {
  assert.equal(process.platform, 'win32');
  if (process.env.GITHUB_ACTIONS !== 'true') throw Error('Use the isolated Windows release runner.');
  const exe = fs.realpathSync(process.argv[2]);
  const server = path.join(path.dirname(exe), 'resources', 'MCP', 'server.mjs');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-qa-'));
  const file = path.join(profile, 'MCP', 'studio-service.json');
  const env = {...process.env, FILM_SCENE_SERVICE_FILE:file};
  delete env.WLT_API_KEY;
  delete env.ELECTRON_RUN_AS_NODE;
  const desktop = spawn(exe, ['--user-data-dir='+profile,'--offline','--background-check','--example'], {
    windowsHide:true, env, stdio:['ignore','ignore','inherit']
  });
  const adapter = spawn(process.execPath, [server], {env, windowsHide:true, stdio:['pipe','pipe','inherit']});
  const lines = createInterface({input:adapter.stdout})[Symbol.asyncIterator]();
  let seq = 0;
  const timer = setTimeout(() => { desktop.kill(); adapter.kill(); }, 120000);
  async function rpc(method,params) {
    const id = ++seq;
    adapter.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
    const line = await lines.next();
    assert(!line.done, 'MCP closed before replying');
    const response = JSON.parse(line.value);
    assert.equal(response.id, id);
    assert(!response.error && !response.result?.isError, response.error?.message || response.result?.content?.[0]?.text);
    return response.result;
  }
  const call = async name => (await rpc('tools/call',{name,arguments:{}})).structuredContent;
  try {
    await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'studio-qa',version:'0.3.13'}});
    adapter.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    assert.equal((await rpc('tools/list',{})).tools.length, 43);
    for (;;) {
      assert.equal(desktop.exitCode, null, 'Studio exited');
      assert.equal(desktop.signalCode, null, 'Studio stopped');
      await delay(250);
      if (!fs.existsSync(file)) continue;
      assert.equal(JSON.parse(fs.readFileSync(file)).pid, desktop.pid);
      const status = await call('get_film_scene_service_status');
      if (!status.ready) continue;
      assert.equal(status.version, '0.3.13');
      assert.equal(status.variant, 'studio');
      break;
    }
    const project = await call('get_film_scene_project');
    assert.equal(project.active.workspace, 'studio');
    assert.ok(project.revision);
    assert.equal(project.active.cameras.length, 5);
    console.log('Studio 0.3.13 ready, 43 MCP tools, 5 example cameras.');
  } finally {
    clearTimeout(timer);
    adapter.stdin.end();
    for (const proc of [desktop,adapter]) {
      if (proc.exitCode === null && proc.signalCode === null) {
        const closed = once(proc,'exit');
        proc.kill();
        await closed;
      }
    }
    fs.rmSync(profile, {recursive:true,force:true,maxRetries:8,retryDelay:500});
  }
}
run().catch(error => {console.error(error.message);process.exitCode=1});
