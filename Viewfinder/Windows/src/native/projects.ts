import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { closeSync, openSync, unlinkSync } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { DirectoryEntry, ProjectIndex } from './contracts';

export function projectName(input: string) {
  const name = input
    .trim()
    .replace(/\.filmscene$/i, '')
    .trim();
  if (
    !name ||
    name.startsWith('.') ||
    /[\\/:*?"<>|\x00-\x1f]/.test(name) ||
    /\.filmscene$|\.$|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)
  )
    throw Error('项目名称无效，请去掉路径符号、保留名和重复后缀。');
  return name;
}
export function createEmpty(path: string, name: string) {
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const doc = {
    id: randomUUID().toUpperCase(),
    name: projectName(name),
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
    sessions: [],
    lastOpenedSessionByTool: {},
  };
  try {
    closeSync(openSync(path, 'wx'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw Error('此位置已有同名工程。');
    throw e;
  }
  try {
    const db = new DatabaseSync(path);
    try {
      db.exec(
        'PRAGMA application_id=0x4653434E; PRAGMA user_version=1; BEGIN; CREATE TABLE manifest(key TEXT PRIMARY KEY,json BLOB NOT NULL); CREATE TABLE assets(path TEXT NOT NULL,part INTEGER NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(path,part))',
      );
      db.prepare("INSERT INTO manifest VALUES('project',?)").run(Buffer.from(JSON.stringify(doc)));
      db.exec('COMMIT');
    } finally {
      db.close();
    }
  } catch (e) {
    unlinkSync(path);
    throw e;
  }
}
// Scan headers only, without parsing session payloads or expanding assets.
function header(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
    if (
      db.prepare('PRAGMA application_id').get()?.application_id !== 0x4653434e ||
      db.prepare('PRAGMA user_version').get()?.user_version !== 1
    )
      return;
    db.prepare('SELECT path,part,bytes FROM assets LIMIT 0').all();
    const value = db
      .prepare("SELECT CAST(json AS TEXT) AS data FROM manifest WHERE key='project'")
      .get()?.data;
    const project = JSON.parse(String(value));
    const ids = new Set(
      db
        .prepare("SELECT key FROM manifest WHERE key<>'project'")
        .all()
        .map((r) => r.key),
    );
    if (
      project.schemaVersion !== 1 ||
      typeof project.name !== 'string' ||
      !Array.isArray(project.sessions) ||
      project.sessions.length !== ids.size ||
      !project.sessions.every((id: string) => ids.delete(id))
    )
      return;
    return project.name as string;
  } finally {
    db.close();
  }
}
export async function scanProjects(
  directory: string,
  recent: string[],
  custom: boolean,
): Promise<ProjectIndex> {
  const result: ProjectIndex = { directory, entries: [], custom };
  const candidates = [...recent];
  try {
    const names = await readdir(directory);
    candidates.push(
      ...names.filter((n) => !n.startsWith('.') && /\.filmscene$/i.test(n)).map((n) => join(directory, n)),
    );
  } catch (e) {
    if (custom || (e as NodeJS.ErrnoException).code !== 'ENOENT')
      result.error = '无法访问项目目录，请检查磁盘或选择其他位置。';
  }
  const resolved = await Promise.allSettled(
    candidates.map(async (p) => {
      const path = await realpath(p),
        s = await stat(path, { bigint: true });
      if (!s.isFile() || !/\.filmscene$/i.test(path)) return;
      return { path, identity: s.ino ? String(s.dev) + '-' + s.ino : path };
    }),
  );
  const seen = new Set<string>(),
    other: DirectoryEntry[] = [];
  for (const [i, item] of resolved.entries()) {
    if (item.status !== 'fulfilled' || !item.value || seen.has(item.value.identity)) continue;
    const { path, identity } = item.value;
    seen.add(identity);
    try {
      const name = header(path);
      if (!name) continue;
      const entry = { name, path, recent: i < recent.length };
      if (entry.recent) result.entries.push(entry);
      else other.push(entry);
    } catch {
      /* Invalid and offline entries are absent until the next scan. */
    }
  }
  result.entries.push(
    ...other.sort(
      (a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }) || a.path.localeCompare(b.path),
    ),
  );
  return result;
}
export function readEnvironmentKey(text: string) {
  for (const line of text.split(/\r?\n/)) {
    const value = line.match(/^\s*(?:export\s+)?WLT_API_KEY\s*=\s*(.*)$/)?.[1]?.trim();
    if (value === undefined) continue;
    if (value[0] === '"' || value[0] === "'") {
      const end = value.indexOf(value[0], 1);
      if (end < 0) throw Error('atlas.env 中密钥的引号未闭合。');
      return value.slice(1, end);
    }
    return value.split('#')[0].trim();
  }
}
