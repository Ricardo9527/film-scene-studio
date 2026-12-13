import type { Archive } from './archive';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { prices, quote, states, type Entry, type UsageEvent } from './usageReport';
export { quote, report, period, midnight, prices } from './usageReport';
export type { UsageEvent } from './usageReport';

// Personal data lives only in Electron's per-user directory. No credential, project
// filename, server error, prompt, image or POST body is copied into this ledger.
export class Ledger {
  private rows = new Map<string, Entry>();
  warning = '';
  constructor(private folder?: string) {
    if (!folder) return;
    try {
      mkdirSync(folder, { recursive: true });
      for (const file of readdirSync(folder))
        if (file.endsWith('.json')) {
          try {
            const row: Entry = JSON.parse(readFileSync(join(folder, file), 'utf8'));
            if (
              typeof row.id !== 'string' ||
              !Object.hasOwn(prices, row.task) ||
              !Object.hasOwn(states, row.state) ||
              ![row.group, row.session, row.sessionID, row.project, row.projectID].every(
                (v) => typeof v === 'string',
              ) ||
              ![row.date, row.first, row.extra, row.quantity, row.total].every(
                (v) => Number.isSafeInteger(v) && v >= 0,
              ) ||
              row.quantity < 1 ||
              row.total !== row.first + (row.quantity - 1) * row.extra ||
              (row.targets != null &&
                (!Array.isArray(row.targets) || !row.targets.every((v) => typeof v === 'string')))
            )
              throw Error();
            if (row.state === 'preparing') row.state = 'unsent';
            if (row.state === 'submitted') row.state = 'uncertain';
            this.rows.set(row.id, row);
          } catch {
            this.warning = '部分历史记录无法读取，合计可能不完整。';
          }
        }
    } catch {
      this.warning = '无法读取本机历史消耗。';
    }
  }
  entries() {
    const batched = new Set(Array.from(this.rows.values()).flatMap((r) => r.targets ?? []));
    return Array.from(this.rows.values()).filter((r) => !batched.has(r.id));
  }
  record(a: Archive, id: string, e: UsageEvent, now = Date.now()) {
    const session = a.rows.get(id);
    if (!a.writable || !session || !e.id || !Object.hasOwn(states, e.state)) return;
    const old = this.rows.get(e.id);
    if (
      old &&
      (old.state === 'success' || old.projectID !== a.header.id || old.sessionID !== id || old.task !== e.task)
    )
      return;
    // Opening or polling a pre-existing operation does not establish local origin.
    if (!old && !(e.state === 'preparing' || e.state === 'queued' || (e.state === 'submitted' && !e.operation)))
      return;
    const pending = old && ['preparing', 'queued', 'unsent'].includes(old.state);
    if (old && ['failed', 'rejected'].includes(old.state) && e.state === 'uncertain') return;
    if (old && !pending && (e.state === 'preparing' || e.state === 'queued' || e.state === 'unsent')) return;
    const row: Entry = old
      ? { ...old }
      : {
          ...quote(e.task, e.quantity, e.output),
          id: e.id,
          state: e.state,
          date: now,
          group: (e.retryOf && this.rows.get(e.retryOf)?.group) || e.group || e.id,
          retryOf: e.retryOf,
          targets: e.targets?.slice(),
          title: e.title,
          projectID: String(a.header.id),
          project: a.project.name,
          sessionID: id,
          session: String(session.name),
        };
    if (pending && e.state === 'submitted') {
      Object.assign(row, quote(e.task, e.quantity ?? old.quantity, e.output ?? old.output));
      row.date = now;
      if (e.title) row.title = e.title;
      if (e.targets) row.targets = e.targets.slice();
    }
    if (e.operation) row.operation = e.operation;
    row.state = e.state;
    this.rows.set(e.id, row);
    if (this.folder)
      try {
        const file = join(this.folder, createHash('sha256').update(e.id).digest('hex') + '.json');
        const temp = file + '.' + randomUUID();
        writeFileSync(temp, JSON.stringify(row), { flag: 'wx', mode: 0o600 });
        renameSync(temp, file);
      } catch {
        this.warning = '历史消耗保存失败，本次记录可能在退出后丢失。';
      }
  }
}
let local: Ledger | undefined;
function ledger() {
  if (!local) {
    const { app } = require('electron');
    local = new Ledger(app ? join(app.getPath('userData'), 'Credits-v1') : undefined);
  }
  return local;
}
export function recordUsage(a: Archive, id: string, event: UsageEvent) {
  try {
    ledger().record(a, id, event);
  } catch {
    if (local) local.warning = '部分历史记录无法更新。';
  }
}
export async function usage(_ctx: unknown, action: string, _data?: unknown) {
  if (action === 'list') return { entries: ledger().entries(), warning: ledger().warning };
  if (action === 'billing')
    return require('electron').shell.openExternal('https://atlas.worldlabs.ai/settings/usage/developer');
  throw Error('未知的历史消耗操作');
}
