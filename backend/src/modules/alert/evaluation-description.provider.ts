import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { isAxiosError } from 'axios';
import type { ConfigurationKey, EvaluationDescriptionPlan, MetadataResults } from './evaluation-descriptions';

type Kind = 'typology' | 'rule';

interface Budget {
  readonly deadline: number;
  readonly signal: AbortSignal;
  readonly take: () => boolean;
  readonly stop: () => void;
}

interface Retrieved {
  readonly rows: readonly unknown[];
  readonly failed: readonly ConfigurationKey[];
}

const PAGE_SIZE = 100;
const MAX_KEYS = 200;
const MAX_URL_BYTES = 6000;
const MAX_REQUESTS = 20;
const REQUEST_TIMEOUT_MS = 3000;
const TOTAL_TIMEOUT_MS = 5000;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keyString(key: ConfigurationKey): string {
  return JSON.stringify([key.id, key.cfg]);
}

function distinct(keys: readonly ConfigurationKey[]): ConfigurationKey[] {
  return [...new Map(keys.map((key) => [keyString(key), key])).values()];
}

function requestUrl(origin: string, kind: Kind, keys: readonly ConfigurationKey[], offset: number): string {
  const url = new URL(`/v1/admin/configuration/${kind}`, origin);
  url.searchParams.set('limit', String(PAGE_SIZE));
  url.searchParams.set('offset', String(offset));
  url.searchParams.set('order', 'ASC');

  for (const [index, key] of keys.entries()) {
    url.searchParams.set(`keys[${index}][id]`, key.id);
    url.searchParams.set(`keys[${index}][cfg]`, key.cfg);
  }

  return url.href;
}

function chunks(
  origin: string,
  kind: Kind,
  keys: readonly ConfigurationKey[],
): { chunks: ConfigurationKey[][]; failed: ConfigurationKey[] } {
  const result: ConfigurationKey[][] = [];
  const failed: ConfigurationKey[] = [];
  let current: ConfigurationKey[] = [];

  for (const key of keys) {
    const next = [...current, key];
    const tooLarge = next.length > MAX_KEYS || Buffer.byteLength(requestUrl(origin, kind, next, Number.MAX_SAFE_INTEGER)) > MAX_URL_BYTES;

    if (tooLarge && current.length > 0) {
      result.push(current);
      current = [];
    }

    if (Buffer.byteLength(requestUrl(origin, kind, [key], Number.MAX_SAFE_INTEGER)) > MAX_URL_BYTES) {
      failed.push(key);
    } else {
      current.push(key);
    }
  }

  if (current.length > 0) result.push(current);

  return { chunks: result, failed };
}

function page(body: unknown, offset: number, keyCount: number): { rows: readonly unknown[]; total: number } | undefined {
  if (!record(body) || !Array.isArray(body.data) || !record(body.meta)) return undefined;

  const { total, limit, offset: receivedOffset } = body.meta;

  if (
    typeof total !== 'number' ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    total > keyCount ||
    limit !== PAGE_SIZE ||
    receivedOffset !== offset ||
    body.data.length > PAGE_SIZE ||
    offset + body.data.length > total
  ) {
    return undefined;
  }

  return { rows: body.data as unknown[], total };
}

function acceptRows(rows: readonly unknown[], tenantId: string, allowed: ReadonlySet<string>, seen: Set<string>): boolean {
  for (const row of rows) {
    if (!record(row) || typeof row.id !== 'string' || typeof row.cfg !== 'string' || row.tenantId !== tenantId) {
      return false;
    }

    const key = keyString({ id: row.id, cfg: row.cfg });

    if (!allowed.has(key) || seen.has(key)) return false;

    seen.add(key);
  }

  return true;
}

@Injectable()
export class EvaluationDescriptionProvider {
  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}

  private origin(): string | undefined {
    const setting = this.config.get<string>('ADMIN_SERVICE_URL');
    if (!setting || !URL.canParse(setting)) return undefined;
    const url = new URL(setting);

    const mode = this.config.get<string>('NODE_ENV');
    const developmentHttp = url.protocol === 'http:' && (mode === 'dev' || mode === 'test');

    if (url.protocol !== 'https:' && !developmentHttp) return undefined;
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return undefined;

    return url.origin;
  }

  private async read(url: string, token: string, budget: Budget): Promise<unknown> {
    const remaining = budget.deadline - Date.now();

    if (remaining <= 0 || budget.signal.aborted || !budget.take()) return null;

    try {
      const response = await this.http.axiosRef.get<unknown>(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        timeout: Math.min(REQUEST_TIMEOUT_MS, remaining),
        signal: budget.signal,
        maxRedirects: 0,
        proxy: false,
        maxContentLength: 1048576,
        responseType: 'json',
        transitional: { silentJSONParsing: false },
      });

      return response.data;
    } catch (error) {
      if (!isAxiosError(error)) throw error;

      if (error.response?.status === 401 || error.response?.status === 403) {
        budget.stop();
      }

      return null;
    }
  }

  private async readChunk(
    origin: string,
    kind: Kind,
    keys: readonly ConfigurationKey[],
    tenantId: string,
    token: string,
    budget: Budget,
  ): Promise<readonly unknown[] | null> {
    const allowed = new Set(keys.map(keyString));
    const seen = new Set<string>();
    const rows: unknown[] = [];
    let total = 0;

    for (let offset = 0; ; offset += PAGE_SIZE) {
      // eslint-disable-next-line no-await-in-loop -- Validate each page before requesting its successor.
      const body = await this.read(requestUrl(origin, kind, keys, offset), token, budget);
      const result = page(body, offset, keys.length);

      if (!result || (offset > 0 && result.total !== total)) return null;
      if (!acceptRows(result.rows, tenantId, allowed, seen)) return null;

      ({ total } = result);
      rows.push(...result.rows);

      if (offset + result.rows.length === total) return rows;
      if (result.rows.length !== PAGE_SIZE) return null;
    }
  }

  private async retrieve(
    origin: string,
    kind: Kind,
    keys: readonly ConfigurationKey[],
    tenantId: string,
    token: string,
    budget: Budget,
  ): Promise<Retrieved> {
    const split = chunks(origin, kind, keys);
    const rows: unknown[] = [];
    const failed = [...split.failed];

    for (const chunk of split.chunks) {
      // eslint-disable-next-line no-await-in-loop -- Sequential chunks keep total concurrency bounded to two entity requests.
      const result = await this.readChunk(origin, kind, chunk, tenantId, token, budget);

      if (result === null) failed.push(...chunk);
      else rows.push(...result);
    }

    return { rows, failed };
  }

  async fetch(tenantId: string, token: string, keys: EvaluationDescriptionPlan['keys']): Promise<MetadataResults> {
    const typologyKeys = distinct(keys.typologies);
    const ruleKeys = distinct(keys.rules);

    if (typologyKeys.length === 0 && ruleKeys.length === 0) return { typologies: [], rules: [] };

    const origin = this.origin();

    if (!origin || !tenantId || !token || /[\r\n]/v.test(token)) {
      return { typologies: null, rules: null };
    }

    let requests = 0;
    const budget: Budget = {
      deadline: Date.now() + TOTAL_TIMEOUT_MS,
      signal: AbortSignal.timeout(TOTAL_TIMEOUT_MS),
      take: () => {
        if (requests >= MAX_REQUESTS) return false;
        requests += 1;
        return true;
      },
      stop: () => {
        requests = MAX_REQUESTS;
      },
    };

    const [typologies, rules] = await Promise.all([
      this.retrieve(origin, 'typology', typologyKeys, tenantId, token, budget),
      this.retrieve(origin, 'rule', ruleKeys, tenantId, token, budget),
    ]);

    return {
      typologies: typologies.rows,
      rules: rules.rows,
      failed: { typologies: typologies.failed, rules: rules.failed },
    };
  }
}
