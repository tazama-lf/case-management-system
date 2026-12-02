import { prepareEvaluationDescriptions, resolveEvaluationDescriptions } from '../src/modules/alert/evaluation-descriptions';
import type { MetadataResults } from '../src/modules/alert/evaluation-descriptions';
import { cms408PrototypeEvaluation } from './fixtures/evaluation-context/prototype-evaluation.fixture';

const tenant = 'Tenant-Synthetic';
const key = { id: 'Rule@MixedCase', cfg: ' 7.02 ' };
const typologyKey = { id: 'Other-Typology@4', cfg: 'cfg-A' };
const rule = (extra: Record<string, unknown> = {}) => ({ ...key, tenantId: tenant, subRuleRef: '.01', ...extra });
const typology = (rules: unknown = [rule()], extra: Record<string, unknown> = {}) => ({
  ...typologyKey,
  tenantId: tenant,
  ruleResults: rules,
  ...extra,
});
const alert = (typologies: unknown = [typology()]) => ({
  tenant_id: tenant,
  alert_data: { tadpResult: { id: 'Message@3', cfg: 'message-cfg', typologyResult: typologies } },
});
const map = (rules: unknown = [{ ...key }]) => ({
  tenantId: tenant,
  cfg: 'map-cfg',
  messages: [{ id: 'Message@3', cfg: 'message-cfg', typologies: [{ ...typologyKey, rules }] }],
});
const metadata = (extra: Record<string, unknown> = {}): MetadataResults => ({
  typologies: [{ ...typologyKey, tenantId: tenant, desc: 'Typology meaning' }],
  rules: [
    { ...key, tenantId: tenant, desc: 'Rule meaning', config: { bands: [{ subRuleRef: '.01', reason: 'Outcome meaning' }] }, ...extra },
  ],
});
function run(value = alert(), data: MetadataResults = metadata()) {
  return resolveEvaluationDescriptions(prepareEvaluationDescriptions(tenant, value), data);
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
const available = (text: string, source = 'configuration') => ({ status: 'available', text, source });
const reason = (value: string) => expect.objectContaining({ reason: value });

describe('Evaluation descriptions', () => {
  it('uses exact opaque pairs without a map or historical eligibility gates', () => {
    const plan = prepareEvaluationDescriptions(tenant, alert());
    expect(plan.keys).toEqual({ typologies: [typologyKey], rules: [key] });
    expect(resolveEvaluationDescriptions(plan, metadata()).typologies[0]).toEqual({
      index: 0,
      description: available('Typology meaning'),
      rules: [{ index: 0, description: available('Rule meaning'), outcome: available('Outcome meaning') }],
    });
  });

  it.each([undefined, null, '', ' ', 0, false, {}, []])('rejects invalid authorized tenant %p without lookup keys', (authorized) => {
    const plan = prepareEvaluationDescriptions(authorized, alert());
    expect(plan.tenantId).toBeNull();
    expect(plan.keys).toEqual({ typologies: [], rules: [] });
    expect(resolveEvaluationDescriptions(plan, metadata())).toEqual({ reason: 'invalid-tenant', typologies: [] });
  });

  it.each([undefined, '', 'Other', 'tenant-synthetic', ' Tenant-Synthetic'])('rejects stored alert ownership %p', (tenant_id) => {
    const plan = prepareEvaluationDescriptions(tenant, { ...alert(), tenant_id });
    expect(plan.tenantId).toBeNull();
    expect(plan.typologies).toEqual([]);
  });

  it.each([undefined, null, false, [], 'bad'])('handles unavailable/malformed report %p', (alert_data) => {
    const plan = prepareEvaluationDescriptions(tenant, { tenant_id: tenant, alert_data });
    expect(resolveEvaluationDescriptions(plan, metadata()).typologies).toEqual([]);
    expect(plan.reason).toBe(alert_data == null ? 'missing-context' : 'invalid-context');
  });

  it.each([{}, { tadpResult: null }, { tadpResult: [] }, { tadpResult: {} }, { tadpResult: { typologyResult: false } }])(
    'handles malformed evaluation structure %p',
    (alert_data) => {
      expect(prepareEvaluationDescriptions(tenant, { tenant_id: tenant, alert_data }).reason).toBe('invalid-context');
    },
  );

  it.each([{ id: undefined }, { cfg: null }, { id: '' }, { cfg: 7 }, { id: '   ' }])(
    'does not infer missing/invalid rule identity %p',
    (extra) => {
      const input = alert([typology([rule(extra)])]);
      const plan = prepareEvaluationDescriptions(tenant, input);
      expect(plan.keys.rules).toEqual([]);
      expect(run(input).typologies[0].rules[0].description.status).not.toBe('available');
    },
  );

  it('keeps typology identity failure local while retaining authorized stored runtime reasons', () => {
    const result = run(alert([typology([rule({ subRuleRef: '.err', reason: 'Stored failure' })], { cfg: undefined }), typology()]));
    expect(result.typologies[0].description).toEqual(reason('missing-identity'));
    expect(result.typologies[0].rules[0].outcome).toEqual(available('Stored failure', 'evaluation'));
    expect(result.typologies[1].description).toEqual(available('Typology meaning'));
  });

  it('blocks nested tenant conflicts and dependent rules without leaking stored reasons or affecting siblings', () => {
    const value = alert([
      typology([rule({ subRuleRef: '.err', reason: 'Do not expose' })], { tenantId: 'Other' }),
      typology([rule({ tenantId: 'Other' }), rule()]),
    ]);
    const result = run(value);
    expect(result.typologies[0].description).toEqual(reason('tenant-conflict'));
    expect(JSON.stringify(result)).not.toContain('Do not expose');
    expect(result.typologies[1].rules[0].description).toEqual(reason('tenant-conflict'));
    expect(result.typologies[1].rules[1].description).toEqual(available('Rule meaning'));
  });

  it('does not inherit missing rule tenants or use transaction authority', () => {
    const value = {
      ...alert([typology([rule({ tenantId: undefined })], { tenantId: undefined })]),
      transaction: { TenantId: tenant },
    };
    const plan = prepareEvaluationDescriptions(tenant, value);
    const result = resolveEvaluationDescriptions(plan, metadata());
    expect(plan.keys).toEqual({ typologies: [], rules: [] });
    expect(result.typologies[0].description).toEqual(reason('missing-context'));
    expect(result.typologies[0].rules[0].description).toEqual(reason('invalid-tenant'));
    const conflicting = { ...alert(), transaction: { TenantId: 'Other' } };
    expect(prepareEvaluationDescriptions('Other', conflicting).tenantId).toBeNull();
  });

  it.each([
    ['matching tenants', tenant, tenant, undefined, undefined],
    ['missing parent', undefined, tenant, 'missing-context', undefined],
    ['missing parent with conflicting rule', undefined, 'Other', 'missing-context', 'tenant-conflict'],
    ['conflicting parent', 'Other', tenant, 'tenant-conflict', 'tenant-conflict'],
    ['conflicting rule', tenant, 'Other', undefined, 'tenant-conflict'],
    ['both missing', undefined, undefined, 'missing-context', 'invalid-tenant'],
    ['missing rule', tenant, undefined, undefined, 'invalid-tenant'],
    ['case-sensitive rule', undefined, 'tenant-synthetic', 'missing-context', 'tenant-conflict'],
    ['whitespace-sensitive rule', undefined, ' Tenant-Synthetic', 'missing-context', 'tenant-conflict'],
  ])('%s', (_name, parentTenant, ruleTenant, typologyFailure, ruleFailure) => {
    const value = freeze(alert([typology([rule({ tenantId: ruleTenant })], { tenantId: parentTenant })]));
    const before = structuredClone(value);
    const plan = prepareEvaluationDescriptions(tenant, value);
    const result = resolveEvaluationDescriptions(plan, metadata());
    expect(plan.keys).toEqual({
      typologies: typologyFailure === undefined ? [typologyKey] : [],
      rules: ruleFailure === undefined ? [key] : [],
    });
    expect(result.typologies[0].description).toEqual(
      typologyFailure === undefined ? available('Typology meaning') : reason(typologyFailure),
    );
    expect(result.typologies[0].rules[0].description).toEqual(ruleFailure === undefined ? available('Rule meaning') : reason(ruleFailure));
    expect(value).toEqual(before);
  });

  it.each([null, '', ' ', 0, false, {}, []])('blocks malformed parent or rule tenant %p', (invalid) => {
    for (const [parentTenant, ruleTenant] of [
      [invalid, tenant],
      [tenant, invalid],
    ]) {
      const value = alert([
        typology([rule({ tenantId: ruleTenant, subRuleRef: '.err', reason: 'Private runtime evidence' })], { tenantId: parentTenant }),
      ]);
      const plan = prepareEvaluationDescriptions(tenant, value);
      const result = resolveEvaluationDescriptions(plan, metadata());
      expect(plan.keys.rules).toEqual([]);
      expect(result.typologies[0].rules[0].description).toEqual(reason('invalid-tenant'));
      expect(JSON.stringify(result)).not.toContain('Private runtime evidence');
    }
  });

  it('keeps valid rules and typologies independent of missing or conflicting siblings', () => {
    const value = freeze(
      alert([
        typology([rule(), rule({ id: 'Foreign', tenantId: 'Other' })], { tenantId: undefined }),
        typology([rule({ subRuleRef: '.err', reason: 'Private runtime evidence' })], { tenantId: 'Other' }),
        typology(),
      ]),
    );
    const before = structuredClone(value);
    const plan = prepareEvaluationDescriptions(tenant, value);
    const result = resolveEvaluationDescriptions(plan, metadata());
    expect(plan.keys).toEqual({ typologies: [typologyKey], rules: [key] });
    expect(result.typologies[0].description).toEqual(reason('missing-context'));
    expect(result.typologies[0].rules[0].description).toEqual(available('Rule meaning'));
    expect(result.typologies[0].rules[1].description).toEqual(reason('tenant-conflict'));
    expect(result.typologies[1].rules[0].description).toEqual(reason('tenant-conflict'));
    expect(result.typologies[2].description).toEqual(available('Typology meaning'));
    expect(JSON.stringify(result)).not.toContain('Private runtime evidence');
    expect(value).toEqual(before);
  });

  it('retains map corroboration when the typology tenant is absent', () => {
    const value = alert([typology([rule()], { tenantId: undefined })]);
    expect(prepareEvaluationDescriptions(tenant, { ...value, network_map: map() }).keys).toEqual({ typologies: [], rules: [key] });
    for (const networkMap of [{ ...map(), tenantId: 'Other' }, map([{ ...key, cfg: 'Other' }]), { ...map(), cfg: undefined }]) {
      expect(prepareEvaluationDescriptions(tenant, { ...value, network_map: networkMap }).keys).toEqual({ typologies: [], rules: [] });
    }
  });

  it('preserves repeated typology/rule occurrences and original indexes while deduplicating retrieval keys', () => {
    const value = alert([null, typology([false, rule(), rule()]), typology()]);
    const plan = prepareEvaluationDescriptions(tenant, value);
    expect(plan.typologies.map((t) => t.index)).toEqual([0, 1, 2]);
    expect(plan.typologies[1].rules.map((r) => r.index)).toEqual([0, 1, 2]);
    expect(plan.keys).toEqual({ typologies: [typologyKey], rules: [key] });
    expect(run(value).typologies[1].rules[0].description).toEqual(reason('invalid-context'));
  });

  it.each([undefined, null, false, {}, 'bad'])('does not invent rules under malformed collection %p', (collection) => {
    const result = run(alert([typology([], { ruleResults: collection })]));
    expect(result.typologies[0].rules).toEqual([]);
    expect(result.typologies[0].description).toEqual(available('Typology meaning'));
  });

  it('handles empty and sparse arrays without renumbering or accepting inherited occurrences', () => {
    const rules = new Array<unknown>(2);
    rules[1] = rule();
    const typologies = new Array<unknown>(2);
    typologies[1] = typology(rules);
    const result = run(alert(typologies));
    expect(result.typologies.map((t) => t.index)).toEqual([0, 1]);
    expect(result.typologies[1].rules.map((r) => r.index)).toEqual([0, 1]);
    expect(run(alert([])).typologies).toEqual([]);
    const inherited = new Array<unknown>(1);
    Object.setPrototypeOf(inherited, { 0: typology() });
    expect(prepareEvaluationDescriptions(tenant, alert(inherited)).keys.typologies).toEqual([]);
    const inheritedRules = new Array<unknown>(1);
    Object.setPrototypeOf(inheritedRules, { 0: rule() });
    expect(prepareEvaluationDescriptions(tenant, alert([typology(inheritedRules)])).keys.rules).toEqual([]);
  });

  it('accepts a consistent map and keeps map version independent of message version', () => {
    const plan = prepareEvaluationDescriptions(tenant, { ...alert(), network_map: map() });
    expect(plan.keys).toEqual({ typologies: [typologyKey], rules: [key] });
  });

  it.each([false, [], {}, { ...map(), tenantId: 'Other' }, { ...map(), cfg: undefined }, { ...map(), messages: false }])(
    'does not treat malformed or conflicting map as absent: %p',
    (network_map) => {
      const plan = prepareEvaluationDescriptions(tenant, { ...alert(), network_map });
      expect(plan.keys).toEqual({ typologies: [], rules: [] });
    },
  );

  it('requires a usable message identity to corroborate a present map', () => {
    const input = alert();
    expect(
      prepareEvaluationDescriptions(tenant, { ...input, alert_data: { tadpResult: { typologyResult: [typology()] } }, network_map: map() })
        .keys.rules,
    ).toEqual([]);
  });

  it.each([
    { network_map: { ...map(), messages: [] }, expected: 'map-conflict' },
    { network_map: { ...map(), messages: [null] }, expected: 'invalid-map' },
    { network_map: { ...map(), messages: [{ cfg: 'message-cfg' }] }, expected: 'invalid-map' },
    { network_map: { ...map(), messages: [...map().messages, ...map().messages] }, expected: 'ambiguous' },
    { network_map: map([{ ...key, cfg: 'Other' }]), expected: 'map-conflict' },
    { network_map: map(false), expected: 'invalid-map' },
    { network_map: map([{ ...key }, { ...key }]), expected: 'ambiguous' },
  ])('blocks relevant map evidence: $expected', ({ network_map, expected }) => {
    const result = resolveEvaluationDescriptions(prepareEvaluationDescriptions(tenant, { ...alert(), network_map }), metadata());
    expect(result.typologies[0].rules[0].description).toEqual(reason(expected));
  });

  it('does not let malformed rule references invalidate the typology own description', () => {
    const plan = prepareEvaluationDescriptions(tenant, { ...alert(), network_map: map(undefined) });
    expect(plan.keys.typologies).toEqual([typologyKey]);
    const broken = map();
    broken.messages[0].typologies[0].rules = undefined;
    const result = resolveEvaluationDescriptions(prepareEvaluationDescriptions(tenant, { ...alert(), network_map: broken }), metadata());
    expect(result.typologies[0].description).toEqual(available('Typology meaning'));
    expect(result.typologies[0].rules[0].description).toEqual(reason('invalid-map'));
  });

  it('ignores demonstrably unrelated malformed map branches and keeps rule siblings independent', () => {
    const network_map = map([{ id: 'Unrelated', cfg: false }, { ...key }, { id: 'Other', cfg: 'Other' }]);
    network_map.messages.unshift({ id: 'Unrelated', cfg: false, typologies: false } as unknown as (typeof network_map.messages)[0]);
    const plan = prepareEvaluationDescriptions(tenant, { ...alert([typology([rule(), rule({ id: 'Missing' })])]), network_map });
    const result = resolveEvaluationDescriptions(plan, metadata());
    expect(result.typologies[0].rules[0].description).toEqual(available('Rule meaning'));
    expect(result.typologies[0].rules[1].description).toEqual(reason('map-conflict'));
  });

  it('keeps stored runtime errors despite map contradictions or metadata failures', () => {
    const value = { ...alert([typology([rule({ subRuleRef: '.err', reason: 'Stored failure' })])]), network_map: false };
    const result = resolveEvaluationDescriptions(prepareEvaluationDescriptions(tenant, value), { typologies: null, rules: null });
    expect(result.typologies[0].rules[0].outcome).toEqual(available('Stored failure', 'evaluation'));
    expect(run(alert([typology([rule({ subRuleRef: '.err' })])])).typologies[0].rules[0].outcome).toEqual(reason('missing-description'));
  });

  it('preserves synthetic EFRuP without inventing configuration references', () => {
    const value = alert([
      typology([rule({ id: 'EFRuP@9', cfg: undefined, subRuleRef: 'block' }), rule({ id: 'CustomFlow', cfg: 'none' })], {
        workflow: { flowProcessor: 'CustomFlow' },
      }),
    ]);
    const plan = prepareEvaluationDescriptions(tenant, value);
    expect(plan.keys.rules).toEqual([]);
    expect(resolveEvaluationDescriptions(plan, metadata()).typologies[0].rules.map((r) => r.description)).toEqual([
      reason('synthetic'),
      reason('synthetic'),
    ]);
    expect(prepareEvaluationDescriptions(tenant, alert([typology([rule({ cfg: 'none' })])])).keys.rules).toEqual([{ ...key, cfg: 'none' }]);
  });

  it.each([
    { config: { bands: [{ subRuleRef: '.01', reason: 'Band' }] }, expected: 'Band' },
    { config: { exitConditions: [{ subRuleRef: '.01', reason: 'Exit' }] }, expected: 'Exit' },
    {
      config: {
        cases: {
          expressions: [{ subRuleRef: '.01', reason: 'Expression', value: 'must not execute' }],
          alternative: { subRuleRef: '.02', reason: 'Alternative' },
        },
      },
      expected: 'Expression',
    },
    { config: { cases: { expressions: [], alternative: { subRuleRef: '.01', reason: 'Alternative' } } }, expected: 'Alternative' },
  ])('maps exact configured outcomes: $expected', ({ config, expected }) => {
    expect(run(alert(), metadata({ config })).typologies[0].rules[0].outcome).toEqual(available(expected));
  });

  it.each([
    undefined,
    null,
    false,
    {},
    { bands: false },
    { bands: [null] },
    { bands: [{}] },
    { cases: {} },
    { cases: { expressions: [], alternative: null } },
  ])('handles missing or malformed outcome metadata %p independently of rule description', (config) => {
    const result = run(alert(), metadata({ config })).typologies[0].rules[0];
    expect(result.description).toEqual(available('Rule meaning'));
    expect(result.outcome.status).not.toBe('available');
  });

  it('handles missing reference and empty/missing descriptions without inferring outcomes from numbers', () => {
    const value = alert([typology([rule({ subRuleRef: undefined, wght: 0, indpdntVarbl: 200 })])]);
    const result = run(value, metadata({ desc: '' })).typologies[0].rules[0];
    expect(result.description).toEqual(reason('missing-description'));
    expect(result.outcome).toEqual(reason('missing-reference'));
    expect(run(alert(), metadata({ config: { bands: [{ subRuleRef: '.01', reason: ' ' }] } })).typologies[0].rules[0].outcome).toEqual(
      reason('missing-description'),
    );
    expect(
      run(alert(), metadata({ config: { bands: [{ subRuleRef: '.01 ', reason: 'Different' }] } })).typologies[0].rules[0].outcome,
    ).toEqual(reason('not-found'));
  });

  it('treats repeated matching outcome references across containers as ambiguous', () => {
    expect(
      run(
        alert(),
        metadata({ config: { bands: [{ subRuleRef: '.01', reason: 'One' }], exitConditions: [{ subRuleRef: '.01', reason: 'Two' }] } }),
      ).typologies[0].rules[0].outcome,
    ).toEqual(reason('ambiguous'));
  });

  it('uses currently returned exact-key content even after its description changes', () => {
    const plan = prepareEvaluationDescriptions(tenant, alert());
    expect(resolveEvaluationDescriptions(plan, metadata({ desc: 'New content' })).typologies[0].rules[0].description).toEqual(
      available('New content'),
    );
    expect(resolveEvaluationDescriptions(plan, { typologies: [], rules: [] }).typologies[0].rules[0].description).toEqual(
      reason('not-found'),
    );
  });

  it('handles partial failures, duplicate keys and cross-tenant metadata without affecting independent keys', () => {
    const plan = prepareEvaluationDescriptions(tenant, alert([typology([rule(), rule({ id: 'Second' })])]));
    const rows = metadata().rules!;
    const result = resolveEvaluationDescriptions(plan, {
      typologies: null,
      rules: [...rows, ...rows, { ...key, id: 'Second', tenantId: tenant, desc: 'Second' }],
    });
    expect(result.typologies[0].description).toEqual(reason('lookup-failed'));
    expect(result.typologies[0].rules[0].description).toEqual(reason('ambiguous'));
    expect(result.typologies[0].rules[1].description).toEqual(available('Second'));
    expect(run(alert(), metadata({ tenantId: 'Other' })).typologies[0].rules[0].description).toEqual(reason('tenant-conflict'));
    expect(run(alert(), metadata({ tenantId: null })).typologies[0].rules[0].description).toEqual(reason('invalid-tenant'));
  });

  it('rejects unidentifiable response records and never associates unexpected identities', () => {
    expect(run(alert(), { ...metadata(), rules: [{}] }).typologies[0].rules[0].description).toEqual(reason('invalid-metadata'));
    expect(run(alert(), { ...metadata(), rules: [null] }).typologies[0].rules[0].description).toEqual(reason('invalid-metadata'));
    expect(run(alert(), metadata({ id: 'Unexpected' })).typologies[0].rules[0].description).toEqual(reason('not-found'));
  });

  it('preserves input numbers, strings, raw evidence, frozen inputs and deterministic results', () => {
    const evidence = [-1, -42.5, -Number.MAX_VALUE, -0, 9.090909090909092, NaN, Infinity, -Infinity, '400'];
    const value = freeze(
      alert([
        typology(
          evidence.map((n) => rule({ wght: n, indpdntVarbl: n })),
          { result: -42.5, workflow: { alertThreshold: -1 } },
        ),
      ]),
    );
    const data = freeze(metadata());
    const before = structuredClone(value);
    const plan = freeze(prepareEvaluationDescriptions(tenant, value));
    expect(resolveEvaluationDescriptions(plan, data)).toEqual(resolveEvaluationDescriptions(plan, data));
    expect(value).toEqual(before);
  });

  it('preserves canonical 33 numeric rules plus EFRuP, zeros, exact precision and stored errors', () => {
    const value = freeze({ tenant_id: 'DEFAULT', alert_data: cms408PrototypeEvaluation });
    const before = structuredClone(value);
    const raw = cms408PrototypeEvaluation.tadpResult.typologyResult[0].ruleResults;
    const configurations = raw.filter((r) => !r.id.startsWith('EFRuP@'));
    const plan = prepareEvaluationDescriptions('DEFAULT', value);
    expect(plan.keys.typologies).toHaveLength(1);
    expect(plan.keys.rules).toEqual(configurations.map(({ id, cfg }) => ({ id, cfg })));
    expect(plan.keys.rules).toHaveLength(33);
    const data: MetadataResults = {
      typologies: [{ ...plan.keys.typologies[0], tenantId: 'DEFAULT', desc: 'Synthetic typology description' }],
      rules: configurations.map((r, index) => {
        const configured = { subRuleRef: r.subRuleRef, reason: `Synthetic outcome ${index}` };
        return {
          id: r.id,
          cfg: r.cfg,
          tenantId: 'DEFAULT',
          desc: `Synthetic rule ${index}`,
          config: r.subRuleRef === '.err' ? {} : r.subRuleRef.startsWith('.x') ? { exitConditions: [configured] } : { bands: [configured] },
        };
      }),
    };
    const result = resolveEvaluationDescriptions(plan, data);
    const missing = resolveEvaluationDescriptions(plan, { typologies: [], rules: [] });
    expect(result.typologies[0].description).toEqual(available('Synthetic typology description'));
    expect(missing.typologies[0].description).toEqual(reason('not-found'));
    expect(result.typologies[0].rules).toHaveLength(34);
    expect(result.typologies[0].rules.map((r) => r.index)).toEqual(Array.from({ length: 34 }, (_, i) => i));
    expect(raw.filter((r) => r.wght === 0)).toHaveLength(25);
    expect(raw.find((r) => r.id === '018@1.0.0')?.indpdntVarbl).toBe(9.090909090909092);
    for (const [index, original] of raw.entries()) {
      const resolvedRule = result.typologies[0].rules[index];
      const missingRule = missing.typologies[0].rules[index];
      if (original.id.startsWith('EFRuP@')) {
        expect(resolvedRule.description).toEqual(reason('synthetic'));
        continue;
      }
      expect(resolvedRule.description).toEqual(available(`Synthetic rule ${index}`));
      expect(missingRule.description).toEqual(reason('not-found'));
      if ('reason' in original) {
        expect(resolvedRule.outcome).toEqual(available(original.reason, 'evaluation'));
        expect(missingRule.outcome).toEqual(available(original.reason, 'evaluation'));
      } else {
        expect(resolvedRule.outcome).toEqual(available(`Synthetic outcome ${index}`));
        expect(missingRule.outcome).toEqual(reason('not-found'));
      }
    }
    expect(value).toEqual(before);
  });
});
