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

export type EvaluationDescriptionText =
  | {
      status: 'available';
      text: string;
      source: 'evaluation' | 'configuration';
    }
  | {
      status: 'unavailable' | 'blocked';
      reason: DescriptionReason;
    };

export interface EvaluationConfigurationIdentity {
  id: string;
  cfg: string;
}

export interface EvaluationRuleDescription {
  index: number;
  identity?: EvaluationConfigurationIdentity;
  description: EvaluationDescriptionText;
  outcome: EvaluationDescriptionText;
}

export interface EvaluationTypologyDescription {
  index: number;
  identity?: EvaluationConfigurationIdentity;
  description: EvaluationDescriptionText;
  rules: EvaluationRuleDescription[];
}

export interface EvaluationDescriptionsResponse {
  alertId: number;
  reason?: DescriptionReason;
  typologies: EvaluationTypologyDescription[];
}
