// Bundle this leaf for the installed host. electron-builder drops the
// examples/ directory from dependencies, including Three's EXR loader.
import {EXRLoader} from 'three/examples/jsm/loaders/EXRLoader.js'
import {FloatType,RedFormat} from 'three'

export function decodeDepth(bytes) {
  return new EXRLoader().setDataType(FloatType).setOutputFormat(RedFormat)
    .parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
}
