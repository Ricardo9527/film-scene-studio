import { Archive } from './archive';
function task(j: any) {
  return j
    ? {
        id: j.id,
        operation: j.operation ?? '',
        failure: j.failure ?? '',
        terminal: !!j.terminal,
        running: false,
        targets: (j.targets ?? []).filter((t: any) => !j.removed?.includes(t.id)).map((t: any) => t.id),
      }
    : null;
}
export function overview(a: Archive) {
  return {
    project: a.project.name,
    projectID: a.header.id,
    sessions: a.project.sessions.map((s) => ({ sessionID: s.id, name: s.name, tool: s.tool })),
  };
}
export function describe(a: Archive, id: string, hidden?: number[]) {
  const s = a.session(id),
    row = a.rows.get(id) as any,
    g = row.generation ?? {},
    media = row.viewfinderMedia ?? {},
    settings = row.viewfinderSettings ?? {};
  const staged = g.staged?.length || 1;
  return {
    sessionID: id,
    name: s.name,
    tool: 'viewfinder',
    frames: s.frames.map((f, index) => ({
      index,
      frameNumber: index + 1,
      name: f.label,
      visible: !(hidden ?? s.hidden).includes(index),
      source: f.source ?? 'import',
      camera: f.camera,
      image: f.image,
      depth: f.depth,
      linearDepth: f.linear ?? '',
    })),
    prompt: media.importedPrompt ?? row.viewfinderStart?.prompt ?? settings.prompt ?? '',
    caption: media.caption ?? null,
    settings: {
      seed: g.seed ?? settings.seed ?? 42,
      locked: g.locked ?? settings.locked ?? false,
      enhance: g.enhance ?? settings.enhance ?? true,
    },
    savedCamera: s.cameraState ?? null,
    targets: s.targets,
    captionJob: task(g.caption),
    renderJob: task(g.batch),
    photoPending: !!(
      row.pendingPhoto ||
      row.pendingMultiPhoto ||
      (row.viewfinderTask?.kind === 'pose' && !row.viewfinderTask.finished)
    ),
    photoRunning: false,
    estimatedCredits: {
      addPhoto: 2,
      caption: 20,
      render: 50 + (staged - 1) * 10,
      renderFirst: 50,
      renderAdditional: 10,
      resumeRender: g.batch?.operation
        ? '继续原任务'
        : g.batch?.targets?.length
          ? 40 + 10 * g.batch.targets.length
          : '无批次',
      resumeCaption: g.caption?.operation ? '继续原任务' : g.caption ? 20 : '无任务',
    },
  };
}
export function offline(path: string) {
  const a = new Archive(path);
  try {
    return {
      ...overview(a),
      offline: true,
      viewfinders: a.project.sessions.filter((v) => v.tool === 'viewfinder').map((v) => describe(a, v.id)),
    };
  } finally {
    a.close();
  }
}
