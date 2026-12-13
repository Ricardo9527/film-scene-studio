import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import type { Frame } from './contracts';

export function importedIDs(row: any, frames: Frame[]) {
  const start = row.viewfinderStart;
  return frames
    .filter((f) => f.source !== 'generated')
    .map((f: any) => {
      if (start?.poseJob?.requestID && f.image.startsWith('references/' + start.poseJob.requestID + '/'))
        return start.poseJob.crop;
      if (start?.multiJob && f.operationID === start.multiJob.operationID && f.crop) return f.crop;
      return f.image;
    });
}
export function sameInputs(a: string[], b: string[]) {
  const x = new Set(a),
    y = new Set(b);
  return x.size === y.size && [...x].every((id) => y.has(id));
}
// Run in Archive.write's transaction so every visibility, replacement and undo path uses the same baseline.
export function refreshCaption(before: any, after: any, read: (p: string) => Buffer) {
  const old = before.viewfinderMedia,
    media = after.viewfinderMedia,
    caption = media?.caption;
  if (
    !caption?.text ||
    caption.text !== old?.caption?.text ||
    after.generation?.revision !== before.generation?.revision
  )
    return;
  if (
    old.referenceFrames === media.referenceFrames &&
    JSON.stringify(old.hiddenFrames) === JSON.stringify(media.hiddenFrames) &&
    old.caption?.stale === caption.stale
  )
    return;
  const inputs = (row: any) => {
    const m = row.viewfinderMedia,
      path = m?.referenceFrames;
    if (!path) return [];
    const hidden = new Set(m.hiddenFrames ?? []);
    const entries = JSON.parse(read(path).toString('utf8'))
      .filter((_: any, i: number) => !hidden.has(i))
      .map((f: any) => ({ ...f, image: posix.join(posix.dirname(path), f.image) }));
    return importedIDs(row, entries);
  };
  const baseline = before.generation?.captionInputs ?? (old.caption.stale ? undefined : inputs(before));
  const stale = !baseline || !sameInputs(baseline, inputs(after));
  if (stale === caption.stale && (!baseline || after.generation?.captionInputs)) return;
  return {
    generation: {
      seed: before.viewfinderSettings?.seed ?? 42,
      locked: before.viewfinderSettings?.locked ?? false,
      enhance: before.viewfinderSettings?.enhance ?? true,
      revision: randomUUID().toUpperCase(),
      initialCaption: true,
      waiting: [],
      ...after.generation,
      captionInputs: baseline,
    },
    viewfinderMedia: { ...media, caption: { ...caption, stale } },
  };
}
