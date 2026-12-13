// Keep the persisted rate snapshot independent of future changes to this table.
export const prices = {
  pose: ['照片估深', 'images2PosedRGBD', '张输入图', '#E9A60A', [2]],
  image: ['图片生成', 'atlasTextToImage', '张输出图', '#E0857A', [40, 50]],
  render: ['新视角生成', 'atlasGenerate', '输出帧', '#E16029', [40, 50, 8, 10]],
  chisel: ['Chisel 生成', 'atlasChisel', '输出帧', '#8FA3B8', [40, 50, 8, 10]],
  draft: ['高斯草稿', 'posedImages2Splats · refine=false', '次请求', '#3987E5', [500]],
  refined: ['高斯精修', 'posedImages2Splats · refine=true', '次请求', '#66D3F5', [5000]],
  mesh: ['云端网格生成', 'splats2Mesh', '个世界', '#DCC88D', [500]],
  caption: ['提示词增强', 'atlasComposePrompt / atlasEnhancePrompt', '次请求', '#14AB7D', [20]],
  edit: ['图片编辑', 'imageEdit', '次请求', '#F06A66', [125]],
  upscale: ['图片放大', 'imageUpscale / marble5 image.upscale', '张图片', '#AED768', [10]],
  chiselCaption: ['Chisel 描述', 'chiselCaption / chiselCaptionUpdate', '次请求', '#C9A27E', [20]],
  frameboy: ['Frameboy', 'Atlas Studio · Frameboy', '次计费会话', '#ABB6CC', [500]],
} as const;
export type Task = keyof typeof prices;
export const states = {
  queued: '排队 · 待合批',
  preparing: '准备中',
  submitted: '等待结果',
  failed: '失败 · 扣费待确认',
  success: '成功',
  uncertain: '扣费待确认',
  unsent: '未提交',
  rejected: '失败 · 不计费',
};
export interface UsageEvent {
  id: string;
  task: Task;
  state: keyof typeof states;
  quantity?: number;
  output?: 'RGB' | 'RGBD';
  title?: string;
  group?: string;
  retryOf?: string;
  operation?: string;
  targets?: string[];
}
export function quote(task: Task, quantity = 1, output?: 'RGB' | 'RGBD') {
  if (!Object.hasOwn(prices, task) || task === 'frameboy' || !Number.isSafeInteger(quantity) || quantity < 1)
    throw Error('任务或数量无效');
  const rates: readonly number[] = prices[task][4];
  if (rates.length === 1 && output != null) throw Error('该任务无需指定输出格式');
  if (rates.length > 1) output ??= task === 'image' ? 'RGB' : 'RGBD';
  const index = output === 'RGBD' ? 1 : 0,
    first = rates[index],
    extra = rates[index + 2] ?? first;
  const total = first + (quantity - 1) * extra;
  if (!Number.isSafeInteger(total)) throw Error('消耗数值无效');
  return { task, quantity, output, first, extra, total, rate: 'Developer · 2026-12-07' };
}
export type Entry = UsageEvent &
  ReturnType<typeof quote> & {
    projectID: string;
    sessionID: string;
    project: string;
    session: string;
    date: number;
    group: string;
  };
export const presets = ['今天', '昨天', '近 7 天', '近 30 天', '近 90 天', '本月至今', '上月'];
export const midnight = (d = new Date(), offset = 0) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime();
export const monthStart = (t: number, offset = 0) => {
  const d = new Date(t);
  return +new Date(d.getFullYear(), d.getMonth() + offset, 1);
};
export function period(preset: number, now = new Date()): number[] {
  const today = midnight(now);
  if (preset === 6) return [monthStart(today, -1), midnight(new Date(monthStart(today)), -1)];
  if (preset === 5) return [monthStart(today), today];
  return [midnight(now, -[0, 1, 6, 29, 89][preset]), preset === 1 ? midnight(now, -1) : today];
}
export const sum = (entries: Entry[]) => entries.reduce((n, e) => n + (e.state === 'success' ? e.total : 0), 0);
export function report(
  entries: Entry[],
  range: number[],
  tasks: string[] = [],
  projects: string[] = [],
  focus?: number,
  byProject = false,
) {
  const sorted = entries.slice().sort((a, b) => b.date - a.date),
    names = new Map<string, string>(),
    counts = new Map<string, number>();
  for (const e of sorted)
    if (!names.has(e.projectID)) {
      names.set(e.projectID, e.project);
      counts.set(e.project, (counts.get(e.project) ?? 0) + 1);
    }
  for (const [id, n] of names) if (counts.get(n)! > 1) names.set(id, n + ' · ' + id.slice(0, 6));
  const days = new Map<number, Map<Task, number>>(),
    totals = new Map<Task, number>();
  for (let t = range[0]; t <= range[1]; t = midnight(new Date(t), 1)) days.set(t, new Map());
  const rows = sorted.filter(
    (e) =>
      (!tasks.length || tasks.includes(e.task)) &&
      (!projects.length || projects.includes(e.projectID)) &&
      days.has(midnight(new Date(e.date))),
  );
  const details: Entry[] = [],
    breakdown = new Map<string, { name: string; count: number; total: number; task?: Task }>(),
    groups = new Map<string, Entry[]>();
  for (const e of rows) {
    const day = midnight(new Date(e.date)),
      m = days.get(day)!;
    if (e.state === 'success') {
      m.set(e.task, (m.get(e.task) ?? 0) + e.total);
      totals.set(e.task, (totals.get(e.task) ?? 0) + e.total);
    }
    if (focus != null && day !== focus) continue;
    details.push(e);
    if (!groups.has(e.group)) groups.set(e.group, []);
    groups.get(e.group)!.push(e);
    if (e.state !== 'success') continue;
    const key = byProject ? e.projectID : e.task;
    if (!breakdown.has(key))
      breakdown.set(key, {
        name: byProject ? names.get(e.projectID)! : prices[e.task][0],
        task: byProject ? undefined : e.task,
        count: 0,
        total: 0,
      });
    const s = breakdown.get(key)!;
    s.count++;
    s.total += e.total;
  }
  const ranked = [...totals.keys()].sort((a, b) => totals.get(b)! - totals.get(a)! || a.localeCompare(b));
  const series = ranked
    .slice(0, 7)
    .map((task) => ({ name: prices[task][0] as string, color: prices[task][3] as string, tasks: [task] }));
  if (ranked.length > 7) series.push({ name: '其他', color: '#8790a5', tasks: ranked.slice(7) });
  const chart = Array.from(days, ([day, m]) => ({
    day,
    total: Array.from(m.values()).reduce((a, b) => a + b, 0),
    bars: series.map((s) => s.tasks.reduce((a, t) => a + (m.get(t) ?? 0), 0)),
  }));
  const empty = !entries.length
    ? '暂无本机消耗记录'
    : !rows.length
      ? '没有符合筛选条件的记录'
      : !sum(rows)
        ? '所选时段暂无成功任务'
        : '';
  return {
    names,
    chart,
    series,
    total: sum(rows),
    details,
    groups,
    empty,
    breakdown: [...breakdown.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
  };
}
