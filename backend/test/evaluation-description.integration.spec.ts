import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { UnauthorizedException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { AxiosError } from 'axios';
import type { AxiosResponse } from 'axios';
import request from 'supertest';
import { AlertController } from '../src/modules/alert/alert.controller';
import { AlertService } from '../src/modules/alert/alert.service';
import { AlertStatisticsService } from '../src/modules/alert/alert.statistics.service';
import { EvaluationDescriptionProvider } from '../src/modules/alert/evaluation-description.provider';
import { EvaluationDescriptionService } from '../src/modules/alert/evaluation-description.service';
import { TazamaAuthGuard } from '../src/guards/tazama-auth.guard';
import { validateTazamaToken } from '../src/guards/tazama-token-validator';
import type { AuthenticatedUser } from '../src/utils/types/auth.types';

jest.mock('../src/guards/tazama-token-validator');

const tenant = 'Tenant-A';
const outer = 'mock-original-outer-tazama-jwt';
const ruleKey = { id: 'Rule@1', cfg: 'config-7' };
const typologyKey = { id: 'Typology@1', cfg: 'config-3' };

function storedAlert() {
  return {
    alert_id: 7,
    tenant_id: tenant,
    case_id: null,
    alert_data: {
      tadpResult: {
        typologyResult: [
          {
            ...typologyKey,
            tenantId: tenant,
            result: 20,
            workflow: { alertThreshold: 10 },
            ruleResults: [{ ...ruleKey, tenantId: tenant, subRuleRef: '.01', wght: 0 }],
          },
        ],
      },
    },
    network_map: null,
  };
}

describe('Authenticated evaluation descriptions', () => {
  let app: INestApplication;
  let provider: EvaluationDescriptionProvider;
  let fetchSpy: jest.SpyInstance;

  const get = jest.fn();
  const repository = {
    getAlertById: jest.fn(),
    getGroupedCasesForAlert: jest.fn(),
  };
  const logger = { log: jest.fn(), error: jest.fn() };
  const validate = jest.mocked(validateTazamaToken);

  beforeAll(async () => {
    const alerts = new AlertService(logger as never, {} as never, repository as never, {} as never, {} as never, {} as never, {} as never);

    const module = await Test.createTestingModule({
      controllers: [AlertController],
      providers: [
        Reflector,
        TazamaAuthGuard,
        EvaluationDescriptionProvider,
        EvaluationDescriptionService,
        { provide: AlertService, useValue: alerts },
        { provide: AlertStatisticsService, useValue: {} },
        { provide: HttpService, useValue: { axiosRef: { get } } },
        {
          provide: ConfigService,
          useValue: {
            get: (name: string) => (name === 'ADMIN_SERVICE_URL' ? 'https://admin.example' : 'prod'),
          },
        },
      ],
    }).compile();

    provider = module.get(EvaluationDescriptionProvider);
    fetchSpy = jest.spyOn(provider, 'fetch');
    app = module.createNestApplication({ logger: false });
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();

    repository.getAlertById.mockResolvedValue(storedAlert());
    repository.getGroupedCasesForAlert.mockResolvedValue([]);

    validate.mockImplementation((token, _required, anyClaims) => {
      if (token !== outer || !anyClaims.includes('CMS_INVESTIGATOR')) {
        throw new UnauthorizedException('CMS authentication failed');
      }

      return {
        tenantId: tenant,
        userId: 'user-7',
        token: {
          tenantId: tenant,
          clientId: 'user-7',
          tokenString: outer,
        },
        actorRole: 'CMS_INVESTIGATOR',
        validClaims: ['CMS_INVESTIGATOR'],
        validated: {},
        tenantName: 'Synthetic',
      } as unknown as AuthenticatedUser;
    });

    get.mockImplementation(async (url: string) => {
      const kind = new URL(url).pathname.endsWith('/typology') ? 'typology' : 'rule';
      const key = kind === 'typology' ? typologyKey : ruleKey;

      return {
        data: {
          data: [
            {
              ...key,
              tenantId: tenant,
              desc: kind === 'typology' ? 'Typology description' : 'Rule description',
              config: { bands: [{ subRuleRef: '.01', reason: 'Outcome description' }] },
            },
          ],
          meta: { total: 1, limit: 100, offset: 0 },
        },
      };
    });
  });

  afterAll(async () => app.close());

  it('documents the metadata response and exact identity fields in Swagger', () => {
    const document = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('CMS').setVersion('1').build());
    expect(document.paths['/api/v1/alert/{alertId}/evaluation-descriptions'].get?.responses['200']).toEqual(
      expect.objectContaining({
        content: { 'application/json': { schema: { $ref: '#/components/schemas/AlertEvaluationDescriptionsDTO' } } },
      }),
    );
    expect(document.components?.schemas?.EvaluationConfigurationIdentityDTO).toEqual(
      expect.objectContaining({ required: ['id', 'cfg'], properties: { id: { type: 'string' }, cfg: { type: 'string' } } }),
    );
  });

  it('requires CMS authentication before alert retrieval', async () => {
    await request(app.getHttpServer()).get('/api/v1/alert/7/evaluation-descriptions').expect(401);

    expect(repository.getAlertById).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('preserves existing CMS role restrictions', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/alert/7/evaluation-descriptions')
      .set('Authorization', 'Bearer viewer-token')
      .expect(401);

    expect(validate).toHaveBeenCalledWith('viewer-token', [], ['CMS_INVESTIGATOR', 'CMS_SUPERVISOR', 'CMS_COMPLIANCE_OFFICER']);
    expect(get).not.toHaveBeenCalled();
  });

  it.each([null, { ...storedAlert(), tenant_id: 'Other' }])(
    'rejects missing or foreign-tenant alerts before Admin requests',
    async (row) => {
      repository.getAlertById.mockResolvedValue(row);

      await request(app.getHttpServer()).get('/api/v1/alert/7/evaluation-descriptions').set('Authorization', `Bearer ${outer}`).expect(404);

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
    },
  );

  it.each(['abc', '-1', '0'])('rejects invalid alert identifier %s', async (id) => {
    await request(app.getHttpServer())
      .get(`/api/v1/alert/${id}/evaluation-descriptions`)
      .set('Authorization', `Bearer ${outer}`)
      .expect(400);

    expect(get).not.toHaveBeenCalled();
  });

  it('forwards the original outer token and returns indexed metadata without raw documents', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/alert/7/evaluation-descriptions')
      .query({ tenantId: 'Other', url: 'https://untrusted.example' })
      .set('Authorization', `Bearer ${outer}`)
      .expect(200);

    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers.pragma).toBe('no-cache');
    expect(fetchSpy).toHaveBeenCalledWith(tenant, outer, {
      typologies: [typologyKey],
      rules: [ruleKey],
    });

    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls.every(([, options]) => options.headers.Authorization === `Bearer ${outer}`)).toBe(true);
    expect(get.mock.calls.every(([url]) => new URL(url).origin === 'https://admin.example')).toBe(true);

    expect(response.body.typologies[0].identity).toEqual(typologyKey);
    expect(response.body.typologies[0].rules[0]).toEqual({
      index: 0,
      identity: ruleKey,
      description: { status: 'available', text: 'Rule description', source: 'configuration' },
      outcome: { status: 'available', text: 'Outcome description', source: 'configuration' },
    });

    expect(JSON.stringify(response.body)).not.toContain(outer);
    expect(response.body.typologies[0].rules[0].config).toBeUndefined();
    expect(JSON.stringify(logger.log.mock.calls)).not.toContain(outer);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(outer);
  });

  it.each([401, 403])('contains downstream Admin %s without invalidating CMS authentication', async (status) => {
    get.mockRejectedValue(new AxiosError('Private upstream error', 'ERR_BAD_RESPONSE', undefined, undefined, { status } as AxiosResponse));

    const response = await request(app.getHttpServer())
      .get('/api/v1/alert/7/evaluation-descriptions')
      .set('Authorization', `Bearer ${outer}`)
      .expect(200);

    expect(response.body.typologies[0].rules[0].description).toEqual({
      status: 'unavailable',
      reason: 'lookup-failed',
    });
    expect(JSON.stringify(response.body)).not.toContain('Private upstream error');
    expect(JSON.stringify(response.body)).not.toContain(outer);
  });

  it('skips Admin when no eligible keys exist and preserves local runtime reasons', async () => {
    const row = storedAlert();
    Object.assign(row.alert_data.tadpResult.typologyResult[0], { cfg: undefined });
    Object.assign(row.alert_data.tadpResult.typologyResult[0].ruleResults[0], {
      subRuleRef: '.err',
      reason: 'Stored runtime failure',
    });
    repository.getAlertById.mockResolvedValue(row);

    const response = await request(app.getHttpServer())
      .get('/api/v1/alert/7/evaluation-descriptions')
      .set('Authorization', `Bearer ${outer}`)
      .expect(200);

    expect(get).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(response.body.typologies[0].rules[0].outcome).toEqual({
      status: 'available',
      text: 'Stored runtime failure',
      source: 'evaluation',
    });
  });

  it('preserves independent rule metadata when typology retrieval fails', async () => {
    const implementation = get.getMockImplementation()!;
    get.mockImplementation(async (url: string, options: unknown) => {
      if (new URL(url).pathname.endsWith('/typology')) {
        throw new AxiosError('timeout', 'ECONNABORTED');
      }
      return implementation(url, options);
    });

    const response = await request(app.getHttpServer())
      .get('/api/v1/alert/7/evaluation-descriptions')
      .set('Authorization', `Bearer ${outer}`)
      .expect(200);

    expect(response.body.typologies[0].description.status).toBe('unavailable');
    expect(response.body.typologies[0].rules[0].description.status).toBe('available');
  });

  it('retrieves only explicitly owned rule metadata when the typology tenant is absent', async () => {
    const row = storedAlert();
    Reflect.deleteProperty(row.alert_data.tadpResult.typologyResult[0], 'tenantId');
    const before = structuredClone(row);
    repository.getAlertById.mockResolvedValue(row);
    const response = await request(app.getHttpServer())
      .get('/api/v1/alert/7/evaluation-descriptions')
      .set('Authorization', `Bearer ${outer}`)
      .expect(200);
    expect(fetchSpy).toHaveBeenCalledWith(tenant, outer, { typologies: [], rules: [ruleKey] });
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${outer}`);
    expect(new URL(get.mock.calls[0][0]).pathname).toBe('/v1/admin/configuration/rule');
    expect(response.body.typologies[0].description).toEqual({ status: 'unavailable', reason: 'missing-context' });
    expect(response.body.typologies[0].rules[0].description).toEqual({
      status: 'available',
      text: 'Rule description',
      source: 'configuration',
    });
    expect(row).toEqual(before);
  });

  it.each([undefined, null, 'Other'])(
    'does not request metadata for an unverified rule tenant %p under a missing parent tenant',
    async (ruleTenant) => {
      const row = storedAlert();
      Reflect.deleteProperty(row.alert_data.tadpResult.typologyResult[0], 'tenantId');
      Object.assign(row.alert_data.tadpResult.typologyResult[0].ruleResults[0], {
        tenantId: ruleTenant,
        subRuleRef: '.err',
        reason: 'Private runtime evidence',
      });
      repository.getAlertById.mockResolvedValue(row);
      const response = await request(app.getHttpServer())
        .get('/api/v1/alert/7/evaluation-descriptions')
        .set('Authorization', `Bearer ${outer}`)
        .expect(200);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
      expect(response.body.typologies[0].rules[0].description.status).toBe('blocked');
      expect(JSON.stringify(response.body)).not.toContain('Private runtime evidence');
    },
  );

  it('rejects foreign configuration ownership on the missing-parent compatibility path', async () => {
    const row = storedAlert();
    Reflect.deleteProperty(row.alert_data.tadpResult.typologyResult[0], 'tenantId');
    repository.getAlertById.mockResolvedValue(row);
    const implementation = get.getMockImplementation()!;
    get.mockImplementation(async (url: string, options: unknown) => {
      const result = await implementation(url, options);
      result.data.data[0].tenantId = 'Other';
      result.data.data[0].desc = 'Foreign description';
      return result;
    });
    const response = await request(app.getHttpServer())
      .get('/api/v1/alert/7/evaluation-descriptions')
      .set('Authorization', `Bearer ${outer}`)
      .expect(200);
    expect(response.body.typologies[0].rules[0].description).toEqual({ status: 'unavailable', reason: 'lookup-failed' });
    expect(JSON.stringify(response.body)).not.toContain('Foreign description');
  });

  it('returns current exact-key content and does not mutate stored evaluation evidence', async () => {
    const row = storedAlert();
    const before = structuredClone(row);
    repository.getAlertById.mockResolvedValue(row);
    const initial = await request(app.getHttpServer())
      .get('/api/v1/alert/7/evaluation-descriptions')
      .set('Authorization', `Bearer ${outer}`)
      .expect(200);
    expect(initial.body.typologies[0].rules[0].description.text).toBe('Rule description');
    const implementation = get.getMockImplementation()!;

    get.mockImplementation(async (url: string, options: unknown) => {
      const result = await implementation(url, options);
      if (new URL(url).pathname.endsWith('/rule')) {
        result.data.data[0].desc = 'Updated exact-version description';
      }
      return result;
    });

    const response = await request(app.getHttpServer())
      .get('/api/v1/alert/7/evaluation-descriptions')
      .set('Authorization', `Bearer ${outer}`)
      .expect(200);

    expect(response.body.typologies[0].rules[0].description.text).toBe('Updated exact-version description');
    expect(row).toEqual(before);
  });

  it('keeps the existing Alert Details response independent of Admin retrieval', async () => {
    const row = storedAlert();
    repository.getAlertById.mockResolvedValue(row);

    const response = await request(app.getHttpServer()).get('/api/v1/alert/7').set('Authorization', `Bearer ${outer}`).expect(200);

    expect(response.body.alert_data).toEqual(row.alert_data);
    expect(response.body.network_map).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
