import { plainToClass, Transform } from 'class-transformer';
import { IsEnum, IsString, IsUUID, IsOptional, IsNumberString, validateSync, IsBooleanString, IsIn, IsNotEmpty } from 'class-validator';
import { normalizeSmtpSetting, parseSmtpNotificationsFlag } from './smtp.config';

enum NodeEnv {
  DEVELOPMENT = 'dev',
  PRODUCTION = 'prod',
  TEST = 'test',
}

enum StartupType {
  NATS = 'nats',
}

enum SameSitePolicy {
  STRICT = 'strict',
  LAX = 'lax',
  NONE = 'none',
}

class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV!: NodeEnv;

  @IsNumberString()
  MAX_CPU!: string;

  @IsNumberString()
  PORT!: string;

  @IsUUID()
  SYSTEM_UUID!: string;

  @IsString()
  DATABASE_URL!: string;

  @IsString()
  TAZAMA_AUTH_URL!: string;

  @IsOptional()
  @IsString()
  ADMIN_SERVICE_URL?: string;

  @IsString()
  @IsOptional()
  AI_MODEL_ENDPOINT?: string;

  @IsOptional()
  @IsString()
  KEYCLOAK_GROUP_NAME?: string;

  @IsString()
  AUTH_PUBLIC_KEY_PATH!: string;

  @IsString()
  CERT_PATH_PUBLIC!: string;

  @IsEnum(StartupType)
  STARTUP_TYPE!: StartupType;

  @IsString()
  SERVER_URL!: string;

  @IsString()
  FUNCTION_NAME!: string;

  @IsString()
  PRODUCER_STREAM!: string;

  @IsString()
  CONSUMER_STREAM!: string;

  @IsOptional()
  @IsString()
  SIDECAR_HOST?: string;

  @IsOptional()
  @IsNumberString()
  CONFIDENCE_THRESHOLD?: string;

  @IsString()
  TRIAGE_TYPE!: string;

  @IsString()
  CLIENT_SYSTEM_INTERDICTION_ENABLED!: string;

  @IsNumberString()
  PRIORITY_FIRST_HALF!: string;

  @IsNumberString()
  PRIORITY_SECOND_HALF!: string;

  @IsNumberString()
  PRIORITY_THIRD_HALF!: string;

  @IsNumberString()
  DEFAULT_SLA_HOURS!: string;

  @IsOptional()
  @IsString()
  FLOWABLE_URL?: string;

  @IsOptional()
  @IsString()
  FLOWABLE_USERNAME?: string;

  @IsOptional()
  @IsString()
  FLOWABLE_PASSWORD?: string;

  @IsString()
  @IsNotEmpty()
  COUCHDB_URL!: string;

  @IsString()
  @IsNotEmpty()
  COUCHDB_USERNAME!: string;

  @IsString()
  @IsNotEmpty()
  COUCHDB_PASSWORD!: string;

  @IsString()
  @IsNotEmpty()
  COUCHDB_DATABASE!: string;

  @IsIn(['true', 'false'])
  SESSION_COOKIE_SECURE!: string;

  @IsEnum(SameSitePolicy)
  SESSION_COOKIE_SAMESITE!: SameSitePolicy;

  @IsString()
  @IsNotEmpty()
  CORS_ALLOWED_ORIGINS!: string;

  // Lower-cased first so TRUE/FALSE are accepted too.
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsIn(['true', 'false'])
  SMTP_NOTIFICATIONS!: string;

  @IsOptional()
  @IsString()
  SMTP_HOST?: string;

  @IsOptional()
  @IsString()
  SMTP_USER?: string;

  @IsOptional()
  @IsString()
  SMTP_PASS?: string;

  @IsOptional()
  @IsString()
  MAIL_FROM?: string;

  @IsOptional()
  @IsString()
  VOILA_URL?: string;

  @IsOptional()
  @IsString()
  GOLD_LAKEHOUSE_API_URL?: string;

  @IsOptional()
  @IsNumberString()
  GOLD_LAKEHOUSE_TIMEOUT?: string;

  @IsString()
  AUDIT_PROVIDER!: string;

  @IsString()
  OPENSEARCH_NODE!: string;

  @IsString()
  OPENSEARCH_USERNAME!: string;

  @IsString()
  OPENSEARCH_PASSWORD!: string;

  @IsBooleanString()
  OPENSEARCH_SSL_REJECT_UNAUTHORIZED!: string;

  @IsBooleanString()
  OPENSEARCH_REFRESH!: string;
}

/**
 * Throws unless the SMTP settings can send mail. Auth is optional (an unauthenticated
 * relay is valid), but SMTP_USER and SMTP_PASS must come as a pair: the email worker
 * skips auth when SMTP_USER is empty, so a password on its own gets every send rejected.
 */
const assertSmtpConfigured = (config: EnvironmentVariables): void => {
  const isUnset = (value?: string): boolean => normalizeSmtpSetting(value) === undefined;

  const missing = (['SMTP_HOST', 'MAIL_FROM'] as const).filter((key) => isUnset(config[key]));
  if (missing.length > 0) {
    throw new Error(`SMTP_NOTIFICATIONS=true requires ${missing.join(' and ')}`);
  }

  if (isUnset(config.SMTP_USER) !== isUnset(config.SMTP_PASS)) {
    throw new Error('SMTP_NOTIFICATIONS=true requires SMTP_USER and SMTP_PASS to be set together');
  }
};

export const validate = (config: Record<string, unknown>): EnvironmentVariables => {
  const validatedConfig = plainToClass(EnvironmentVariables, config);
  const errors = validateSync(validatedConfig);

  if (errors.length > 0) {
    throw new Error(errors.toString());
  }

  // Cross-field: browsers drop a `SameSite=None` cookie that is not also `Secure`,
  // so this combination lets login "succeed" while the session cookie is never
  // stored or sent. Fail at boot rather than shipping a silently-broken session.
  if (validatedConfig.SESSION_COOKIE_SAMESITE === SameSitePolicy.NONE && validatedConfig.SESSION_COOKIE_SECURE !== 'true') {
    throw new Error('SESSION_COOKIE_SAMESITE=none requires SESSION_COOKIE_SECURE=true');
  }

  // Cross-field: with email on, a half-configured SMTP account makes every send fail
  // and retry with nothing surfaced outside the backend logs. Fail at boot instead.
  if (parseSmtpNotificationsFlag(validatedConfig.SMTP_NOTIFICATIONS)) {
    assertSmtpConfigured(validatedConfig);
  }

  return validatedConfig;
};
