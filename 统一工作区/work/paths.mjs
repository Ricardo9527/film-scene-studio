import {realpathSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const workspace=fileURLToPath(new URL('../',import.meta.url))
// Use the same canonical paths as esbuild when Viewfinder is a symlink.
export const web=realpathSync(resolve(workspace,'../Viewfinder/Web'))
export const atlas=resolve(workspace,'.example')
export const teaRoot=atlas
export const depsRoot=resolve(process.env.FS_DEPS||workspace)
