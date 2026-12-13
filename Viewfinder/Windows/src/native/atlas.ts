import { parseSeeds, stringifySeeds } from './seed';
import { createHash } from 'node:crypto';
import type { Fields } from './contracts';

export class Problem extends Error {
  constructor(
    text: string,
    readonly terminal = false,
    readonly rejected = false,
  ) {
    super(text);
  }
}
export function identifier(v: unknown) {
  if (typeof v !== 'string' || !/^[-a-zA-Z0-9_]+$/.test(v))
    throw new Problem('Atlas 返回的资源编号无效，请继续读取原任务。');
  return v;
}
function explain(status: number) {
  switch (status) {
    case 400:
    case 422:
      return '输入无效，请检查深度、画幅、提示词和机位。';
    case 401:
      return '密钥无效，请在 Atlas 设置中更新。';
    case 402:
      return '积分不足或超出预算，请检查项目余额和限额。';
    case 403:
      return '访问被拒绝，请检查密钥权限及所属项目。';
    case 404:
      return '未找到任务或素材，请核对密钥项目及素材保留期限。';
    case 409:
      return '幂等键冲突，请核对原任务。';
    case 429:
      return '服务限流，请稍后继续原任务。';
    default:
      return '连接异常，请稍后继续原任务。';
  }
}
const base = 'https://api.atlas.worldlabs.ai/api/v2/';
export class Atlas {
  constructor(
    private readonly key: string,
    private readonly signal?: AbortSignal,
  ) {}
  private async request(url: string, options: RequestInit) {
    try {
      const r = await fetch(url, { ...options, signal: this.signal, redirect: 'error' });
      if (!r.ok)
        throw new Problem(
          'Atlas HTTP ' + r.status + ' · ' + explain(r.status),
          false,
          url.startsWith(base + 'tasks:') && [400, 401, 402, 403, 422, 429].includes(r.status),
        );
      return r;
    } catch (e) {
      if (e instanceof Problem) throw e;
      throw new Problem('网络连接中断，检查网络后继续原任务。');
    }
  }
  async api(path: string, body?: Fields, key?: string): Promise<Fields> {
    const headers: Record<string, string> = { 'WLT-Api-Key': this.key, 'Content-Type': 'application/json' };
    if (key) headers['Idempotency-Key'] = identifier(key);
    const r = await this.request(base + path, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? stringifySeeds(body) : undefined,
    });
    const text = await r.text();
    if (text.includes(this.key)) throw new Problem('服务响应包含敏感字段，已停止处理。');
    return parseSeeds(text);
  }
  async upload(bytes: Buffer, ext: string) {
    const name = 'viewfinder.' + ext;

    const small = bytes.length < 10 * 1024 * 1024;
    const uploadKey = small ? 'vf-' + createHash('sha256').update(bytes).digest('hex') : undefined;
    const asset = await this.api(
      'assets',
      { asset: { displayName: name, ...(small ? { base64: bytes.toString('base64') } : {}) } },
      uploadKey,
    );
    const id = identifier(asset.id);
    if (!small) {
      const path = 'assets/' + id;
      const info = await this.api(path + ':createUploadUrl', {
        contentType: ext === 'exr' ? 'image/x-exr' : ext === 'jpg' ? 'image/jpeg' : 'image/' + ext,
        contentLength: bytes.length,
      });
      const url = new URL(String(info.uploadUrl));
      if (url.protocol !== 'https:' || !['PUT', 'POST'].includes(String(info.method)))
        throw new Problem('无效的签名上传地址。');
      await this.request(url.href, {
        method: String(info.method),
        headers: info.headers as Record<string, string>,
        body: new Uint8Array(bytes),
      });
      await this.api(path + ':completeUpload', {});
    }
    return { assetId: id };
  }
  async download(id: string) {
    const link = await this.api('assets/' + identifier(id) + ':createReadUrl', {});
    const url = new URL(String(link.readUrl));
    if (url.protocol !== 'https:') throw new Problem('无效的签名下载地址。');
    return Buffer.from(await (await this.request(url.href, {})).arrayBuffer());
  }
}
