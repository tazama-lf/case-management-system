import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  XMarkIcon,
  ExclamationTriangleIcon,
  ClockIcon,
  ArrowTopRightOnSquareIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from '@heroicons/react/24/outline';
import type {
  Alert as TriageAlert,
  ActionHistory,
  AlertStatus,
} from '../types/triage.types';
import type { Alert as LegacyAlert } from '../types/alertsdashboard.types';
import triageService from '../services/triageservice';
import userService from '../../cases/services/userService';
import {
  taskService,
  type TaskForSupervisor,
} from '../../cases/services/taskService';
import { useCase, canActOnCase } from '../../cases/hooks/useCase';
import { useSystemConfig } from '../../../shared/hooks/useSystemConfig';
import { formatDate } from '@/shared/utils/dateUtils';
import { useQueryClient } from '@tanstack/react-query';
import { caseService } from '../../cases/services/caseService';
import authService from '@/features/auth/services/authService';
import type { EvaluationDescriptionsResponse } from '../types/evaluation-description.types';
import {
  ACTIVE_SESSION_KEY,
  ACTIVE_SESSION_USER,
} from '../../auth/services/sessionLock';

interface AlertsDetailModalProps {
  alertId: number | null;
  isOpen: boolean;
  onClose: () => void;
  onCloseAlert?: (
    alert: LegacyAlert,
    status: AlertStatus,
    notes: string,
  ) => void;
  onAlertUpdated?: () => void;
  onManualTriage?: (alert: LegacyAlert) => void;
  onNavigateToCase?: () => void;
  /** Increment to force a re-fetch of alert details (e.g. after triage). */
  refreshTrigger?: number;
}

interface AlertedTypologyResponse {
  id?: unknown;
  cfg?: unknown;
  result?: unknown;
  alertThreshold?: unknown;
  interdictionThreshold?: unknown;
  ruleResults?: unknown;
}

type AlertWithAlertedTypologies = TriageAlert & {
  alerted_typologies?: AlertedTypologyResponse[] | null;
};

interface EvaluationMetadataState {
  alert: TriageAlert;
  refreshTrigger: number;
  status: 'loading' | 'ready' | 'unavailable';
  response?: EvaluationDescriptionsResponse;
}

const convertToLegacyAlert = (alert: TriageAlert): LegacyAlert => ({
  alert_id: alert.alert_id,
  tenant_id: alert.tenant_id,
  priority: alert.priority,
  alert_type: alert.alert_type,
  source: alert.source,
  txtp: alert.txtp,
  message: alert.message,
  alert_data: alert.alert_data,
  transaction: alert.transaction,
  network_map: alert.network_map,
  confidence_per: alert.confidence_per,
  created_at: alert.created_at,
  case_id: alert.case_id,
  prediction_outcome: alert.prediction_outcome,
});

interface TriggeredRuleDetail {
  sourceIndex: number;
  ruleId: string;
  ruleCfg: string;
  ruleWeight: number;
  subRef?: string;
  independentVariable?: unknown;
  description: string;
  outcomeDescription: string;
}

interface TriggeredTypologyDetail {
  typologyKey: string;
  typologyId: string;
  typologyCfg: string;
  typologyScore: number;
  alertThreshold: number;
  interdictionThreshold: number;
  description: string;
  rules: TriggeredRuleDetail[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const asNumber = (value: unknown, fallback = 0): number => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' && value.trim() ? value : fallback;

const getScoreColor = (score: number): string => {
  if (score >= 80) return 'bg-red-500';
  if (score >= 60) return 'bg-orange-500';
  return 'bg-yellow-500';
};

const getScoreTextColor = (score: number): string => {
  if (score >= 80) return 'text-red-700';
  if (score >= 60) return 'text-orange-700';
  return 'text-yellow-700';
};

const originalTypologyIndexes = (
  alert: AlertWithAlertedTypologies,
  sources: readonly AlertedTypologyResponse[],
): Array<number | undefined> => {
  const tadpResult = alert.alert_data?.tadpResult;
  const raw = isRecord(tadpResult) ? tadpResult.typologyResult : undefined;
  if (!Array.isArray(raw)) return [];

  const candidates: Array<{
    index: number;
    projection: AlertedTypologyResponse;
  }> = [];

  try {
    raw.forEach((value: unknown, index: number): void => {
      if (!value || typeof value !== 'object') return;
      const evaluated = value as Record<string, unknown>;
      const workflow = evaluated.workflow as
        | { alertThreshold?: unknown; interdictionThreshold?: unknown }
        | null
        | undefined;
      const result =
        typeof evaluated.result === 'number' ? evaluated.result : 0;
      const threshold = workflow?.alertThreshold ?? 0;

      if (!(result >= Number(threshold))) return;

      candidates.push({
        index,
        projection: {
          id: evaluated.id ?? 'unknown',
          cfg: evaluated.cfg ?? 'Unknown',
          result,
          alertThreshold: threshold,
          interdictionThreshold: workflow?.interdictionThreshold ?? 0,
          ruleResults: Array.isArray(evaluated.ruleResults)
            ? evaluated.ruleResults
            : [],
        },
      });
    });
  } catch {
    // The backend also returns no projected typologies if comparison fails.
    return [];
  }

  if (candidates.length !== sources.length) return [];

  const fields: Array<keyof AlertedTypologyResponse> = [
    'id',
    'cfg',
    'result',
    'alertThreshold',
    'interdictionThreshold',
    'ruleResults',
  ];

  return sources.map((source, index) => {
    const candidate = candidates[index];
    const evaluated: unknown = raw[candidate.index];

    if (
      !isRecord(evaluated) ||
      evaluated.id !== source.id ||
      evaluated.cfg !== source.cfg
    ) {
      return undefined;
    }

    const matches = fields.every(
      (field) =>
        JSON.stringify(source[field]) ===
        JSON.stringify(candidate.projection[field]),
    );

    return matches ? candidate.index : undefined;
  });
};

const matchingOccurrence = (
  collection: unknown,
  index: number | undefined,
  id: unknown,
  cfg: unknown,
): Record<string, unknown> | undefined => {
  if (
    index === undefined ||
    typeof id !== 'string' ||
    id.trim().length === 0 ||
    typeof cfg !== 'string' ||
    cfg.trim().length === 0 ||
    !Array.isArray(collection)
  ) {
    return undefined;
  }

  const invalidAddress = collection.some(
    (value: unknown) =>
      !isRecord(value) ||
      typeof value.index !== 'number' ||
      !Number.isSafeInteger(value.index) ||
      value.index < 0,
  );
  if (invalidAddress) return undefined;

  const matches = collection.filter(
    (value: unknown): value is Record<string, unknown> =>
      isRecord(value) && value.index === index,
  );
  if (matches.length !== 1) return undefined;

  const [match] = matches;
  const { identity } = match;
  return isRecord(identity) && identity.id === id && identity.cfg === cfg
    ? match
    : undefined;
};

const descriptionText = (value: unknown, loading: boolean): string => {
  if (
    isRecord(value) &&
    value.status === 'available' &&
    typeof value.text === 'string' &&
    value.text.trim().length > 0 &&
    (value.source === 'evaluation' || value.source === 'configuration')
  ) {
    return value.text;
  }

  return loading ? 'Loading description...' : 'Description unavailable.';
};

const extractTriggeredTypologies = (
  alert: AlertWithAlertedTypologies,
  metadata?: unknown,
  loading = false,
): TriggeredTypologyDetail[] => {
  const alertedTypologies: AlertedTypologyResponse[] = Array.isArray(
    alert.alerted_typologies,
  )
    ? alert.alerted_typologies.filter(isRecord)
    : [];
  const sourceIndexes = originalTypologyIndexes(alert, alertedTypologies);

  return alertedTypologies.map((source, index) => {
    const typologyMetadata = matchingOccurrence(
      metadata,
      sourceIndexes[index],
      source.id,
      source.cfg,
    );
    const ruleResults: readonly unknown[] = Array.isArray(source.ruleResults)
      ? source.ruleResults
      : [];
    const rules: TriggeredRuleDetail[] = [];

    ruleResults.forEach((rule, ruleIndex): void => {
      if (!isRecord(rule)) return;

      const ruleMetadata = matchingOccurrence(
        typologyMetadata?.rules,
        ruleIndex,
        rule.id,
        rule.cfg,
      );
      const ruleId = asString(rule.id, `rule-${rules.length + 1}`);
      const metadataDescription = ruleMetadata?.description;
      const synthetic =
        ruleId.startsWith('EFRuP@') ||
        (isRecord(metadataDescription) &&
          metadataDescription.status === 'unavailable' &&
          metadataDescription.reason === 'synthetic');

      rules.push({
        sourceIndex: ruleIndex,
        ruleId,
        ruleCfg: asString(rule.cfg, 'none'),
        ruleWeight: asNumber(rule.wght ?? rule.weight, 0),
        subRef: asString(rule.subRuleRef),
        independentVariable: rule.indpdntVarbl ?? rule.independentVariable,
        description: synthetic
          ? ''
          : descriptionText(metadataDescription, loading),
        outcomeDescription:
          synthetic && rule.subRuleRef !== '.err'
            ? ''
            : descriptionText(ruleMetadata?.outcome, loading),
      });
    });

    const typologyId = asString(source.id, 'unknown');
    const typologyCfg = asString(source.cfg, 'Unknown');

    return {
      typologyKey: `${typologyId}::${typologyCfg}::${index}`,
      typologyId,
      typologyCfg,
      typologyScore: asNumber(source.result, 0),
      alertThreshold: asNumber(source.alertThreshold, 0),
      interdictionThreshold: asNumber(source.interdictionThreshold, 0),
      description: descriptionText(typologyMetadata?.description, loading),
      rules,
    };
  });
};

const EFRUP_RULE_ID_PREFIX = 'EFRuP@';
const extractFlowProcessorData = (
  alert: AlertWithAlertedTypologies,
): string | undefined => {
  const tadpResult = isRecord(alert.alert_data)
    ? alert.alert_data.tadpResult
    : undefined;
  const typologyResult = isRecord(tadpResult)
    ? tadpResult.typologyResult
    : undefined;
  if (!Array.isArray(typologyResult)) {
    return undefined;
  }

  for (const typology of typologyResult) {
    if (!isRecord(typology)) continue;
    const ruleResults = Array.isArray(typology.ruleResults)
      ? typology.ruleResults.filter(isRecord)
      : [];
    const flowProcessorRule = ruleResults.find(
      (rule) =>
        typeof rule.id === 'string' && rule.id.startsWith(EFRUP_RULE_ID_PREFIX),
    );
    const subRuleRef = flowProcessorRule?.subRuleRef;
    if (typeof subRuleRef === 'string' && subRuleRef.trim()) {
      return subRuleRef;
    }
  }
  return undefined;
};

const formatJson = (value: unknown): string => {
  if (value === null || value === undefined) {
    return 'No data available';
  }

  try {
    if (typeof value === 'string') {
      return JSON.stringify(JSON.parse(value), null, 2);
    }

    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

const jsonPreviewClassName =
  'm-0 w-full whitespace-pre-wrap break-words font-mono text-xs leading-5 text-gray-900';

const ActionHistoryItem: React.FC<{ action: ActionHistory }> = ({ action }) => {
  const [username, setUsername] = useState<string | null>(null);

  useEffect(() => {
    const fetchUsername = async () => {
      try {
        const userDetails = await userService.getUserDetailsById(
          action.user_id,
        );
        if (userDetails) {
          const userName = userService.formatUserName(userDetails);
          setUsername(userName);
        }
      } catch (error) {
        console.error('Failed to fetch user details:', error);
      }
    };

    fetchUsername();
  }, [action.user_id]);

  const displayText =
    username && action.action_performed.includes(action.user_id)
      ? action.action_performed.replace(action.user_id, username)
      : action.action_performed;

  return (
    <>
      <p className="text-sm text-gray-900">
        <span className="font-medium">{displayText}</span>
      </p>
      <div className="flex items-center space-x-2 text-xs text-gray-500">
        <span>{formatDate(action.performed_at)}</span>
        {action.user_id && (
          <>
            <span>•</span>
            <span className="font-medium">User ID: {action.user_id}</span>
          </>
        )}
      </div>
    </>
  );
};

const AlertsDetailModal: React.FC<AlertsDetailModalProps> = ({
  alertId,
  isOpen,
  onClose,
  onAlertUpdated,
  onManualTriage,
  onNavigateToCase,
  refreshTrigger = 0,
}) => {
  const { isManualMode, isDisabledMode, isAIMode } = useSystemConfig();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [alert, setAlert] = useState<TriageAlert | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [evaluationMetadata, setEvaluationMetadata] =
    useState<EvaluationMetadataState | null>(null);
  const [expandedTypologies, setExpandedTypologies] = useState<Set<string>>(
    new Set(),
  );

  const [actionHistory, setActionHistory] = useState<ActionHistory[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [isCompleteNewCaseCompleted, setIsCompleteNewCaseCompleted] =
    useState(false);
  const [hasCaseAccess, setHasCaseAccess] = useState<boolean>(false);
  const [hasRelatedCaseAccess, setHasRelatedCaseAccess] =
    useState<boolean>(false);
  const [activeDataTab, setActiveDataTab] = useState<'transaction' | 'alert'>(
    'transaction',
  );

  const { data: caseDetails } = useCase(alert?.case_id);
  const { data: relatedCaseDetails } = useCase(
    alert?.related_case_id ?? undefined,
  );

  const canPerformActions = canActOnCase(caseDetails?.status);
  const isComplianceOfficer = authService.hasCMSComplianceOfficerRole();
  const canOpenCase =
    hasCaseAccess &&
    (!isComplianceOfficer ||
      caseDetails?.status === 'STATUS_82_CLOSED_CONFIRMED');
  const canOpenRelatedCase =
    hasRelatedCaseAccess &&
    (!isComplianceOfficer ||
      relatedCaseDetails?.status === 'STATUS_82_CLOSED_CONFIRMED');
  const restrictedCaseTitle =
    'Compliance officers can only view closed confirmed cases';

  const toggleTypology = (typologyKey: string) => {
    setExpandedTypologies((prev) => {
      const next = new Set(prev);
      if (next.has(typologyKey)) {
        next.delete(typologyKey);
      } else {
        next.add(typologyKey);
      }
      return next;
    });
  };
  const getAlertStatusColor = (status?: string | null): string =>
    status?.toUpperCase() === 'ALRT'
      ? 'text-red-600 bg-red-50'
      : 'text-green-600 bg-green-50';

  useEffect(() => {
    if (!alert) {
      setExpandedTypologies(new Set());
      return;
    }

    const firstTypologyKey = extractTriggeredTypologies(alert)[0]?.typologyKey;
    setExpandedTypologies(
      firstTypologyKey ? new Set([firstTypologyKey]) : new Set(),
    );
  }, [alert]);

  useEffect(() => {
    let active = true;
    const isCurrent = (): boolean => active;
    const controller = new AbortController();

    setAlert(null);
    setEvaluationMetadata(null);
    setError(null);
    setActionHistory([]);
    setLoadingHistory(false);

    if (!alertId || !isOpen) {
      setLoading(false);
      return () => {
        active = false;
        controller.abort();
      };
    }

    setLoading(true);

    const fetchAlertDetails = async (): Promise<void> => {
      try {
        const alertDetails = await triageService.getAlertById(alertId);
        if (!isCurrent()) return;
        if (alertDetails.alert_id !== alertId) {
          throw new Error('Alert response does not match the requested alert');
        }

        setAlert(alertDetails);
        setEvaluationMetadata({
          alert: alertDetails,
          refreshTrigger,
          status: 'loading',
        });

        // Separate request: metadata never controls the Alert Details result.
        void triageService
          .getEvaluationDescriptions(alertId, controller.signal)
          .then(
            (response): void => {
              if (!isCurrent()) return;

              const valid =
                isRecord(response) &&
                response.alertId === alertId &&
                Array.isArray(response.typologies) &&
                response.reason === undefined;

              setEvaluationMetadata({
                alert: alertDetails,
                refreshTrigger,
                status: valid ? 'ready' : 'unavailable',
                response: valid ? response : undefined,
              });
            },
            (): void => {
              if (!isCurrent()) return;
              setEvaluationMetadata({
                alert: alertDetails,
                refreshTrigger,
                status: 'unavailable',
              });
            },
          );

        if (alertDetails.case_id) {
          void queryClient.invalidateQueries({
            queryKey: ['case', alertDetails.case_id],
          });
        }
        if (alertDetails.related_case_id) {
          void queryClient.invalidateQueries({
            queryKey: ['case', alertDetails.related_case_id],
          });
        }

        setLoadingHistory(true);
        try {
          const history = await triageService.getAlertActionHistory(alertId);
          if (isCurrent()) {
            setActionHistory(Array.isArray(history) ? history : []);
          }
        } catch {
          if (isCurrent()) setActionHistory([]);
        } finally {
          if (isCurrent()) setLoadingHistory(false);
        }
      } catch (err) {
        if (isCurrent()) {
          setError(
            err instanceof Error ? err.message : 'Failed to load alert details',
          );
        }
      } finally {
        if (isCurrent()) setLoading(false);
      }
    };

    // Preserve the existing initial loading delay.
    const timer = window.setTimeout(() => {
      void fetchAlertDetails();
    }, 500);

    const handleSessionChange = (event: StorageEvent): void => {
      if (
        event.storageArea !== null &&
        event.storageArea !== window.localStorage
      ) {
        return;
      }

      const sessionChanged =
        event.key === null ||
        ((event.key === ACTIVE_SESSION_KEY ||
          event.key === ACTIVE_SESSION_USER) &&
          event.newValue !== event.oldValue);

      if (!sessionChanged) return;

      active = false;
      window.clearTimeout(timer);
      controller.abort();
      setEvaluationMetadata(null);
      setAlert(null);
      setLoading(false);
      setLoadingHistory(false);
      setError('Your session changed. Reload Alert Details to continue.');
    };

    window.addEventListener('storage', handleSessionChange);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
      window.removeEventListener('storage', handleSessionChange);
    };
  }, [alertId, isOpen, queryClient, refreshTrigger]);

  useEffect(() => {
    const checkCompleteNewCaseStatus = async () => {
      if (!alert?.case_id) {
        setIsCompleteNewCaseCompleted(false);
        return;
      }

      try {
        const tasks = await taskService.getTasksByCaseId(alert.case_id);
        const completeNewCaseTask = tasks.find(
          (task: TaskForSupervisor) => task.name === 'Complete New Case',
        );

        if (completeNewCaseTask) {
          setIsCompleteNewCaseCompleted(
            completeNewCaseTask.status === 'STATUS_30_COMPLETED',
          );
        } else {
          setIsCompleteNewCaseCompleted(false);
        }
      } catch (error) {
        console.error('Failed to fetch tasks for case:', error);
        setIsCompleteNewCaseCompleted(false);
      }
    };

    checkCompleteNewCaseStatus();
  }, [alert?.case_id, isOpen]);

  useEffect(() => {
    const checkCaseAccess = async () => {
      if (!alert?.case_id) {
        setHasCaseAccess(true);
        return;
      }

      try {
        const hasAccess = await caseService.checkCaseAccess(alert.case_id);
        setHasCaseAccess(hasAccess);
      } catch (error) {
        console.error('Failed to check case access:', error);
        setHasCaseAccess(false); // Deny access on error
      }
    };

    checkCaseAccess();
  }, [alert?.case_id]);

  useEffect(() => {
    const checkRelatedCaseAccess = async () => {
      if (!alert?.related_case_id) {
        setHasRelatedCaseAccess(false);
        return;
      }

      try {
        const hasAccess = await caseService.checkCaseAccess(
          alert.related_case_id,
        );
        setHasRelatedCaseAccess(hasAccess);
      } catch (error) {
        console.error('Failed to check related case access:', error);
        setHasRelatedCaseAccess(false); // Deny access on error
      }
    };

    checkRelatedCaseAccess();
  }, [alert?.related_case_id]);

  if (!isOpen) {
    return null;
  }

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto">
        <div className="flex items-center justify-center min-h-screen pt-4 px-4 pb-20 text-center">
          <div
            className="fixed inset-0 bg-gray-500 opacity-20 transition-opacity"
            aria-hidden="true"
          ></div>

          <div className="relative inline-block align-middle bg-white rounded-lg text-center overflow-hidden shadow-xl transform transition-all sm:max-w-lg sm:w-full p-6">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
            <p className="mt-4 text-sm text-gray-600">
              Loading alert details...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto">
        <div className="flex items-center justify-center min-h-screen pt-4 px-4 pb-20 text-center">
          <div
            className="fixed inset-0 bg-gray-500 opacity-20 transition-opacity"
            aria-hidden="true"
          ></div>

          <div className="relative inline-block align-middle bg-white rounded-lg text-center overflow-hidden shadow-xl transform transition-all sm:max-w-lg sm:w-full p-6">
            <ExclamationTriangleIcon className="h-12 w-12 text-red-600 mx-auto" />
            <h3 className="mt-4 text-lg font-medium text-gray-900">
              Error Loading Alert
            </h3>
            <p className="mt-2 text-sm text-gray-600">
              {error ?? 'An error occurred while loading the alert'}
            </p>
            <div className="mt-6 flex justify-center space-x-3">
              <button
                onClick={() => {
                  window.location.reload();
                }}
                className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
              >
                Retry
              </button>
              <button
                onClick={onClose}
                className="px-4 py-2 bg-gray-300 text-gray-700 rounded-md hover:bg-gray-400"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (alert?.alert_id !== alertId) {
    return null;
  }

  const getPriorityColor = (priority: string) => {
    switch (priority?.toLowerCase()) {
      case 'critical':
        return 'text-red-600 bg-red-50';
      case 'high':
        return 'text-orange-600 bg-orange-50';
      case 'medium':
        return 'text-yellow-600 bg-yellow-50';
      case 'low':
        return 'text-green-600 bg-green-50';
      default:
        return 'text-gray-600 bg-gray-50';
    }
  };

  const metadataMatches =
    evaluationMetadata?.alert === alert &&
    evaluationMetadata.refreshTrigger === refreshTrigger;
  const metadataLoading =
    metadataMatches && evaluationMetadata.status === 'loading';
  const metadataTypologies =
    metadataMatches && evaluationMetadata.status === 'ready'
      ? evaluationMetadata.response?.typologies
      : undefined;
  const triggeredTypologies = extractTriggeredTypologies(
    alert,
    metadataTypologies,
    metadataLoading,
  );
  const flowProcessorData = extractFlowProcessorData(alert);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="flex items-center justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:p-0">
        <div
          className="fixed inset-0 bg-gray-900 opacity-60 transition-opacity"
          onClick={() => {
            if (alert?.case_id) {
              queryClient.invalidateQueries({
                queryKey: ['case', alert.case_id],
              });
            }
            if (alert?.related_case_id) {
              queryClient.invalidateQueries({
                queryKey: ['case', alert.related_case_id],
              });
            }
            onAlertUpdated?.();
            onClose();
          }}
          aria-hidden="true"
        ></div>

        <div className="relative inline-block align-middle bg-white rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:max-w-5xl sm:w-full">
          <div className="absolute top-0 right-0 pt-4 pr-4 z-10">
            <button
              onClick={() => {
                if (alert?.case_id) {
                  queryClient.invalidateQueries({
                    queryKey: ['case', alert.case_id],
                  });
                }
                if (alert?.related_case_id) {
                  queryClient.invalidateQueries({
                    queryKey: ['case', alert.related_case_id],
                  });
                }
                onAlertUpdated?.();
                onClose();
              }}
              className="bg-white rounded-md text-gray-400 hover:text-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <span className="sr-only">Close</span>
              <XMarkIcon className="h-6 w-6" />
            </button>
          </div>

          <div className="bg-white px-4 pt-4 pb-4 max-h-[85vh] overflow-y-auto">
            <div className="max-w-4xl mx-auto">
              <div className="flex items-start justify-between mb-4 pr-14">
                <div className="flex-1">
                  <div className="flex items-center space-x-3 mb-2">
                    <h3 className="text-xl font-bold text-gray-900 mt-4">
                      Alert Details
                    </h3>

                    <span
                      className={`px-3 py-1 rounded-full text-xs font-medium mt-4 ml-4 ${getPriorityColor(alert.priority)}`}
                    >
                      {alert.priority}
                    </span>

                    <div className="flex items-center space-x-2 ml-4 mt-4">
                      {(() => {
                        const triageCompleted = actionHistory.some((action) =>
                          action.operation.includes('ALERT_UPDATED'),
                        );

                        const showButton =
                          canPerformActions &&
                          onManualTriage &&
                          (isManualMode ?? isDisabledMode) &&
                          !isAIMode &&
                          !triageCompleted &&
                          !isCompleteNewCaseCompleted;

                        return showButton && onManualTriage ? (
                          <button
                            onClick={() => {
                              onManualTriage(convertToLegacyAlert(alert));
                            }}
                            className="inline-flex items-center px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
                            title={
                              isManualMode
                                ? 'Perform manual triage - update alert and make case decision'
                                : 'Update alert details - direct investigation mode'
                            }
                          >
                            {isManualMode ? 'Update Alert' : 'Update Alert'}
                          </button>
                        ) : null;
                      })()}

                      {isAIMode && (
                        <span className="inline-flex items-center px-3 py-1.5 text-xs font-medium text-blue-600 bg-blue-50 rounded-md border border-blue-200">
                          AI Processed
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-sm text-gray-500">
                    Alert ID: {alert.alert_id} • Source: {alert.source ?? 'N/A'}
                  </p>
                </div>

                <p
                  className={`inline-flex items-center rounded-md px-3 py-1 text-xs font-medium mt-4 ${getAlertStatusColor(
                    alert?.alert_data?.status,
                  )}`}
                >
                  {alert?.alert_data?.status ?? 'No message available'}
                </p>
              </div>

              <div className="bg-white rounded-lg mb-4">
                <div className="flex flex-col lg:flex-row lg:justify-between lg:items-start gap-6">
                  <div className="flex-1 lg:max-w-[48%] bg-white rounded-lg">
                    <h4 className="text-lg font-semibold text-gray-900 mb-4">
                      Alert Summary
                    </h4>

                    <div className="space-y-3">
                      <div>
                        <span className="text-sm font-medium text-gray-500">
                          Alert ID:
                        </span>
                        <p className="text-sm text-gray-900">
                          {alert.alert_id}
                        </p>
                      </div>

                      <div>
                        <span className="text-sm font-medium text-gray-500">
                          Confidence Score:
                        </span>
                        <p className="text-sm text-gray-900">
                          {alert.confidence_per}%
                        </p>
                      </div>

                      <div>
                        <span className="text-sm font-medium text-gray-500">
                          Created:
                        </span>
                        <p className="text-sm text-gray-900">
                          {formatDate(alert.created_at)}
                        </p>
                      </div>

                      <div>
                        <span className="text-sm font-medium text-gray-500">
                          Case Status:
                        </span>
                        <p className="text-sm text-gray-900">
                          {caseDetails?.status ?? '—'}
                        </p>
                      </div>

                      {alert.related_case_id && (
                        <div>
                          <span className="text-sm font-medium text-gray-500">
                            Related Case Status:
                          </span>
                          <p className="text-sm text-gray-900">
                            {relatedCaseDetails?.status ?? '—'}
                          </p>
                        </div>
                      )}

                      {alert.case_id && (
                        <div>
                          <span className="text-sm font-medium text-gray-500">
                            {alert.related_case_id
                              ? 'Case ID (FRAUD):'
                              : 'Case ID:'}
                          </span>
                          {canOpenCase ? (
                            <button
                              onClick={() => {
                                navigate(`/cases/${alert.case_id}`);
                                onClose();
                                onNavigateToCase?.();
                              }}
                              className="flex items-center gap-1 text-sm text-gray-900 hover:text-blue-800 hover:underline focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 rounded"
                              title="View case details"
                            >
                              <span>{alert.case_id}</span>
                              <ArrowTopRightOnSquareIcon className="w-4 h-4" />
                            </button>
                          ) : (
                            <div
                              className="flex items-center gap-1 text-sm text-gray-500 cursor-not-allowed"
                              title={
                                hasCaseAccess
                                  ? restrictedCaseTitle
                                  : "You don't have permission to view this case"
                              }
                            >
                              <span>{alert.case_id}</span>
                              <ArrowTopRightOnSquareIcon className="w-4 h-4 opacity-50" />
                            </div>
                          )}
                        </div>
                      )}

                      {alert.related_case_id && (
                        <div>
                          <span className="text-sm font-medium text-gray-500">
                            Case ID ({alert.related_case_type ?? 'Related'}):
                          </span>
                          {canOpenRelatedCase ? (
                            <button
                              onClick={() => {
                                navigate(`/cases/${alert.related_case_id}`);
                                onClose();
                                onNavigateToCase?.();
                              }}
                              className="flex items-center gap-1 text-sm text-gray-900 hover:text-blue-800 hover:underline focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 rounded"
                              title="View related case details"
                            >
                              <span>{alert.related_case_id}</span>
                              <ArrowTopRightOnSquareIcon className="w-4 h-4" />
                            </button>
                          ) : (
                            <div
                              className="flex items-center gap-1 text-sm text-gray-500 cursor-not-allowed"
                              title={
                                hasRelatedCaseAccess
                                  ? restrictedCaseTitle
                                  : "You don't have permission to view this case"
                              }
                            >
                              <span>{alert.related_case_id}</span>
                              <ArrowTopRightOnSquareIcon className="w-4 h-4 opacity-50" />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 lg:max-w-[48%] bg-white rounded-lg">
                    <div className="flex items-center border-b border-gray-200 mb-4">
                      <button
                        onClick={() => setActiveDataTab('transaction')}
                        className={`px-4 py-2 text-sm font-medium transition-colors relative ${
                          activeDataTab === 'transaction'
                            ? 'text-blue-600 border-b-2 border-blue-600'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        Transaction Data
                      </button>
                      <button
                        onClick={() => setActiveDataTab('alert')}
                        className={`px-4 py-2 text-sm font-medium transition-colors relative ${
                          activeDataTab === 'alert'
                            ? 'text-blue-600 border-b-2 border-blue-600'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        Evaluation Response Data
                      </button>
                    </div>

                    <div className="max-h-64 max-w-full overflow-y-auto overflow-x-hidden rounded-lg bg-gray-50 p-4">
                      {activeDataTab === 'transaction' ? (
                        alert.transaction ? (
                          <pre className={jsonPreviewClassName}>
                            {formatJson(alert.transaction)}
                          </pre>
                        ) : (
                          <div className="text-sm text-gray-600">
                            No transaction data
                          </div>
                        )
                      ) : alert.alert_data ? (
                        <pre className={jsonPreviewClassName}>
                          {formatJson(alert.alert_data)}
                        </pre>
                      ) : (
                        <div className="text-sm text-gray-600">
                          No alert data
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-lg mb-4">
                <div className="flex flex-col lg:flex-row lg:justify-between lg:items-start gap-6">
                  <div className="w-full bg-white rounded-lg">
                    <h4 className="text-lg font-semibold text-gray-900 mb-4">
                      Action History
                    </h4>

                    {loadingHistory ? (
                      <div className="flex items-center justify-center py-4">
                        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600"></div>
                        <span className="ml-2 text-sm text-gray-600">
                          Loading...
                        </span>
                      </div>
                    ) : actionHistory.length > 0 ? (
                      <div className="space-y-3 max-h-64 overflow-y-auto">
                        {actionHistory.map((action) => (
                          <div
                            key={action.audit_log_id}
                            className="flex items-start space-x-3 p-3 bg-gray-50 rounded-lg"
                          >
                            <div
                              className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center mt-1 ${
                                action.outcome === 'SUCCESS'
                                  ? 'bg-green-100 text-green-600'
                                  : action.outcome === 'FAILURE'
                                    ? 'bg-red-100 text-red-600'
                                    : 'bg-blue-100 text-blue-600'
                              }`}
                            >
                              <ClockIcon className="w-4 h-4" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <ActionHistoryItem action={action} />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-4">
                        <p className="text-sm text-gray-500">
                          No action history available
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-gray-200 bg-white p-5 mb-4">
                <div className="mb-4 grid grid-cols-3 items-center">
                  <h4 className="text-sm font-semibold text-gray-900">
                    Triggered Typologies
                  </h4>

                  {flowProcessorData && (
                    <div className="justify-self-center text-sm font-semibold">
                      <span className="text-gray-900">EFRuP:</span>{' '}
                      <span className="text-red-600">{flowProcessorData}</span>
                    </div>
                  )}
                </div>

                <p className="mb-3 text-xs text-gray-500">
                  Descriptions show current configuration content for the
                  evaluated versions; historical wording may differ.
                </p>
                {metadataLoading && (
                  <p role="status" className="mb-3 text-xs text-gray-500">
                    Loading descriptions...
                  </p>
                )}
                <div className="space-y-3">
                  {triggeredTypologies.length > 0 ? (
                    triggeredTypologies.map((typology) => (
                      <div
                        key={typology.typologyKey}
                        className="rounded-lg border border-gray-200 bg-gray-50"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            toggleTypology(typology.typologyKey);
                          }}
                          className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-100 transition-colors"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3 text-left">
                            {expandedTypologies.has(typology.typologyKey) ? (
                              <ChevronUpIcon className="h-4 w-4 text-gray-500" />
                            ) : (
                              <ChevronDownIcon className="h-4 w-4 text-gray-500" />
                            )}

                            <div className="flex items-center gap-3 flex-wrap">
                              <div
                                className={`h-2 w-2 rounded-full ${getScoreColor(
                                  typology.typologyScore,
                                )}`}
                              />

                              <span className="text-sm font-medium text-gray-900">
                                {typology.typologyCfg}
                              </span>
                              <span className="min-w-0 whitespace-pre-wrap break-words text-sm text-gray-600 [overflow-wrap:anywhere]">
                                ({typology.description})
                              </span>

                              <span className="text-xs font-medium text-blue-700 bg-blue-100 px-2 py-0.5 rounded">
                                Alert Threshold: {typology.alertThreshold}
                              </span>

                              <span className="text-xs font-medium text-orange-700 bg-orange-100 px-2 py-0.5 rounded">
                                Interdiction Threshold:{' '}
                                {typology.interdictionThreshold}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-3">
                            <span
                              className={`text-sm font-semibold ${getScoreTextColor(
                                typology.typologyScore,
                              )}`}
                            >
                              Typology Score:{' '}
                              {typology.typologyScore.toFixed(2)}
                            </span>
                          </div>
                        </button>

                        {expandedTypologies.has(typology.typologyKey) && (
                          <div className="px-4 pb-4 space-y-2 border-t border-gray-200 pt-3 bg-white">
                            {typology.rules.length > 0 ? (
                              typology.rules.map((rule) => (
                                <div
                                  key={rule.sourceIndex}
                                  className="flex items-start gap-2"
                                >
                                  <div className="mt-1 flex-shrink-0">
                                    <div className="h-1.5 w-1.5 rounded-full bg-gray-400" />
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="whitespace-pre-wrap break-words text-sm text-gray-900 [overflow-wrap:anywhere]">
                                      <span>{rule.ruleId}</span>{' '}
                                      {rule.description && (
                                        <span>({rule.description})</span>
                                      )}{' '}
                                      <span className="text-xs text-gray-500">
                                        [cfg: {rule.ruleCfg}]
                                      </span>
                                    </div>

                                    <div className="mt-0.5 text-xs text-gray-500">
                                      Weight: {rule.ruleWeight.toFixed(2)}
                                    </div>

                                    {rule.subRef && (
                                      <div className="mt-0.5 whitespace-pre-wrap break-words text-xs text-gray-500 [overflow-wrap:anywhere]">
                                        Sub-ref: {rule.subRef}{' '}
                                        {rule.outcomeDescription && (
                                          <span>
                                            ({rule.outcomeDescription})
                                          </span>
                                        )}
                                      </div>
                                    )}

                                    {rule.independentVariable != null && (
                                      <div className="mt-0.5 break-words text-xs text-gray-500">
                                        Independent Variable:{' '}
                                        {String(rule.independentVariable)}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ))
                            ) : (
                              <div className="text-sm text-gray-500">
                                No rules
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="text-sm text-gray-500 py-4">
                      No typologies triggered
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AlertsDetailModal;
