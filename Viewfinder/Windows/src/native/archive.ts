import { parseSeeds, stringifySeeds, normalizeSeed } from './seed';
import { refreshCaption } from './renderCaption';
import { DatabaseSync, backup } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdtemp, link, rm, copyFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import type { Camera, Draft, Fields, Frame, ProjectView, SessionView, Target } from './contracts';

export function safeKey(value: unknown): string {
  if (
    typeof value !== 'string' ||
    /[\\\\:\x00-\x1f]/.test(value) ||
    value.split('/').some((p) => !p || p === '.' || p === '..')
  )
    throw Error('无效素材路径');
  return value;
}
function obj(v: unknown): Fields {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('工程记录损坏');
  return v as Fields;
}
function optional(v: unknown): Fields {
  return v == null ? {} : obj(v);
}
function list(v: unknown): unknown[] {
  if (v == null) return [];
  if (!Array.isArray(v)) throw Error('工程列表损坏');
  return v;
}
function str(v: unknown) {
  if (typeof v !== 'string') throw Error('工程文本损坏');
  return v;
}
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
function vector(v: unknown, n: number): v is number[] {
  return Array.isArray(v) && v.length === n && v.every(finite);
}
function uuid(v: unknown): string {
  const id = str(v);
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw Error('无效会话或机位编号');
  return id;
}
export function camera(value: unknown): Camera {
  const c = obj(value),
    k = obj(c.intrinsics),
    e = obj(c.extrinsics);
  if (
    ![k.width, k.height, k.fx, k.fy].every((n) => finite(n) && n > 0) ||
    !Number.isSafeInteger(k.width) ||
    !Number.isSafeInteger(k.height) ||
    !finite(k.cx) ||
    !finite(k.cy) ||
    !vector(e.position, 3) ||
    !vector(e.quaternion, 4) ||
    !e.quaternion.some((n) => n !== 0) ||
    String(e.coordinateSystem ?? 'rub').toLowerCase() !== 'rub'
  )
    throw Error('机位标定参数无效');
  return value as Camera;
}
function parse(bytes: unknown): unknown {
  if (typeof bytes === 'string') return parseSeeds(bytes);
  if (!(bytes instanceof Uint8Array)) throw Error('缺少工程记录');
  return parseSeeds(Buffer.from(bytes).toString('utf8'));
}
function encodedField(path: string, value: unknown) {
  return /(^|\.)seed$/.test(path) && value != null ? String(normalizeSeed(value)) : stringifySeeds(value);
}
export class Archive {
  readonly db: DatabaseSync;
  readonly rows = new Map<string, Fields>();
  readonly header: Fields;
  readonly project: ProjectView;
  readonly token = randomUUID();
  constructor(
    readonly filename: string,
    readonly writable = false,
  ) {
    this.db = new DatabaseSync(filename, { readOnly: !writable });
    try {
      this.db.exec('PRAGMA trusted_schema=OFF');
      if (!writable) this.db.exec('PRAGMA query_only=ON; BEGIN');
      else if (this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger'").get())
        throw Error('此工程含不支持的触发器');
      const pragma = (s: string) => Object.values(this.db.prepare('PRAGMA ' + s).get() ?? {})[0];
      if (pragma('application_id') !== 0x4653434e || pragma('user_version') !== 1)
        throw Error('无法识别 Film Scene 存档版本');
      this.db.prepare('SELECT path,part,bytes FROM assets LIMIT 0').all();
      this.header = obj(parse(this.db.prepare("SELECT json FROM manifest WHERE key='project'").get()?.json));
      if (this.header.schemaVersion !== 1 || !Array.isArray(this.header.sessions))
        throw Error('工程清单版本无效');
      uuid(this.header.id);
      const ids = list(this.header.sessions).map(uuid);
      if (this.db.prepare('SELECT count(*) AS n FROM manifest').get()?.n !== ids.length + 1)
        throw Error('会话目录与工程清单不一致');
      if (new Set(ids).size !== ids.length) throw Error('重复的会话编号');
      const lookup = this.db.prepare('SELECT json FROM manifest WHERE key=?');
      const sessions = ids.map((id) => {
        const s = obj(parse(lookup.get(id)?.json));
        if (s.id !== id) throw Error('会话编号不匹配');
        this.rows.set(id, s);
        const cover =
          typeof s.previewRelativePath === 'string' &&
          s.previewRelativePath.startsWith('sessions/' + id + '/')
            ? safeKey(s.previewRelativePath)
            : undefined;
        return {
          id,
          name: str(s.name),
          tool: str(s.tool),
          updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : undefined,
          cover: cover ? '/cover/' + this.token + '/' + id : undefined,
        };
      });
      this.project = {
        name: str(this.header.name),
        filename,
        writable,
        sessions,
        last: String(
          optional(this.header.lastOpenedSessionByTool).viewfinder ?? this.header.lastOpenedSessionId ?? '',
        ),
      };
    } catch (e) {
      this.db.close();
      throw e;
    }
  }
  close() {
    this.db.close();
  }
  *parts(key: string): Generator<Uint8Array> {
    let index = 0;
    for (const row of this.db
      .prepare('SELECT part,bytes FROM assets WHERE path=? ORDER BY part')
      .iterate(safeKey(key))) {
      if (row.part !== index++ || !(row.bytes instanceof Uint8Array)) throw Error('素材分块损坏 · ' + key);
      yield row.bytes;
    }
    if (!index) throw Error('缺少素材 · ' + key);
  }
  data(key: string) {
    return Buffer.concat([...this.parts(key)]);
  }
  has(key: string) {
    return Boolean(this.db.prepare('SELECT 1 FROM assets WHERE path=? AND part=0').get(key));
  }
  session(id: string): SessionView {
    const s = this.rows.get(id);
    if (!s || s.tool !== 'viewfinder') throw Error('请选择 Viewfinder 会话');
    const media = optional(s.viewfinderMedia),
      prefix = 'sessions/' + id + '/';
    const frames: Frame[] = [];
    if (media.referenceFrames) {
      const key = safeKey(media.referenceFrames),
        dir = posix.dirname(key);
      const local = (p: unknown) => posix.join(dir, safeKey(p));
      for (const v of list(parse(this.data(prefix + key)))) {
        const f = obj(v),
          image = local(f.image),
          stem = image.replace(/\.[^/.]+$/, '');
        if (!vector(f.bounds, 4) || f.bounds[3] < 0 || !finite(f.focusDistance) || f.focusDistance <= 0)
          throw Error('参考帧深度范围无效');
        const sibling = (p: string) => (this.has(prefix + p) ? p : undefined);
        const depth = local(f.depth),
          single = posix.basename(stem) === 'rgb';
        frames.push({
          ...f,
          label: str(f.label),
          camera: camera(f.camera),
          image,
          depth,
          bounds: f.bounds,
          focusDistance: f.focusDistance,
          confidence: f.confidence
            ? local(f.confidence)
            : sibling(single ? posix.join(dir, 'confidence.png') : stem + '-confidence.png'),
          linear: f.linear
            ? local(f.linear)
            : sibling(single ? posix.join(dir, 'linear.exr') : stem + '-depth.exr'),
        });
      }
      if (!frames.length) throw Error('参考机位清单为空');
    }
    const hidden = list(media.hiddenFrames);
    if (!hidden.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < frames.length))
      throw Error('参考帧显隐索引无效');
    const gen = optional(s.generation);
    const targets: Target[] = [];
    function collect(v: unknown, status: string, removed: unknown = []) {
      for (const value of list(v)) {
        const t = obj(value);
        if (!list(removed).includes(t.id)) targets.push({ id: uuid(t.id), camera: camera(t.camera), status });
      }
    }
    for (const j of [gen.batch, ...list(gen.queued)].filter(Boolean)) {
      const job = obj(j);
      collect(job.targets, job.failure ? '失败' : '已排队', job.removed);
    }
    collect(gen.waiting, '等待');
    collect(gen.staged, '暂存');
    const results: { label: string; path: string }[] = [];
    function result(label: string, p: unknown) {
      if (typeof p === 'string' && !results.some((r) => r.path === p))
        results.push({ label, path: safeKey(p) });
    }
    for (const f of frames) result(f.label, f.image);
    for (const [i, r] of list(s.replacements).entries()) {
      const row = obj(r);
      result('原画面 ' + (i + 1), optional(row.original).image);
      result('修改稿 ' + (i + 1), row.editedImage);
      result('生成版本 ' + (i + 1), optional(row.generated).image);
    }
    list(s.referenceResults)
      .map(obj)
      .forEach((r) => result(str(r.label), r.path));
    const start = optional(s.viewfinderStart);
    for (const [i, p] of list(start.photos).entries()) result('导入照片 ' + (i + 1), p);
    for (const [i, v] of list(optional(start.textImages).versions).entries())
      for (const [j, c] of list(obj(v).candidates).entries())
        result('第 ' + (i + 1) + ' 轮 · ' + (j + 1), obj(c).original);
    result('首张照片', media.firstPhoto);
    return {
      id,
      name: str(s.name),
      token: randomUUID(),
      textImages: start.textImages as SessionView['textImages'],
      prompt: String(optional(media.caption).text ?? media.importedPrompt ?? start.prompt ?? ''),
      settings: s.viewfinderSettings as SessionView['settings'],
      adopted: list(s.adoptedImages).map(str),
      frames,
      hidden: [...new Set(hidden.map(Number))],
      targets,
      results,
      cameraState: s.cameraState ? obj(s.cameraState) : undefined,
      format: String(s.workFormat ?? '16:9'),
      scene: frames.length ? 'references' : media.splat ? 'splat' : 'empty',
      hasSplat: !!media.splat,
      showSplat: s.showSplat === true,
    };
  }
  private patch(out: DatabaseSync, drafts: Draft[]) {
    const set = out.prepare(
      'UPDATE manifest SET json=CAST(json_set(CAST(json AS TEXT),?,json(?)) AS BLOB) WHERE key=?',
    );
    const put = (id: string, path: string, value: unknown) => set.run(path, encodedField(path, value), id);
    for (const draft of drafts) {
      const row = this.rows.get(draft.id);
      if (!row || row.tool !== 'viewfinder') throw Error('未知取景会话');
      if (draft.pose) {
        if (
          !vector(draft.pose.position, 3) ||
          !vector(draft.pose.target, 3) ||
          !finite(draft.pose.roll) ||
          !finite(draft.pose.focal) ||
          draft.pose.focal <= 0
        )
          throw Error('无效观察机位');
        // Preserve future pose fields while replacing the optional fields owned by this viewport.
        if (!row.cameraState) put(draft.id, '$.cameraState', {});
        const remove = out.prepare(
          'UPDATE manifest SET json=CAST(json_remove(CAST(json AS TEXT),?) AS BLOB) WHERE key=?',
        );
        for (const k of ['renderTargetID', 'frameIndex', 'selectedFrames', 'interpolatedLens']) {
          if (!(k in draft.pose)) remove.run('$.cameraState.' + k, draft.id);
        }
        for (const k of [
          'position',
          'quaternion',
          'target',
          'roll',
          'focal',
          'viewDepth',
          'orbitPivot',
          'autoFov',
          'renderTargetID',
          'frameIndex',
          'selectedFrames',
          'interpolatedLens',
        ]) {
          if (k in draft.pose) put(draft.id, '$.cameraState.' + k, draft.pose[k]);
        }
      }
      if (draft.hidden) {
        const view = this.session(draft.id);
        if (!draft.hidden.every((n) => Number.isInteger(n) && n >= 0 && n < view.frames.length))
          throw Error('无效参考帧索引');
        put(draft.id, '$.viewfinderMedia.hiddenFrames', draft.hidden);
        // The native scene tree also stores visibility on photo nodes.
        const nodes = list(optional(row.sceneHierarchy).nodes).map(obj);
        const byID = new Map(nodes.map((node, i) => [node.id, i]));
        for (const [i, f] of view.frames.entries()) {
          const hidden = draft.hidden.includes(i);
          if (hidden === view.hidden.includes(i)) continue;
          const meta = obj(f);
          const identity = meta.sceneID
            ? 'photo:' + meta.sceneID
            : (meta.replacementIdentity ?? 'photo:' + f.image);
          const node = byID.get(identity);
          if (node !== undefined) put(draft.id, '$.sceneHierarchy.nodes[' + node + '].hidden', hidden);
        }
      }
      if (draft.cameras?.length) {
        const existing = optional(row.generation),
          revision = existing.revision ?? randomUUID().toUpperCase();
        if (!row.generation)
          put(draft.id, '$.generation', {
            seed: 42,
            locked: false,
            enhance: true,
            revision,
            initialCaption: false,
            waiting: [],
          });
        const staged = new Set(list(existing.staged).map((v) => obj(v).id));
        if (!existing.staged) put(draft.id, '$.generation.staged', []);
        for (const t of draft.cameras.filter((t) => !staged.has(t.id)))
          put(draft.id, '$.generation.staged[#]', {
            id: uuid(t.id),
            camera: camera(t.camera),
            prompt:
              optional(optional(row.viewfinderMedia).caption).text ??
              optional(row.viewfinderMedia).importedPrompt ??
              '',
            revision,
            seed: existing.seed ?? 42,
            enhance: existing.enhance ?? true,
          });
      }
      put(draft.id, '$.updatedAt', new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'));
    }
    if (drafts.length) put('project', '$.updatedAt', new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'));
  }
  write(
    id: string,
    fields: Fields,
    assets: Map<string, Buffer> = new Map(),
    draft?: Draft,
    removed: string[] = [],
  ) {
    if (!this.writable || !this.rows.has(id)) throw Error('请先另存工作副本');
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      const fetchRow = () => obj(parse(db.prepare('SELECT json FROM manifest WHERE key=?').get(id)?.json));
      if (JSON.stringify(fetchRow()) !== JSON.stringify(this.rows.get(id)))
        throw Error('工程已在其他窗口修改，请重开后继续。');
      if (draft) {
        if (draft.id !== id) throw Error('会话已切换');
        this.patch(db, [draft]);
      }
      const removeAsset = db.prepare('DELETE FROM assets WHERE path=?');
      for (const name of removed) removeAsset.run('sessions/' + id + '/' + safeKey(name));
      const insert = db.prepare('INSERT INTO assets VALUES(?,?,?)');
      for (const [name, data] of assets) {
        const key = 'sessions/' + id + '/' + safeKey(name);
        for (let offset = 0; offset < data.length; offset += 1048576)
          insert.run(key, offset / 1048576, data.subarray(offset, offset + 1048576));
      }
      const put = db.prepare(
        'UPDATE manifest SET json=CAST(json_set(CAST(json AS TEXT),?,json(?)) AS BLOB) WHERE key=?',
      );
      for (const [path, value] of Object.entries(fields)) put.run('$.' + path, encodedField(path, value), id);
      const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      for (const key of ['project', id]) put.run('$.updatedAt', JSON.stringify(now), key);
      if (fields.lastOpenedAt) {
        put.run('$.lastOpenedSessionByTool.viewfinder', JSON.stringify(id), 'project');
        put.run('$.lastOpenedSessionId', JSON.stringify(id), 'project');
      }
      let row = fetchRow();
      const caption = refreshCaption(this.rows.get(id), row, (p: string) =>
        this.data('sessions/' + id + '/' + safeKey(p)),
      );
      if (caption) {
        for (const key of ['generation', 'viewfinderMedia'] as const)
          put.run('$.' + key, stringifySeeds(caption[key] ?? null), id);
        row = fetchRow();
      }
      db.exec('COMMIT');
      this.rows.set(id, row);
      if (fields.lastOpenedAt) this.project.last = id;
      const session = this.project.sessions.find((s) => s.id === id);
      if (session) {
        session.name = str(row.name);
        session.updatedAt = now;
        session.cover = row.previewRelativePath
          ? '/cover/' + this.token + '/' + id + '?v=' + Date.now()
          : undefined;
      }
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  // Session inventory and its assets share a transaction. Other tools' rows stay byte-for-byte intact.
  changeSessions(change: { add: Archive } | { remove: string } | { rename: string }) {
    if (!this.writable) throw Error('请先开启编辑或另存工作副本。');
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      const get = (key: string) =>
        obj(parse(db.prepare('SELECT json FROM manifest WHERE key=?').get(key)?.json));
      const header = get('project'),
        ids = list(header.sessions).map(uuid);
      if (header.id !== this.header.id || JSON.stringify(ids) !== JSON.stringify([...this.rows.keys()]))
        throw Error('项目会话目录已变化，请重新打开。');
      const put = db.prepare(
        "UPDATE manifest SET json=CAST(json_set(CAST(json AS TEXT),?,json(?)) AS BLOB) WHERE key='project'",
      );
      const update = (field: string, value: unknown) => put.run('$.' + field, encodedField(field, value));
      if ('rename' in change) {
        if (!change.rename.trim()) throw Error('请输入项目名称。');
        update('name', change.rename.trim());
      } else if ('add' in change) {
        const source = change.add;
        const [id] = source.rows.keys(),
          row = source.rows.get(id);
        if (source.rows.size !== 1 || row?.tool !== 'viewfinder' || ids.includes(id))
          throw Error('新会话数据无效。');
        db.prepare('INSERT INTO manifest VALUES(?,?)').run(id, Buffer.from(stringifySeeds(row)));
        const insert = db.prepare('INSERT INTO assets VALUES(?,?,?)');
        for (const asset of source.db
          .prepare('SELECT path,part,bytes FROM assets ORDER BY path,part')
          .iterate()) {
          if (!safeKey(asset.path).startsWith('sessions/' + id + '/')) throw Error('会话资源目录无效。');
          insert.run(asset.path, asset.part, asset.bytes);
        }
        update('sessions', [...ids, id]);
        update('lastOpenedSessionByTool.viewfinder', id);
        update('lastOpenedSessionId', id);
      } else {
        const id = uuid(change.remove),
          row = this.rows.get(id);
        if (!row || row.tool !== 'viewfinder' || JSON.stringify(get(id)) !== JSON.stringify(row))
          throw Error('会话已变化，请重新打开。');
        const remaining = ids.filter((value) => value !== id);
        const latest = (tool?: string) =>
          remaining
            .map((key) => this.rows.get(key)!)
            .filter((s) => (!tool || s.tool === tool) && s.lastOpenedAt)
            .sort((a, b) => String(b.lastOpenedAt).localeCompare(String(a.lastOpenedAt)))[0]?.id;
        update('sessions', remaining);
        if (header.lastOpenedSessionId === id) update('lastOpenedSessionId', latest() ?? null);
        if (optional(header.lastOpenedSessionByTool).viewfinder === id) {
          const next = latest('viewfinder');
          if (next) update('lastOpenedSessionByTool.viewfinder', next);
          else
            db.exec(
              "UPDATE manifest SET json=CAST(json_remove(CAST(json AS TEXT),'$.lastOpenedSessionByTool.viewfinder') AS BLOB) WHERE key='project'",
            );
        }
        db.prepare('DELETE FROM assets WHERE path>=? AND path<?').run(
          'sessions/' + id + '/',
          'sessions/' + id + '0',
        );
        db.prepare('DELETE FROM manifest WHERE key=?').run(id);
      }
      update('updatedAt', new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  async saveAs(destination: string, drafts: Draft[]) {
    const temp = await mkdtemp(join(dirname(destination), '.filmscene-'));
    const file = join(temp, 'copy.filmscene');
    try {
      await backup(this.db, file);
      const out = new DatabaseSync(file);
      try {
        out.exec('PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE');
        if (out.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' AND tbl_name='manifest'").get())
          throw Error('此清单含不支持的触发器');
        this.patch(out, drafts);
        out.exec('COMMIT');
      } finally {
        out.close();
      }
      // Publish a finished archive atomically. Existing files and aliases of the source are protected.
      try {
        await link(file, destination);
      } catch (error) {
        // exFAT and some network shares lack hard links. Never overwrite an existing path.
        if (
          !['ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'ENOSYS', 'EINVAL', 'EXDEV'].includes(
            (error as NodeJS.ErrnoException).code ?? '',
          )
        )
          throw error;
        await copyFile(file, destination, constants.COPYFILE_EXCL);
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw Error('请选择新的文件名，已有文件已保留');
      throw e;
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
}
