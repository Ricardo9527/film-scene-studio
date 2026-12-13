const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist/MCP');
fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, '../MCP'), out, { recursive: true, filter: f => !f.includes('__pycache__') });
for (const [source, target] of [['mcpInfo','inspect'], ['seed','seed']]) {
  buildSync({entryPoints:[path.join(root, 'src/native', source + '.ts')], bundle:true, platform:'node', outfile:path.join(out, target + '.cjs')});
}
