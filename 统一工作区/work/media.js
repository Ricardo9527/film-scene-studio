import createDepthRegeneration from './depth-regeneration.js'
import createAtmosphere from './atmosphere.js'
import createLook from './media-look.js'
import createCoverage from './media-coverage.js'
import createCrop from './media-crop.js'
import createEditor from './media-edit.js'

export default function createMedia(api){
 const depth=createDepthRegeneration(api)
 const look=createLook(api),ed=createEditor(api),sky=createAtmosphere(api,ed),cropper=createCrop(api),cov=createCoverage(api)
 return {
   mcpDraft:ed.mcpDraft,mcpTicket:ed.mcpTicket,depthLabel:depth.label,reviewDepth:depth.reviewDepth,depthChanged:depth.depthChanged,
   ...look,coverage:cov.coverage,crop:cropper.crop,edit:(id,mode)=>mode==='world'&&api.seedream?sky.open(id):ed.edit(id,mode),atmosphere:sky.open,get changingAtmosphere(){return sky.busy},resumeReview:ed.resumeReview,pendingReviews:ed.pendingReviews,reviewReferences:(a,s)=>ed.reviewReferences(a,s)||sky.references(a,s),dialogClosing(kind){depth.closing(kind);if(kind==='atmosphere')sky.closing();look.commit();ed.dialogClosing(kind);cropper.dialogClosing(kind);cov.dialogClosing(kind)},
   init(){look.init();ed.init();cropper.init()},
   action(code,b,e){
     if(code.startsWith('ma:depth:'))return depth.action(code,b)
     if(code.startsWith('ma:sky:'))return sky.action(code)
   if(code.startsWith('ma:coverage:'))return cov.coverage(code.split(':')[2])
     if(code.startsWith('ma:cov:'))return cov.action(code)
     if(code.startsWith('ma:crop:'))return cropper.action(code,b,e)
     if(code.startsWith('ma:ed:'))return ed.action(code,b,e)
     if(code.startsWith('ma:edit:'))return ed.edit(code.split(':')[2],code.split(':')[3])
     return look.action(code,b,e)
   },
   input(el,e){
    const code=el.dataset.input||el.dataset.range||''
    if(code.startsWith('ma:sky:'))return sky.input(el,e)
    if(code.startsWith('ma:cov:'))return cov.input(el)
    if(code.startsWith('ma:crop:'))return cropper.input(el,e)
    return code.startsWith('ma:ed:')?ed.input(el,e):look.input(el,e)
   },
   keyboard(e){const handled=cov.keyboard(e)||cropper.keyboard(e)||ed.keyboard(e)||look.keyboard(e);if(handled)e.preventDefault();return handled}
 }
}
