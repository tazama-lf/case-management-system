import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AlertService } from './alert.service';
import { EvaluationDescriptionProvider } from './evaluation-description.provider';
import { prepareEvaluationDescriptions, resolveEvaluationDescriptions } from './evaluation-descriptions';
import type { AlertEvaluationDescriptionsDTO } from './dto/AlertEvaluationDescriptions.dto';

@Injectable()
export class EvaluationDescriptionService {
  constructor(
    private readonly alerts: AlertService,
    private readonly provider: EvaluationDescriptionProvider,
  ) {}

  async get(alertId: number, tenantId: string, token: string | undefined): Promise<AlertEvaluationDescriptionsDTO> {
    if (!Number.isSafeInteger(alertId) || alertId < 1) {
      throw new BadRequestException('Invalid alert identifier');
    }

    if (!tenantId.trim() || !token || /[\r\n]/v.test(token)) {
      throw new UnauthorizedException('Invalid authenticated context');
    }

    const alert = await this.alerts.getAlertForTenant(alertId, tenantId);
    const plan = prepareEvaluationDescriptions(tenantId, alert);

    const metadata =
      plan.keys.typologies.length === 0 && plan.keys.rules.length === 0
        ? { typologies: [], rules: [] }
        : await this.provider.fetch(tenantId, token, plan.keys);

    const resolved = resolveEvaluationDescriptions(plan, metadata);

    return {
      alertId,
      reason: resolved.reason,
      typologies: resolved.typologies.map((typology) => ({
        index: typology.index,
        identity: plan.typologies[typology.index]?.key,
        description: typology.description,
        rules: typology.rules.map((rule) => ({
          index: rule.index,
          identity: plan.typologies[typology.index]?.rules[rule.index]?.key,
          description: rule.description,
          outcome: rule.outcome,
        })),
      })),
    };
  }
}
