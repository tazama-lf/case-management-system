import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ConfigurationKey, DescriptionReason, DescriptionText } from '../evaluation-descriptions';

export class EvaluationConfigurationIdentityDTO implements ConfigurationKey {
  @ApiProperty()
  declare readonly id: string;

  @ApiProperty()
  declare readonly cfg: string;
}

export class EvaluationDescriptionTextDTO {
  @ApiProperty({ enum: ['available', 'unavailable', 'blocked'] })
  declare readonly status: DescriptionText['status'];

  @ApiPropertyOptional()
  declare readonly text?: string;

  @ApiPropertyOptional({ enum: ['evaluation', 'configuration'] })
  declare readonly source?: 'evaluation' | 'configuration';

  @ApiPropertyOptional({ description: 'A neutral metadata availability or consistency reason code.' })
  declare readonly reason?: DescriptionReason;
}

export class EvaluationRuleDescriptionDTO {
  @ApiProperty({ minimum: 0, description: 'Original ruleResults array index.' })
  declare readonly index: number;

  @ApiPropertyOptional({ type: EvaluationConfigurationIdentityDTO })
  declare readonly identity?: EvaluationConfigurationIdentityDTO;

  @ApiProperty({ type: EvaluationDescriptionTextDTO })
  declare readonly description: EvaluationDescriptionTextDTO;

  @ApiProperty({ type: EvaluationDescriptionTextDTO })
  declare readonly outcome: EvaluationDescriptionTextDTO;
}

export class EvaluationTypologyDescriptionDTO {
  @ApiProperty({ minimum: 0, description: 'Original typologyResult array index.' })
  declare readonly index: number;

  @ApiPropertyOptional({ type: EvaluationConfigurationIdentityDTO })
  declare readonly identity?: EvaluationConfigurationIdentityDTO;

  @ApiProperty({ type: EvaluationDescriptionTextDTO })
  declare readonly description: EvaluationDescriptionTextDTO;

  @ApiProperty({ type: [EvaluationRuleDescriptionDTO] })
  declare readonly rules: EvaluationRuleDescriptionDTO[];
}

export class AlertEvaluationDescriptionsDTO {
  @ApiProperty()
  declare readonly alertId: number;

  @ApiPropertyOptional()
  declare readonly reason?: DescriptionReason;

  @ApiProperty({ type: [EvaluationTypologyDescriptionDTO] })
  declare readonly typologies: EvaluationTypologyDescriptionDTO[];
}
