import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { AlertService } from './alert.service';
import { LoggerModule } from '../../../src/logger/logger.module';
import { ConfigModule } from '@nestjs/config';
import { RepositoryModule } from '../repository/repository.module';
import { CaseModule } from '../case/case.module';
import { AlertController } from './alert.controller';
import { AlertStatisticsService } from './alert.statistics.service';
import { EventLogModule } from '../event_log/eventLog.module';
import { LoggingOrchestrationModule } from '../logging-orchestration/logging-orchestration.module';
import { GoldLakehouseModule } from '../gold-lakehouse/gold-lakehouse.module';
import { EvaluationDescriptionProvider } from './evaluation-description.provider';
import { EvaluationDescriptionService } from './evaluation-description.service';

@Module({
  imports: [
    LoggerModule,
    LoggingOrchestrationModule,
    ConfigModule,
    RepositoryModule,
    CaseModule,
    EventLogModule,
    GoldLakehouseModule,
    HttpModule,
  ],
  providers: [AlertService, AlertStatisticsService, EvaluationDescriptionProvider, EvaluationDescriptionService],
  exports: [AlertService, AlertStatisticsService],
  controllers: [AlertController],
})
export class AlertModule {}
