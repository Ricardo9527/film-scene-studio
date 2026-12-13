const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { join } = require('node:path');
module.exports = (file, server = join(process.cwd(), 'dist', 'MCP', 'server.mjs')) => {
  const proc = spawn(process.execPath, [server], {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, FILM_SCENE_SERVICE_FILE: file },
  });
  const replies = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function rpc(method, params = {}) {
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params, id: ++id }) + '\n');
    const line = await replies.next();
    if (line.done) throw Error('MCP exited');
    const reply = JSON.parse(line.value);
    if (reply.id !== id || reply.error) throw Error(JSON.stringify(reply));
    return reply.result;
  }
  const raw = (name, args = {}) => rpc('tools/call', { name, arguments: args });
  async function tool(name, args) {
    const result = await raw(name, args);
    if (result.isError) throw Error(result.content[0].text);
    return result.structuredContent;
  }
  return { rpc, tool, raw, close: () => proc.stdin.end() };
};
