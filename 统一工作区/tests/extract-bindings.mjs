// Keep only bindings that can be reached by a requested builder. In particular, no store,
// editor entry point or React render tree can be mounted as a side effect of importing a field.
export function extractBindings(source,exportsWanted,parse,analyze) {
 const ast=parse(source,{ecmaVersion:'latest',sourceType:'module',ranges:true})
 const scope=analyze(ast,{sourceType:'module',ecmaVersion:2024,optimistic:true}).scopes.find(x=>x.type==='module')
 const keep=new Set(),deps=[]
 for(const v of scope.variables)for(const ref of v.references)deps.push([ref.identifier.start,v.name])
 deps.sort((a,b)=>a[0]-b[0])
 function collect(k){
  if(keep.has(k))return
  const binding=scope.set.get(k)
  if(!binding)return
  keep.add(k)
  for(const {node} of binding.defs){
   for(const [pos,ref] of deps)if(pos>=node.start&&pos<node.end)collect(ref)
  }
 }
 const named=exportsWanted.split(',').map(k=>k.split(' ')[0])
 named.forEach(collect)
 const parts=[]
 for(const n of ast.body){
  if(n.type==='ImportDeclaration'){
   const names=n.specifiers.filter(sp=>keep.has(sp.local.name))
   if(names.length){
    if(names.some(sp=>sp.type!=='ImportSpecifier'))parts.push(source.slice(n.start,n.end))
    else parts.push('import {'+names.map(sp=>source.slice(sp.start,sp.end)).join(',')+'} from '+JSON.stringify(n.source.value)+';')
   }
  }else if(n.type==='VariableDeclaration'){
   for(const d of n.declarations){
    if(d.id.type==='Identifier'?keep.has(d.id.name):[...keep].some(k=>scope.set.get(k)?.defs.some(df=>df.node===d)))
     parts.push(n.kind+' '+source.slice(d.start,d.end)+';')
   }
  }else if(n.id&&keep.has(n.id.name))parts.push(source.slice(n.start,n.end))
 }
 return parts.join('\n')+'\nexport {'+named.join(',')+'}'
}
