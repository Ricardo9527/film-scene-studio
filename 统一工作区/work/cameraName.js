// A blank title is permitted. Older .fsdemo snapshots stored transient status
// strings in name. Explicitly typed names, including the same literal, win.
export function cameraTitle(camera){
 const name=String(camera?.name??'').trim()
 if(!camera?.explicitName&&/^(?:未命名|本地预演|当前取景|待拍\s*[0-9]+)(?: · 预演)?(?: 副本)*$/u.test(name))return ''
 return name
}
export const cameraCaption=c=>cameraTitle(c)||'未命名'
