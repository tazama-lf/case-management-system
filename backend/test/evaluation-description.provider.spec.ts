// SPDX-License-Identifier: Apache-2.0

import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { AxiosError } from 'axios';
import type { AxiosResponse } from 'axios';
import { EvaluationDescriptionProvider } from '../src/modules/alert/evaluation-description.provider';
import { prepareEvaluationDescriptions, resolveEvaluationDescriptions } from '../src/modules/alert/evaluation-descriptions';
import type { ConfigurationKey } from '../src/modules/alert/evaluation-descriptions';
import { cms408PrototypeEvaluation } from './fixtures/evaluation-context/prototype-evaluation.fixture';

const tenant = 'Tenant-A';
const token = 'mock-outer-tazama-token';
const ruleKey = { id: 'Rule /?&@', cfg: ' 1.0 ' };

function setup(url: string | undefined = 'https://admin.example', mode = 'prod') {
  const get = jest.fn();
  const http = { axiosRef: { get } };
  const config = { get: (name: string) => (name === 'ADMIN_SERVICE_URL' ? url : mode) };

  return {
    get,
    provider: new EvaluationDescriptionProvider(http as unknown as HttpService, config as unknown as ConfigService),
  };
}

function keysFrom(url: string): ConfigurationKey[] {
  const params = new URL(url).searchParams;
  const keys: ConfigurationKey[] = [];

  for (let index = 0; params.has(`keys[${index}][id]`); index += 1) {
    keys.push({
      id: params.get(`keys[${index}][id]`)!,
      cfg: params.get(`keys[${index}][cfg]`)!,
    });
  }

  return keys;
}

function response(url: string, owner = tenant) {
  const params = new URL(url).searchParams;
  const keys = keysFrom(url);
  const offset = Number(params.get('offset'));

  return {
    data: {
      data: keys.slice(offset, offset + 100).map((key) => ({
        ...key,
        tenantId: owner,
        desc: key.id,
        config: { bands: [{ subRuleRef: '.01', reason: 'Configured outcome' }] },
      })),
      meta: { total: keys.length, limit: 100, offset },
    },
  };
}

function httpError(status: number) {
  return new AxiosError('Sensitive upstream detail', 'ERR_BAD_RESPONSE', undefined, undefined, { status } as AxiosResponse);
}

describe('EvaluationDescriptionProvider', () => {
  afterEach(() => jest.restoreAllMocks());

  it('serializes exact keys, deduplicates requests and pins bearer transport', async () => {
    const { get, provider } = setup();
    get.mockImplementation(async (url: string) => response(url));

    const input = Object.freeze({
      typologies: Object.freeze([]),
      rules: Object.freeze([Object.freeze(ruleKey), Object.freeze({ ...ruleKey })]),
    });
    const result = await provider.fetch(tenant, token, input);

    expect(get).toHaveBeenCalledTimes(1);

    const [url, options] = get.mock.calls[0];
    expect(new URL(url).pathname).toBe('/v1/admin/configuration/rule');
    expect(keysFrom(url)).toEqual([ruleKey]);
    expect(url).toContain('%40');
    expect(new URL(url).searchParams.get('limit')).toBe('100');
    expect(new URL(url).searchParams.get('offset')).toBe('0');
    expect(options.headers.Authorization).toBe(`Bearer ${token}`);
    expect(options.maxRedirects).toBe(0);
    expect(options.proxy).toBe(false);
    expect(options.timeout).toBeGreaterThan(0);
    expect(options.timeout).toBeLessThanOrEqual(3000);
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.stringify(result)).not.toContain(token);
    expect(result.rules).toHaveLength(1);
  });

  it('makes two requests for the canonical configuration keys', async () => {
    const { get, provider } = setup();
    get.mockImplementation(async (url: string) => response(url, 'DEFAULT'));

    const plan = prepareEvaluationDescriptions('DEFAULT', {
      tenant_id: 'DEFAULT',
      alert_data: cms408PrototypeEvaluation,
    });

    const result = await provider.fetch('DEFAULT', token, plan.keys);

    expect(plan.keys.rules).toHaveLength(33);
    expect(get).toHaveBeenCalledTimes(2);
    expect(result.typologies).toHaveLength(1);
    expect(result.rules).toHaveLength(33);
  });

  it('does not send empty-key list requests', async () => {
    const { get, provider } = setup();

    expect(await provider.fetch(tenant, token, { typologies: [], rules: [] })).toEqual({
      typologies: [],
      rules: [],
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    '',
    'invalid',
    'http://admin.example',
    'https://user:password@admin.example',
    'https://admin.example/documentation',
    'https://admin.example?redirect=other',
    'https://admin.example#fragment',
  ])('fails closed for an unusable production origin: %s', async (origin) => {
    const { get, provider } = setup(origin);

    expect(await provider.fetch(tenant, token, { typologies: [], rules: [ruleKey] })).toEqual({
      typologies: null,
      rules: null,
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('handles missing configuration and permits HTTP only in dev/test', async () => {
    const absent = setup('');
    await absent.provider.fetch(tenant, token, { typologies: [], rules: [ruleKey] });
    expect(absent.get).not.toHaveBeenCalled();

    const local = setup('http://admin-service:3100', 'dev');
    local.get.mockImplementation(async (url: string) => response(url));
    await local.provider.fetch(tenant, token, { typologies: [], rules: [ruleKey] });
    expect(local.get).toHaveBeenCalledTimes(1);
  });

  it.each(['', 'bad\r\ntoken'])('does not send an invalid bearer token', async (value) => {
    const { get, provider } = setup();
    await provider.fetch(tenant, value, { typologies: [], rules: [ruleKey] });
    expect(get).not.toHaveBeenCalled();
  });

  it('paginates and associates records independently of response order', async () => {
    const { get, provider } = setup();
    const keys = Array.from({ length: 110 }, (_, index) => ({ id: String(index), cfg: '1' }));

    get.mockImplementation(async (url: string) => {
      const result = response(url);
      result.data.data.reverse();
      return result;
    });

    const result = await provider.fetch(tenant, token, { typologies: [], rules: keys });
    const requested = get.mock.calls.map(([url]) => new URL(url).searchParams.get('offset'));

    expect(requested).toContain('100');
    expect(result.rules).toHaveLength(110);
    expect(result.failed?.rules).toEqual([]);
  });

  it('distinguishes a complete missing-key response from failed retrieval', async () => {
    const { get, provider } = setup();
    get.mockResolvedValue({ data: { data: [], meta: { total: 0, limit: 100, offset: 0 } } });

    const result = await provider.fetch(tenant, token, { typologies: [], rules: [ruleKey] });

    expect(result.rules).toEqual([]);
    expect(result.failed?.rules).toEqual([]);
  });

  it.each([
    null,
    {},
    { data: [], meta: { total: 1, limit: 100, offset: 0 } },
    { data: [], meta: { total: 0, limit: 20, offset: 0 } },
    { data: [], meta: { total: 0, limit: 100, offset: 1 } },
    { data: [], meta: { total: -1, limit: 100, offset: 0 } },
    { data: [], meta: { total: 2, limit: 100, offset: 0 } },
  ])('marks malformed or incomplete responses as retrieval failures: %p', async (body) => {
    const { get, provider } = setup();
    get.mockResolvedValue({ data: body });

    const result = await provider.fetch(tenant, token, { typologies: [], rules: [ruleKey] });

    expect(result.rules).toEqual([]);
    expect(result.failed?.rules).toEqual([ruleKey]);
  });

  it.each([
    { rows: [{ ...ruleKey, tenantId: 'Other' }] },
    { rows: [{ ...ruleKey }] },
    { rows: [{ id: 'Unexpected', cfg: '1', tenantId: tenant }] },
    { rows: [null] },
    {
      rows: [
        { ...ruleKey, tenantId: tenant },
        { ...ruleKey, tenantId: tenant },
      ],
    },
  ])('rejects cross-tenant, missing-owner, unexpected, malformed or duplicate rows: $rows', async ({ rows }) => {
    const { get, provider } = setup();
    const keys = [ruleKey, { id: 'Second', cfg: '1' }];
    get.mockResolvedValue({
      data: { data: rows, meta: { total: rows.length, limit: 100, offset: 0 } },
    });

    const result = await provider.fetch(tenant, token, { typologies: [], rules: keys });
    expect(result.failed?.rules).toEqual(keys);
  });

  it.each([401, 403, 404, 302, 500])('contains upstream HTTP %s without exposing its error', async (status) => {
    const { get, provider } = setup();
    get.mockRejectedValue(httpError(status));

    const result = await provider.fetch(tenant, token, { typologies: [], rules: [ruleKey] });

    expect(result.failed?.rules).toEqual([ruleKey]);
    expect(JSON.stringify(result)).not.toContain('Sensitive upstream detail');
    expect(JSON.stringify(result)).not.toContain(token);
    expect(get.mock.calls[0][1].maxRedirects).toBe(0);
  });

  it('contains timeouts but does not swallow programming errors', async () => {
    const { get, provider } = setup();
    get.mockRejectedValueOnce(new AxiosError('timeout', 'ECONNABORTED'));

    const result = await provider.fetch(tenant, token, { typologies: [], rules: [ruleKey] });
    expect(result.failed?.rules).toEqual([ruleKey]);

    get.mockRejectedValueOnce(new TypeError('Programming defect'));
    await expect(provider.fetch(tenant, token, { typologies: [], rules: [ruleKey] })).rejects.toThrow(TypeError);
  });

  it('preserves an independent successful entity when the other request fails', async () => {
    const { get, provider } = setup();
    get.mockImplementation(async (url: string) => {
      if (new URL(url).pathname.endsWith('/typology')) throw httpError(500);
      return response(url);
    });

    const result = await provider.fetch(tenant, token, {
      typologies: [{ id: 'Typology', cfg: '1' }],
      rules: [ruleKey],
    });

    expect(result.failed?.typologies).toHaveLength(1);
    expect(result.rules).toHaveLength(1);
  });

  it('bounds URLs and preserves successful keys when another key cannot fit', async () => {
    const { get, provider } = setup();
    get.mockImplementation(async (url: string) => response(url));
    const oversized = { id: 'x'.repeat(7000), cfg: '1' };

    const result = await provider.fetch(tenant, token, {
      typologies: [],
      rules: [oversized, ruleKey],
    });

    expect(result.failed?.rules).toEqual([oversized]);
    expect(result.rules).toHaveLength(1);
    expect(get.mock.calls.every(([url]) => Buffer.byteLength(url) <= 6000)).toBe(true);
  });

  it('does not continue paging after the total budget expires', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(0);
    const { get, provider } = setup();
    const keys = Array.from({ length: 110 }, (_, index) => ({ id: String(index), cfg: '1' }));

    get.mockImplementation(async (url: string) => {
      clock.mockReturnValue(6000);
      return response(url);
    });

    const result = await provider.fetch(tenant, token, { typologies: [], rules: keys });

    expect(get).toHaveBeenCalledTimes(1);
    expect(result.failed?.rules).toHaveLength(110);
    expect(result.rules).toEqual([]);
  });

  it('caps the total number of requests for a large evaluation', async () => {
    const { get, provider } = setup();
    get.mockImplementation(async (url: string) => response(url));
    const keys = Array.from({ length: 5000 }, (_, index) => ({ id: `rule-${index}`, cfg: '1' }));

    const result = await provider.fetch(tenant, token, { typologies: [], rules: keys });

    expect(get.mock.calls.length).toBeLessThanOrEqual(20);
    expect(result.failed!.rules.length).toBeGreaterThan(0);
  });

  it('preserves successful mapping while representing another key as retrieval-failed', () => {
    const input = {
      tenant_id: tenant,
      alert_data: {
        tadpResult: {
          typologyResult: [
            {
              id: 'Typology',
              cfg: '1',
              tenantId: tenant,
              ruleResults: [
                { ...ruleKey, tenantId: tenant, subRuleRef: '.01' },
                { id: 'Second', cfg: '1', tenantId: tenant, subRuleRef: '.01' },
              ],
            },
          ],
        },
      },
    };
    const plan = prepareEvaluationDescriptions(tenant, input);
    const result = resolveEvaluationDescriptions(plan, {
      typologies: [],
      rules: [{ ...ruleKey, tenantId: tenant, desc: 'Successful description' }],
      failed: { typologies: [], rules: [{ id: 'Second', cfg: '1' }] },
    });

    expect(result.typologies[0].rules[0].description).toEqual({
      status: 'available',
      source: 'configuration',
      text: 'Successful description',
    });
    expect(result.typologies[0].rules[1].description).toEqual({
      status: 'unavailable',
      reason: 'lookup-failed',
    });
  });
});
