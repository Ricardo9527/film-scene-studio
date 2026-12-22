export function bytes(s){
 if(Uint8Array.fromBase64)return Uint8Array.fromBase64(s)
 const z=atob(s),v=new Uint8Array(z.length)
 for(let i=0;i<z.length;i++)v[i]=z.charCodeAt(i)
 return v
}
