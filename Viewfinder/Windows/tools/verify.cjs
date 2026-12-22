'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const assert=require('node:assert/strict')
const {listPackage,extractFile}=require('@electron/asar')
const yauzl=require('yauzl')
const version=require('../package.json').version
const dest=path.join(__dirname,'../release'), resources=path.join(dest,'win-unpacked/resources')
const name='Film-Scene-Studio-'+version
const zip=path.join(dest,name+'-win-x64.zip'), setup=path.join(dest,name+'-Setup-x64.exe')
function sha(file) {
  const hash=createHash('sha256')
  const fd=fs.openSync(file,'r'),buf=Buffer.allocUnsafe(1024*1024)
  try {
    for(let n;n=fs.readSync(fd,buf,0,buf.length,null);) hash.update(buf.subarray(0,n))
  }finally{fs.closeSync(fd)}
  return hash.digest('hex')
}
function pe(file) {
  const fd=fs.openSync(file,'r')
  try {
    const head=Buffer.alloc(4096)
    fs.readSync(fd,head)
    assert.equal(head.toString('ascii',0,2),'MZ')
    const offset=head.readUInt32LE(0x3c)
    assert.equal(head.readUInt32LE(offset),0x4550)
    return head.readUInt16LE(offset+4)
  } finally {fs.closeSync(fd)}
}
async function checkZip() {
  const required=['Film Scene Studio.exe','resources/app.asar','resources/build.json','resources/Unified/Workspace.html',
    'resources/MCP/storage-worker.cjs','resources/MCP/server.mjs','resources/MCP/skills/film-scene/SKILL.md',
    'resources/Web/ChiselOriginal/assets/editor-control-schema.mjs','resources/Web/vendor/three.core.js']
  const built=JSON.parse(fs.readFileSync(path.join(resources,'build.json')))
  assert.equal(built.version,version)
  if (built.example) required.push('resources/Unified/TeaHouse.json')
  for (const [name,hash] of Object.entries(built.hashes))
    assert.equal(sha(path.join(resources,'Unified',name)),hash)
  const needed=new Set(required)
  const archive=await new Promise((resolve,reject)=>yauzl.open(zip,{lazyEntries:true},(error,z)=>error?reject(error):resolve(z)))
  await new Promise((resolve,reject)=>{
    archive.on('error',reject)
    archive.on('entry',entry=>{
      const file=entry.fileName
      if (/\.filmscene$|\.env$|\.pem$|(^|\/)(tests?|artifacts|\.git|node_modules|test-results)(\/|$)/i.test(file))
        return reject(Error('意外的打包内容 '+file))
      if (!needed.has(file)) return archive.readEntry()
      const expected=sha(path.join(dest,'win-unpacked',file))
      archive.openReadStream(entry,(err,stream)=>{
        if(err)return reject(err)
        const hash=createHash('sha256')
        stream.on('error',reject)
        stream.on('data',buf=>hash.update(buf))
        stream.on('end',()=>{
          if(hash.digest('hex')!==expected)return reject(Error('ZIP 内容不符 '+file))
          needed.delete(file)
          archive.readEntry()
        })
      })
    })
    archive.once('end',resolve)
    archive.readEntry()
  })
  assert.deepEqual([...needed],[])
  const asar=path.join(resources,'app.asar')
  const inside=listPackage(asar).map(s=>s.replaceAll('\\','/').replace(/^\//,''))
  const pkg=JSON.parse(extractFile(asar,'package.json'))
  assert.equal(pkg.version,version)
  assert.equal(pkg.main,'src/main.cjs')
  for (const file of ['src/main.cjs','src/workspace.cjs','src/preload.cjs','src/cloud.cjs','src/mcp.cjs',
    'ui/platform.js','ui/platform.css','ui/settings.html','ui/usage.js','ui/credits.html',
    'src/exr.mjs','node_modules/pngjs/lib/png.js'])
    assert.ok(inside.includes(file),'Missing '+file)
  const codec=extractFile(asar,'src/exr.mjs')
  const {decodeDepth}=await import('data:text/javascript;base64,'+codec.toString('base64'))
  assert.equal(typeof decodeDepth,'function')
  if (built.example) {
    const sample=JSON.parse(fs.readFileSync(path.join(resources,'Unified/TeaHouse.json')))
    assert.ok(sample.data.length>0)
    for (const photo of sample.data) {
      const {width,height,data}=decodeDepth(Buffer.from(photo.exr,'base64'))
      assert.ok(width>0&&height>0&&data.length===width*height&&data.some(n=>n>0&&Number.isFinite(n)))
      console.log('EXR depth decoded from packaged example',photo.no,width,height)
    }
  }
  assert.deepEqual(inside.filter(s=>/\.filmscene$|\.env$|^(?:artifacts|tests|test-results|dist\/ui|\.git)\//i.test(s)),[])
  assert.equal(pe(path.join(dest,'win-unpacked/Film Scene Studio.exe')),0x8664)
  pe(setup)
  const manifest=[zip,setup].map(file=>sha(file)+'  '+path.basename(file)).join('\n')+'\n'
  fs.writeFileSync(path.join(dest,'SHA256SUMS.txt'),manifest)
  console.log('Windows x64 · '+version+' · '+(built.example?'完整示例':'仅开发验证')+'\n'+manifest)
}
checkZip().catch(e=>{console.error(e);process.exitCode=1})
