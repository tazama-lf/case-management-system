import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import AlertsDetailModal from '../AlertsDetailModal';
import triageService from '../../services/triageservice';
import userService from '../../../cases/services/userService';
import { taskService } from '../../../cases/services/taskService';
import { canActOnCase, useCase } from '../../../cases/hooks/useCase';
import { useSystemConfig } from '../../../../shared/hooks/useSystemConfig';
import { caseService } from '../../../cases/services/caseService';
import authService from '@/features/auth/services/authService';
import type {
  EvaluationDescriptionsResponse,
  EvaluationDescriptionText,
  EvaluationTypologyDescription,
} from '../../types/evaluation-description.types';
import { prototypeEvaluation } from './fixtures/prototype-evaluation.fixture';
import {
  ACTIVE_SESSION_KEY,
  ACTIVE_SESSION_USER,
} from '@/features/auth/services/sessionLock';

const mockNavigate = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual =
    await vi.importActual<typeof import('react-router-dom')>(
      'react-router-dom',
    );

  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../../services/triageservice', () => ({
  default: {
    getAlertById: vi.fn(),
    getAlertActionHistory: vi.fn(),
    getEvaluationDescriptions: vi.fn(),
    updateAlert: vi.fn(),
  },
}));

vi.mock('../../../cases/services/userService', () => ({
  default: {
    getUserDetailsById: vi.fn(),
    formatUserName: vi.fn(),
  },
}));

vi.mock('../../../cases/services/taskService', () => ({
  taskService: {
    getTasksByCaseId: vi.fn(),
  },
}));

vi.mock('../../../cases/hooks/useCase', () => ({
  useCase: vi.fn(),
  canActOnCase: vi.fn(),
}));

vi.mock('../../../../shared/hooks/useSystemConfig', () => ({
  useSystemConfig: vi.fn(),
}));

vi.mock('../../../cases/services/caseService', () => ({
  caseService: {
    checkCaseAccess: vi.fn(),
  },
}));

vi.mock('@/features/auth/services/authService', () => ({
  default: {
    hasCMSComplianceOfficerRole: vi.fn(),
  },
}));

vi.mock('@/shared/utils/dateUtils', () => ({
  formatDate: vi.fn(() => 'Jan 1, 05:00 AM'),
}));

type RenderOptions = Partial<React.ComponentProps<typeof AlertsDetailModal>>;

const mockOnClose = vi.fn();
const mockOnAlertUpdated = vi.fn();
const mockOnManualTriage = vi.fn();
const mockOnNavigateToCase = vi.fn();

const baseAlert = {
  alert_id: 123,
  tenant_id: 'DEFAULT',
  priority: 'MEDIUM',
  alert_type: 'ALRT',
  source: 'REST API',
  txtp: 'pacs.008',
  message: 'Suspicious activity detected',
  alert_data: {},
  transaction: {
    id: 'tx-456',
    amount: 1000,
  },
  network_map: {},
  confidence_per: 85,
  created_at: '2024-01-01T05:00:00.000Z',
  case_id: null,
  prediction_outcome: null,
  alerted_typologies: [],
};

const actionHistoryItem = {
  audit_log_id: 1,
  user_id: 'user-1',
  operation: 'ALERT_VIEWED',
  entity_name: 'AlertService',
  action_performed: 'Alert opened by user user-1',
  outcome: 'SUCCESS',
  performed_at: '2024-01-01T05:00:00.000Z',
};

const renderModal = (props: RenderOptions = {}) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const Wrapper: React.FC<React.PropsWithChildren> = ({ children }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  const defaults = {
    alertId: 123,
    isOpen: true,
    onClose: mockOnClose,
    onAlertUpdated: mockOnAlertUpdated,
  };
  const view = render(<AlertsDetailModal {...defaults} {...props} />, {
    wrapper: Wrapper,
  });
  return {
    ...view,
    rerenderModal: (next: RenderOptions) => {
      view.rerender(<AlertsDetailModal {...defaults} {...props} {...next} />);
    },
  };
};

const mockGetAlertById = triageService.getAlertById as Mock;
const mockGetAlertActionHistory = triageService.getAlertActionHistory as Mock;
const mockGetEvaluationDescriptions =
  triageService.getEvaluationDescriptions as Mock;
const mockGetUserDetailsById = userService.getUserDetailsById as Mock;
const mockFormatUserName = userService.formatUserName as Mock;
const mockGetTasksByCaseId = taskService.getTasksByCaseId as Mock;
const mockUseCase = useCase as Mock;
const mockCanActOnCase = canActOnCase as Mock;
const mockUseSystemConfig = useSystemConfig as Mock;
const mockCheckCaseAccess = caseService.checkCaseAccess as Mock;
const mockHasCMSComplianceOfficerRole =
  authService.hasCMSComplianceOfficerRole as Mock;

describe('AlertsDetailModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockGetAlertById.mockResolvedValue({ ...baseAlert });
    mockGetAlertActionHistory.mockResolvedValue([]);
    mockGetEvaluationDescriptions.mockReset();
    mockGetEvaluationDescriptions.mockResolvedValue({
      alertId: 123,
      typologies: [],
    });
    mockGetUserDetailsById.mockResolvedValue({
      user_id: 'user-1',
      first_name: 'Jane',
      last_name: 'Doe',
    });
    mockFormatUserName.mockReturnValue('Jane Doe');
    mockGetTasksByCaseId.mockResolvedValue([]);
    mockUseCase.mockReturnValue({ data: null, isLoading: false });
    mockCanActOnCase.mockReturnValue(true);
    mockUseSystemConfig.mockReturnValue({
      isManualMode: false,
      isDisabledMode: false,
      isAIMode: false,
    });
    mockCheckCaseAccess.mockResolvedValue(true);
    mockHasCMSComplianceOfficerRole.mockReturnValue(false);
  });

  it('does not render when closed', () => {
    renderModal({ isOpen: false });

    expect(screen.queryByText('Alert Details')).not.toBeInTheDocument();
    expect(mockGetAlertById).not.toHaveBeenCalled();
  });

  it('does not fetch details when alertId is null', () => {
    renderModal({ alertId: null });

    expect(screen.queryByText('Alert Details')).not.toBeInTheDocument();
    expect(mockGetAlertById).not.toHaveBeenCalled();
  });

  it('shows loading state while fetching alert details', () => {
    renderModal();

    expect(screen.getByText('Loading alert details...')).toBeInTheDocument();
  });

  it('loads and displays alert summary', async () => {
    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Alert Details')).toBeInTheDocument();
    });

    expect(screen.getByText('MEDIUM')).toBeInTheDocument();
    expect(screen.getAllByText('123').length).toBeGreaterThan(0);
    expect(screen.getByText(/REST API/i)).toBeInTheDocument();
    expect(screen.getByText('85%')).toBeInTheDocument();
    expect(screen.getByText('Jan 1, 05:00 AM')).toBeInTheDocument();
  });

  it('shows an error state when alert details fail to load', async () => {
    mockGetAlertById.mockRejectedValue(new Error('Failed to load alert'));

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Error Loading Alert')).toBeInTheDocument();
    });

    expect(screen.getByText('Failed to load alert')).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', async () => {
    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Alert Details')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /close/i }));

    expect(mockOnClose).toHaveBeenCalledTimes(1);
    expect(mockOnAlertUpdated).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when retry error close button is clicked', async () => {
    mockGetAlertById.mockRejectedValue(new Error('Failed to load alert'));

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Error Loading Alert')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /close/i }));

    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it('displays transaction data by default', async () => {
    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Alert Details')).toBeInTheDocument();
    });

    expect(screen.getByText(/tx-456/i)).toBeInTheDocument();
    expect(screen.getByText(/1000/i)).toBeInTheDocument();
  });

  it('switches to alert data tab', async () => {
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      alert_data: {
        status: 'ALRT',
        reason: 'Suspicious activity detected',
      },
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Alert Details')).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /evaluation response data/i }),
    );

    expect(screen.getByText(/reason/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Suspicious activity detected/i),
    ).toBeInTheDocument();
  });

  it('shows no transaction data when transaction is missing', async () => {
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      transaction: null,
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('No transaction data')).toBeInTheDocument();
    });
  });

  it('shows no alert data when alert_data is missing', async () => {
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      alert_data: null,
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Alert Details')).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /evaluation response data/i }),
    );

    expect(screen.getByText('No alert data')).toBeInTheDocument();
  });

  it('shows no action history message when history is empty', async () => {
    renderModal();

    await waitFor(() => {
      expect(
        screen.getByText('No action history available'),
      ).toBeInTheDocument();
    });
  });

  it('renders action history and replaces user id with formatted name', async () => {
    mockGetAlertActionHistory.mockResolvedValue([actionHistoryItem]);

    renderModal();

    await waitFor(() => {
      expect(
        screen.getByText(/Alert opened by user Jane Doe/i),
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/User ID: user-1/i)).toBeInTheDocument();
  });

  it('falls back to no action history when history request fails', async () => {
    mockGetAlertActionHistory.mockRejectedValue(new Error('History failed'));

    renderModal();

    await waitFor(() => {
      expect(
        screen.getByText('No action history available'),
      ).toBeInTheDocument();
    });
  });

  it('shows no typologies message when backend returns no alerted_typologies', async () => {
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      alerted_typologies: [],
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Triggered Typologies')).toBeInTheDocument();
      expect(screen.getByText('No typologies triggered')).toBeInTheDocument();
    });
  });

  it('displays triggered typologies from backend alerted_typologies', async () => {
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      alerted_typologies: [
        {
          id: 'typology-1',
          cfg: 'Money Laundering',
          result: 95,
          alertThreshold: 50,
          interdictionThreshold: 80,
          ruleResults: [
            {
              id: '075@1.0.0',
              cfg: '1.0.0',
              wght: 100,
              prcgTm: 32943014,
              tenantId: 'DEFAULT',
              subRuleRef: '.02',
              indpdntVarbl: 1,
            },
          ],
        },
      ],
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Money Laundering')).toBeInTheDocument();
      expect(screen.getByText(/Alert Threshold:\s*50/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Interdiction Threshold:\s*80/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/Typology Score:\s*95\.00/i)).toBeInTheDocument();
      expect(screen.getByText('075@1.0.0')).toBeInTheDocument();
      expect(screen.getByText(/Weight:\s*100\.00/i)).toBeInTheDocument();
      expect(screen.getByText(/Sub-ref:\s*\.02/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Independent Variable:\s*1/i),
      ).toBeInTheDocument();
    });
  });

  it('displays the EFRuP subRuleRef as a badge, reading it from unfiltered alert_data even though the typology missed its own alertThreshold', async () => {
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      // No alerted_typologies entry survives server-side filtering (result <
      // alertThreshold), so the badge must come from the raw tadpResult, not
      // from alerted_typologies.
      alerted_typologies: [],
      alert_data: {
        tadpResult: {
          typologyResult: [
            {
              id: 'typology-1',
              cfg: 'Money Laundering',
              result: 40,
              workflow: { alertThreshold: 50, interdictionThreshold: 80 },
              ruleResults: [
                { id: '075@1.0.0', cfg: '1.0.0', wght: 100, subRuleRef: '.02' },
                {
                  id: 'EFRuP@1.0.0',
                  cfg: '1.0.0',
                  wght: 0,
                  subRuleRef: 'Block',
                },
              ],
            },
          ],
        },
      },
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('EFRuP:')).toBeInTheDocument();
      expect(screen.getByText('Block')).toBeInTheDocument();
    });
  });

  it('displays the EFRuP subRuleRef when the rule id is a bumped version (EFRuP@2.0.0)', async () => {
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      alerted_typologies: [],
      alert_data: {
        tadpResult: {
          typologyResult: [
            {
              id: 'typology-1',
              cfg: 'Money Laundering',
              result: 40,
              workflow: { alertThreshold: 50, interdictionThreshold: 80 },
              ruleResults: [
                { id: '075@1.0.0', cfg: '1.0.0', wght: 100, subRuleRef: '.02' },
                {
                  id: 'EFRuP@2.0.0',
                  cfg: '2.0.0',
                  wght: 0,
                  subRuleRef: 'Block',
                },
              ],
            },
          ],
        },
      },
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('EFRuP:')).toBeInTheDocument();
      expect(screen.getByText('Block')).toBeInTheDocument();
    });
  });

  it('does not display an EFRuP badge when no rule id starts with EFRuP@', async () => {
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      alerted_typologies: [
        {
          id: 'typology-1',
          cfg: 'Money Laundering',
          result: 95,
          alertThreshold: 50,
          interdictionThreshold: 80,
          ruleResults: [
            { id: '075@1.0.0', cfg: '1.0.0', wght: 100, subRuleRef: '.02' },
          ],
        },
      ],
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Triggered Typologies')).toBeInTheDocument();
    });
    expect(screen.queryByText('EFRuP:')).not.toBeInTheDocument();
  });

  it('displays all typologies returned by backend alerted_typologies', async () => {
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      alerted_typologies: [
        {
          id: 'typology-1',
          cfg: 'Money Laundering',
          result: 95,
          alertThreshold: 50,
          interdictionThreshold: 80,
          ruleResults: [],
        },
        {
          id: 'typology-2',
          cfg: 'Structuring',
          result: 75,
          alertThreshold: 60,
          interdictionThreshold: 90,
          ruleResults: [],
        },
      ],
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('Triggered Typologies')).toBeInTheDocument();
      expect(screen.getByText('Money Laundering')).toBeInTheDocument();
      expect(screen.getByText('Structuring')).toBeInTheDocument();
    });

    expect(screen.getByText(/Typology Score:\s*95\.00/i)).toBeInTheDocument();
    expect(screen.getByText(/Typology Score:\s*75\.00/i)).toBeInTheDocument();
    expect(screen.getByText(/Alert Threshold:\s*50/i)).toBeInTheDocument();
    expect(screen.getByText(/Alert Threshold:\s*60/i)).toBeInTheDocument();
  });

  it('toggles typology rule expansion', async () => {
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      alerted_typologies: [
        {
          id: 'typology-1',
          cfg: 'Money Laundering',
          result: 95,
          alertThreshold: 50,
          interdictionThreshold: 80,
          ruleResults: [
            {
              id: '075@1.0.0',
              cfg: '1.0.0',
              wght: 100,
              prcgTm: 32943014,
              tenantId: 'DEFAULT',
              subRuleRef: '.02',
              indpdntVarbl: 1,
            },
          ],
        },
      ],
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText('075@1.0.0')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Money Laundering/i }));

    expect(screen.queryByText('075@1.0.0')).not.toBeInTheDocument();
  });

  it('shows update alert button in manual mode and calls onManualTriage', async () => {
    mockUseSystemConfig.mockReturnValue({
      isManualMode: true,
      isDisabledMode: false,
      isAIMode: false,
    });

    renderModal({ onManualTriage: mockOnManualTriage });

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /update alert/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /update alert/i }));

    expect(mockOnManualTriage).toHaveBeenCalledTimes(1);
    expect(mockOnManualTriage).toHaveBeenCalledWith(
      expect.objectContaining({ alert_id: 123 }),
    );
  });

  it('shows AI processed badge in AI mode', async () => {
    mockUseSystemConfig.mockReturnValue({
      isManualMode: false,
      isDisabledMode: false,
      isAIMode: true,
    });

    renderModal({ onManualTriage: mockOnManualTriage });

    await waitFor(() => {
      expect(screen.getByText('AI Processed')).toBeInTheDocument();
    });

    expect(
      screen.queryByRole('button', { name: /update alert/i }),
    ).not.toBeInTheDocument();
  });

  it('does not show update alert button after alert has been triaged', async () => {
    mockUseSystemConfig.mockReturnValue({
      isManualMode: true,
      isDisabledMode: false,
      isAIMode: false,
    });
    mockGetAlertActionHistory.mockResolvedValue([
      {
        ...actionHistoryItem,
        operation: 'ALERT_UPDATED',
        action_performed: '123 - Triaged by user user-1',
      },
    ]);

    renderModal({ onManualTriage: mockOnManualTriage });

    await waitFor(() => {
      expect(
        screen.getByText(/123 - Triaged by user Jane Doe/i),
      ).toBeInTheDocument();
    });

    expect(
      screen.queryByRole('button', { name: /update alert/i }),
    ).not.toBeInTheDocument();
  });

  it('navigates to case details when case id is clicked', async () => {
    mockUseCase.mockReturnValue({
      data: {
        case_id: 999,
        status: 'STATUS_00_DRAFT',
      },
      isLoading: false,
    });
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      case_id: 999,
    });

    renderModal({ onNavigateToCase: mockOnNavigateToCase });

    await waitFor(() => {
      expect(screen.getByTitle('View case details')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTitle('View case details'));

    expect(mockNavigate).toHaveBeenCalledWith('/cases/999');
    expect(mockOnClose).toHaveBeenCalledTimes(1);
    expect(mockOnNavigateToCase).toHaveBeenCalledTimes(1);
  });

  it('does not navigate to a non-closed-confirmed case for compliance officers', async () => {
    mockHasCMSComplianceOfficerRole.mockReturnValue(true);
    mockUseCase.mockReturnValue({
      data: {
        case_id: 999,
        status: 'STATUS_20_IN_PROGRESS',
      },
      isLoading: false,
    });
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      case_id: 999,
    });

    renderModal({ onNavigateToCase: mockOnNavigateToCase });

    await waitFor(() => {
      expect(
        screen.getByTitle(
          'Compliance officers can only view closed confirmed cases',
        ),
      ).toBeInTheDocument();
    });

    expect(screen.queryByTitle('View case details')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByTitle(
        'Compliance officers can only view closed confirmed cases',
      ),
    );

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockOnNavigateToCase).not.toHaveBeenCalled();
  });

  it('allows compliance officers to navigate to closed confirmed cases', async () => {
    mockHasCMSComplianceOfficerRole.mockReturnValue(true);
    mockUseCase.mockReturnValue({
      data: {
        case_id: 999,
        status: 'STATUS_82_CLOSED_CONFIRMED',
      },
      isLoading: false,
    });
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      case_id: 999,
    });

    renderModal({ onNavigateToCase: mockOnNavigateToCase });

    await waitFor(() => {
      expect(screen.getByTitle('View case details')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTitle('View case details'));

    expect(mockNavigate).toHaveBeenCalledWith('/cases/999');
    expect(mockOnClose).toHaveBeenCalledTimes(1);
    expect(mockOnNavigateToCase).toHaveBeenCalledTimes(1);
  });

  it('shows disabled case id when user has no case access', async () => {
    mockUseCase.mockReturnValue({
      data: {
        case_id: 999,
        status: 'STATUS_00_DRAFT',
      },
      isLoading: false,
    });
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      case_id: 999,
    });
    mockCheckCaseAccess.mockResolvedValue(false);

    renderModal();

    await waitFor(() => {
      expect(
        screen.getByTitle("You don't have permission to view this case"),
      ).toBeInTheDocument();
    });
  });

  it('shows both FRAUD and AML case ids for a FRAUD_AND_AML alert and only navigates to the one the user can access', async () => {
    mockUseCase.mockReturnValue({
      data: {
        case_id: 999,
        status: 'STATUS_02_READY_FOR_ASSIGNMENT',
      },
      isLoading: false,
    });
    mockGetAlertById.mockResolvedValue({
      ...baseAlert,
      case_id: 999,
      related_case_id: 1000,
      related_case_type: 'AML',
    });
    mockCheckCaseAccess.mockImplementation(
      async (caseId: number) => caseId === 1000,
    );

    renderModal({ onNavigateToCase: mockOnNavigateToCase });

    await waitFor(() => {
      expect(screen.getByText('Case ID (FRAUD):')).toBeInTheDocument();
      expect(screen.getByText('Case ID (AML):')).toBeInTheDocument();
    });

    expect(
      screen.getByTitle("You don't have permission to view this case"),
    ).toBeInTheDocument();
    expect(screen.getByText('999')).toBeInTheDocument();
    expect(screen.getByText('1000')).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByTitle('View related case details'),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTitle('View related case details'));

    expect(mockNavigate).toHaveBeenCalledWith('/cases/1000');
    expect(mockOnClose).toHaveBeenCalledTimes(1);
    expect(mockOnNavigateToCase).toHaveBeenCalledTimes(1);
  });
  describe('evaluation descriptions', () => {
    const rule = {
      id: 'Rule@Case',
      cfg: 'Cfg+1',
      wght: 0,
      tenantId: 'Tenant-Synthetic',
      subRuleRef: '.02',
      indpdntVarbl: 9.090909090909092,
    };
    const typology = {
      id: 'typology-processor@1.0.0',
      cfg: 'Typology@Case',
      result: 100,
      tenantId: 'Tenant-Synthetic',
      workflow: { alertThreshold: 50, interdictionThreshold: 80 },
      ruleResults: [null, rule, { ...rule, subRuleRef: '.x01' }],
    };
    const available = (text: string): EvaluationDescriptionText => ({
      status: 'available',
      text,
      source: 'configuration',
    });
    const metadataFor = (index = 0): EvaluationTypologyDescription => ({
      index,
      identity: { id: typology.id, cfg: typology.cfg },
      description: available(`Typology ${index}`),
      rules: [
        {
          index: 1,
          identity: { id: rule.id, cfg: rule.cfg },
          description: available(`Rule ${index} first`),
          outcome: available(`Outcome ${index} first`),
        },
        {
          index: 2,
          identity: { id: rule.id, cfg: rule.cfg },
          description: available(`Rule ${index} repeated`),
          outcome: available(`Outcome ${index} exit`),
        },
      ],
    });
    const responseFor = (): EvaluationDescriptionsResponse => ({
      alertId: 123,
      typologies: [metadataFor()],
    });
    const evaluationAlert = (raw: readonly unknown[] = [typology]) => {
      let alertedTypologies: Array<{
        id: unknown;
        cfg: unknown;
        result: number;
        alertThreshold: unknown;
        interdictionThreshold: unknown;
        ruleResults: unknown[];
      }>;
      try {
        alertedTypologies = raw.flatMap((value) => {
          if (!value || typeof value !== 'object') return [];
          const evaluated = value as Record<string, unknown>;
          const workflow = evaluated.workflow as
            | { alertThreshold?: unknown; interdictionThreshold?: unknown }
            | null
            | undefined;
          const result =
            typeof evaluated.result === 'number' ? evaluated.result : 0;
          const threshold = workflow?.alertThreshold ?? 0;
          if (!(result >= Number(threshold))) return [];
          return [
            {
              id: evaluated.id ?? 'unknown',
              cfg: evaluated.cfg ?? 'Unknown',
              result,
              alertThreshold: threshold,
              interdictionThreshold: workflow?.interdictionThreshold ?? 0,
              ruleResults: Array.isArray(evaluated.ruleResults)
                ? evaluated.ruleResults
                : [],
            },
          ];
        });
      } catch {
        alertedTypologies = [];
      }
      return {
        ...baseAlert,
        alert_data: { status: 'ALRT', tadpResult: { typologyResult: raw } },
        alerted_typologies: alertedTypologies,
      };
    };
    const deferred = <T,>() => {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((complete) => {
        resolve = complete;
      });
      return { promise, resolve };
    };
    beforeEach(() => {
      mockGetAlertById.mockResolvedValue(evaluationAlert());
      mockGetEvaluationDescriptions.mockResolvedValue(responseFor());
    });

    const numericThreshold = typology.workflow.alertThreshold;
    const aboveResultThreshold = 200;
    const anotherThreshold = 60;

    const thresholdCases: Array<{
      name: string;
      threshold: unknown;
      included: boolean;
      rejectsAll: boolean;
    }> = [
      {
        name: 'number',
        threshold: numericThreshold,
        included: true,
        rejectsAll: false,
      },
      {
        name: 'numeric boundary',
        threshold: typology.result,
        included: true,
        rejectsAll: false,
      },
      {
        name: 'numeric string',
        threshold: '50',
        included: true,
        rejectsAll: false,
      },
      {
        name: 'string boundary',
        threshold: '100',
        included: true,
        rejectsAll: false,
      },
      {
        name: 'padded string',
        threshold: ' 50 ',
        included: true,
        rejectsAll: false,
      },
      {
        name: 'exponent string',
        threshold: '5e1',
        included: true,
        rejectsAll: false,
      },
      {
        name: 'empty string',
        threshold: '',
        included: true,
        rejectsAll: false,
      },
      {
        name: 'blank string',
        threshold: ' ',
        included: true,
        rejectsAll: false,
      },
      {
        name: 'missing threshold',
        threshold: undefined,
        included: true,
        rejectsAll: false,
      },
      {
        name: 'null threshold',
        threshold: null,
        included: true,
        rejectsAll: false,
      },
      { name: 'true', threshold: true, included: true, rejectsAll: false },
      { name: 'false', threshold: false, included: true, rejectsAll: false },
      {
        name: 'non-numeric string',
        threshold: 'not-a-number',
        included: false,
        rejectsAll: false,
      },
      { name: 'empty array', threshold: [], included: true, rejectsAll: false },
      {
        name: 'numeric array',
        threshold: [numericThreshold],
        included: true,
        rejectsAll: false,
      },
      {
        name: 'string array',
        threshold: ['50'],
        included: true,
        rejectsAll: false,
      },
      {
        name: 'nonmatching array',
        threshold: [aboveResultThreshold],
        included: false,
        rejectsAll: false,
      },
      {
        name: 'multiple-element array',
        threshold: [numericThreshold, anotherThreshold],
        included: false,
        rejectsAll: false,
      },
      { name: 'object', threshold: {}, included: false, rejectsAll: false },
      {
        name: 'shadowed valueOf',
        threshold: { valueOf: null },
        included: false,
        rejectsAll: false,
      },
      {
        name: 'shadowed toString',
        threshold: { toString: null },
        included: false,
        rejectsAll: true,
      },
      {
        name: 'non-callable coercion properties',
        threshold: { valueOf: 1, toString: 1 },
        included: false,
        rejectsAll: true,
      },
      {
        name: 'nested numeric array',
        threshold: [[numericThreshold]],
        included: true,
        rejectsAll: false,
      },
      {
        name: 'array with invalid coercion',
        threshold: [{ toString: null }],
        included: false,
        rejectsAll: true,
      },
    ];
    it.each(thresholdCases)(
      'matches backend projection for $name',
      async ({ threshold, included, rejectsAll }) => {
        const firstIndex = 0;
        const siblingIndex = 1;
        const defaultThreshold = 0;
        const value = evaluationAlert([
          {
            ...typology,
            workflow: { ...typology.workflow, alertThreshold: threshold },
          },
          typology,
        ]);
        const before = structuredClone(value);
        mockGetAlertById.mockResolvedValue(value);
        mockGetEvaluationDescriptions.mockResolvedValue({
          alertId: 123,
          typologies: [metadataFor(siblingIndex), metadataFor(firstIndex)],
        });
        renderModal();
        await screen.findByText('Triggered Typologies');
        if (rejectsAll) {
          expect(
            await screen.findByText('No typologies triggered'),
          ).toBeInTheDocument();
          expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
          expect(screen.queryByText('(Typology 1)')).not.toBeInTheDocument();
        } else {
          expect(await screen.findByText('(Typology 1)')).toBeInTheDocument();
          if (included) {
            expect(await screen.findByText('(Typology 0)')).toBeInTheDocument();
            expect(
              await screen.findByText('(Rule 0 first)'),
            ).toBeInTheDocument();
            expect(value.alerted_typologies[firstIndex].alertThreshold).toEqual(
              threshold ?? defaultThreshold,
            );
          } else {
            expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
          }
          const sibling = screen.getByRole('button', { name: /Typology 1/u });
          const section = within(sibling.parentElement!);
          if (included) fireEvent.click(sibling);
          expect(
            await section.findByText('(Rule 1 first)'),
          ).toBeInTheDocument();
          expect(section.queryByText('(Rule 0 first)')).not.toBeInTheDocument();
        }
        expect(
          screen.queryByText('Error Loading Alert'),
        ).not.toBeInTheDocument();
        expect(value).toEqual(before);
      },
    );

    it('preserves original indexes across mixed numeric and string thresholds', async () => {
      const skippedIndex = 0;
      const firstIndex = 1;
      const secondIndex = 2;
      const skippedResult = 0;
      const secondResult = 110;
      const value = evaluationAlert([
        { ...typology, result: skippedResult },
        {
          ...typology,
          workflow: { ...typology.workflow, alertThreshold: '50' },
        },
        { ...typology, result: secondResult },
      ]);
      const before = structuredClone(value);
      mockGetAlertById.mockResolvedValue(value);
      mockGetEvaluationDescriptions.mockResolvedValue({
        alertId: 123,
        typologies: [
          metadataFor(secondIndex),
          metadataFor(skippedIndex),
          metadataFor(firstIndex),
        ],
      });
      renderModal();
      const first = await screen.findByRole('button', { name: /Typology 1/u });
      const second = screen.getByRole('button', { name: /Typology 2/u });
      const firstSection = within(first.parentElement!);
      expect(
        await firstSection.findByText('(Rule 1 first)'),
      ).toBeInTheDocument();
      expect(
        firstSection.queryByText('(Rule 2 first)'),
      ).not.toBeInTheDocument();
      expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
      fireEvent.click(second);
      const secondSection = within(second.parentElement!);
      expect(
        await secondSection.findByText('(Rule 2 first)'),
      ).toBeInTheDocument();
      expect(
        secondSection.queryByText('(Rule 1 first)'),
      ).not.toBeInTheDocument();
      expect(value).toEqual(before);
    });

    it.each(['not-a-number', '101'])(
      'excludes a nonmatching string threshold %p without shifting a valid sibling',
      async (threshold) => {
        const skippedIndex = 0;
        const validIndex = 1;
        mockGetAlertById.mockResolvedValue(
          evaluationAlert([
            {
              ...typology,
              workflow: { ...typology.workflow, alertThreshold: threshold },
            },
            typology,
          ]),
        );
        mockGetEvaluationDescriptions.mockResolvedValue({
          alertId: 123,
          typologies: [metadataFor(skippedIndex), metadataFor(validIndex)],
        });
        renderModal();
        expect(await screen.findByText('(Typology 1)')).toBeInTheDocument();
        expect(await screen.findByText('(Rule 1 first)')).toBeInTheDocument();
        expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
      },
    );

    it('retains exact threshold-field comparison after numeric comparison succeeds', async () => {
      const index = 0;
      const value = evaluationAlert();
      value.alerted_typologies[index].alertThreshold = '50';
      mockGetAlertById.mockResolvedValue(value);
      renderModal();
      await screen.findByText('Triggered Typologies');
      await waitFor(() => {
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
      });
      expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
      expect(screen.queryByText('(Rule 0 first)')).not.toBeInTheDocument();
    });

    const firstProjectedIndex = 0;
    const secondProjectedIndex = 1;
    const thirdProjectedIndex = 2;

    it.each([
      {
        name: 'before',
        raw: [[], typology, typology],
        validIndexes: [secondProjectedIndex, thirdProjectedIndex],
        malformedIndex: firstProjectedIndex,
      },
      {
        name: 'between',
        raw: [typology, [], typology],
        validIndexes: [firstProjectedIndex, thirdProjectedIndex],
        malformedIndex: secondProjectedIndex,
      },
      {
        name: 'after',
        raw: [typology, typology, []],
        validIndexes: [firstProjectedIndex, secondProjectedIndex],
        malformedIndex: thirdProjectedIndex,
      },
    ])(
      'retains array placeholder positions $name valid typologies',
      async ({ raw, validIndexes, malformedIndex }) => {
        const value = evaluationAlert(raw);
        const before = structuredClone(value);
        const metadata = validIndexes
          .map((index) => metadataFor(index))
          .reverse();
        metadata.push({
          index: malformedIndex,
          identity: { id: 'unknown', cfg: 'Unknown' },
          description: available('Array metadata must not attach'),
          rules: [],
        });
        mockGetAlertById.mockResolvedValue(value);
        mockGetEvaluationDescriptions.mockResolvedValue({
          alertId: 123,
          typologies: metadata,
        });
        renderModal();
        if (malformedIndex === firstProjectedIndex) {
          await screen.findByText('No rules');
        } else {
          await screen.findByText('(Rule 0 first)');
        }
        for (const index of validIndexes) {
          // eslint-disable-next-line no-await-in-loop -- Inspect and expand one rendered occurrence at a time.
          const button = await screen.findByRole('button', {
            name: new RegExp(`Typology ${index}`, 'u'),
          });
          const section = within(button.parentElement!);
          const description = `(Rule ${index} first)`;
          if (index !== firstProjectedIndex) fireEvent.click(button);
          // eslint-disable-next-line no-await-in-loop -- Finish checking this expanded section before selecting its sibling.
          expect(await section.findByText(description)).toBeInTheDocument();
          expect(
            section.getByText(`(Outcome ${index} first)`),
          ).toBeInTheDocument();
        }
        expect(
          screen.queryByText('(Array metadata must not attach)'),
        ).not.toBeInTheDocument();
        expect(value.alerted_typologies).toHaveLength(raw.length);
        expect(value).toEqual(before);
      },
    );

    it('isolates mixed malformed entries without guessing missing identities', async () => {
      const arrayIndex = 4;
      const objectIndex = 5;
      const validIndex = 6;
      const skippedNumber = 0;
      const value = evaluationAlert([
        null,
        false,
        skippedNumber,
        'invalid',
        [],
        {},
        typology,
      ]);
      const before = structuredClone(value);
      mockGetAlertById.mockResolvedValue(value);
      mockGetEvaluationDescriptions.mockResolvedValue({
        alertId: 123,
        typologies: [
          {
            index: arrayIndex,
            identity: { id: 'unknown', cfg: 'Unknown' },
            description: available('Array metadata must not attach'),
            rules: [],
          },
          {
            index: objectIndex,
            identity: { id: 'unknown', cfg: 'Unknown' },
            description: available(
              'Object fallback must not authorize metadata',
            ),
            rules: [],
          },
          metadataFor(validIndex),
        ],
      });
      renderModal();
      await screen.findByText('No rules');
      const button = await screen.findByRole('button', { name: /Typology 6/u });
      const section = within(button.parentElement!);
      fireEvent.click(button);
      expect(await section.findByText('(Rule 6 first)')).toBeInTheDocument();
      expect(
        screen.queryByText('(Array metadata must not attach)'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText('(Object fallback must not authorize metadata)'),
      ).not.toBeInTheDocument();
      expect(value).toEqual(before);
    });

    const invalidRuleId = 17;
    it.each([undefined, null, '', ' ', invalidRuleId])(
      'numbers visible fallback labels without using them as identities: %p',
      async (id) => {
        const typologyIndex = 0;
        const missingIndex = 1;
        const validIndex = 3;
        const trailingIndex = 4;
        const value = evaluationAlert([
          {
            ...typology,
            ruleResults: [
              null,
              { id, cfg: '1.0.0', wght: 1 },
              [],
              rule,
              { cfg: '1.0.0', wght: 0 },
            ],
          },
        ]);
        const before = structuredClone(value);
        mockGetAlertById.mockResolvedValue(value);
        mockGetEvaluationDescriptions.mockResolvedValue({
          alertId: 123,
          typologies: [
            {
              ...metadataFor(typologyIndex),
              rules: [
                {
                  index: missingIndex,
                  identity: { id: 'rule-1', cfg: '1.0.0' },
                  description: available('Fallback identity must not attach'),
                  outcome: available('Fallback outcome must not attach'),
                },
                {
                  index: validIndex,
                  identity: { id: rule.id, cfg: rule.cfg },
                  description: available('Original rule index 3'),
                  outcome: available('Original outcome index 3'),
                },
                {
                  index: trailingIndex,
                  identity: { id: 'rule-3', cfg: '1.0.0' },
                  description: available('Trailing fallback must not attach'),
                  outcome: available('Trailing outcome must not attach'),
                },
              ],
            },
          ],
        });
        renderModal();
        const first = await screen.findByText('rule-1');
        expect(
          within(first.parentElement!.parentElement!).getByText('Weight: 1.00'),
        ).toBeInTheDocument();
        expect(await screen.findByText('rule-3')).toBeInTheDocument();
        expect(screen.queryByText('rule-2')).not.toBeInTheDocument();
        expect(screen.queryByText('rule-5')).not.toBeInTheDocument();
        expect(
          await screen.findByText('(Original rule index 3)'),
        ).toBeInTheDocument();
        expect(
          screen.getByText('(Original outcome index 3)'),
        ).toBeInTheDocument();
        expect(
          screen.queryByText('(Fallback identity must not attach)'),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByText('(Trailing fallback must not attach)'),
        ).not.toBeInTheDocument();
        expect(value).toEqual(before);
      },
    );

    it('joins original filtered indexes and preserves repeated occurrences', async () => {
      mockGetAlertById.mockResolvedValue(
        evaluationAlert([
          { ...typology, result: 0 },
          typology,
          { ...typology, result: 110 },
        ]),
      );
      mockGetEvaluationDescriptions.mockResolvedValue({
        alertId: 123,
        typologies: [metadataFor(2), metadataFor(0), metadataFor(1)],
      });
      renderModal();
      const first = await screen.findByRole('button', { name: /Typology 1/ });
      const second = screen.getByRole('button', { name: /Typology 2/ });
      const firstSection = within(first.parentElement!);
      expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
      expect(
        await firstSection.findByText('(Rule 1 first)'),
      ).toBeInTheDocument();
      expect(firstSection.getByText('(Rule 1 repeated)')).toBeInTheDocument();
      expect(firstSection.getByText('(Outcome 1 exit)')).toBeInTheDocument();
      expect(firstSection.getAllByText('Weight: 0.00')).toHaveLength(2);
      expect(
        firstSection.getAllByText('Independent Variable: 9.090909090909092'),
      ).toHaveLength(2);
      fireEvent.click(second);
      const secondSection = within(second.parentElement!);
      expect(secondSection.getByText('(Rule 2 first)')).toBeInTheDocument();
      expect(
        secondSection.queryByText('(Rule 1 first)'),
      ).not.toBeInTheDocument();
      fireEvent.click(first);
      expect(
        firstSection.queryByText('(Rule 1 first)'),
      ).not.toBeInTheDocument();
    });

    it('keeps evaluation evidence visible while metadata is pending', async () => {
      const pending = deferred<EvaluationDescriptionsResponse>();
      mockGetEvaluationDescriptions.mockReturnValue(pending.promise);
      renderModal();
      expect(
        await screen.findByText('Triggered Typologies'),
      ).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent(
        'Loading descriptions...',
      );
      expect(await screen.findAllByText('Weight: 0.00')).toHaveLength(2);
      expect(await screen.findAllByText('Rule@Case')).toHaveLength(2);
      expect(screen.queryByText('Error Loading Alert')).not.toBeInTheDocument();
      await act(async () => {
        pending.resolve(responseFor());
      });
      expect(await screen.findByText('(Rule 0 first)')).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('renders partial and blocked fields without displaying reason codes', async () => {
      const response = responseFor();
      response.typologies[0].rules[0].description = {
        status: 'blocked',
        reason: 'tenant-conflict',
      };
      response.typologies[0].rules[0].outcome = {
        status: 'unavailable',
        reason: 'not-found',
      };
      mockGetEvaluationDescriptions.mockResolvedValue(response);
      renderModal();
      expect(await screen.findByText('(Typology 0)')).toBeInTheDocument();
      expect(await screen.findByText('(Rule 0 repeated)')).toBeInTheDocument();
      expect(
        screen.getAllByText('(Description unavailable.)').length,
      ).toBeGreaterThan(0);
      expect(screen.queryByText('tenant-conflict')).not.toBeInTheDocument();
      expect(screen.queryByText('not-found')).not.toBeInTheDocument();
    });

    it('keeps evidence and workflow actions usable after metadata failure', async () => {
      mockGetEvaluationDescriptions.mockRejectedValue(new Error('Unavailable'));
      mockUseSystemConfig.mockReturnValue({
        isManualMode: true,
        isDisabledMode: false,
        isAIMode: false,
      });
      renderModal({ onManualTriage: mockOnManualTriage });
      expect(
        await screen.findByText('Triggered Typologies'),
      ).toBeInTheDocument();
      expect(await screen.findAllByText('Weight: 0.00')).toHaveLength(2);
      expect(
        screen.getAllByText('(Description unavailable.)').length,
      ).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole('button', { name: /update alert/i }));
      expect(mockOnManualTriage).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Error Loading Alert')).not.toBeInTheDocument();
    });

    it.each([
      {
        name: 'different alert',
        response: { alertId: 999, typologies: [metadataFor()] },
      },
      {
        name: 'malformed collection',
        response: { alertId: 123, typologies: null },
      },
      { name: 'missing response', response: null },
      {
        name: 'response-level invalid context',
        response: {
          alertId: 123,
          reason: 'invalid-context',
          typologies: [metadataFor()],
        },
      },
    ])('rejects $name without hiding results', async ({ response }) => {
      mockGetEvaluationDescriptions.mockResolvedValue(response);
      renderModal();
      expect(
        await screen.findByText('Triggered Typologies'),
      ).toBeInTheDocument();
      expect(await screen.findAllByText('Rule@Case')).toHaveLength(2);
      expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
      expect(
        screen.getAllByText('(Description unavailable.)').length,
      ).toBeGreaterThan(0);
    });

    const associationFailures: Array<{
      name: string;
      change: (response: EvaluationDescriptionsResponse) => void;
    }> = [
      {
        name: 'typology ID case mismatch',
        change: (r) => {
          r.typologies[0].identity!.id = 'Typology-processor@1.0.0';
        },
      },
      {
        name: 'typology cfg whitespace mismatch',
        change: (r) => {
          r.typologies[0].identity!.cfg = 'Typology@Case ';
        },
      },
      {
        name: 'rule ID case mismatch',
        change: (r) => {
          r.typologies[0].rules[0].identity!.id = 'rule@Case';
        },
      },
      {
        name: 'rule cfg mismatch',
        change: (r) => {
          r.typologies[0].rules[0].identity!.cfg = 'cfg+1';
        },
      },
      {
        name: 'missing rule identity',
        change: (r) => {
          delete r.typologies[0].rules[0].identity;
        },
      },
      {
        name: 'duplicate typology address',
        change: (r) => {
          r.typologies.push(structuredClone(r.typologies[0]));
        },
      },
      {
        name: 'duplicate rule address',
        change: (r) => {
          r.typologies[0].rules.push(structuredClone(r.typologies[0].rules[0]));
        },
      },
      {
        name: 'invalid typology address',
        change: (r) => {
          r.typologies[0].index = -1;
        },
      },
      {
        name: 'invalid rule address',
        change: (r) => {
          r.typologies[0].rules[0].index = 1.5;
        },
      },
    ];
    it.each(associationFailures)('rejects $name', async ({ change }) => {
      const response = responseFor();
      change(response);
      mockGetEvaluationDescriptions.mockResolvedValue(response);
      renderModal();
      expect(
        await screen.findByText('Triggered Typologies'),
      ).toBeInTheDocument();
      expect(await screen.findAllByText('Rule@Case')).toHaveLength(2);
      expect(screen.queryByText('(Rule 0 first)')).not.toBeInTheDocument();
      expect(screen.queryByText('(Outcome 0 first)')).not.toBeInTheDocument();
    });

    it.each(['id', 'cfg'] as const)(
      'rejects a typology %s supplied only by a display fallback',
      async (field) => {
        const alert = evaluationAlert([{ ...typology, [field]: undefined }]);
        const fallback = field === 'id' ? 'unknown' : 'Unknown';
        alert.alerted_typologies[0][field] = fallback;

        const response = responseFor();
        response.typologies[0].identity![field] = fallback;

        mockGetAlertById.mockResolvedValue(alert);
        mockGetEvaluationDescriptions.mockResolvedValue(response);

        renderModal();

        expect(await screen.findAllByText('Rule@Case')).toHaveLength(2);
        await waitFor(() => {
          expect(screen.queryByRole('status')).not.toBeInTheDocument();
        });

        expect(
          screen.getByText(field === 'cfg' ? 'Unknown' : typology.cfg),
        ).toBeInTheDocument();
        expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
        expect(screen.queryByText('(Rule 0 first)')).not.toBeInTheDocument();
      },
    );

    it('does not infer missing identities from display fallbacks', async () => {
      mockGetAlertById.mockResolvedValue(
        evaluationAlert([
          { ...typology, ruleResults: [null, { ...rule, cfg: undefined }] },
        ]),
      );
      renderModal();
      expect(
        await screen.findByText('Triggered Typologies'),
      ).toBeInTheDocument();
      expect(await screen.findByText('Rule@Case')).toBeInTheDocument();
      expect(screen.queryByText('(Rule 0 first)')).not.toBeInTheDocument();
    });

    it('uses fallback when raw and filtered projections disagree', async () => {
      const alert = evaluationAlert();
      alert.alerted_typologies[0].result = 999;
      mockGetAlertById.mockResolvedValue(alert);
      renderModal();
      expect(
        await screen.findByText('Triggered Typologies'),
      ).toBeInTheDocument();
      expect(screen.getByText(/Typology Score:\s*999\.00/)).toBeInTheDocument();
      expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
    });

    it('renders long descriptions as escaped wrapping text', async () => {
      const text =
        `<img src=x onerror="alert(1)"> ${'Long text '.repeat(40)}`.trimEnd();
      const response = responseFor();
      response.typologies[0].rules[0].description = available(text);
      mockGetEvaluationDescriptions.mockResolvedValue(response);
      const { container } = renderModal();
      const description = await screen.findByText(`(${text})`);
      expect(description.parentElement).toHaveClass(
        'whitespace-pre-wrap',
        'break-words',
      );
      expect(container.querySelector('img')).toBeNull();
      expect(container.querySelector('[onerror]')).toBeNull();
    });

    it('preserves canonical evaluation, runtime reasons and EFRuP without BIAR', async () => {
      const canonical = structuredClone(prototypeEvaluation);
      const original = structuredClone(canonical);
      const raw = canonical.tadpResult.typologyResult[0];
      mockGetAlertById.mockResolvedValue({
        ...evaluationAlert([raw]),
        alert_data: canonical,
      });
      mockGetEvaluationDescriptions.mockResolvedValue({
        alertId: 123,
        typologies: [
          {
            index: 0,
            identity: { id: raw.id, cfg: raw.cfg },
            description: available('Canonical coverage'),
            rules: raw.ruleResults.map((value, index) => ({
              index,
              identity: { id: value.id, cfg: value.cfg },
              description: {
                status: 'unavailable',
                reason: value.id.startsWith('EFRuP@')
                  ? 'synthetic'
                  : 'lookup-failed',
              },
              outcome:
                value.subRuleRef === '.err' && value.reason
                  ? {
                      status: 'available',
                      text: value.reason,
                      source: 'evaluation',
                    }
                  : { status: 'unavailable', reason: 'lookup-failed' },
            })),
          },
        ],
      });
      const { container } = renderModal();
      expect(
        await screen.findByText('(Canonical coverage)'),
      ).toBeInTheDocument();
      expect(await screen.findAllByText(/Weight:/)).toHaveLength(34);
      expect(screen.getByText('EFRuP:')).toBeInTheDocument();
      expect(screen.getByText('EFRuP@1.0.0')).toBeInTheDocument();
      expect(
        screen.getByText('Independent Variable: 9.090909090909092'),
      ).toBeInTheDocument();
      expect(
        screen.getAllByText(
          '(invalid input syntax for type double precision: "")',
        ),
      ).toHaveLength(2);
      fireEvent.click(
        screen.getByRole('button', { name: 'Evaluation Response Data' }),
      );
      expect(JSON.parse(container.querySelector('pre')!.textContent!)).toEqual(
        original,
      );
      expect(canonical).toEqual(original);
    });

    const firstOccurrenceIndex = 0;
    const descriptionFieldCount = 2;

    it.each([
      { id: 'EFRuP@4.0.0', synthetic: true, subRuleRef: 'none' },
      { id: 'other-flow-processor@4.0.0', synthetic: true, subRuleRef: 'none' },
      { id: 'EFRuP@4.0.0', synthetic: true, subRuleRef: '.err' },
      { id: 'Rule@Case', synthetic: false, subRuleRef: '.02' },
    ])(
      'preserves synthetic presentation and ordinary fallbacks for $id / $subRuleRef',
      async ({ id, synthetic, subRuleRef }) => {
        const evaluated = {
          ...typology,
          ruleResults: [{ ...rule, id, subRuleRef }],
        };
        mockGetAlertById.mockResolvedValue(evaluationAlert([evaluated]));
        mockGetEvaluationDescriptions.mockResolvedValue({
          alertId: 123,
          typologies: [
            {
              index: firstOccurrenceIndex,
              identity: { id: typology.id, cfg: typology.cfg },
              description: available('Typology presentation'),
              rules: [
                {
                  index: firstOccurrenceIndex,
                  identity: { id, cfg: rule.cfg },
                  description: {
                    status: 'unavailable',
                    reason: synthetic ? 'synthetic' : 'not-found',
                  },
                  outcome:
                    subRuleRef === '.err'
                      ? {
                          status: 'available',
                          text: 'Stored synthetic runtime failure',
                          source: 'evaluation',
                        }
                      : {
                          status: 'unavailable',
                          reason: synthetic ? 'synthetic' : 'not-found',
                        },
                },
              ],
            },
          ],
        });

        renderModal();
        await screen.findByText('(Typology presentation)');
        const identifier = await screen.findByText(id);
        const row = identifier.parentElement!.parentElement!;
        const content = within(row);
        expect(
          content.getByText(`Sub-ref: ${subRuleRef}`, { exact: false }),
        ).toBeInTheDocument();
        expect(content.getByText('Weight: 0.00')).toBeInTheDocument();
        expect(
          content.getByText('Independent Variable: 9.090909090909092'),
        ).toBeInTheDocument();

        if (synthetic) {
          expect(
            content.queryByText('(Description unavailable.)'),
          ).not.toBeInTheDocument();
        } else {
          expect(
            content.getAllByText('(Description unavailable.)'),
          ).toHaveLength(descriptionFieldCount);
        }
        if (subRuleRef === '.err') {
          expect(
            content.getByText('(Stored synthetic runtime failure)'),
          ).toBeInTheDocument();
        }
      },
    );

    it.each(['pending', 'failed'] as const)(
      'omits EFRuP placeholders while metadata is %s',
      async (state) => {
        const evaluated = {
          ...typology,
          ruleResults: [
            { ...rule, id: 'EFRuP@4.0.0', cfg: 'none', subRuleRef: 'none' },
          ],
        };
        mockGetAlertById.mockResolvedValue(evaluationAlert([evaluated]));
        if (state === 'pending') {
          mockGetEvaluationDescriptions.mockReturnValue(
            deferred<EvaluationDescriptionsResponse>().promise,
          );
        } else {
          mockGetEvaluationDescriptions.mockRejectedValue(
            new Error('Metadata unavailable'),
          );
        }

        renderModal();
        const identifier = await screen.findByText('EFRuP@4.0.0');
        const row = identifier.parentElement!.parentElement!;
        expect(
          within(row).queryByText(
            /\((?:Loading description\.\.\.|Description unavailable\.)\)/u,
          ),
        ).not.toBeInTheDocument();
        expect(
          within(row).getByText('Sub-ref: none', { exact: false }),
        ).toBeInTheDocument();
      },
    );

    it('does not accept a synthetic classification for a mismatched occurrence', async () => {
      mockGetAlertById.mockResolvedValue(evaluationAlert());
      const response = responseFor();
      response.typologies[firstOccurrenceIndex].rules[
        firstOccurrenceIndex
      ].identity = {
        id: 'Foreign',
        cfg: rule.cfg,
      };
      response.typologies[firstOccurrenceIndex].rules[
        firstOccurrenceIndex
      ].description = {
        status: 'unavailable',
        reason: 'synthetic',
      };
      mockGetEvaluationDescriptions.mockResolvedValue(response);
      renderModal();
      await screen.findByText('(Typology 0)');
      const identifiers = await screen.findAllByText(rule.id);
      const row =
        identifiers[firstOccurrenceIndex].parentElement!.parentElement!;
      expect(
        within(row).getAllByText('(Description unavailable.)'),
      ).toHaveLength(descriptionFieldCount);
    });

    it('discards metadata from a previously selected alert', async () => {
      const old = deferred<EvaluationDescriptionsResponse>();
      const current = responseFor();
      current.alertId = 124;
      current.typologies[0].description = available('Current alert');
      mockGetAlertById.mockImplementation(async (id: number) => ({
        ...evaluationAlert(),
        alert_id: id,
      }));
      mockGetEvaluationDescriptions.mockImplementation((id: number) =>
        id === 123 ? old.promise : Promise.resolve(current),
      );
      const { rerenderModal } = renderModal();
      await waitFor(() => {
        expect(mockGetEvaluationDescriptions).toHaveBeenCalledTimes(1);
      });
      const signal = mockGetEvaluationDescriptions.mock
        .calls[0][1] as AbortSignal;
      rerenderModal({ alertId: 124 });
      expect(await screen.findByText('(Current alert)')).toBeInTheDocument();
      expect(signal.aborted).toBe(true);
      await act(async () => {
        old.resolve(responseFor());
      });
      expect(screen.getByText('(Current alert)')).toBeInTheDocument();
      expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
    });

    it('aborts metadata on closure and discards its late response', async () => {
      const old = deferred<EvaluationDescriptionsResponse>();
      mockGetEvaluationDescriptions.mockReturnValueOnce(old.promise);
      const { rerenderModal } = renderModal();
      await waitFor(() => {
        expect(mockGetEvaluationDescriptions).toHaveBeenCalledTimes(1);
      });
      const signal = mockGetEvaluationDescriptions.mock
        .calls[0][1] as AbortSignal;
      rerenderModal({ isOpen: false });
      expect(signal.aborted).toBe(true);
      await act(async () => {
        old.resolve(responseFor());
      });
      expect(screen.queryByText('Alert Details')).not.toBeInTheDocument();
      rerenderModal({ isOpen: true });
      expect(await screen.findByText('(Typology 0)')).toBeInTheDocument();
      expect(mockGetEvaluationDescriptions).toHaveBeenCalledTimes(2);
    });

    it('refetches on refresh without older metadata overwriting it', async () => {
      const old = deferred<EvaluationDescriptionsResponse>();
      const fresh = responseFor();
      fresh.typologies[0].description = available('Refreshed description');
      mockGetEvaluationDescriptions
        .mockReturnValueOnce(old.promise)
        .mockResolvedValueOnce(fresh);
      const { rerenderModal } = renderModal();
      await waitFor(() => {
        expect(mockGetEvaluationDescriptions).toHaveBeenCalledTimes(1);
      });
      const signal = mockGetEvaluationDescriptions.mock
        .calls[0][1] as AbortSignal;
      rerenderModal({ refreshTrigger: 1 });
      expect(
        await screen.findByText('(Refreshed description)'),
      ).toBeInTheDocument();
      expect(signal.aborted).toBe(true);
      await act(async () => {
        old.resolve(responseFor());
      });
      expect(screen.getByText('(Refreshed description)')).toBeInTheDocument();
      expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
    });

    it('does not start metadata from superseded details', async () => {
      const old = deferred<ReturnType<typeof evaluationAlert>>();
      const current = responseFor();
      current.alertId = 124;
      mockGetAlertById.mockImplementation((id: number) =>
        id === 123
          ? old.promise
          : Promise.resolve({ ...evaluationAlert(), alert_id: id }),
      );
      mockGetEvaluationDescriptions.mockResolvedValue(current);
      const { rerenderModal } = renderModal();
      await waitFor(() => {
        expect(mockGetAlertById).toHaveBeenCalledWith(123);
      });
      rerenderModal({ alertId: 124 });
      expect(await screen.findByText('(Typology 0)')).toBeInTheDocument();
      await act(async () => {
        old.resolve(evaluationAlert());
      });
      expect(mockGetEvaluationDescriptions).toHaveBeenCalledTimes(1);
      expect(mockGetEvaluationDescriptions.mock.calls[0][0]).toBe(124);
    });
    it.each([
      {
        name: 'session replacement',
        key: ACTIVE_SESSION_KEY,
        oldValue: 'previous-session',
        newValue: 'replacement-session',
      },
      {
        name: 'user replacement',
        key: ACTIVE_SESSION_USER,
        oldValue: 'previous-user',
        newValue: 'replacement-user',
      },
      {
        name: 'storage clearing',
        key: null,
        oldValue: null,
        newValue: null,
      },
    ])('clears visible metadata on $name', async (event) => {
      renderModal();

      expect(await screen.findByText('(Rule 0 first)')).toBeInTheDocument();

      act(() => {
        window.dispatchEvent(new StorageEvent('storage', event));
      });

      expect(
        screen.getByText(
          'Your session changed. Reload Alert Details to continue.',
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
      expect(screen.queryByText('Rule@Case')).not.toBeInTheDocument();
    });

    it('rejects pending metadata after session replacement', async () => {
      const pending = deferred<EvaluationDescriptionsResponse>();
      mockGetEvaluationDescriptions.mockReturnValueOnce(pending.promise);

      renderModal();
      await waitFor(() => {
        expect(mockGetEvaluationDescriptions).toHaveBeenCalledTimes(1);
      });

      const signal = mockGetEvaluationDescriptions.mock
        .calls[0][1] as AbortSignal;

      act(() => {
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: ACTIVE_SESSION_KEY,
            oldValue: 'previous-session',
            newValue: 'replacement-session',
          }),
        );
      });

      expect(signal.aborted).toBe(true);

      await act(async () => {
        pending.resolve(responseFor());
      });

      expect(
        screen.getByText(
          'Your session changed. Reload Alert Details to continue.',
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText('(Typology 0)')).not.toBeInTheDocument();
    });
  });
});
