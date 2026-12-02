export interface ConfigurationKey {
  readonly id: string;
  readonly cfg: string;
}

export type DescriptionReason =
  | 'invalid-tenant'
  | 'tenant-conflict'
  | 'missing-context'
  | 'invalid-context'
  | 'missing-identity'
  | 'invalid-identity'
  | 'invalid-map'
  | 'map-conflict'
  | 'ambiguous'
  | 'synthetic'
  | 'not-found'
  | 'lookup-failed'
  | 'invalid-metadata'
  | 'missing-description'
  | 'missing-reference';

export type DescriptionText =
  | { readonly status: 'available'; readonly text: string; readonly source: 'evaluation' | 'configuration' }
  | { readonly status: 'unavailable' | 'blocked'; readonly reason: DescriptionReason };

type RecordValue = Readonly<Record<string, unknown>>;
interface RulePlan {
  readonly index: number;
  readonly key?: ConfigurationKey;
  readonly reason?: DescriptionReason;
  readonly subRuleRef?: string;
  readonly runtimeReason?: string;
  readonly tenantIssue?: DescriptionReason;
  readonly synthetic: boolean;
}
interface TypologyPlan extends RulePlan {
  readonly rules: readonly RulePlan[];
}

export interface EvaluationDescriptionPlan {
  readonly tenantId: string | null;
  readonly reason?: DescriptionReason;
  readonly typologies: readonly TypologyPlan[];
  readonly keys: {
    readonly typologies: readonly ConfigurationKey[];
    readonly rules: readonly ConfigurationKey[];
  };
}

/** null means retrieval failed or was incomplete; [] means a complete empty response. */
export interface MetadataResults {
  readonly typologies: readonly unknown[] | null;
  readonly rules: readonly unknown[] | null;
  readonly failed?: {
    readonly typologies: readonly ConfigurationKey[];
    readonly rules: readonly ConfigurationKey[];
  };
}

interface RuleDescriptions {
  readonly index: number;
  readonly description: DescriptionText;
  readonly outcome: DescriptionText;
}
export interface EvaluationDescriptions {
  readonly reason?: DescriptionReason;
  readonly typologies: ReadonlyArray<{
    readonly index: number;
    readonly description: DescriptionText;
    readonly rules: readonly RuleDescriptions[];
  }>;
}

function record(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Trimming detects blank values only. Accepted identifiers and evidence stay exact.
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function identity(value: RecordValue): { key?: ConfigurationKey; reason?: DescriptionReason } {
  const id = text(value.id);
  const cfg = text(value.cfg);
  if (id !== undefined && cfg !== undefined) return { key: { id, cfg } };
  return {
    reason:
      value.id === undefined || value.id === null || value.cfg === undefined || value.cfg === null
        ? 'missing-identity'
        : 'invalid-identity',
  };
}

function tenantReason(tenantId: string, value: unknown): DescriptionReason | undefined {
  return text(value) === undefined ? 'invalid-tenant' : value === tenantId ? undefined : 'tenant-conflict';
}

function keyString(key: ConfigurationKey): string {
  return JSON.stringify([key.id, key.cfg]);
}

function unavailable(reason: DescriptionReason): DescriptionText {
  const blocked = [
    'invalid-tenant',
    'tenant-conflict',
    'invalid-context',
    'invalid-identity',
    'invalid-map',
    'map-conflict',
    'ambiguous',
    'invalid-metadata',
  ];
  return { status: blocked.includes(reason) ? 'blocked' : 'unavailable', reason };
}

/** Unknown branches cannot be discarded unless an exact field excludes them. */
function reference(collection: unknown, key: ConfigurationKey): { value?: RecordValue; reason?: DescriptionReason } {
  if (!Array.isArray(collection)) return { reason: 'invalid-map' };
  const matches: RecordValue[] = [];
  let uncertain = false;
  for (const value of collection as readonly unknown[]) {
    if (!record(value)) {
      uncertain = true;
    } else if ((text(value.id) !== undefined && value.id !== key.id) || (text(value.cfg) !== undefined && value.cfg !== key.cfg)) {
      continue;
    } else if (value.id === key.id && value.cfg === key.cfg) {
      matches.push(value);
    } else {
      uncertain = true;
    }
  }
  if (uncertain) return { reason: 'invalid-map' };
  if (matches.length > 1) return { reason: 'ambiguous' };
  return matches.length === 1 ? { value: matches[0] } : { reason: 'map-conflict' };
}

function mapMessage(map: unknown, tenantId: string, tadp: RecordValue): { value?: RecordValue; reason?: DescriptionReason } {
  // Direct evaluated pairs are allowed without a map under the proposed CMS policy.
  if (map === undefined || map === null) return {};
  if (!record(map)) return { reason: 'invalid-map' };
  const reason = tenantReason(tenantId, map.tenantId);
  if (reason !== undefined) return { reason };
  const message = identity(tadp);
  if (message.key === undefined || text(map.cfg) === undefined) return { reason: 'invalid-map' };
  return reference(map.messages, message.key);
}

function prepareRule(
  value: unknown,
  index: number,
  tenantId: string,
  parentTenantReason: DescriptionReason | undefined,
  parentReason: DescriptionReason | undefined,
  mapTypology: RecordValue | undefined,
  flowProcessor: string | undefined,
): RulePlan {
  if (!record(value)) return { index, reason: parentReason ?? 'invalid-context', synthetic: false };
  const tenantIssue = parentTenantReason ?? tenantReason(tenantId, value.tenantId);
  const pair = identity(value);
  // EFRuP is a synthetic producer, already recognized by this prefix in CMS.
  const id = text(value.id);
  const synthetic = id !== undefined && (id === flowProcessor || id.startsWith('EFRuP@'));
  const mapRule = mapTypology !== undefined && pair.key !== undefined && !synthetic ? reference(mapTypology.rules, pair.key) : {};
  return {
    index,
    key: pair.key,
    synthetic,
    reason: tenantIssue ?? parentReason ?? (synthetic ? 'synthetic' : (pair.reason ?? mapRule.reason)),
    subRuleRef: text(value.subRuleRef),
    runtimeReason: tenantIssue === undefined ? text(value.reason) : undefined,
    tenantIssue,
  };
}

function prepareTypology(
  value: unknown,
  index: number,
  tenantId: string,
  message: { value?: RecordValue; reason?: DescriptionReason },
): TypologyPlan {
  if (!record(value)) return { index, reason: 'invalid-context', synthetic: false, rules: [] };
  const tenantMissing = value.tenantId === undefined;
  const tenantIssue = tenantMissing ? undefined : tenantReason(tenantId, value.tenantId);
  const pair = identity(value);
  const mapTypology = message.value !== undefined && pair.key !== undefined ? reference(message.value.typologies, pair.key) : {};
  const ruleReason = tenantIssue ?? pair.reason ?? message.reason ?? mapTypology.reason;
  const reason = ruleReason ?? (tenantMissing ? 'missing-context' : undefined);
  const flowProcessor = record(value.workflow) ? text(value.workflow.flowProcessor) : undefined;
  const rules: RulePlan[] = [];
  if (Array.isArray(value.ruleResults)) {
    for (let ruleIndex = 0; ruleIndex < value.ruleResults.length; ruleIndex += 1) {
      rules.push(
        prepareRule(
          Object.hasOwn(value.ruleResults, ruleIndex) ? value.ruleResults[ruleIndex] : undefined,
          ruleIndex,
          tenantId,
          tenantIssue,
          ruleReason,
          mapTypology.value,
          flowProcessor,
        ),
      );
    }
  }
  return { index, key: pair.key, reason, synthetic: false, rules };
}

function requestKeys(occurrences: readonly RulePlan[]): readonly ConfigurationKey[] {
  const keys = new Map<string, ConfigurationKey>();
  for (const occurrence of occurrences) {
    if (occurrence.key !== undefined && occurrence.reason === undefined) keys.set(keyString(occurrence.key), occurrence.key);
  }
  return [...keys.values()];
}

/** Owns validation and original occurrence association; transaction tenants are never read. */
export function prepareEvaluationDescriptions(
  authorizedTenantId: unknown,
  alert: { readonly tenant_id: unknown; readonly alert_data: unknown; readonly network_map?: unknown },
): EvaluationDescriptionPlan {
  const empty = { typologies: [], keys: { typologies: [], rules: [] } };
  const tenantId = text(authorizedTenantId);
  if (tenantId === undefined) return { ...empty, tenantId: null, reason: 'invalid-tenant' };
  const boundary = tenantReason(tenantId, alert.tenant_id);
  if (boundary !== undefined) return { ...empty, tenantId: null, reason: boundary };
  if (!record(alert.alert_data)) {
    return {
      ...empty,
      tenantId,
      reason: alert.alert_data === undefined || alert.alert_data === null ? 'missing-context' : 'invalid-context',
    };
  }
  const { tadpResult } = alert.alert_data;
  if (!record(tadpResult) || !Array.isArray(tadpResult.typologyResult)) return { ...empty, tenantId, reason: 'invalid-context' };
  const message = mapMessage(alert.network_map, tenantId, tadpResult);
  const typologies: TypologyPlan[] = [];
  for (let index = 0; index < tadpResult.typologyResult.length; index += 1) {
    typologies.push(
      prepareTypology(
        Object.hasOwn(tadpResult.typologyResult, index) ? tadpResult.typologyResult[index] : undefined,
        index,
        tenantId,
        message,
      ),
    );
  }
  return {
    tenantId,
    typologies,
    keys: { typologies: requestKeys(typologies), rules: requestKeys(typologies.flatMap((typology) => typology.rules)) },
  };
}

type MetadataLookup = { readonly value: RecordValue } | { readonly reason: DescriptionReason };

function indexMetadata(
  tenantId: string,
  keys: readonly ConfigurationKey[],
  rows: unknown,
  failed: readonly ConfigurationKey[] = [],
): ReadonlyMap<string, MetadataLookup> {
  const failedKeys = new Set(failed.map(keyString));
  const results = new Map<string, MetadataLookup>(
    keys.map((key) => [keyString(key), { reason: failedKeys.has(keyString(key)) ? 'lookup-failed' : 'not-found' }]),
  );

  if (!Array.isArray(rows)) {
    return new Map(keys.map((key) => [keyString(key), { reason: 'lookup-failed' }]));
  }

  const seen = new Set<string>();
  let malformed = false;

  for (const row of rows as readonly unknown[]) {
    if (!record(row) || identity(row).key === undefined) {
      malformed = true;
      continue;
    }

    const key = keyString(identity(row).key!);

    if (!results.has(key) || failedKeys.has(key)) continue;

    const reason = seen.has(key) ? 'ambiguous' : tenantReason(tenantId, row.tenantId);
    results.set(key, reason === undefined ? { value: row } : { reason });
    seen.add(key);
  }

  return malformed ? new Map(keys.map((key) => [keyString(key), { reason: 'invalid-metadata' }])) : results;
}

function metadataFor(plan: RulePlan, index: ReadonlyMap<string, MetadataLookup>): MetadataLookup {
  if (plan.reason !== undefined) return { reason: plan.reason };
  if (plan.key === undefined) return { reason: 'missing-identity' };
  return index.get(keyString(plan.key)) ?? { reason: 'not-found' };
}

function description(metadata: MetadataLookup): DescriptionText {
  if ('reason' in metadata) return unavailable(metadata.reason);
  const desc = text(metadata.value.desc);
  return desc === undefined ? unavailable('missing-description') : { status: 'available', text: desc, source: 'configuration' };
}

function configuredOutcomes(config: unknown): readonly unknown[] | undefined {
  if (!record(config)) return undefined;
  const outcomes: unknown[] = [];
  for (const name of ['bands', 'exitConditions']) {
    const collection = config[name];
    if (collection !== undefined && !Array.isArray(collection)) return undefined;
    if (Array.isArray(collection)) outcomes.push(...collection);
  }
  if (config.cases !== undefined) {
    if (!record(config.cases) || !Array.isArray(config.cases.expressions) || !record(config.cases.alternative)) return undefined;
    outcomes.push(...config.cases.expressions, config.cases.alternative);
  }
  return outcomes;
}

function configuredOutcome(config: unknown, subRuleRef: string): DescriptionText {
  const outcomes = configuredOutcomes(config);
  if (outcomes === undefined) return unavailable('invalid-metadata');
  const matches: RecordValue[] = [];
  for (const value of outcomes) {
    if (!record(value) || text(value.subRuleRef) === undefined) return unavailable('invalid-metadata');
    if (value.subRuleRef === subRuleRef) matches.push(value);
  }
  if (matches.length > 1) return unavailable('ambiguous');
  if (matches.length === 0) return unavailable('not-found');
  const reason = text(matches[0].reason);
  return reason === undefined ? unavailable('missing-description') : { status: 'available', text: reason, source: 'configuration' };
}

function outcome(plan: RulePlan, metadata: MetadataLookup): DescriptionText {
  if (plan.tenantIssue !== undefined) return unavailable(plan.tenantIssue);
  if (plan.subRuleRef === '.err') {
    return plan.runtimeReason === undefined
      ? unavailable('missing-description')
      : { status: 'available', text: plan.runtimeReason, source: 'evaluation' };
  }
  if ('reason' in metadata) return unavailable(metadata.reason);
  if (plan.subRuleRef === undefined) return unavailable('missing-reference');
  return configuredOutcome(metadata.value.config, plan.subRuleRef);
}

/** Descriptions reflect CURRENT content at exact evaluated keys, not guaranteed historical content. */
export function resolveEvaluationDescriptions(plan: EvaluationDescriptionPlan, metadata: MetadataResults): EvaluationDescriptions {
  if (plan.tenantId === null || plan.reason !== undefined) return { reason: plan.reason ?? 'invalid-tenant', typologies: [] };
  const typologies = indexMetadata(plan.tenantId, plan.keys.typologies, metadata.typologies, metadata.failed?.typologies);
  const rules = indexMetadata(plan.tenantId, plan.keys.rules, metadata.rules, metadata.failed?.rules);
  return {
    typologies: plan.typologies.map((typology) => ({
      index: typology.index,
      description: description(metadataFor(typology, typologies)),
      rules: typology.rules.map((rule) => {
        const found = metadataFor(rule, rules);
        return { index: rule.index, description: description(found), outcome: outcome(rule, found) };
      }),
    })),
  };
}
