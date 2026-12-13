import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  period,
  presets,
  midnight,
  monthStart,
  prices,
  report,
  states,
  sum,
  type Entry,
  type Task,
} from '../native/usageReport';
import type { Desktop } from '../native/contracts';
import './usage.css';
const digits = (v: number) => v.toLocaleString('en-US');
const day = (t: number) => new Date(t).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
const date = (t: number) => new Date(t).toLocaleDateString('zh-CN');
const tasks = Object.keys(prices) as Task[];
const call = (action: string) => (window as unknown as { desktop: Desktop }).desktop.usage('', action);
function Dates({
  selected,
  range,
  choose,
}: {
  selected: number;
  range: number[];
  choose: (p: number, r?: number[]) => void;
}) {
  const [anchor, setAnchor] = useState<number>(),
    [page, setPage] = useState(monthStart(range[1]));
  const today = midnight();
  function calendar(t: number) {
    const month = new Date(t),
      start = month.getDay(),
      count = new Date(monthStart(t, 1) - 1).getDate();
    return (
      <div className="usage-month">
        <strong>
          {month.getFullYear()} 年 {month.getMonth() + 1} 月
        </strong>
        <div>
          {Array.from('日一二三四五六').map((c) => (
            <small key={c}>{c}</small>
          ))}
          {Array.from({ length: 42 }, (_, i) => {
            if (i < start || i >= count + start) return <span key={i} />;
            const d = midnight(month, i - start);
            return (
              <button
                key={i}
                disabled={d > today}
                title={date(d)}
                data-between={anchor == null && d > range[0] && d < range[1]}
                aria-pressed={anchor != null ? anchor === d : range.includes(d)}
                onClick={() =>
                  anchor == null ? setAnchor(d) : choose(-1, [Math.min(anchor, d), Math.max(anchor, d)])
                }
              >
                {i - start + 1}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  return (
    <div className="usage-dates usage-pop">
      <div>
        {presets.map((name, i) => (
          <button key={name} aria-pressed={selected === i && anchor == null} onClick={() => choose(i)}>
            {name}
          </button>
        ))}
      </div>
      <div>
        <div className="usage-pages">
          <button title="上个月" onClick={() => setPage(monthStart(page, -1))}>
            <ChevronLeft />
          </button>
          {calendar(monthStart(page, -1))}
          {calendar(page)}
          <button
            title="下个月"
            disabled={monthStart(page, 1) > today}
            onClick={() => setPage(monthStart(page, 1))}
          >
            <ChevronRight />
          </button>
        </div>
        <p>
          {anchor != null
            ? '已选 ' + date(anchor) + ' · 请选择结束日期'
            : range.map(date).join(' – ') + ' · ' + (Math.round((range[1] - range[0]) / 86400000) + 1) + ' 天'}
        </p>
        <small>{Intl.DateTimeFormat().resolvedOptions().timeZone}</small>
      </div>
    </div>
  );
}
function Dot({ color }: { color: string }) {
  return <i className="usage-dot" style={{ background: color }} />;
}
function Detail({ e }: { e: Entry }) {
  const [name, code, unit, color] = prices[e.task];
  const title = [name, e.title !== name ? e.title : null, e.output].filter(Boolean).join(' · ');
  const basis =
    e.quantity === 1
      ? digits(e.first)
      : e.first === e.extra
        ? e.quantity + ' × ' + e.first
        : e.first + ' + ' + (e.quantity - 1) + ' × ' + e.extra;
  return (
    <details>
      <summary>
        <time>{new Date(e.date).toLocaleString('zh-CN', { hour12: false })}</time>
        <span>
          <Dot color={color} />
          {e.retryOf ? '重试 · ' : ''}
          {e.state === 'queued' ? '新视角生成 · 等待机位' : title}
        </span>
        <small>{states[e.state]}</small>
        <b>
          {e.state === 'queued'
            ? '批次未定'
            : e.state === 'rejected' || e.state === 'unsent'
              ? '0'
              : digits(e.total)}
        </b>
      </summary>
      <div>
        {e.state !== 'queued' && (
          <>
            {name} · {code}
            <br />
            {e.rate} · {basis} · {e.quantity} {unit}
            <br />
          </>
        )}
        本地编号　{e.id}
        <br />
        {e.operation && (
          <>
            Atlas 任务　{e.operation}
            <br />
          </>
        )}
        {e.retryOf && (
          <>
            重试来源　{e.retryOf}
            <br />
          </>
        )}
        操作组　{e.group}
      </div>
    </details>
  );
}
function Rates() {
  return (
    <div className="usage-pop usage-rates">
      <strong>计价说明（积分）</strong>　<small>Atlas · 2026-12-07</small>
      {tasks.map((t) => {
        const [name, code, unit, color, r] = prices[t];
        const rates =
          r.length === 1
            ? digits(r[0]) + ' / ' + unit
            : r.length === 2
              ? '每' + unit + ' · RGB ' + r[0] + '，RGBD ' + r[1]
              : '首帧 / 同批追加 · RGB ' + r[0] + ' / ' + r[2] + '，RGBD ' + r[1] + ' / ' + r[3];
        return (
          <div key={t}>
            <span>
              <Dot color={color} />
              {name} <small>{code}</small>
            </span>
            <span>{rates}</span>
          </div>
        );
      })}
      <p>
        每次提交独立计价。首图估深和自动场景描述分两笔记录，生成内置增强包含在本次报价中。仅汇总本机记录的云端成功请求，实际结算以
        Atlas 为准。
      </p>
    </div>
  );
}
export function Usage({ close }: { close: () => void; [key: string]: unknown }) {
  const [entries, setEntries] = useState<Entry[]>([]),
    [warning, setWarning] = useState('');
  const [task, setTask] = useState<string[]>([]),
    [project, setProject] = useState<string[]>([]),
    [dayFocus, setDay] = useState<number>();
  const [preset, setPreset] = useState(3),
    [custom, setCustom] = useState<number[]>(),
    [now, setNow] = useState(new Date());
  const [pop, setPop] = useState(''),
    [byProject, setBy] = useState(false),
    [hover, setHover] = useState<number>();
  const range = useMemo(() => custom ?? period(preset, now), [custom, preset, now]);
  const r = useMemo(
    () => report(entries, range, task, project, dayFocus, byProject),
    [entries, range, task, project, dayFocus, byProject],
  );
  useEffect(() => {
    let active = true,
      timer: number;
    const refresh = () => {
      clearTimeout(timer);
      setNow(new Date());
      timer = window.setTimeout(refresh, midnight(new Date(), 1) - Date.now() + 20);
      call('list')
        .then(({ entries, warning }) => {
          if (active) {
            setEntries(entries);
            setWarning(warning);
          }
        })
        .catch((e) => {
          if (active) setWarning(String(e));
        });
    };
    refresh();
    const events = [
      'focus',
      'vf-render-progress',
      'vf-video-progress',
      'vf-splat-progress',
      'vf-usage-progress',
    ];
    for (const event of events) window.addEventListener(event, refresh);
    return () => {
      active = false;
      clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, refresh);
    };
  }, []);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (pop) setPop('');
        else close();
      }
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [pop, close]);
  const toggle = (p: string) => setPop(pop === p ? '' : p);
  function filter(name: string, options: [string, string][], values: string[], change: (v: string[]) => void) {
    const all = '全部' + name,
      choose = (id?: string) => {
        setDay(undefined);
        change(!id ? [] : values.includes(id) ? values.filter((i) => i !== id) : [...values, id]);
      };
    return (
      <div className="usage-picker">
        <button onClick={() => toggle(name)}>
          {!values.length
            ? all
            : values.length === 1
              ? options.find((o) => o[0] === values[0])?.[1]
              : name + ' · ' + values.length}
          <ChevronDown />
        </button>
        {pop === name && (
          <div className="usage-pop usage-choices">
            <button aria-pressed={!values.length} onClick={() => choose()}>
              {all}
            </button>
            {options.map(([id, label]) => (
              <button key={id} aria-pressed={values.includes(id)} onClick={() => choose(id)}>
                {name === '任务' && <Dot color={prices[id as Task][3]} />}
                {label}
              </button>
            ))}
            {!options.length && <p>暂无项目</p>}
          </div>
        )}
      </div>
    );
  }
  const peak = r.chart.reduce((v, d) => Math.max(v, d.total), 0),
    unit = Math.pow(10, Math.floor(Math.log10(peak / 3 || 1))),
    step = Math.max(1, Math.ceil(peak / 3 / unit) * unit);
  const hovered = r.chart.find((d) => d.day === hover);
  return (
    <div
      className="shade usage-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
        else if (!(e.target as Element).closest('.usage-picker,.usage-pop')) setPop('');
      }}
    >
      <div role="dialog" aria-label="历史消耗" className="usage-sheet">
        <div className="usage-line">
          <h2>历史消耗</h2>
          <span className="spacer" />
          <div className="usage-picker">
            <button onClick={() => toggle('rates')}>计价说明</button>
            {pop === 'rates' && <Rates />}
          </div>
          <button onClick={() => call('billing').catch((e) => setWarning(String(e)))}>
            在 Atlas 查看官方账单 ↗
          </button>
          <button title="关闭" onClick={close}>
            <X />
          </button>
        </div>
        <div className="usage-line">
          {filter(
            '任务',
            tasks.filter((t) => t !== 'frameboy').map((t) => [t, prices[t][0]]),
            task,
            setTask,
          )}
          {filter(
            '项目',
            [...r.names].sort((a, b) => a[1].localeCompare(b[1])),
            project,
            setProject,
          )}
          <span className="spacer" />
          <div className="usage-picker">
            <button onClick={() => toggle('dates')}>
              {presets[preset] ?? range.map(date).join(' – ')} <ChevronDown />
            </button>
            {pop === 'dates' && (
              <Dates
                selected={preset}
                range={range}
                choose={(p, r) => {
                  setPreset(p);
                  setCustom(r);
                  setDay(undefined);
                  setPop('');
                }}
              />
            )}
          </div>
        </div>
        {warning && <p className="usage-warning">{warning}</p>}
        <section className="usage-card">
          <div className="usage-line">
            <div>
              <small>消耗积分</small>
              <div className="usage-total">{digits(r.total)}</div>
            </div>
            <span className="spacer" />
            <div>
              <small>每日用量 · 按任务</small>
              {hovered && (
                <p>
                  {day(hovered.day)} · {digits(hovered.total)}
                </p>
              )}
            </div>
          </div>
          <div className="usage-chart">
            <div>
              {[3, 2, 1, 0].map((i) => (
                <small key={i}>{digits(i * step)}</small>
              ))}
            </div>
            <div onMouseLeave={() => setHover(undefined)}>
              {r.chart.map((d, i) => (
                <button
                  key={d.day}
                  aria-pressed={dayFocus === d.day}
                  aria-label={date(d.day) + ' · ' + d.total}
                  title={[
                    date(d.day) + ' · ' + digits(d.total),
                    ...d.bars.flatMap((n, j) => (n ? [r.series[j].name + ' · ' + digits(n)] : [])),
                  ].join('\n')}
                  onFocus={() => setHover(d.day)}
                  onMouseEnter={() => setHover(d.day)}
                  onClick={() => setDay(dayFocus === d.day ? undefined : d.day)}
                >
                  {d.bars.map((n, j) => (
                    <i
                      key={j}
                      style={{ background: r.series[j].color, height: (n / (step * 3)) * 100 + '%' }}
                    />
                  ))}
                  {i % Math.ceil(r.chart.length / 10) === 0 && <small>{day(d.day)}</small>}
                </button>
              ))}
            </div>
          </div>
          {r.empty && <p>{r.empty}</p>}
          <div className="usage-line usage-legend">
            {r.series.map((s) => (
              <span key={s.name}>
                <Dot color={s.color} />
                {s.name}
              </span>
            ))}
          </div>
        </section>
        <div className="usage-line">
          <strong>分类明细</strong>
          {dayFocus != null && (
            <>
              <small>{date(dayFocus)}</small>
              <button onClick={() => setDay(undefined)}>显示整个时段</button>
            </>
          )}
          <span className="spacer" />
          <button aria-pressed={!byProject} onClick={() => setBy(false)}>
            按任务
          </button>
          <button aria-pressed={byProject} onClick={() => setBy(true)}>
            按项目
          </button>
        </div>
        <table>
          <thead>
            <tr>
              <th>{byProject ? '项目' : '任务'}</th>
              <th>成功笔数</th>
              <th>积分</th>
            </tr>
          </thead>
          <tbody>
            {r.breakdown.map((b, i) => (
              <tr key={i}>
                <td>
                  {b.task && <Dot color={prices[b.task][3]} />}
                  {b.name}
                </td>
                <td>{b.count}</td>
                <td>{digits(b.total)}</td>
              </tr>
            ))}
            {!r.breakdown.length && (
              <tr>
                <td colSpan={3}>暂无成功任务</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <th>合计</th>
              <th>{r.details.filter((e) => e.state === 'success').length}</th>
              <th>{digits(sum(r.details))}</th>
            </tr>
          </tfoot>
        </table>
        <div className="usage-line">
          <strong>逐笔记录</strong>
          <span className="spacer" />
          <small>
            共 {r.details.length} 笔 · 扣费待确认{' '}
            {r.details.filter((e) => ['failed', 'uncertain'].includes(e.state)).length} 笔
          </small>
        </div>
        {!r.details.length && <p>{r.empty || '当天没有任务'}</p>}
        {[...r.groups].map(([id, items]) => (
          <section key={id} className="usage-card usage-details">
            <div className="usage-line">
              <small>
                {r.names.get(items[0].projectID)}　/　{items[0].session}
              </small>
              <span className="spacer" />
              {items.length > 1 && (
                <small>
                  同次操作 · {items.length} 笔 · 成功合计 {digits(sum(items))}
                </small>
              )}
            </div>
            {items.map((e) => (
              <Detail key={e.id} e={e} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
