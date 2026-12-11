import React, { Component, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FolderSearch,
  GitMerge,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Unlink,
  Upload,
} from 'lucide-react';
import {
  GOOGLE_DRIVE_CONFIG,
  OFFICIAL_BACKUP_FILENAME,
  OFFICIAL_DRIVE_SCOPE,
  getMissingDriveConfigFields,
  hasGoogleOAuthConfig,
  hasGooglePickerConfig,
} from '../services/driveSync/driveConfig';
import {
  disconnectGoogleDrive,
  getActiveAccessToken,
  getAuthStateSnapshot,
  requestGoogleDriveAuthorization,
} from '../services/driveSync/googleAuth';
import {
  GooglePickerError,
  cleanupPickerOverlay,
  clearLinkedDriveFileMeta,
  detectCrossOriginFrameContext,
  openLegacyBackupPicker,
  openOfficialBackupPicker,
  readLinkedDriveFileMeta,
  saveLinkedDriveFileMeta,
} from '../services/driveSync/googlePicker';
import {
  DriveApiError,
  executeAuthorizedEmptyLegacyRegularization,
  executeSafeBackupRenameAndVerify,
  inspectBackupCandidateForRename,
  readOfficialBackupFromDrive,
} from '../services/driveSync/driveApi';
import {
  AUTHORIZED_EMPTY_LEGACY_FILE_ID,
  BackupValidationError,
  auditLocalVsDriveBackup,
  computeSha256Hex,
  createInitialDriveOperationState,
  diagnoseIncompatibleBackup,
  inspectLocalProgressStorage,
  resolveBackupSyncStageCopy,
  validateAndSummarizeBackup,
} from '../services/driveSync/backupService';
import type { DriveAutoSyncEngine } from '../services/driveSync/autoSyncEngine';
import {
  describeDriveFlowStepStatus,
  type DriveConnectionFlowController,
} from '../services/driveSync/connectionFlowController';
import type {
  AutoSyncStateSnapshot,
  AuthorizedBackupRegularizationResult,
  BackupCompatibilityDiagnostic,
  BackupValidationResult,
  DriveBackupRenameCandidate,
  DriveBackupRenameResult,
  DriveFlowSnapshot,
  DriveOperationStateSnapshot,
  DriveRemoteFileMetadata,
  DriveSelectedFileMetadata,
  DriveWriteOperationStatus,
  GoogleAuthStateSnapshot,
  LocalStorageAuditResult,
  LocalVsDriveAuditReport,
  StructurePresenceState,
} from '../services/driveSync/types';

function formatDurationSeconds(totalSeconds: number): string {
  if (totalSeconds <= 0) return '0s';
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins <= 0) return `${secs}s`;
  return `${mins}min ${String(secs).padStart(2, '0')}s`;
}

function formatDateTime(iso: string | undefined): string {
  if (!iso) return 'Não informado';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('pt-BR');
}

function formatBytes(rawSize: string | undefined): string {
  if (!rawSize) return 'Não informado';
  const bytes = Number(rawSize);
  if (!Number.isFinite(bytes) || bytes < 0) return rawSize;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function maskClientId(clientId: string): string {
  const trimmed = clientId.trim();
  if (!trimmed) return 'Não configurado';
  const domainSuffix = '.apps.googleusercontent.com';
  const core = trimmed.endsWith(domainSuffix)
    ? trimmed.slice(0, -domainSuffix.length)
    : trimmed;
  if (core.length <= 12) {
    return `${core.slice(0, 4)}…${trimmed.endsWith(domainSuffix) ? domainSuffix : ''}`;
  }
  return `${core.slice(0, 10)}…${core.slice(-4)}${
    trimmed.endsWith(domainSuffix) ? domainSuffix : ''
  }`;
}

interface PickerDiagnosticState {
  stage: string;
  code: string;
  technicalMessage: string;
  guidance: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

class BackupSyncErrorBoundary extends Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch() {
    cleanupPickerOverlay();
  }

  render() {
    if (this.state.error) {
      return (
        <section
          role="alert"
          className="ui-card border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-5 text-sm text-[var(--status-error)]"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="min-w-0 space-y-2">
              <h2 className="font-semibold">
                Falha de renderização na tela Backup e sincronização
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Etapa: Renderização do componente · Código: REACT_RENDER_ERROR
              </p>
              <p className="rounded bg-white/80 px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]">
                {this.state.error.message || 'Erro inesperado de interface.'}
              </p>
              <button
                type="button"
                onClick={() => this.setState({ error: null })}
                className="ui-btn-secondary"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Tentar novamente</span>
              </button>
            </div>
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}

export interface BackupSyncViewProps {
  syncEngine?: DriveAutoSyncEngine | null;
  autoSyncState?: AutoSyncStateSnapshot | null;
  flowController?: DriveConnectionFlowController | null;
  flowState?: DriveFlowSnapshot | null;
}

export function BackupSyncView({
  syncEngine = null,
  autoSyncState = null,
  flowController = null,
  flowState = null,
}: BackupSyncViewProps) {
  return (
    <BackupSyncErrorBoundary>
      <BackupSyncViewContent
        syncEngine={syncEngine}
        autoSyncState={autoSyncState}
        flowController={flowController}
        flowState={flowState}
      />
    </BackupSyncErrorBoundary>
  );
}

function BackupSyncViewContent({
  syncEngine,
  autoSyncState,
  flowController,
  flowState,
}: {
  syncEngine: DriveAutoSyncEngine | null;
  autoSyncState: AutoSyncStateSnapshot | null;
  flowController: DriveConnectionFlowController | null;
  flowState: DriveFlowSnapshot | null;
}) {
  const [authState, setAuthState] = useState<GoogleAuthStateSnapshot>(() =>
    getAuthStateSnapshot()
  );
  const [linkedFile, setLinkedFile] = useState<DriveSelectedFileMetadata | null>(
    () => readLinkedDriveFileMeta()
  );
  const [remoteMeta, setRemoteMeta] = useState<DriveRemoteFileMetadata | null>(null);
  const [validationResult, setValidationResult] =
    useState<BackupValidationResult | null>(null);
  const [compatibilityDiagnostic, setCompatibilityDiagnostic] =
    useState<BackupCompatibilityDiagnostic | null>(null);
  const [diagnosticReportCopied, setDiagnosticReportCopied] = useState(false);
  const [localAudit, setLocalAudit] = useState<LocalStorageAuditResult>(() =>
    inspectLocalProgressStorage()
  );
  const [comparativeAudit, setComparativeAudit] =
    useState<LocalVsDriveAuditReport | null>(null);
  const [comparativeAuditCopied, setComparativeAuditCopied] = useState(false);
  const [regularizationResult, setRegularizationResult] =
    useState<AuthorizedBackupRegularizationResult | null>(null);
  const [regularizationReportCopied, setRegularizationReportCopied] =
    useState(false);
  const [operationState, setOperationState] =
    useState<DriveOperationStateSnapshot>(() =>
      createInitialDriveOperationState()
    );
  const [manualOverwriteAck, setManualOverwriteAck] = useState(false);

  const handlePrepareManualUpload = () => {
    if (!syncEngine) return;
    setManualOverwriteAck(false);
    setFeedback(null);
    void syncEngine.prepareManualUpload().then((preview) => {
      setLocalAudit(inspectLocalProgressStorage());
      if (preview) {
        setFeedback({
          type: 'info',
          message: `Pré-verificação GET concluída (rev. ${preview.remoteRevision}). Revise as diferenças nas 7 estruturas e confirme explicitamente para gravar (PATCH) no Google Drive.`,
        });
        window.setTimeout(() => {
          document
            .getElementById('manual-upload-confirm-panel')
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 60);
      } else {
        const errMsg = syncEngine.getSnapshot().manualUploadError;
        if (errMsg) {
          setFeedback({ type: 'error', message: errMsg });
        }
      }
    });
  };

  const handleConfirmManualUpload = () => {
    if (!syncEngine || !autoSyncState?.pendingManualUpload) return;
    const preview = autoSyncState.pendingManualUpload;
    setFeedback(null);
    void syncEngine
      .confirmManualUpload({
        expectedRemoteRevision: preview.remoteRevision,
        expectedRemoteDataSha256: preview.remoteDataSha256,
        acknowledgeRemoteOverwrite: preview.isRemoteNewerOrDivergent
          ? manualOverwriteAck
          : true,
      })
      .then((result) => {
        setManualOverwriteAck(false);
        setLocalAudit(inspectLocalProgressStorage());
        if (result) {
          setFeedback({
            type: 'success',
            message: `Envio manual concluído e revalidado via GET: revisão ${result.revisionBefore} → ${result.revisionAfter} (${result.remoteRecordsAfter} registro(s), mesmo File ID, 0 POST).`,
          });
        } else {
          const errMsg = syncEngine.getSnapshot().manualUploadError;
          if (errMsg) {
            setFeedback({ type: 'error', message: errMsg });
          }
        }
      });
  };

  const handleDownloadPreviousRemoteCopy = (rawText: string, revisionBefore: number) => {
    const blob = new Blob([rawText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `CENTRAL_DE_PROVAS_BACKUP_anterior_rev${revisionBefore}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const stageCopy = resolveBackupSyncStageCopy(
    operationState,
    Boolean(comparativeAudit)
  );

  const [busyAction, setBusyAction] = useState<
    'auth' | 'picker' | 'read' | 'regularize' | 'legacy-inspect' | 'rename' | null
  >(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [pickerDiagnostic, setPickerDiagnostic] =
    useState<PickerDiagnosticState | null>(null);
  const [renameCandidate, setRenameCandidate] =
    useState<DriveBackupRenameCandidate | null>(null);
  const [renameConfirmed, setRenameConfirmed] = useState(false);
  const [conflictConfirmed, setConflictConfirmed] = useState(false);
  const [renameResult, setRenameResult] =
    useState<DriveBackupRenameResult | null>(null);
  const [originCopied, setOriginCopied] = useState(false);

  const oauthConfigured = hasGoogleOAuthConfig(GOOGLE_DRIVE_CONFIG);
  const pickerConfigured = hasGooglePickerConfig(GOOGLE_DRIVE_CONFIG);
  const missingConfigFields = getMissingDriveConfigFields(GOOGLE_DRIVE_CONFIG);

  const frameContext = detectCrossOriginFrameContext();
  const runtimeHref =
    typeof window !== 'undefined' ? window.location.href : '';
  const runtimeOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'Indisponível';
  const runtimeHostname =
    typeof window !== 'undefined' ? window.location.hostname : 'Indisponível';
  const runtimeProtocol =
    typeof window !== 'undefined' ? window.location.protocol : 'Indisponível';
  const maskedClientId = maskClientId(GOOGLE_DRIVE_CONFIG.clientId);

  const handleCopyOrigin = async () => {
    if (!runtimeOrigin || runtimeOrigin === 'Indisponível') return;
    try {
      await navigator.clipboard.writeText(runtimeOrigin);
      setOriginCopied(true);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = runtimeOrigin;
        el.setAttribute('readonly', '');
        el.style.position = 'absolute';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setOriginCopied(true);
      } catch {
        setFeedback({
          type: 'error',
          message: 'Não foi possível copiar automaticamente. Selecione e copie a origem manualmente.',
        });
      }
    }
    window.setTimeout(() => setOriginCopied(false), 2500);
  };

  const handleCopyDiagnosticReport = async () => {
    if (!compatibilityDiagnostic?.plainTextReport) return;
    try {
      await navigator.clipboard.writeText(compatibilityDiagnostic.plainTextReport);
      setDiagnosticReportCopied(true);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = compatibilityDiagnostic.plainTextReport;
        el.setAttribute('readonly', '');
        el.style.position = 'absolute';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setDiagnosticReportCopied(true);
      } catch {
        setFeedback({
          type: 'error',
          message:
            'Não foi possível copiar o relatório automaticamente. Selecione e copie o texto exibido abaixo.',
        });
      }
    }
    window.setTimeout(() => setDiagnosticReportCopied(false), 2500);
  };

  const handleRefreshLocalAudit = () => {
    setLocalAudit(inspectLocalProgressStorage());
  };

  const handleCopyComparativeAudit = async () => {
    if (!comparativeAudit?.plainTextReport) return;
    try {
      await navigator.clipboard.writeText(comparativeAudit.plainTextReport);
      setComparativeAuditCopied(true);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = comparativeAudit.plainTextReport;
        el.setAttribute('readonly', '');
        el.style.position = 'absolute';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setComparativeAuditCopied(true);
      } catch {
        setFeedback({
          type: 'error',
          message:
            'Não foi possível copiar o relatório comparativo automaticamente.',
        });
      }
    }
    window.setTimeout(() => setComparativeAuditCopied(false), 2500);
  };

  const handleCopyRegularizationReport = async () => {
    if (!regularizationResult?.markdownReport) return;
    try {
      await navigator.clipboard.writeText(regularizationResult.markdownReport);
      setRegularizationReportCopied(true);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = regularizationResult.markdownReport;
        el.setAttribute('readonly', '');
        el.style.position = 'absolute';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setRegularizationReportCopied(true);
      } catch {
        setFeedback({
          type: 'error',
          message:
            'Não foi possível copiar a tabela do relatório automaticamente.',
        });
      }
    }
    window.setTimeout(() => setRegularizationReportCopied(false), 2500);
  };

  useEffect(() => {
    return () => {
      cleanupPickerOverlay();
    };
  }, []);

  const flowBusy = Boolean(flowState?.busy);
  const isAnyBusy = busyAction !== null || flowBusy;

  // Mantém os cards detalhados sincronizados com o controlador central de fluxo sem novas chamadas GET.
  useEffect(() => {
    if (!flowState) return;
    setAuthState(flowState.authSnapshot);
    setLinkedFile(flowState.linkedFile);
    setRemoteMeta(flowState.remoteMetadata);
    setValidationResult(flowState.validationResult);
    setCompatibilityDiagnostic(flowState.compatibilityDiagnostic);
    setComparativeAudit(flowState.comparativeAudit);
    if (flowState.lastSuccessfulReadAt || flowState.compatibilityDiagnostic) {
      setLocalAudit(inspectLocalProgressStorage());
    }

    if (
      flowState.error &&
      (flowState.error.requiresPicker || flowState.error.code.startsWith('PICKER_') || flowState.error.code === 'IFRAME_BLOCKED')
    ) {
      setPickerDiagnostic({
        stage: flowState.error.stage,
        code: flowState.error.code,
        technicalMessage: flowState.error.technicalMessage ?? flowState.error.message,
        guidance: flowState.error.guidance,
      });
    } else if (flowState.state !== 'ERROR' && flowState.state !== 'PICKER_REQUIRED') {
      setPickerDiagnostic(null);
    }

    if (flowState.validationResult && flowState.remoteMetadata) {
      const remoteId = flowState.remoteMetadata.id;
      const readAt = flowState.lastSuccessfulReadAt ?? new Date().toISOString();
      setOperationState((prev) => {
        const preserveVerifiedWrite =
          prev.fileId === remoteId &&
          (prev.writeStatus === 'regularization_verified' ||
            prev.writeStatus === 'rename_verified');
        return {
          writeStatus: preserveVerifiedWrite ? prev.writeStatus : 'read_only_verified',
          lastOperationType: 'read_validation',
          lastOperationAt: preserveVerifiedWrite ? prev.lastOperationAt ?? readAt : readAt,
          fileId: remoteId,
          remoteFormatStatus: 'official_v1_verified',
          summary:
            preserveVerifiedWrite && prev.writeStatus === 'regularization_verified'
              ? 'Regularização estrutural confirmada e revalidada via GET.'
              : preserveVerifiedWrite && prev.writeStatus === 'rename_verified'
              ? 'Renomeação de metadados confirmada e envelope v1 validado via GET.'
              : 'Leitura e validação via GET confirmaram o envelope oficial v1.',
        };
      });
    } else if (flowState.compatibilityDiagnostic && flowState.remoteMetadata) {
      setOperationState({
        writeStatus: 'read_only_verified',
        lastOperationType: 'read_validation',
        lastOperationAt: flowState.compatibilityDiagnostic.inspectedAt,
        fileId: flowState.remoteMetadata.id,
        remoteFormatStatus: 'legacy_or_incompatible',
        summary: flowState.compatibilityDiagnostic.errorMessage,
      });
    }
  }, [flowState]);

  // Atualiza contagem regressiva e detecta expiração do token em memória.
  useEffect(() => {
    if (!authState.connected) return;
    const interval = window.setInterval(() => {
      const next = getAuthStateSnapshot();
      setAuthState(next);
      if (!next.connected) {
        if (flowController) {
          flowController.handleAuthExpired();
        } else {
          syncEngine?.notifyAuthDisconnected();
        }
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [authState.connected, flowController, syncEngine]);

  const applyFlowFeedback = (snapshot: DriveFlowSnapshot) => {
    if (snapshot.state === 'SYNCHRONIZED') {
      setFeedback({ type: 'success', message: snapshot.headline });
    } else if (snapshot.state === 'RECOVERY_REQUIRED') {
      setFeedback({ type: 'info', message: `${snapshot.headline} ${snapshot.detail}` });
    } else if (snapshot.state === 'PICKER_REQUIRED') {
      setFeedback({
        type: 'info',
        message: snapshot.pickerCancelled
          ? 'Nenhum backup foi selecionado. Sua conta Google permanece conectada enquanto o token for válido.'
          : snapshot.detail,
      });
    } else if (snapshot.state === 'CONFLICT_REQUIRES_ACTION') {
      setFeedback({ type: 'info', message: `${snapshot.headline} ${snapshot.detail}` });
    } else if (snapshot.state === 'AUTH_REQUIRED') {
      setFeedback({ type: 'error', message: `${snapshot.headline} ${snapshot.detail}` });
    } else if (snapshot.state === 'ERROR') {
      setFeedback({
        type: 'error',
        message: snapshot.error?.message || snapshot.headline,
      });
    } else if (snapshot.state === 'DISCONNECTED' && snapshot.error?.code === 'OAUTH_CANCELLED') {
      setFeedback({ type: 'info', message: snapshot.error.message });
    }
  };

  const handleConnectGoogle = async () => {
    setFeedback(null);
    setPickerDiagnostic(null);
    if (flowController) {
      const result = await flowController.connectAndRun();
      applyFlowFeedback(result);
      return;
    }

    setBusyAction('auth');
    try {
      await requestGoogleDriveAuthorization({ prompt: 'select_account' });
      const snapshot = getAuthStateSnapshot();
      setAuthState(snapshot);
      if (snapshot.connected) {
        setFeedback({
          type: 'success',
          message:
            'Autorização Google Drive concedida com sucesso. Token mantido apenas em memória.',
        });
        void syncEngine?.notifyAuthConnected();
      }
    } catch (err) {
      setAuthState(getAuthStateSnapshot());
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível concluir a autorização com o Google.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnectGoogle = async () => {
    if (flowController) {
      await flowController.disconnect(true);
      setPickerDiagnostic(null);
      setFeedback({
        type: 'info',
        message:
          'Sessão Google desconectada da memória. Seus dados locais permanecem intactos.',
      });
      return;
    }

    setBusyAction('auth');
    try {
      await disconnectGoogleDrive(true);
      setAuthState(getAuthStateSnapshot());
      setPickerDiagnostic(null);
      syncEngine?.notifyAuthDisconnected();
      setFeedback({
        type: 'info',
        message:
          'Sessão Google desconectada da memória. Seus dados locais permanecem intactos.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectBackupFile = async () => {
    if (flowController) {
      setFeedback(null);
      setPickerDiagnostic(null);
      const result = await flowController.openPickerAndRun();
      applyFlowFeedback(result);
      return;
    }

    const token = getActiveAccessToken();
    if (!token) {
      setAuthState(getAuthStateSnapshot());
      setPickerDiagnostic({
        stage: 'Validação de autorização OAuth',
        code: 'AUTH_REQUIRED',
        technicalMessage: 'Access token OAuth ausente ou expirado em memória.',
        guidance: 'Clique em "Conectar Google" no card 1 e tente abrir o seletor novamente.',
      });
      setFeedback({
        type: 'error',
        message:
          'Autorização ausente ou expirada. Conecte sua conta Google antes de abrir o seletor.',
      });
      return;
    }

    setBusyAction('picker');
    setFeedback(null);
    setPickerDiagnostic(null);
    try {
      const selected = await openOfficialBackupPicker({ accessToken: token });
      saveLinkedDriveFileMeta(selected);
      setLinkedFile(selected);
      setRemoteMeta(null);
      setValidationResult(null);
      setCompatibilityDiagnostic(null);
      setComparativeAudit(null);
      setRegularizationResult(null);
      setOperationState(createInitialDriveOperationState());
      setPickerDiagnostic(null);
      syncEngine?.notifyLinkedFileChanged();
      void syncEngine?.checkRemoteOnConnect();
      setFeedback({
        type: 'success',
        message: `Arquivo oficial "${selected.fileName}" selecionado (File ID capturado). Nenhuma alteração foi feita no arquivo.`,
      });
    } catch (err) {
      if (err instanceof GooglePickerError) {
        if (err.code === 'CANCELLED') {
          setPickerDiagnostic(null);
          setFeedback({
            type: 'info',
            message: err.message,
          });
        } else {
          setPickerDiagnostic({
            stage: err.stage,
            code: err.code,
            technicalMessage: err.technicalMessage,
            guidance: err.guidance,
          });
          setFeedback({
            type: 'error',
            message: err.message,
          });
        }
      } else {
        const technicalMessage =
          err instanceof Error ? err.message : String(err || 'Erro desconhecido');
        setPickerDiagnostic({
          stage: 'Abertura do Google Picker',
          code: 'PICKER_UNKNOWN_ERROR',
          technicalMessage,
          guidance:
            'Verifique sua conexão e as permissões do navegador para docs.google.com e tente novamente.',
        });
        setFeedback({
          type: 'error',
          message: technicalMessage || 'Erro ao selecionar arquivo no Google Picker.',
        });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearLinkedFile = () => {
    if (flowController) {
      flowController.clearLink();
      setRegularizationResult(null);
      setOperationState(createInitialDriveOperationState());
      setFeedback({
        type: 'info',
        message:
          'Vínculo local do File ID removido. O arquivo no Google Drive não foi alterado.',
      });
      return;
    }

    clearLinkedDriveFileMeta();
    setLinkedFile(null);
    setRemoteMeta(null);
    setValidationResult(null);
    setCompatibilityDiagnostic(null);
    setComparativeAudit(null);
    setRegularizationResult(null);
    setOperationState(createInitialDriveOperationState());
    syncEngine?.notifyLinkedFileChanged();
    setFeedback({
      type: 'info',
      message:
        'Vínculo local do File ID removido. O arquivo no Google Drive não foi alterado.',
    });
  };

  const handleReadAndValidate = async () => {
    if (flowController) {
      setFeedback(null);
      const result = await flowController.readAndValidateLinkedFile({
        allowAutoPicker: false,
      });
      applyFlowFeedback(result);
      return;
    }

    const token = getActiveAccessToken();
    if (!token) {
      setAuthState(getAuthStateSnapshot());
      setFeedback({
        type: 'error',
        message:
          'Token de acesso ausente ou expirado. Autorize novamente o Google Drive.',
      });
      return;
    }
    if (!linkedFile?.fileId) {
      setFeedback({
        type: 'error',
        message: `Selecione primeiro o arquivo oficial "${OFFICIAL_BACKUP_FILENAME}" pelo Google Picker.`,
      });
      return;
    }

    setBusyAction('read');
    setFeedback(null);
    setCompatibilityDiagnostic(null);
    setLocalAudit(inspectLocalProgressStorage());
    try {
      const remote = await readOfficialBackupFromDrive(linkedFile.fileId, token);
      const readAt = new Date().toISOString();
      setRemoteMeta(remote.metadata);

      try {
        const result = await validateAndSummarizeBackup({
          fileId: remote.metadata.id,
          fileName: remote.metadata.name,
          parsedJson: remote.parsedJson,
        });
        const preserveVerifiedWrite =
          operationState.fileId === remote.metadata.id &&
          (operationState.writeStatus === 'regularization_verified' ||
            operationState.writeStatus === 'rename_verified');
        const nextWriteStatus: DriveWriteOperationStatus = preserveVerifiedWrite
          ? operationState.writeStatus
          : 'read_only_verified';
        const effectiveTimestamp = preserveVerifiedWrite
          ? operationState.lastOperationAt ?? readAt
          : readAt;

        const comparison = auditLocalVsDriveBackup({
          fileId: remote.metadata.id,
          fileName: remote.metadata.name,
          remoteModifiedTime: remote.metadata.modifiedTime,
          remoteRawText: remote.rawText,
          remoteParsedJson: remote.parsedJson,
          operationContext: {
            writeStatus: nextWriteStatus,
            completedAt: effectiveTimestamp,
          },
        });

        setComparativeAudit(comparison);
        setValidationResult(result);
        setCompatibilityDiagnostic(null);
        if (!preserveVerifiedWrite) {
          setRegularizationResult(null);
        }
        setOperationState({
          writeStatus: nextWriteStatus,
          lastOperationType: 'read_validation',
          lastOperationAt: effectiveTimestamp,
          fileId: remote.metadata.id,
          remoteFormatStatus: 'official_v1_verified',
          summary:
            nextWriteStatus === 'regularization_verified'
              ? 'Regularização estrutural confirmada e revalidada via GET.'
              : nextWriteStatus === 'rename_verified'
              ? 'Renomeação de metadados confirmada e envelope v1 validado via GET.'
              : 'Leitura e validação via GET confirmaram o envelope oficial v1.',
        });
        if (syncEngine) {
          const rawSha256 = await computeSha256Hex(remote.rawText);
          await syncEngine.evaluateLiveRemoteRead({
            fileId: remote.metadata.id,
            fileName: remote.metadata.name,
            revision: result.envelope.revision,
            data: result.envelope.data,
            sha256Status: result.sha256Status,
            dataSha256: result.computedSha256,
            rawSha256,
            modifiedTime: remote.metadata.modifiedTime ?? null,
            rawParsedRoot: remote.parsedJson as Record<string, unknown>,
            verifiedAt: readAt,
            schedulePushIfLocalOnly: false,
          });
        }
        setFeedback({
          type: 'success',
          message:
            result.sha256Status === 'verified'
              ? `Arquivo "${result.fileName}" lido via GET, validado com SHA-256 e comparado com os dados locais.`
              : `Arquivo "${result.fileName}" lido via GET, validado (${result.summary.totalItemsCount} registro(s)) e comparado com os dados locais.`,
        });
      } catch (validationErr) {
        if (validationErr instanceof BackupValidationError) {
          const comparison = auditLocalVsDriveBackup({
            fileId: remote.metadata.id,
            fileName: remote.metadata.name,
            remoteModifiedTime: remote.metadata.modifiedTime,
            remoteRawText: remote.rawText,
            remoteParsedJson: remote.parsedJson,
            operationContext: {
              writeStatus: 'read_only_verified',
              completedAt: readAt,
            },
          });
          const diag = await diagnoseIncompatibleBackup({
            fileId: remote.metadata.id,
            fileName: remote.metadata.name,
            rawJsonText: remote.rawText,
            parsedJson: remote.parsedJson,
            errorCode: validationErr.code,
            errorMessage: validationErr.message,
          });
          setComparativeAudit(comparison);
          setValidationResult(null);
          setRegularizationResult(null);
          setCompatibilityDiagnostic(diag);
          setOperationState({
            writeStatus: 'read_only_verified',
            lastOperationType: 'read_validation',
            lastOperationAt: readAt,
            fileId: remote.metadata.id,
            remoteFormatStatus: 'legacy_or_incompatible',
            summary: validationErr.message,
          });
          setFeedback({
            type: 'error',
            message: `${validationErr.message} Diagnóstico e auditoria comparativa (somente leitura) exibidos abaixo.`,
          });
          return;
        }
        throw validationErr;
      }
    } catch (err) {
      if (err instanceof DriveApiError && err.code === 'AUTH_EXPIRED') {
        setAuthState(getAuthStateSnapshot());
      }
      setValidationResult(null);
      setCompatibilityDiagnostic(null);
      setComparativeAudit(null);
      setRegularizationResult(null);
      setOperationState((prev) => ({
        ...prev,
        writeStatus: 'unconfirmed',
        remoteFormatStatus: 'unknown',
        summary: 'Estado da gravação não confirmado',
      }));
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Falha ao ler e validar o arquivo de backup no Google Drive.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteAuthorizedRegularization = async () => {
    const token = getActiveAccessToken();
    if (!token) {
      setAuthState(getAuthStateSnapshot());
      setFeedback({
        type: 'error',
        message:
          'Token de acesso ausente ou expirado. Conecte sua conta Google antes de regularizar o arquivo.',
      });
      return;
    }

    if (
      !linkedFile?.fileId ||
      linkedFile.fileId !== AUTHORIZED_EMPTY_LEGACY_FILE_ID
    ) {
      setFeedback({
        type: 'error',
        message: `Esta operação é restrita ao arquivo autorizado (${AUTHORIZED_EMPTY_LEGACY_FILE_ID}).`,
      });
      return;
    }

    setBusyAction('regularize');
    setFeedback(null);
    try {
      const result = await executeAuthorizedEmptyLegacyRegularization({
        fileId: linkedFile.fileId,
        expectedFileName: linkedFile.fileName,
        expectedOriginalRawSha256: compatibilityDiagnostic?.rawSha256,
        accessToken: token,
      });

      setRegularizationResult(result);
      setRemoteMeta(result.afterMetadata);
      setValidationResult(result.afterValidation);
      setCompatibilityDiagnostic(null);
      const regAudit = auditLocalVsDriveBackup({
        fileId: result.afterMetadata.id,
        fileName: result.afterMetadata.name,
        remoteModifiedTime: result.afterMetadata.modifiedTime,
        remoteRawText: result.afterRawText,
        remoteParsedJson: JSON.parse(result.afterRawText),
        operationContext: {
          writeStatus: 'regularization_verified',
          completedAt: result.completedAt,
        },
      });
      setComparativeAudit(regAudit);
      setOperationState({
        writeStatus: 'regularization_verified',
        lastOperationType: 'structural_regularization',
        lastOperationAt: result.completedAt,
        fileId: result.afterMetadata.id,
        remoteFormatStatus: 'official_v1_verified',
        summary:
          'Regularização estrutural concluída via PATCH (?uploadType=media) e revalidada via GET.',
      });
      syncEngine?.recordVerifiedRemoteBaseline({
        fileId: result.afterMetadata.id,
        fileName: result.afterMetadata.name,
        revision: result.afterValidation.envelope.revision,
        data: result.afterValidation.envelope.data,
        dataSha256: result.afterValidation.computedSha256,
        rawSha256: result.afterRawSha256,
        modifiedTime: result.afterMetadata.modifiedTime ?? null,
        verifiedAt: result.completedAt,
      });
      flowController?.recordExternalVerifiedWrite({
        fileId: result.afterMetadata.id,
        writeStatus: 'regularization_verified',
        completedAt: result.completedAt,
        remoteMetadata: result.afterMetadata,
        validationResult: result.afterValidation,
        comparativeAudit: regAudit,
        rawText: result.afterRawText,
        parsedJson: JSON.parse(result.afterRawText),
      });
      setFeedback({
        type: 'success',
        message: `Arquivo "${result.fileName}" (${result.fileId}) regularizado, gravado via PATCH ?uploadType=media e revalidado com SHA-256 sem alterar o localStorage.`,
      });
    } catch (err) {
      if (err instanceof DriveApiError && err.code === 'AUTH_EXPIRED') {
        setAuthState(getAuthStateSnapshot());
      }
      setRegularizationResult(null);
      setOperationState({
        writeStatus: 'unconfirmed',
        lastOperationType: 'structural_regularization',
        lastOperationAt: new Date().toISOString(),
        fileId: linkedFile.fileId,
        remoteFormatStatus: 'unknown',
        summary: 'Estado da gravação não confirmado',
      });
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Estado da gravação não confirmado. Falha ao regularizar ou validar o arquivo no Google Drive.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectLegacyBackupForRename = async () => {
    const token = getActiveAccessToken();
    if (!token) {
      setAuthState(getAuthStateSnapshot());
      setFeedback({
        type: 'error',
        message:
          'Autorização ausente ou expirada. Conecte sua conta Google antes de localizar o arquivo antigo.',
      });
      return;
    }

    setBusyAction('legacy-inspect');
    setFeedback(null);
    setPickerDiagnostic(null);
    setRenameCandidate(null);
    setRenameConfirmed(false);
    setConflictConfirmed(false);
    setRenameResult(null);

    try {
      const selected = await openLegacyBackupPicker({ accessToken: token });
      const candidate = await inspectBackupCandidateForRename(selected.fileId, token);
      setRenameCandidate(candidate);

      if (candidate.alreadyOfficialName) {
        setFeedback({
          type: 'info',
          message: `O arquivo selecionado ("${candidate.metadata.name}") já está com o nome oficial. Nenhuma renomeação é necessária.`,
        });
      } else if (candidate.existingOfficialMatches.length > 0) {
        setFeedback({
          type: 'error',
          message: `Atenção: já existe outro arquivo chamado "${OFFICIAL_BACKUP_FILENAME}" no Drive. Revise os candidatos antes de confirmar qualquer alteração.`,
        });
      } else {
        setFeedback({
          type: 'info',
          message: `Arquivo antigo "${candidate.metadata.name}" inspecionado (File ID ${candidate.metadata.id}). Revise os dados abaixo e confirme explicitamente antes de renomear.`,
        });
      }
    } catch (err) {
      if (err instanceof DriveApiError && err.code === 'AUTH_EXPIRED') {
        setAuthState(getAuthStateSnapshot());
      }
      if (err instanceof GooglePickerError) {
        if (err.code === 'CANCELLED') {
          setFeedback({ type: 'info', message: err.message });
        } else {
          setPickerDiagnostic({
            stage: err.stage,
            code: err.code,
            technicalMessage: err.technicalMessage,
            guidance: err.guidance,
          });
          setFeedback({ type: 'error', message: err.message });
        }
      } else {
        setFeedback({
          type: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Falha ao localizar ou inspecionar o arquivo JSON antigo no Google Drive.',
        });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleLinkExistingOfficialCandidate = (match: DriveRemoteFileMetadata) => {
    const linkedMeta: DriveSelectedFileMetadata = {
      fileId: match.id,
      fileName: match.name,
      mimeType: match.mimeType,
      linkedAt: new Date().toISOString(),
    };
    setRenameCandidate(null);
    setRenameConfirmed(false);
    setConflictConfirmed(false);
    setRegularizationResult(null);
    setOperationState(createInitialDriveOperationState());
    if (flowController) {
      void flowController.linkFileAndRead(linkedMeta).then(applyFlowFeedback);
      return;
    }
    saveLinkedDriveFileMeta(linkedMeta);
    setLinkedFile(linkedMeta);
    setRemoteMeta(match);
    setValidationResult(null);
    setCompatibilityDiagnostic(null);
    setComparativeAudit(null);
    syncEngine?.notifyLinkedFileChanged();
    void syncEngine?.checkRemoteOnConnect();
    setFeedback({
      type: 'success',
      message: `Vínculo local atualizado para o arquivo oficial já existente "${match.name}" (File ID ${match.id}). Nenhuma alteração foi feita no Drive.`,
    });
  };

  const handleCancelRename = () => {
    setRenameCandidate(null);
    setRenameConfirmed(false);
    setConflictConfirmed(false);
    setFeedback({
      type: 'info',
      message:
        'Regularização de nome cancelada antes de qualquer alteração no Google Drive.',
    });
  };

  const handleConfirmRename = async () => {
    if (!renameCandidate) return;
    if (!renameConfirmed) {
      setFeedback({
        type: 'error',
        message: 'Marque a confirmação explícita antes de executar a renomeação.',
      });
      return;
    }
    if (renameCandidate.existingOfficialMatches.length > 0 && !conflictConfirmed) {
      setFeedback({
        type: 'error',
        message:
          'Há conflito com outro arquivo oficial no Drive. Confirme explicitamente o risco de nome duplicado ou vincule o arquivo oficial existente.',
      });
      return;
    }

    const token = getActiveAccessToken();
    if (!token) {
      setAuthState(getAuthStateSnapshot());
      setFeedback({
        type: 'error',
        message:
          'Token de acesso ausente ou expirado. Conecte sua conta Google novamente antes de renomear.',
      });
      return;
    }

    setBusyAction('rename');
    setFeedback(null);
    try {
      const result = await executeSafeBackupRenameAndVerify(renameCandidate, token);
      setRenameResult(result);
      setRenameCandidate(null);
      setRenameConfirmed(false);
      setConflictConfirmed(false);

      const updatedLink: DriveSelectedFileMetadata = {
        fileId: result.fileIdAfter,
        fileName: result.newName,
        mimeType: result.afterMetadata.mimeType,
        linkedAt: result.completedAt,
      };
      saveLinkedDriveFileMeta(updatedLink);
      setLinkedFile(updatedLink);
      setRemoteMeta(result.afterMetadata);
      if (result.afterValidation) {
        setValidationResult(result.afterValidation);
      }
      setOperationState({
        writeStatus: 'rename_verified',
        lastOperationType: 'file_rename',
        lastOperationAt: result.completedAt,
        fileId: result.fileIdAfter,
        remoteFormatStatus: result.afterValidation
          ? 'official_v1_verified'
          : 'unknown',
        summary:
          'Renomeação de metadados concluída via PATCH e revalidada via GET.',
      });
      flowController?.recordExternalVerifiedWrite({
        fileId: result.fileIdAfter,
        writeStatus: 'rename_verified',
        completedAt: result.completedAt,
        linkedFile: updatedLink,
        remoteMetadata: result.afterMetadata,
        validationResult: result.afterValidation,
      });

      setFeedback({
        type: 'success',
        message: `Arquivo renomeado de "${result.oldName}" para "${result.newName}" com mesmo File ID e conteúdo JSON 100% preservado.`,
      });
    } catch (err) {
      if (err instanceof DriveApiError && err.code === 'AUTH_EXPIRED') {
        setAuthState(getAuthStateSnapshot());
      }
      setOperationState({
        writeStatus: 'unconfirmed',
        lastOperationType: 'file_rename',
        lastOperationAt: new Date().toISOString(),
        fileId: renameCandidate.metadata.id,
        remoteFormatStatus: 'unknown',
        summary: 'Estado da gravação não confirmado',
      });
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Estado da gravação não confirmado. Falha ao renomear ou validar o arquivo no Google Drive.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const authLabel = (() => {
    switch (authState.status) {
      case 'unconfigured':
        return 'Configuração pendente';
      case 'connected':
        return `Conectado em memória (expira em ${formatDurationSeconds(authState.remainingSeconds)})`;
      case 'expired':
        return 'Token expirado — nova autorização necessária';
      case 'error':
        return 'Erro de autorização';
      default:
        return 'Desconectado';
    }
  })();

  const structureRows = validationResult
    ? [
        {
          key: 'customQuestions',
          label: 'Provas e questões personalizadas',
          storageKey: 'exam_intel_custom_questions_v1',
          count: validationResult.summary.customQuestionsCount,
        },
        {
          key: 'performanceMap',
          label: 'Mapa de desempenho por questão',
          storageKey: 'exam_intel_performance_v1',
          count: validationResult.summary.performanceEntriesCount,
        },
        {
          key: 'studentAttempts',
          label: 'Histórico de tentativas individuais',
          storageKey: 'exam_intel_student_attempts_v1',
          count: validationResult.summary.studentAttemptsCount,
        },
        {
          key: 'reasoningOverrides',
          label: 'Classificações manuais de raciocínio',
          storageKey: 'exam_intel_reasoning_overrides_v1',
          count: validationResult.summary.reasoningOverridesCount,
        },
        {
          key: 'studiesMap',
          label: 'Estudos de engenharia e distratores',
          storageKey: 'exam_intel_distractor_studies_v1',
          count: validationResult.summary.distractorStudiesCount,
        },
        {
          key: 'simuladoAttempts',
          label: 'Tentativas e resultados de simulados',
          storageKey: 'exam_intel_simulados_attempts_v1',
          count: validationResult.summary.simuladoAttemptsCount,
        },
        {
          key: 'cesgranrio14StudyMap',
          label: 'Estudo da prova Transpetro',
          storageKey: 'exam_intel_cesgranrio14_study_v1',
          count: validationResult.summary.cesgranrio14StudyEntriesCount,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Cabeçalho da tela */}
      <div className="space-y-4">
        <div>
          <h1 className="ui-page-title">Backup e sincronização — Google Drive</h1>
          <p className="ui-page-subtitle">{stageCopy.pageSubtitle}</p>
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">
            <span className="font-semibold text-[var(--text-secondary)]">
              Etapa atual:
            </span>{' '}
            {stageCopy.stageLabel} · {stageCopy.writeStatusLabel}
          </p>
        </div>

        <div
          aria-label="Resumo das frentes da integração"
          className="grid grid-cols-1 gap-3 text-xs md:grid-cols-3"
        >
          <div className="ui-surface-subtle p-3">
            <div className="font-semibold text-[var(--text-primary)]">
              Homologação de leitura
            </div>
            <div className="mt-0.5 text-[var(--text-secondary)]">
              {stageCopy.readingTrackStatus}
            </div>
          </div>
          <div className="ui-surface-subtle p-3">
            <div className="font-semibold text-[var(--text-primary)]">
              Regularização estrutural
            </div>
            <div className="mt-0.5 text-[var(--text-secondary)]">
              {stageCopy.regularizationTrackStatus}
            </div>
          </div>
          <div className="ui-surface-subtle p-3">
            <div className="font-semibold text-[var(--text-primary)]">
              Auditoria comparativa local × Drive
            </div>
            <div className="mt-0.5 text-[var(--text-secondary)]">
              {stageCopy.auditTrackStatus}
            </div>
          </div>
        </div>
      </div>

      {/* Painel de progresso do fluxo automático de conexão, seleção e validação */}
      {flowState && flowController && (
        <section
          aria-label="Fluxo automático de conexão e validação do backup"
          className="ui-card space-y-4 p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="ui-section-title">
                  Fluxo automático Google Drive
                </h2>
                <span
                  className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                    flowState.state === 'SYNCHRONIZED'
                      ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)]'
                      : flowState.state === 'ERROR'
                      ? 'border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error)]'
                      : flowState.state === 'PICKER_REQUIRED' ||
                        flowState.state === 'RECOVERY_REQUIRED' ||
                        flowState.state === 'CONFLICT_REQUIRES_ACTION' ||
                        flowState.state === 'AUTH_REQUIRED'
                      ? 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                      : flowState.busy
                      ? 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {flowState.stateLabel}
                </span>
              </div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {flowState.headline}
              </p>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {flowState.detail}
              </p>
              {(flowState.lastSuccessfulReadAt || flowState.remoteRevision !== null) && (
                <p className="pt-1 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {flowState.lastSuccessfulReadAt
                    ? `Última leitura GET: ${formatDateTime(flowState.lastSuccessfulReadAt)}`
                    : ''}
                  {flowState.remoteRevision !== null
                    ? ` · Revisão: ${flowState.remoteRevision}`
                    : ''}
                  {flowState.remoteUpdatedAt
                    ? ` · Atualizado em: ${formatDateTime(flowState.remoteUpdatedAt)}`
                    : ''}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {flowState.state === 'DISCONNECTED' && (
                <button
                  type="button"
                  onClick={() => void handleConnectGoogle()}
                  disabled={!oauthConfigured || isAnyBusy}
                  className="ui-btn-primary"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>Conectar Google</span>
                </button>
              )}

              {flowState.state === 'AUTH_REQUIRED' && (
                <button
                  type="button"
                  onClick={() => void handleConnectGoogle()}
                  disabled={!oauthConfigured || isAnyBusy}
                  className="ui-btn-primary"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>Renovar autorização</span>
                </button>
              )}

              {flowState.state === 'PICKER_REQUIRED' && (
                <button
                  type="button"
                  onClick={() => void handleSelectBackupFile()}
                  disabled={!authState.connected || !pickerConfigured || isAnyBusy}
                  className="ui-btn-primary"
                >
                  <FolderSearch className="h-4 w-4" />
                  <span>Selecionar backup</span>
                </button>
              )}

              {flowState.state === 'RECOVERY_REQUIRED' && (
                <button
                  type="button"
                  onClick={() => {
                    void flowController.runSafeRecovery().then((recovered) => {
                      setLocalAudit(inspectLocalProgressStorage());
                      if (recovered) {
                        setFeedback({
                          type: 'success',
                          message: `Recuperação concluída: ${recovered.totalLocalRecordsAfter} registro(s) restaurados e validados com SHA-256 (0 PATCH / 0 POST).`,
                        });
                      } else {
                        applyFlowFeedback(flowController.getSnapshot());
                      }
                    });
                  }}
                  disabled={
                    isAnyBusy ||
                    Boolean(autoSyncState?.recoveryInProgress) ||
                    !authState.connected
                  }
                  className="ui-btn-primary"
                >
                  {autoSyncState?.recoveryInProgress ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span>Recuperar progresso do Google Drive neste navegador</span>
                </button>
              )}

              {authState.connected &&
                linkedFile?.fileId &&
                syncEngine &&
                (flowState.state === 'CONFLICT_REQUIRES_ACTION' ||
                  flowState.localOnlyPendingUpload ||
                  Boolean(autoSyncState?.hasPendingChanges)) && (
                  <button
                    type="button"
                    onClick={handlePrepareManualUpload}
                    disabled={
                      isAnyBusy ||
                      Boolean(autoSyncState?.inFlight) ||
                      Boolean(autoSyncState?.manualUploadPreparing) ||
                      Boolean(autoSyncState?.manualUploadInProgress)
                    }
                    className="ui-btn-primary"
                  >
                    {autoSyncState?.manualUploadPreparing ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4" />
                    )}
                    <span>Enviar dados locais para o Google Drive (manual)</span>
                  </button>
                )}

              {(flowState.state === 'SYNCHRONIZED' ||
                flowState.state === 'CONFLICT_REQUIRES_ACTION') && (
                <button
                  type="button"
                  onClick={() => void handleReadAndValidate()}
                  disabled={!authState.connected || !linkedFile?.fileId || isAnyBusy}
                  className="ui-btn-secondary"
                >
                  <RefreshCw className={`h-4 w-4 ${flowBusy ? 'animate-spin' : ''}`} />
                  <span>Reverificar agora</span>
                </button>
              )}

              {flowState.state === 'ERROR' && (
                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    void flowController.retry().then(applyFlowFeedback);
                  }}
                  disabled={isAnyBusy}
                  className="ui-btn-primary"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>
                    {flowState.error?.requiresReauth
                      ? 'Renovar autorização'
                      : flowState.error?.requiresPicker
                      ? 'Selecionar backup'
                      : 'Tentar novamente'}
                  </span>
                </button>
              )}
            </div>
          </div>

          <div
            aria-label="Separação de responsabilidades de sincronização"
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5 text-xs">
              <div className="font-semibold text-[var(--text-primary)]">
                1. Leitura e verificação automática
              </div>
              <p className="mt-0.5 leading-relaxed text-[var(--text-secondary)]">
                OAuth, vínculo oficial, leitura <span className="font-mono">GET</span>,
                schema v1, <span className="font-mono">SHA-256</span> e comparação
                local × Drive.
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5 text-xs">
              <div className="font-semibold text-[var(--text-primary)]">
                2. Salvamento local automático
              </div>
              <p className="mt-0.5 leading-relaxed text-[var(--text-secondary)]">
                Seu progresso continua sendo salvo automaticamente no{' '}
                <span className="font-mono">localStorage</span> a cada ação, sem
                depender da nuvem.
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5 text-xs">
              <div className="font-semibold text-[var(--text-primary)]">
                3. Envio manual para o Drive
              </div>
              <p className="mt-0.5 leading-relaxed text-[var(--text-secondary)]">
                O Google Drive é a referência principal. Nenhum{' '}
                <span className="font-mono">PATCH</span> ou{' '}
                <span className="font-mono">POST</span> é enviado sem sua confirmação
                explícita.
              </p>
            </div>
          </div>

          <ol
            aria-label="Etapas do fluxo automático"
            className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4"
          >
            {flowState.steps.map((step) => {
              const statusLabel = describeDriveFlowStepStatus(step.status);
              const boxClass =
                step.status === 'done'
                  ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)]/50'
                  : step.status === 'running'
                  ? 'border-[var(--status-info-border)] bg-[var(--status-info-bg)]/70'
                  : step.status === 'attention'
                  ? 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/60'
                  : step.status === 'error'
                  ? 'border-[var(--status-error-border)] bg-[var(--status-error-bg)]/70'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]';
              const tagClass =
                step.status === 'done'
                  ? 'border-[var(--status-success-border)] bg-white text-[var(--status-success)]'
                  : step.status === 'running'
                  ? 'border-[var(--status-info-border)] bg-white text-[var(--status-info)]'
                  : step.status === 'attention'
                  ? 'border-[var(--status-warning-border)] bg-white text-[var(--status-warning)]'
                  : step.status === 'error'
                  ? 'border-[var(--status-error-border)] bg-white text-[var(--status-error)]'
                  : 'border-[var(--border-subtle)] bg-white/80 text-[var(--text-muted)]';

              return (
                <li
                  key={step.id}
                  className={`flex flex-col justify-between gap-2 rounded-lg border p-3 text-xs ${boxClass}`}
                >
                  <div className="flex items-start gap-2">
                    {step.status === 'done' ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]" />
                    ) : step.status === 'running' ? (
                      <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[var(--status-info)]" />
                    ) : step.status === 'attention' ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
                    ) : step.status === 'error' ? (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-error)]" />
                    ) : (
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-semibold text-[var(--text-primary)]">
                        {step.order}. {step.label}
                      </div>
                      {step.detail && (
                        <p className="leading-snug text-[var(--text-secondary)]">
                          {step.detail}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${tagClass}`}>
                      {statusLabel}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>

          {flowState.state === 'ERROR' && flowState.error && (
            <div
              role="alert"
              className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-3 text-xs text-[var(--status-error)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span>
                  {flowState.error.stage}
                  {flowState.error.httpStatus ? ` · HTTP ${flowState.error.httpStatus}` : ''}
                </span>
                <span className="rounded border border-[var(--status-error-border)] bg-white px-1.5 py-0.5 font-mono text-[10px]">
                  {flowState.error.code}
                </span>
              </div>
              <p className="mt-1 text-[var(--text-primary)]">{flowState.error.message}</p>
              <p className="mt-0.5 text-[var(--text-secondary)]">{flowState.error.guidance}</p>
            </div>
          )}
        </section>
      )}

      {/* Aviso de credenciais pendentes quando driveConfig.ts ainda está vazio */}
      {missingConfigFields.length > 0 && (
        <section
          aria-label="Configuração pendente"
          className="ui-card border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 sm:p-5"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--status-warning)]" />
            <div className="min-w-0 space-y-2 text-sm text-[var(--text-primary)]">
              <h2 className="font-semibold text-[var(--status-warning)]">
                Credenciais Google ainda não preenchidas
              </h2>
              <p className="text-[var(--text-secondary)]">
                Para testar a autenticação real e o seletor de arquivos no navegador,
                preencha os três identificadores públicos em{' '}
                <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-xs text-[var(--text-primary)]">
                  src/services/driveSync/driveConfig.ts
                </code>
                :
              </p>
              <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--text-secondary)]">
                {missingConfigFields.map((field) => (
                  <li key={field} className="font-mono">
                    {field}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Feedback de operação */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`ui-card flex items-start gap-3 p-4 text-sm ${
            feedback.type === 'error'
              ? 'border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error)]'
              : feedback.type === 'success'
              ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)]'
              : 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info)]'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          ) : feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          ) : (
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
          )}
          <span className="leading-relaxed font-medium">{feedback.message}</span>
        </div>
      )}

      {/* Diagnóstico estruturado de erro ao abrir o Google Picker */}
      {pickerDiagnostic && (
        <section
          aria-label="Diagnóstico técnico do Google Picker"
          role="alert"
          className="ui-card border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 sm:p-5"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--status-error)]" />
            <div className="min-w-0 flex-1 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--status-error)]">
                  Diagnóstico da falha no Google Picker
                </h2>
                <span className="rounded border border-[var(--status-error-border)] bg-white px-2 py-0.5 font-mono font-semibold text-[var(--status-error)]">
                  Código: {pickerDiagnostic.code}
                </span>
              </div>

              <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-lg border border-[var(--status-error-border)] bg-white/90 p-2.5">
                  <dt className="text-[var(--text-muted)]">Etapa da falha</dt>
                  <dd className="mt-1 font-medium text-[var(--text-primary)]">
                    {pickerDiagnostic.stage}
                  </dd>
                </div>
                <div className="rounded-lg border border-[var(--status-error-border)] bg-white/90 p-2.5">
                  <dt className="text-[var(--text-muted)]">Orientação para nova tentativa</dt>
                  <dd className="mt-1 text-[var(--text-secondary)]">
                    {pickerDiagnostic.guidance}
                  </dd>
                </div>
              </dl>

              <div className="rounded-lg border border-[var(--status-error-border)] bg-white/90 p-2.5">
                <div className="text-[var(--text-muted)]">Mensagem técnica original</div>
                <div className="mt-1 break-words font-mono text-[11px] text-[var(--text-primary)]">
                  {pickerDiagnostic.technicalMessage}
                </div>
              </div>

              {pickerDiagnostic.code === 'IFRAME_BLOCKED' && runtimeHref && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={runtimeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ui-btn-primary"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Abrir aplicação em nova aba</span>
                  </a>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Grid principal: Passo 1 (Conexão) e Passo 2 (Arquivo) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Card 1: Autenticação Google */}
        <section className="ui-card flex flex-col justify-between p-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="ui-section-title">1. Conexão Google Drive</h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  OAuth 2.0 direto via Google Identity Services com token apenas em
                  memória.
                </p>
              </div>
              <KeyRound className="h-5 w-5 shrink-0 text-[var(--text-muted)]" />
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-[var(--text-muted)]">Estado da autorização</dt>
                <dd
                  className={`font-semibold tabular-nums ${
                    authState.connected
                      ? 'text-[var(--status-success)]'
                      : authState.status === 'expired' ||
                        authState.status === 'unconfigured'
                      ? 'text-[var(--status-warning)]'
                      : 'text-[var(--text-primary)]'
                  }`}
                >
                  {authLabel}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-[var(--text-muted)]">Escopo OAuth</dt>
                <dd className="font-mono text-[var(--text-secondary)]">
                  {OFFICIAL_DRIVE_SCOPE}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-[var(--text-muted)]">Persistência de token</dt>
                <dd className="text-[var(--text-secondary)]">
                  Somente em memória (não salvo em storage)
                </dd>
              </div>
            </dl>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              onClick={() => void handleConnectGoogle()}
              disabled={!oauthConfigured || isAnyBusy}
              className="ui-btn-primary"
            >
              {busyAction === 'auth' || flowState?.state === 'AUTHENTICATING' ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              <span>
                {authState.connected ? 'Renovar autorização' : 'Conectar Google'}
              </span>
            </button>

            {authState.connected && (
              <button
                type="button"
                onClick={() => void handleDisconnectGoogle()}
                disabled={isAnyBusy}
                className="ui-btn-secondary"
              >
                <LogOut className="h-4 w-4" />
                <span>Desconectar</span>
              </button>
            )}
          </div>
        </section>

        {/* Card 2: Seleção do arquivo existente via Google Picker */}
        <section className="ui-card flex flex-col justify-between p-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="ui-section-title">2. Arquivo oficial no Google Drive</h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Selecione exclusivamente o arquivo já existente no seu Drive, sem
                  criar novos arquivos.
                </p>
              </div>
              <FolderSearch className="h-5 w-5 shrink-0 text-[var(--text-muted)]" />
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-[var(--text-muted)]">Nome oficial exigido</dt>
                <dd className="font-mono font-semibold text-[var(--text-primary)]">
                  {OFFICIAL_BACKUP_FILENAME}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-[var(--text-muted)]">Arquivo selecionado</dt>
                <dd className="font-mono text-[var(--text-secondary)]">
                  {linkedFile ? linkedFile.fileName : 'Nenhum arquivo vinculado'}
                </dd>
              </div>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <dt className="text-[var(--text-muted)]">File ID</dt>
                <dd className="max-w-full break-all font-mono text-[var(--text-secondary)]">
                  {linkedFile ? linkedFile.fileId : '—'}
                </dd>
              </div>
            </dl>

            {frameContext.isCrossOriginTop && (
              <div className="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--text-secondary)]">
                <p className="font-semibold text-[var(--status-warning)]">
                  Preview embutido detectado (iframe aninhado)
                </p>
                <p className="mt-1 leading-relaxed">
                  O Google Picker (<span className="font-mono">docs.google.com/picker</span>)
                  exige abertura fora de iframe aninhado para evitar bloqueio de{' '}
                  <span className="font-mono">frame-ancestors</span> e tela branca.
                </p>
                {runtimeHref && (
                  <a
                    href={runtimeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ui-btn-secondary mt-2.5 inline-flex"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Abrir em nova aba para usar o Picker</span>
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              onClick={() => void handleSelectBackupFile()}
              disabled={
                !authState.connected || !pickerConfigured || isAnyBusy
              }
              className="ui-btn-primary"
            >
              {busyAction === 'picker' || flowState?.state === 'PICKER_OPEN' ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <FolderSearch className="h-4 w-4" />
              )}
              <span>Selecionar backup no Drive</span>
            </button>

            {linkedFile && (
              <button
                type="button"
                onClick={handleClearLinkedFile}
                disabled={isAnyBusy}
                className="ui-btn-secondary"
              >
                <Unlink className="h-4 w-4" />
                <span>Desvincular</span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Card 3: Leitura e Validação + Resumo das 7 estruturas */}
      <section className="ui-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h2 className="ui-section-title">
              3. Leitura, validação estrutural e integridade SHA-256
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {stageCopy.card3Subtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleReadAndValidate()}
            disabled={
              !authState.connected || !linkedFile?.fileId || isAnyBusy
            }
            className="ui-btn-primary"
          >
            {busyAction === 'read' ||
            flowState?.state === 'CHECKING_SAVED_FILE' ||
            flowState?.state === 'READING_REMOTE_BACKUP' ||
            flowState?.state === 'VALIDATING_BACKUP' ||
            flowState?.state === 'COMPARING_LOCAL_REMOTE' ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <FileCheck2 className="h-4 w-4" />
            )}
            <span>Ler e validar backup</span>
          </button>
        </div>

        {/* Painel permanente de status da sincronização automática bidirecional (Etapa 2) */}
        {autoSyncState && syncEngine && (
          <div
            aria-label="Status da sincronização automática com o Google Drive"
            className="mt-4 space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-4 text-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {autoSyncState.status === 'synced' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]" />
                ) : autoSyncState.status === 'saving' ? (
                  <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[var(--status-info)]" />
                ) : autoSyncState.status === 'offline' ? (
                  <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
                ) : autoSyncState.status === 'auth_expired' ||
                  autoSyncState.status === 'conflict' ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
                ) : autoSyncState.status === 'error' ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-error)]" />
                ) : autoSyncState.status === 'pending' ? (
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-info)]" />
                ) : (
                  <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                )}
                <div className="space-y-0.5">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Modo de sincronização (Drive principal):{' '}
                    <span>{autoSyncState.statusLabel}</span>
                  </div>
                  <p className="leading-relaxed text-[var(--text-secondary)]">
                    {autoSyncState.statusDescription}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {autoSyncState.status === 'auth_expired' && (
                  <button
                    type="button"
                    onClick={() => void handleConnectGoogle()}
                    disabled={busyAction !== null}
                    className="ui-btn-primary"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Reconectar conta Google</span>
                  </button>
                )}

                {autoSyncState.status === 'error' && (
                  <button
                    type="button"
                    onClick={() => void handleReadAndValidate()}
                    disabled={autoSyncState.inFlight || !authState.connected}
                    className="ui-btn-secondary"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Reverificar via GET</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handlePrepareManualUpload}
                  disabled={
                    busyAction !== null ||
                    autoSyncState.inFlight ||
                    autoSyncState.manualUploadPreparing ||
                    autoSyncState.manualUploadInProgress ||
                    !authState.connected ||
                    !autoSyncState.isOfficialAuthorizedFile
                  }
                  className="ui-btn-primary"
                  title="Executa pré-leitura GET e abre a revisão das 7 estruturas antes de gravar (PATCH) no arquivo oficial no Google Drive."
                >
                  {autoSyncState.manualUploadPreparing ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>Preparar envio manual para o Google Drive</span>
                </button>
              </div>
            </div>

            <dl className="grid grid-cols-1 gap-2.5 border-t border-[var(--border-subtle)] pt-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <dt className="text-[var(--text-muted)]">
                  Última sincronização confirmada
                </dt>
                <dd className="mt-0.5 font-medium text-[var(--text-primary)] tabular-nums">
                  {autoSyncState.lastSyncedAt
                    ? formatDateTime(autoSyncState.lastSyncedAt)
                    : 'Ainda não confirmada'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Última tentativa</dt>
                <dd className="mt-0.5 font-medium text-[var(--text-primary)] tabular-nums">
                  {autoSyncState.lastAttemptAt
                    ? formatDateTime(autoSyncState.lastAttemptAt)
                    : 'Nenhuma tentativa'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">
                  Registros locais (7 estruturas)
                </dt>
                <dd className="mt-0.5 font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                  {autoSyncState.localRecordsCount} registro(s)
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">
                  Registros remotos (Drive)
                </dt>
                <dd className="mt-0.5 font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                  {autoSyncState.remoteRecordsCount !== null
                    ? `${autoSyncState.remoteRecordsCount} registro(s)`
                    : 'Aguardando leitura GET'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Arquivo vinculado</dt>
                <dd className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-secondary)]">
                  {autoSyncState.linkedFileId
                    ? `${autoSyncState.linkedFileName} (${autoSyncState.linkedFileId})`
                    : 'Nenhum arquivo vinculado'}
                </dd>
              </div>
            </dl>

            {autoSyncState.lastError && (
              <div
                role="alert"
                className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-3 text-[var(--status-error)]"
              >
                <div className="font-semibold">
                  Causa da última falha
                  {autoSyncState.lastHttpStatus
                    ? ` (HTTP ${autoSyncState.lastHttpStatus})`
                    : autoSyncState.lastErrorCode
                    ? ` (${autoSyncState.lastErrorCode})`
                    : ''}
                  :
                </div>
                <p className="mt-0.5 leading-relaxed text-[var(--text-primary)]">
                  {autoSyncState.lastError}
                </p>
              </div>
            )}

            {autoSyncState.manualUploadError && (
              <div
                role="alert"
                className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-3 text-[var(--status-error)]"
              >
                <div className="font-semibold">
                  Envio manual bloqueado ou não concluído:
                </div>
                <p className="mt-0.5 leading-relaxed text-[var(--text-primary)]">
                  {autoSyncState.manualUploadError}
                </p>
              </div>
            )}

            {autoSyncState.pendingManualUpload && (
              <div
                id="manual-upload-confirm-panel"
                aria-label="Confirmação de envio manual para o Google Drive"
                className="space-y-3 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/60 p-3.5"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-[var(--text-primary)]">
                    <Upload className="h-4 w-4 text-[var(--status-warning)]" />
                    <span>Confirmar envio manual para o Google Drive (gravará na nuvem)</span>
                  </div>
                  <p className="leading-relaxed text-[var(--text-secondary)]">
                    Esta ação atualizará o conteúdo do arquivo oficial existente{' '}
                    <span className="font-mono">{autoSyncState.pendingManualUpload.fileName}</span>{' '}
                    (File ID:{' '}
                    <span className="font-mono">{autoSyncState.pendingManualUpload.fileId}</span>)
                    via <span className="font-mono">PATCH</span>, sem criar outro arquivo (0{' '}
                    <span className="font-mono">POST</span>). Uma cópia integral do JSON remoto
                    anterior já foi preservada em memória e, antes de gravar, o sistema fará nova
                    leitura <span className="font-mono">GET</span> para impedir sobrescrita
                    silenciosa de uma versão mais recente.
                  </p>
                </div>

                <dl className="grid grid-cols-1 gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-[11px] text-[var(--text-muted)]">
                      Revisão remota atual
                    </dt>
                    <dd className="mt-0.5 font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                      rev. {autoSyncState.pendingManualUpload.remoteRevision}
                      {autoSyncState.pendingManualUpload.remoteModifiedTime
                        ? ` · ${formatDateTime(autoSyncState.pendingManualUpload.remoteModifiedTime)}`
                        : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[var(--text-muted)]">
                      Totais (Local → Drive)
                    </dt>
                    <dd className="mt-0.5 font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                      {autoSyncState.pendingManualUpload.localSummary.totalItemsCount} local →{' '}
                      {autoSyncState.pendingManualUpload.remoteSummary.totalItemsCount} Drive
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[var(--text-muted)]">
                      SHA-256 remoto atual
                    </dt>
                    <dd className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-secondary)]">
                      {autoSyncState.pendingManualUpload.remoteDataSha256}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[var(--text-muted)]">
                      SHA-256 local a enviar
                    </dt>
                    <dd className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-secondary)]">
                      {autoSyncState.pendingManualUpload.localDataSha256}
                    </dd>
                  </div>
                </dl>

                <div className="overflow-x-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[11px] text-[var(--text-muted)]">
                        <th className="px-2.5 py-1.5 font-semibold">Estrutura</th>
                        <th className="px-2.5 py-1.5 text-right font-semibold">Local</th>
                        <th className="px-2.5 py-1.5 text-right font-semibold">Drive atual</th>
                        <th className="px-2.5 py-1.5 text-right font-semibold">Diferença</th>
                      </tr>
                    </thead>
                    <tbody>
                      {autoSyncState.pendingManualUpload.structureRows.map((row) => (
                        <tr
                          key={row.key}
                          className="border-b border-[var(--border-subtle)] last:border-b-0"
                        >
                          <td className="px-2.5 py-1.5 font-medium text-[var(--text-primary)]">
                            {row.label}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                            {row.localCount}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                            {row.remoteCount}
                          </td>
                          <td
                            className={`px-2.5 py-1.5 text-right font-mono tabular-nums ${
                              row.localCount === row.remoteCount
                                ? 'text-[var(--text-muted)]'
                                : 'font-semibold text-[var(--status-warning)]'
                            }`}
                          >
                            {row.localCount - row.remoteCount > 0
                              ? `+${row.localCount - row.remoteCount}`
                              : row.localCount - row.remoteCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {autoSyncState.pendingManualUpload.isRemoteNewerOrDivergent && (
                  <div className="space-y-2 rounded border border-[var(--status-warning-border)] bg-[var(--bg-surface)] p-2.5">
                    <p className="font-medium text-[var(--status-warning)]">
                      Atenção: o arquivo no Google Drive já possui registros ou divergiu desde a
                      última leitura.
                    </p>
                    {autoSyncState.pendingManualUpload.divergenceReason && (
                      <p className="text-[var(--text-secondary)]">
                        {autoSyncState.pendingManualUpload.divergenceReason}
                      </p>
                    )}
                    <label className="flex cursor-pointer items-start gap-2 text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={manualOverwriteAck}
                        onChange={(event) => setManualOverwriteAck(event.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        Confirmo que revisei as diferenças acima e autorizo substituir o conteúdo
                        atual do arquivo oficial no Google Drive pela versão local deste navegador.
                      </span>
                    </label>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleConfirmManualUpload}
                    disabled={
                      autoSyncState.manualUploadInProgress ||
                      autoSyncState.inFlight ||
                      !authState.connected ||
                      (autoSyncState.pendingManualUpload.isRemoteNewerOrDivergent &&
                        !manualOverwriteAck)
                    }
                    className="ui-btn-primary"
                  >
                    {autoSyncState.manualUploadInProgress ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    <span>Confirmar gravação manual no Google Drive (PATCH)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManualOverwriteAck(false);
                      syncEngine.cancelManualUpload();
                    }}
                    disabled={autoSyncState.manualUploadInProgress}
                    className="ui-btn-secondary"
                  >
                    <span>Cancelar</span>
                  </button>
                </div>
              </div>
            )}

            {autoSyncState.lastManualUploadResult && !autoSyncState.pendingManualUpload && (
              <div
                aria-label="Resultado do último envio manual"
                className="space-y-2 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)]/60 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-[var(--status-success)]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      Último envio manual confirmado e revalidado via GET em{' '}
                      {formatDateTime(autoSyncState.lastManualUploadResult.completedAt)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadPreviousRemoteCopy(
                        autoSyncState.lastManualUploadResult!.previousRemoteRawText,
                        autoSyncState.lastManualUploadResult!.revisionBefore
                      )
                    }
                    className="ui-btn-secondary"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      Baixar cópia anterior em memória (rev.{' '}
                      {autoSyncState.lastManualUploadResult.revisionBefore})
                    </span>
                  </button>
                </div>
                <dl className="grid grid-cols-1 gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-[11px] text-[var(--text-muted)]">Revisão</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                      rev. {autoSyncState.lastManualUploadResult.revisionBefore} →{' '}
                      {autoSyncState.lastManualUploadResult.revisionAfter}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[var(--text-muted)]">
                      File ID preservado
                    </dt>
                    <dd className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-primary)]">
                      {autoSyncState.lastManualUploadResult.fileId} (0 POST)
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[var(--text-muted)]">
                      Registros no Drive
                    </dt>
                    <dd className="mt-0.5 font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                      {autoSyncState.lastManualUploadResult.remoteRecordsBefore} →{' '}
                      {autoSyncState.lastManualUploadResult.remoteRecordsAfter}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[var(--text-muted)]">
                      Novo SHA-256 verificado
                    </dt>
                    <dd className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-secondary)]">
                      {autoSyncState.lastManualUploadResult.newDataSha256}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            {autoSyncState.pendingRecovery &&
              autoSyncState.pendingRecovery.remoteSha256Status === 'verified' &&
              autoSyncState.pendingRecovery.localSummary.totalItemsCount === 0 &&
              autoSyncState.pendingRecovery.remoteSummary.totalItemsCount > 0 && (
                <div
                  aria-label="Recuperação segura do backup remoto"
                  className="space-y-3 rounded-lg border border-[var(--status-info-border)] bg-[var(--status-info-bg)] p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[var(--status-info)]">
                        Backup oficial pronto para recuperação neste navegador
                      </div>
                      <p className="mt-0.5 leading-relaxed text-[var(--text-secondary)]">
                        O arquivo{' '}
                        <span className="font-mono">
                          {autoSyncState.pendingRecovery.fileName}
                        </span>{' '}
                        foi validado com SHA-256 confirmado e este navegador está
                        vazio nas sete estruturas oficiais. A recuperação executa
                        somente leitura (<span className="font-mono">GET</span>) —
                        nenhum <span className="font-mono">PATCH</span> ou{' '}
                        <span className="font-mono">POST</span> será enviado ao
                        Google Drive.
                      </p>
                    </div>
                  </div>

                  <dl className="grid grid-cols-1 gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 sm:grid-cols-3">
                    <div>
                      <dt className="text-[11px] text-[var(--text-muted)]">
                        Dados remotos encontrados
                      </dt>
                      <dd className="mt-0.5 font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                        {autoSyncState.pendingRecovery.remoteSummary.totalItemsCount}{' '}
                        registro(s) (rev. {autoSyncState.pendingRecovery.remoteRevision})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--text-muted)]">
                        Dados locais encontrados
                      </dt>
                      <dd className="mt-0.5 font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                        {autoSyncState.pendingRecovery.localSummary.totalItemsCount}{' '}
                        registro(s) (7/7 vazias)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--text-muted)]">
                        SHA-256 remoto confirmado
                      </dt>
                      <dd className="mt-0.5 truncate font-mono text-[11px] text-[var(--status-success)]">
                        {autoSyncState.pendingRecovery.remoteDataSha256}
                      </dd>
                    </div>
                  </dl>

                  <div className="overflow-x-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    <table className="w-full border-collapse text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                          <th className="px-2.5 py-1.5 font-medium">Estrutura oficial</th>
                          <th className="px-2.5 py-1.5 text-right font-medium">Local</th>
                          <th className="px-2.5 py-1.5 text-right font-medium">Drive</th>
                          <th className="px-2.5 py-1.5 text-right font-medium">Diferença</th>
                        </tr>
                      </thead>
                      <tbody>
                        {autoSyncState.pendingRecovery.structureRows.map((row) => (
                          <tr
                            key={row.key}
                            className="border-b border-[var(--border-subtle)] last:border-b-0"
                          >
                            <td className="px-2.5 py-1.5 font-medium text-[var(--text-primary)]">
                              {row.label}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                              {row.localCount}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                              {row.remoteCount}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-[var(--status-info)]">
                              {row.delta > 0 ? `+${row.delta}` : row.delta}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        autoSyncState.recoveryInProgress ||
                        autoSyncState.inFlight ||
                        !authState.connected
                      }
                      onClick={() => {
                        void (flowController
                          ? flowController.runSafeRecovery()
                          : syncEngine.executeSafeRemoteRecovery()
                        )
                          .then((recovered) => {
                            setLocalAudit(inspectLocalProgressStorage());
                            if (recovered) {
                              if (comparativeAudit && validationResult) {
                                setComparativeAudit(
                                  auditLocalVsDriveBackup({
                                    fileId: recovered.fileId,
                                    fileName: recovered.fileName,
                                    remoteModifiedTime:
                                      recovered.remoteModifiedTime ?? undefined,
                                    remoteRawText: JSON.stringify(
                                      validationResult.envelope
                                    ),
                                    remoteParsedJson: validationResult.envelope,
                                    operationContext: {
                                      writeStatus: 'read_only_verified',
                                      completedAt: recovered.completedAt,
                                    },
                                  })
                                );
                              }
                              setFeedback({
                                type: 'success',
                                message: `Recuperação concluída: ${recovered.totalLocalRecordsAfter} registro(s) restaurado(s) e confirmado(s) por SHA-256 sem executar PATCH ou POST no Drive.`,
                              });
                            }
                          });
                      }}
                      className="ui-btn-primary"
                    >
                      {autoSyncState.recoveryInProgress ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {autoSyncState.recoveryInProgress
                          ? 'Recuperando e validando…'
                          : 'Recuperar progresso do Google Drive neste navegador'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={autoSyncState.recoveryInProgress}
                      onClick={() => syncEngine.dismissPendingRemoteRecovery()}
                      className="ui-btn-secondary"
                    >
                      <span>Decidir depois</span>
                    </button>
                  </div>
                </div>
              )}

            {(autoSyncState.recoveryInProgress ||
              (autoSyncState.recoverySteps.length > 0 &&
                !autoSyncState.recoveryResult)) && (
              <div
                aria-label="Progresso da recuperação do backup"
                className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5"
              >
                <div className="font-semibold text-[var(--text-primary)]">
                  Progresso da recuperação (somente leitura GET)
                </div>
                <ol className="space-y-1.5 text-[11px]">
                  {autoSyncState.recoverySteps.map((step) => (
                    <li
                      key={step.id}
                      className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border-subtle)] pb-1 last:border-b-0 last:pb-0"
                    >
                      <span
                        className={
                          step.status === 'error'
                            ? 'font-semibold text-[var(--status-error)]'
                            : step.status === 'done'
                            ? 'font-medium text-[var(--status-success)]'
                            : step.status === 'running'
                            ? 'font-semibold text-[var(--status-info)]'
                            : 'text-[var(--text-muted)]'
                        }
                      >
                        {step.label}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                        {step.detail ??
                          (step.status === 'running'
                            ? 'Em andamento…'
                            : step.status === 'done'
                            ? 'Concluída'
                            : step.status === 'error'
                            ? 'Interrompida'
                            : 'Aguardando')}
                      </span>
                    </li>
                  ))}
                </ol>
                {autoSyncState.recoveryError && (
                  <p
                    role="alert"
                    className="rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-2 text-[11px] text-[var(--status-error)]"
                  >
                    {autoSyncState.recoveryError}
                  </p>
                )}
              </div>
            )}

            {autoSyncState.recoveryResult &&
              autoSyncState.recoveryResult.sha256Match &&
              autoSyncState.recoveryResult.totalsMatch && (
                <div
                  aria-label="Resultado final da recuperação"
                  className="space-y-3 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]" />
                      <div>
                        <div className="font-semibold text-[var(--status-success)]">
                          Recuperação concluída
                        </div>
                        <p className="mt-0.5 leading-relaxed text-[var(--text-secondary)]">
                          As sete estruturas oficiais foram restauradas no{' '}
                          <span className="font-mono">localStorage</span>,
                          revalidadas e confirmadas com SHA-256 idêntico ao arquivo{' '}
                          <span className="font-mono">
                            {autoSyncState.recoveryResult.fileName}
                          </span>{' '}
                          (revisão {autoSyncState.recoveryResult.remoteRevision}) em{' '}
                          {formatDateTime(autoSyncState.recoveryResult.completedAt)}.
                          Nenhum <span className="font-mono">PATCH</span> ou{' '}
                          <span className="font-mono">POST</span> foi executado no
                          Google Drive.
                        </p>
                      </div>
                    </div>

                    {!autoSyncState.recoveryResult.postRecoveryCheckCompleted ? (
                      <button
                        type="button"
                        disabled={
                          autoSyncState.inFlight ||
                          busyAction !== null ||
                          !authState.connected
                        }
                        onClick={() => {
                          void syncEngine
                            .enableAutoSyncAfterRecovery()
                            .then((snap) => {
                              setFeedback({
                                type: snap.status === 'synced' ? 'success' : 'info',
                                message:
                                  snap.status === 'synced'
                                    ? 'Equivalência reconfirmada via GET (0 PATCH / 0 POST). O envio ao Google Drive permanece exclusivamente manual.'
                                    : `Verificação GET concluída (status atual: ${snap.statusLabel}). Nenhum PATCH foi enviado.`,
                              });
                            });
                        }}
                        className="ui-btn-secondary"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Reverificar equivalência via GET</span>
                      </button>
                    ) : (
                      <span className="font-medium text-[var(--status-success)]">
                        Equivalência confirmada via GET (0 PATCH · envio exclusivamente manual)
                      </span>
                    )}
                  </div>

                  <dl className="grid grid-cols-1 gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 sm:grid-cols-4">
                    <div>
                      <dt className="text-[11px] text-[var(--text-muted)]">
                        Registros locais (antes → depois)
                      </dt>
                      <dd className="mt-0.5 font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                        {autoSyncState.recoveryResult.totalLocalRecordsBefore} →{' '}
                        {autoSyncState.recoveryResult.totalLocalRecordsAfter}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--text-muted)]">
                        Registros no Drive
                      </dt>
                      <dd className="mt-0.5 font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                        {autoSyncState.recoveryResult.totalRemoteRecords}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--text-muted)]">
                        Gravações no Drive
                      </dt>
                      <dd className="mt-0.5 font-mono font-semibold text-[var(--status-success)]">
                        0 PATCH / 0 POST
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--text-muted)]">
                        SHA-256 final (local = Drive)
                      </dt>
                      <dd className="mt-0.5 truncate font-mono text-[11px] text-[var(--status-success)]">
                        {autoSyncState.recoveryResult.localDataSha256After}
                      </dd>
                    </div>
                  </dl>

                  <div className="overflow-x-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    <table className="w-full border-collapse text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                          <th className="px-2.5 py-1.5 font-medium">Estrutura oficial</th>
                          <th className="px-2.5 py-1.5 text-right font-medium">Local</th>
                          <th className="px-2.5 py-1.5 text-right font-medium">Drive</th>
                          <th className="px-2.5 py-1.5 text-right font-medium">Validação</th>
                        </tr>
                      </thead>
                      <tbody>
                        {autoSyncState.recoveryResult.structureRows.map((row) => (
                          <tr
                            key={row.key}
                            className="border-b border-[var(--border-subtle)] last:border-b-0"
                          >
                            <td className="px-2.5 py-1.5 font-medium text-[var(--text-primary)]">
                              {row.label}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                              {row.localCount}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                              {row.remoteCount}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-medium text-[var(--status-success)]">
                              {row.matches ? 'Equivalente' : 'Divergente'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

            {autoSyncState.pendingConflict && (
              <div className="space-y-3 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3.5">
                <div className="font-semibold text-[var(--status-warning)]">
                  Conflito de versão detectado — sobrescrita interrompida
                </div>
                <p className="leading-relaxed text-[var(--text-secondary)]">
                  {autoSyncState.pendingConflict.reason} Local:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {autoSyncState.pendingConflict.localSummary.totalItemsCount}{' '}
                    registro(s)
                  </strong>{' '}
                  · Drive (revisão {autoSyncState.pendingConflict.remoteRevision}
                  ):{' '}
                  <strong className="text-[var(--text-primary)]">
                    {autoSyncState.pendingConflict.remoteSummary.totalItemsCount}{' '}
                    registro(s)
                  </strong>
                  .
                </p>
                <p className="leading-relaxed text-[var(--text-primary)]">
                  {autoSyncState.pendingConflict.reconciliation.explanation}
                </p>

                {autoSyncState.pendingConflict.reconciliation.conflicts.length >
                  0 && (
                  <ul className="space-y-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-[11px]">
                    {autoSyncState.pendingConflict.reconciliation.conflicts.map(
                      (item) => (
                        <li
                          key={`${item.structure}:${item.itemKey}`}
                          className="border-b border-[var(--border-subtle)] pb-1.5 last:border-b-0 last:pb-0"
                        >
                          <div className="font-mono font-semibold text-[var(--text-primary)]">
                            {item.structure} → {item.itemKey}
                          </div>
                          <div className="text-[var(--text-secondary)]">
                            {item.reason}
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                            Local: {item.localPreview} | Drive:{' '}
                            {item.remotePreview}
                          </div>
                        </li>
                      )
                    )}
                  </ul>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {autoSyncState.pendingConflict.reconciliation.status ===
                    'merged_safely' && (
                    <button
                      type="button"
                      onClick={() =>
                        void syncEngine
                          .resolveConflictWithSafeMerge()
                          .then(() => {
                            setLocalAudit(inspectLocalProgressStorage());
                            setFeedback({
                              type: 'success',
                              message:
                                'Alterações locais e do Drive combinadas sem perdas, gravadas via PATCH e revalidadas via GET.',
                            });
                          })
                      }
                      disabled={autoSyncState.inFlight}
                      className="ui-btn-primary"
                    >
                      <GitMerge className="h-3.5 w-3.5" />
                      <span>Combinar sem perdas e sincronizar</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      syncEngine.resolveConflictKeepRemote();
                      setLocalAudit(inspectLocalProgressStorage());
                      setFeedback({
                        type: 'info',
                        message:
                          'Cópia remota do Google Drive aplicada localmente sem executar gravação no Drive.',
                      });
                    }}
                    disabled={autoSyncState.inFlight}
                    className="ui-btn-secondary"
                  >
                    <span>Manter versão do Drive</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void syncEngine.resolveConflictKeepLocal().then(() => {
                        setLocalAudit(inspectLocalProgressStorage());
                      })
                    }
                    disabled={autoSyncState.inFlight}
                    className="ui-btn-secondary"
                  >
                    <span>Enviar versão local ao Drive</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {!validationResult && !compatibilityDiagnostic ? (
          <div className="space-y-4 py-8 text-center text-sm text-[var(--text-muted)]">
            <p>
              Conecte sua conta Google, selecione{' '}
              <span className="font-mono text-[var(--text-secondary)]">
                {OFFICIAL_BACKUP_FILENAME}
              </span>{' '}
              e clique em{' '}
              <strong className="text-[var(--text-primary)]">
                Ler e validar backup
              </strong>{' '}
              para inspecionar o conteúdo e validar as sete estruturas.
            </p>
            {linkedFile?.fileId === AUTHORIZED_EMPTY_LEGACY_FILE_ID && (
              <div className="mx-auto max-w-2xl rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] p-4 text-left text-xs">
                <div className="font-semibold text-[var(--status-info)]">
                  Regularização estrutural autorizada — {OFFICIAL_BACKUP_FILENAME}
                </div>
                <p className="mt-1 leading-relaxed text-[var(--text-secondary)]">
                  Este botão executa a sequência segura completa exclusivamente no
                  File ID{' '}
                  <span className="font-mono font-semibold text-[var(--text-primary)]">
                    {AUTHORIZED_EMPTY_LEGACY_FILE_ID}
                  </span>
                  : releitura ao vivo do Drive, confirmação de 0 registros, preservação
                  de <span className="font-mono">schema</span>,{' '}
                  <span className="font-mono">version</span>,{' '}
                  <span className="font-mono">exportedAt</span> e{' '}
                  <span className="font-mono">counts</span>, adição do envelope v1 e
                  revalidação SHA-256 pós-gravação (sem alterar o localStorage).
                </p>
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => void handleExecuteAuthorizedRegularization()}
                    disabled={!authState.connected || busyAction !== null}
                    className="ui-btn-primary"
                  >
                    {busyAction === 'regularize' ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    <span>
                      Executar regularização estrutural no Drive (arquivo vazio)
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : !validationResult && compatibilityDiagnostic ? (
          <div className="mt-5 space-y-5">
            {/* Cabeçalho de proteção e botão copiar */}
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4">
              <div className="min-w-0 space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--status-warning)]">
                    Diagnóstico de compatibilidade (somente leitura — GET)
                  </span>
                  <span className="rounded border border-[var(--status-warning-border)] bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                    {compatibilityDiagnostic.errorCode}
                  </span>
                </div>
                <p className="text-[var(--text-secondary)]">
                  Formato identificado:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {compatibilityDiagnostic.detectedFormatLabel}
                  </strong>
                </p>
                <p className="text-[var(--text-muted)]">
                  Nenhuma alteração foi feita no Google Drive (sem PATCH/POST) nem no
                  localStorage deste navegador.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyDiagnosticReport()}
                className="ui-btn-secondary shrink-0"
              >
                {diagnosticReportCopied ? (
                  <Check className="h-4 w-4 text-[var(--status-success)]" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                <span>
                  {diagnosticReportCopied
                    ? 'Relatório copiado'
                    : 'Copiar relatório completo'}
                </span>
              </button>
            </div>

            {/* Metadados do envelope encontrado */}
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="ui-surface-subtle p-3">
                <div className="text-[var(--text-muted)]">Campo app / schema</div>
                <div className="mt-1 break-all font-mono font-semibold text-[var(--text-primary)]">
                  app:{' '}
                  {compatibilityDiagnostic.envelopeFields.app.present
                    ? JSON.stringify(compatibilityDiagnostic.envelopeFields.app.value)
                    : '(ausente)'}
                </div>
                <div className="mt-0.5 break-all font-mono text-[11px] text-[var(--text-muted)]">
                  schema:{' '}
                  {compatibilityDiagnostic.envelopeFields.schema.present
                    ? JSON.stringify(
                        compatibilityDiagnostic.envelopeFields.schema.value
                      )
                    : '(ausente)'}
                </div>
              </div>

              <div className="ui-surface-subtle p-3">
                <div className="text-[var(--text-muted)]">
                  schemaVersion / version / revision
                </div>
                <div className="mt-1 font-mono font-semibold text-[var(--text-primary)]">
                  schemaVersion:{' '}
                  {compatibilityDiagnostic.envelopeFields.schemaVersion.present
                    ? String(
                        compatibilityDiagnostic.envelopeFields.schemaVersion.value
                      )
                    : '(ausente)'}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                  version:{' '}
                  {compatibilityDiagnostic.envelopeFields.version.present
                    ? String(compatibilityDiagnostic.envelopeFields.version.value)
                    : '(ausente)'}{' '}
                  · revision:{' '}
                  {compatibilityDiagnostic.envelopeFields.revision.present
                    ? String(compatibilityDiagnostic.envelopeFields.revision.value)
                    : '(ausente)'}
                </div>
              </div>

              <div className="ui-surface-subtle p-3">
                <div className="text-[var(--text-muted)]">
                  updatedAt / installationId
                </div>
                <div className="mt-1 break-all font-mono text-[var(--text-primary)]">
                  updatedAt:{' '}
                  {compatibilityDiagnostic.envelopeFields.updatedAt.present
                    ? String(
                        compatibilityDiagnostic.envelopeFields.updatedAt.value
                      )
                    : compatibilityDiagnostic.envelopeFields.exportedAt.present
                    ? `(exportedAt: ${String(
                        compatibilityDiagnostic.envelopeFields.exportedAt.value
                      )})`
                    : '(ausente)'}
                </div>
                <div className="mt-0.5 break-all font-mono text-[11px] text-[var(--text-muted)]">
                  installationId:{' '}
                  {compatibilityDiagnostic.envelopeFields.installationId.present
                    ? String(
                        compatibilityDiagnostic.envelopeFields.installationId.value
                      )
                    : '(ausente)'}
                </div>
              </div>

              <div className="ui-surface-subtle p-3">
                <div className="text-[var(--text-muted)]">
                  sha256 (envelope) / bruto
                </div>
                <div className="mt-1 truncate font-mono text-[var(--text-primary)]">
                  envelope:{' '}
                  {compatibilityDiagnostic.sha256Procedure.existingEnvelopeSha256 ??
                    '(ausente)'}
                </div>
                <div
                  className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]"
                  title={compatibilityDiagnostic.rawSha256}
                >
                  bruto: {compatibilityDiagnostic.rawSha256.slice(0, 20)}… (
                  {compatibilityDiagnostic.fileSizeBytes} B)
                </div>
              </div>
            </div>

            {/* Chaves encontradas e campos extras preservados */}
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                <div className="font-semibold text-[var(--text-primary)]">
                  Chaves encontradas na raiz ({compatibilityDiagnostic.rootKeys.length})
                </div>
                <div className="mt-1 break-words font-mono text-[11px] text-[var(--text-secondary)]">
                  {compatibilityDiagnostic.rootKeys.length > 0
                    ? compatibilityDiagnostic.rootKeys.join(', ')
                    : '(nenhuma)'}
                </div>
              </div>

              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                <div className="font-semibold text-[var(--text-primary)]">
                  Chaves dentro de &quot;data&quot; (
                  {compatibilityDiagnostic.dataKeys.length})
                </div>
                <div className="mt-1 break-words font-mono text-[11px] text-[var(--text-secondary)]">
                  {compatibilityDiagnostic.dataKeys.length > 0
                    ? compatibilityDiagnostic.dataKeys.join(', ')
                    : '(bloco data ausente)'}
                </div>
              </div>
            </div>

            {/* Contagem nas 7 estruturas */}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                    <th className="py-2 pr-4 font-semibold">Estrutura esperada</th>
                    <th className="py-2 pr-4 font-semibold">Situação no arquivo</th>
                    <th className="py-2 pr-4 font-semibold">Tipo</th>
                    <th className="py-2 text-right font-semibold">Registros</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {compatibilityDiagnostic.structures.map((row) => (
                    <tr key={row.key}>
                      <td className="py-2 pr-4">
                        <div className="font-medium text-[var(--text-primary)]">
                          {row.label}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--text-muted)]">
                          data.{row.key}
                        </div>
                      </td>
                      <td className="py-2 pr-4">
                        <span
                          className={`font-semibold ${
                            row.compatible
                              ? 'text-[var(--status-success)]'
                              : 'text-[var(--status-error)]'
                          }`}
                        >
                          {row.compatible
                            ? 'Presente e compatível'
                            : row.present
                            ? `Tipo inválido (${row.actualType})`
                            : 'Ausente'}
                        </span>
                      </td>
                      <td className="py-2 pr-4 font-mono text-[var(--text-muted)]">
                        {row.actualType} (esperado: {row.expectedType})
                      </td>
                      <td className="py-2 text-right font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                        {row.count !== null ? row.count : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Incompatibilidades e proposta de migração (somente leitura) */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 text-xs">
                <h3 className="font-semibold text-[var(--status-error)]">
                  Campos ausentes ou incompatíveis (
                  {compatibilityDiagnostic.issues.length})
                </h3>
                <ul className="mt-2.5 space-y-2">
                  {compatibilityDiagnostic.issues.map((iss, idx) => (
                    <li
                      key={`${iss.field}-${idx}`}
                      className="rounded-lg border border-[var(--status-error-border)] bg-white/90 p-2.5"
                    >
                      <div className="font-mono font-semibold text-[var(--text-primary)]">
                        {iss.field}{' '}
                        <span className="text-[11px] font-normal text-[var(--text-muted)]">
                          (encontrado: {iss.found} · esperado: {iss.expected})
                        </span>
                      </div>
                      <div className="mt-1 text-[var(--text-secondary)]">
                        {iss.detail}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] p-4 text-xs">
                <h3 className="font-semibold text-[var(--status-info)]">
                  Proposta de migração (aguardando autorização)
                </h3>
                <p className="mt-1.5 leading-relaxed text-[var(--text-secondary)]">
                  {compatibilityDiagnostic.migrationProposal.summary}
                </p>
                <ul className="mt-2.5 space-y-1.5">
                  {compatibilityDiagnostic.migrationProposal.proposedPatches.map(
                    (patch, idx) => (
                      <li
                        key={`${patch.field}-${idx}`}
                        className="rounded-lg border border-[var(--status-info-border)] bg-white/90 px-2.5 py-2"
                      >
                        <div className="font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                          [{patch.action}] {patch.field} → {patch.valuePreview}
                        </div>
                        <div className="mt-0.5 text-[var(--text-secondary)]">
                          {patch.rationale}
                        </div>
                      </li>
                    )
                  )}
                </ul>
                <div className="mt-3 rounded-lg border border-[var(--status-info-border)] bg-white/90 p-2.5">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Recálculo de SHA-256
                  </div>
                  <ol className="mt-1 space-y-1 text-[11px] text-[var(--text-secondary)]">
                    {compatibilityDiagnostic.sha256Procedure.steps.map(
                      (step, idx) => (
                        <li key={idx}>{step}</li>
                      )
                    )}
                  </ol>
                </div>
              </div>
            </div>

            {linkedFile?.fileId === AUTHORIZED_EMPTY_LEGACY_FILE_ID && (
              <div className="rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h3 className="font-semibold text-[var(--status-info)]">
                      Regularização estrutural autorizada — {OFFICIAL_BACKUP_FILENAME}
                    </h3>
                    <p className="text-[var(--text-secondary)]">
                      Atualiza somente este arquivo ({AUTHORIZED_EMPTY_LEGACY_FILE_ID})
                      para <span className="font-mono">app: &quot;central-de-provas&quot;</span>,{' '}
                      <span className="font-mono">schemaVersion: 1</span>,{' '}
                      <span className="font-mono">revision: 1</span>,{' '}
                      <span className="font-mono">installationId: &quot;legacy-import&quot;</span>,{' '}
                      <span className="font-mono">studiesMap</span> preservado e coleções
                      ausentes (<span className="font-mono">simuladoAttempts</span>,{' '}
                      <span className="font-mono">cesgranrio14StudyMap</span>) vazias com
                      SHA-256 oficial, sem alterar o localStorage.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleExecuteAuthorizedRegularization()}
                    disabled={
                      !authState.connected ||
                      compatibilityDiagnostic.totalRecognizedRecords !== 0 ||
                      busyAction !== null
                    }
                    className="ui-btn-primary shrink-0"
                  >
                    {busyAction === 'regularize' ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    <span>Executar regularização autorizada no Drive</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : validationResult ? (
          <div className="mt-5 space-y-6">
            {/* Metadados do arquivo e envelope */}
            <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="ui-surface-subtle p-3.5">
                <div className="text-[var(--text-muted)]">Identificação</div>
                <div className="mt-1 font-mono font-semibold text-[var(--text-primary)]">
                  {validationResult.envelope.app} · v{validationResult.envelope.schemaVersion}
                </div>
                <div className="mt-0.5 text-[var(--text-muted)] tabular-nums">
                  Revisão {validationResult.envelope.revision}
                </div>
              </div>

              <div className="ui-surface-subtle p-3.5">
                <div className="text-[var(--text-muted)]">Integridade SHA-256</div>
                <div
                  className={`mt-1 font-semibold ${
                    validationResult.sha256Status === 'verified'
                      ? 'text-[var(--status-success)]'
                      : 'text-[var(--status-warning)]'
                  }`}
                >
                  {validationResult.sha256Status === 'verified'
                    ? 'Hash SHA-256 verificado'
                    : 'Hash ausente no arquivo'}
                </div>
                <div
                  className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]"
                  title={validationResult.computedSha256}
                >
                  {validationResult.computedSha256.slice(0, 20)}…
                </div>
              </div>

              <div className="ui-surface-subtle p-3.5">
                <div className="text-[var(--text-muted)]">Modificado no Drive</div>
                <div className="mt-1 font-medium text-[var(--text-primary)] tabular-nums">
                  {formatDateTime(remoteMeta?.modifiedTime)}
                </div>
                <div className="mt-0.5 text-[var(--text-muted)] tabular-nums">
                  Tamanho: {formatBytes(remoteMeta?.size)}
                </div>
              </div>

              <div className="ui-surface-subtle p-3.5">
                <div className="text-[var(--text-muted)]">Total consolidado</div>
                <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)] tabular-nums">
                  {validationResult.summary.totalItemsCount} registro(s)
                </div>
                <div className="mt-0.5 text-[var(--text-muted)]">
                  7 estruturas validadas
                </div>
              </div>
            </div>

            {validationResult.warnings.length > 0 && (
              <div className="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3.5 py-2.5 text-xs text-[var(--status-warning)]">
                {validationResult.warnings.join(' ')}
              </div>
            )}

            {/* Tabela das 7 estruturas */}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                    <th className="py-2.5 pr-4 font-semibold">Estrutura no JSON</th>
                    <th className="py-2.5 pr-4 font-semibold">Chave correspondente</th>
                    <th className="py-2.5 text-right font-semibold">Registros</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {structureRows.map((row) => (
                    <tr key={row.key} className="hover:bg-[var(--bg-surface-hover)]">
                      <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)]">
                        {row.label}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-[var(--text-muted)]">
                        {row.storageKey}
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                        {row.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {regularizationResult && (
              <div className="rounded-xl border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--status-success-border)] pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--status-success)]">
                      Relatório obrigatório — Regularização concluída e revalidada
                    </h3>
                    <p className="mt-0.5 text-[var(--text-secondary)]">
                      Arquivo{' '}
                      <span className="font-mono font-semibold">
                        {regularizationResult.fileName}
                      </span>{' '}
                      (ID{' '}
                      <span className="font-mono">
                        {regularizationResult.fileId}
                      </span>
                      ) atualizado e verificado via GET em{' '}
                      {formatDateTime(regularizationResult.completedAt)}.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyRegularizationReport()}
                    className="ui-btn-secondary shrink-0"
                  >
                    {regularizationReportCopied ? (
                      <Check className="h-4 w-4 text-[var(--status-success)]" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    <span>
                      {regularizationReportCopied
                        ? 'Tabela copiada'
                        : 'Copiar tabela do relatório'}
                    </span>
                  </button>
                </div>

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--status-success-border)] text-[var(--text-muted)]">
                        <th className="py-2 pr-4 font-semibold">Verificação</th>
                        <th className="py-2 font-semibold">Resultado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--status-success-border)]/50">
                      {regularizationResult.reportRows.map((row) => (
                        <tr key={row.check}>
                          <td className="py-2 pr-4 font-medium text-[var(--text-primary)]">
                            {row.check}
                          </td>
                          <td className="py-2 break-all font-mono text-[var(--text-primary)]">
                            {row.result}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </section>

      {/* Auditoria comparativa: Dados locais (localStorage) × Google Drive (somente leitura) */}
      <section
        aria-label="Auditoria comparativa entre dados locais e Google Drive"
        className="ui-card p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h2 className="ui-section-title">
              Auditoria comparativa — Dados locais (localStorage) × Google Drive
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {stageCopy.comparativeSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRefreshLocalAudit}
              disabled={busyAction !== null}
              className="ui-btn-secondary"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Atualizar leitura local</span>
            </button>

            <button
              type="button"
              onClick={() => void handleReadAndValidate()}
              disabled={
                !authState.connected || !linkedFile?.fileId || busyAction !== null
              }
              className="ui-btn-primary"
            >
              {busyAction === 'read' ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <FileCheck2 className="h-4 w-4" />
              )}
              <span>Comparar local × Drive (GET)</span>
            </button>

            {comparativeAudit && (
              <button
                type="button"
                onClick={() => void handleCopyComparativeAudit()}
                className="ui-btn-secondary"
              >
                {comparativeAuditCopied ? (
                  <Check className="h-4 w-4 text-[var(--status-success)]" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                <span>
                  {comparativeAuditCopied
                    ? 'Relatório copiado'
                    : 'Copiar relatório comparativo'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Métricas consolidadas */}
        <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="ui-surface-subtle p-3.5">
            <div className="text-[var(--text-muted)]">
              Chaves localStorage existentes (7 auditadas)
            </div>
            <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)] tabular-nums">
              {comparativeAudit
                ? comparativeAudit.existingLocalStorageKeyCount
                : localAudit.existingKeyCount}{' '}
              / 7
            </div>
            <div className="mt-0.5 text-[var(--text-muted)]">
              Preferência de menu excluída
            </div>
          </div>

          <div className="ui-surface-subtle p-3.5">
            <div className="text-[var(--text-muted)]">Total de registros locais</div>
            <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)] tabular-nums">
              {comparativeAudit
                ? comparativeAudit.totalLocalRecords
                : localAudit.totalRecords}{' '}
              registro(s)
            </div>
            <div className="mt-0.5 text-[var(--text-muted)]">
              Somente leitura do navegador
            </div>
          </div>

          <div className="ui-surface-subtle p-3.5">
            <div className="text-[var(--text-muted)]">
              Total de registros no Drive
            </div>
            <div className="mt-1 font-mono text-base font-bold text-[var(--text-primary)] tabular-nums">
              {comparativeAudit
                ? `${comparativeAudit.totalRemoteRecords} registro(s)`
                : 'Aguardando leitura GET'}
            </div>
            <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]">
              {linkedFile ? `ID: ${linkedFile.fileId}` : 'Nenhum arquivo vinculado'}
            </div>
          </div>

          <div className="ui-surface-subtle p-3.5">
            <div className="text-[var(--text-muted)]">
              Última modificação no Drive
            </div>
            <div className="mt-1 font-medium text-[var(--text-primary)] tabular-nums">
              {comparativeAudit
                ? formatDateTime(comparativeAudit.remoteModifiedTime ?? undefined)
                : remoteMeta?.modifiedTime
                ? formatDateTime(remoteMeta.modifiedTime)
                : 'Aguardando leitura GET'}
            </div>
            <div className="mt-0.5 text-[var(--text-muted)] tabular-nums">
              {comparativeAudit
                ? `Tamanho: ${formatBytes(String(comparativeAudit.remoteFileSizeBytes))}`
                : stageCopy.writeStatusLabel}
            </div>
          </div>
        </div>

        {/* Tabela comparativa das 7 estruturas */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <th className="py-2.5 pr-4 font-semibold">Estrutura / Chave</th>
                <th className="py-2.5 pr-4 font-semibold">Estado Local</th>
                <th className="py-2.5 pr-4 text-right font-semibold">Qtd. Local</th>
                <th className="py-2.5 pr-4 font-semibold">Estado Drive</th>
                <th className="py-2.5 pr-4 text-right font-semibold">Qtd. Drive</th>
                <th className="py-2.5 pr-4 font-semibold">Dados apenas locais</th>
                <th className="py-2.5 font-semibold">Dados apenas no Drive</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(comparativeAudit
                ? comparativeAudit.rows
                : localAudit.rows.map((r) => ({
                    ...r,
                    localKeyExists: r.keyExists,
                    localState: r.state as StructurePresenceState,
                    remoteState: null as StructurePresenceState | null,
                    localCount: r.count,
                    remoteCount: null as number | null,
                    localOnlyCount: 0,
                    remoteOnlyCount: 0,
                    divergentCount: 0,
                    hasLocalOnlyData: false,
                    hasRemoteOnlyData: false,
                  }))
              ).map((row) => (
                <tr key={row.key} className="hover:bg-[var(--bg-surface-hover)]">
                  <td className="py-2.5 pr-4">
                    <div className="font-medium text-[var(--text-primary)]">
                      {row.label}
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)]">
                      {row.storageKey}
                    </div>
                  </td>
                  <td className="py-2.5 pr-4 font-mono">
                    <span
                      className={
                        row.localState === 'preenchida'
                          ? 'font-semibold text-[var(--status-success)]'
                          : row.localState === 'invalida'
                          ? 'font-semibold text-[var(--status-error)]'
                          : 'text-[var(--text-muted)]'
                      }
                    >
                      {row.localState}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                    {row.localCount}
                  </td>
                  <td className="py-2.5 pr-4 font-mono">
                    {row.remoteState ? (
                      <span
                        className={
                          row.remoteState === 'preenchida'
                            ? 'font-semibold text-[var(--status-success)]'
                            : row.remoteState === 'invalida'
                            ? 'font-semibold text-[var(--status-error)]'
                            : row.remoteState === 'ausente'
                            ? 'font-semibold text-[var(--status-warning)]'
                            : 'text-[var(--text-muted)]'
                        }
                      >
                        {row.remoteState}
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                    {row.remoteCount !== null ? row.remoteCount : '—'}
                  </td>
                  <td className="py-2.5 pr-4">
                    {row.remoteState ? (
                      row.hasLocalOnlyData ? (
                        <span className="font-semibold text-[var(--status-warning)]">
                          Sim ({row.localOnlyCount + row.divergentCount})
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">Não</span>
                      )
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                  <td className="py-2.5">
                    {row.remoteState ? (
                      row.hasRemoteOnlyData ? (
                        <span className="font-semibold text-[var(--status-info)]">
                          Sim ({row.remoteOnlyCount + row.divergentCount})
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">Não</span>
                      )
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Conclusão e recomendação segura */}
        {comparativeAudit && (
          <div
            className={`mt-4 rounded-xl border p-4 text-xs ${
              comparativeAudit.hasLocalDataToPreserve &&
              comparativeAudit.remoteIsEmpty
                ? 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]'
                : 'border-[var(--status-info-border)] bg-[var(--status-info-bg)]'
            }`}
          >
            <div className="font-semibold text-[var(--text-primary)]">
              {comparativeAudit.conclusionTitle}
            </div>
            <p className="mt-1 leading-relaxed text-[var(--text-secondary)]">
              {comparativeAudit.conclusionDetail}
            </p>
            <p className="mt-2 leading-relaxed font-medium text-[var(--text-primary)]">
              Recomendação segura: {comparativeAudit.safeRecommendation}
            </p>
            <p className="mt-2 text-[11px] text-[var(--text-muted)]">
              {comparativeAudit.operationStatusNote}
            </p>
          </div>
        )}
      </section>

      {/* Card 4: Regularização opcional do nome de backup antigo no Drive */}
      <section className="ui-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h2 className="ui-section-title">
              4. Regularizar nome de backup antigo no Google Drive
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Localiza um arquivo JSON antigo pelo Google Picker, inspeciona metadados e
              hash SHA-256 original, verifica duplicidades e só renomeia o campo{' '}
              <code className="rounded bg-[var(--bg-surface-subtle)] px-1 py-0.5 font-mono">
                name
              </code>{' '}
              via{' '}
              <code className="rounded bg-[var(--bg-surface-subtle)] px-1 py-0.5 font-mono">
                PATCH
              </code>{' '}
              após sua confirmação explícita.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleSelectLegacyBackupForRename()}
            disabled={!authState.connected || !pickerConfigured || busyAction !== null}
            className="ui-btn-secondary"
          >
            {busyAction === 'legacy-inspect' ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <FolderSearch className="h-4 w-4" />
            )}
            <span>Localizar backup antigo no Drive</span>
          </button>
        </div>

        {!renameCandidate && !renameResult && (
          <div className="py-6 text-xs leading-relaxed text-[var(--text-muted)]">
            Use esta ferramenta apenas se o seu backup no Google Drive ainda estiver com
            um nome antigo. Nenhuma alteração é feita sem confirmação prévia: o conteúdo
            JSON, permissões e File ID originais são integralmente preservados.
          </div>
        )}

        {renameCandidate && (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Inspeção prévia do arquivo selecionado (nenhuma alteração aplicada)
                </h3>
                <span className="font-mono text-xs text-[var(--text-muted)]">
                  Inspecionado em {formatDateTime(renameCandidate.inspectedAt)}
                </span>
              </div>

              <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <dt className="text-[var(--text-muted)]">Nome atual no Drive</dt>
                  <dd className="mt-1 break-all font-mono font-semibold text-[var(--text-primary)]">
                    {renameCandidate.metadata.name}
                  </dd>
                </div>

                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <dt className="text-[var(--text-muted)]">Novo nome oficial</dt>
                  <dd className="mt-1 flex items-center gap-1.5 break-all font-mono font-semibold text-[var(--status-success)]">
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                    <span>{OFFICIAL_BACKUP_FILENAME}</span>
                  </dd>
                </div>

                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <dt className="text-[var(--text-muted)]">File ID original (preservado)</dt>
                  <dd className="mt-1 break-all font-mono text-[var(--text-secondary)]">
                    {renameCandidate.metadata.id}
                  </dd>
                </div>

                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <dt className="text-[var(--text-muted)]">Tamanho / Tipo MIME</dt>
                  <dd className="mt-1 font-mono text-[var(--text-secondary)]">
                    {formatBytes(renameCandidate.metadata.size)} ·{' '}
                    {renameCandidate.metadata.mimeType || 'Não informado'}
                  </dd>
                </div>

                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <dt className="text-[var(--text-muted)]">Última modificação no Drive</dt>
                  <dd className="mt-1 font-medium text-[var(--text-primary)] tabular-nums">
                    {formatDateTime(renameCandidate.metadata.modifiedTime)}
                  </dd>
                </div>

                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <dt className="text-[var(--text-muted)]">
                    SHA-256 do conteúdo JSON original
                  </dt>
                  <dd
                    className="mt-1 truncate font-mono text-[11px] text-[var(--text-secondary)]"
                    title={renameCandidate.rawSha256}
                  >
                    {renameCandidate.rawSha256}
                  </dd>
                </div>
              </dl>

              {renameCandidate.validationSummary ? (
                <div className="mt-3 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-2 text-xs text-[var(--status-success)]">
                  Estrutura Central de Provas validada antes da renomeação:{' '}
                  <strong>{renameCandidate.validationSummary.totalItemsCount}</strong>{' '}
                  registro(s) distribuídos nas 7 coleções.
                </div>
              ) : (
                <div className="mt-3 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning)]">
                  O arquivo é um JSON válido, mas não corresponde ao envelope v1 atual.
                  A renomeação preserva o conteúdo exatamente como está, byte a byte.
                </div>
              )}

              {/* Verificação de existência prévia do nome oficial */}
              {renameCandidate.existingOfficialMatches.length === 0 ? (
                <div className="mt-3 rounded-lg border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-3 py-2 text-xs text-[var(--status-info)]">
                  Nenhum outro arquivo chamado{' '}
                  <span className="font-mono font-semibold">{OFFICIAL_BACKUP_FILENAME}</span>{' '}
                  foi localizado no escopo atual.
                </div>
              ) : (
                <div className="mt-3 space-y-2 rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-3 text-xs text-[var(--status-error)]">
                  <p className="font-semibold">
                    Operação interrompida para confirmação: já existe(m){' '}
                    {renameCandidate.existingOfficialMatches.length} arquivo(s) com o nome{' '}
                    <span className="font-mono">{OFFICIAL_BACKUP_FILENAME}</span> no Drive:
                  </p>
                  <ul className="space-y-1.5">
                    {renameCandidate.existingOfficialMatches.map((match) => (
                      <li
                        key={match.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--status-error-border)] bg-white/90 px-2.5 py-2 text-[var(--text-primary)]"
                      >
                        <div className="min-w-0 font-mono text-[11px]">
                          <span className="font-semibold">{match.name}</span> · ID:{' '}
                          {match.id} · {formatBytes(match.size)} · Modificado em{' '}
                          {formatDateTime(match.modifiedTime)}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleLinkExistingOfficialCandidate(match)}
                          className="ui-btn-secondary shrink-0"
                        >
                          <span>Usar este arquivo oficial</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <label className="mt-2 flex cursor-pointer items-start gap-2 pt-1 text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={conflictConfirmed}
                      onChange={(e) => setConflictConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[var(--brand-primary)]"
                    />
                    <span>
                      Confirmo que verifiquei os candidatos acima e ainda assim quero
                      renomear o arquivo selecionado ({renameCandidate.metadata.id}) para{' '}
                      <span className="font-mono">{OFFICIAL_BACKUP_FILENAME}</span>.
                    </span>
                  </label>
                </div>
              )}

              {renameCandidate.alreadyOfficialName ? (
                <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-[var(--border-subtle)] pt-4">
                  <button
                    type="button"
                    onClick={() =>
                      handleLinkExistingOfficialCandidate(renameCandidate.metadata)
                    }
                    className="ui-btn-primary"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Apenas vincular este File ID</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelRename}
                    className="ui-btn-secondary"
                  >
                    <span>Fechar</span>
                  </button>
                </div>
              ) : (
                <div className="mt-4 space-y-3 border-t border-[var(--border-subtle)] pt-4">
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={renameConfirmed}
                      onChange={(e) => setRenameConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[var(--brand-primary)]"
                    />
                    <span>
                      Confirmo que o arquivo acima ({renameCandidate.metadata.name}) é o
                      backup correto e autorizo executar somente{' '}
                      <code className="rounded bg-white px-1 py-0.5 font-mono">
                        PATCH /drive/v3/files/{renameCandidate.metadata.id}
                      </code>{' '}
                      alterando apenas o campo{' '}
                      <code className="rounded bg-white px-1 py-0.5 font-mono">name</code>{' '}
                      para{' '}
                      <span className="font-mono font-semibold">
                        {OFFICIAL_BACKUP_FILENAME}
                      </span>
                      , sem alterar o conteúdo JSON.
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleConfirmRename()}
                      disabled={
                        !renameConfirmed ||
                        (renameCandidate.existingOfficialMatches.length > 0 &&
                          !conflictConfirmed) ||
                        busyAction !== null
                      }
                      className="ui-btn-primary"
                    >
                      {busyAction === 'rename' ? (
                        <RefreshCw className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      <span>
                        Confirmar renomeação para {OFFICIAL_BACKUP_FILENAME}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCancelRename}
                      disabled={busyAction !== null}
                      className="ui-btn-secondary"
                    >
                      <span>Cancelar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {renameResult && (
          <div className="mt-5 rounded-xl border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--status-success-border)] pb-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-[var(--status-success)]" />
                <h3 className="text-sm font-semibold text-[var(--status-success)]">
                  Regularização concluída e verificada pós-renomeação
                </h3>
              </div>
              <span className="font-mono text-xs text-[var(--text-secondary)]">
                {formatDateTime(renameResult.completedAt)}
              </span>
            </div>

            <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-lg border border-[var(--status-success-border)] bg-white p-3">
                <dt className="text-[var(--text-muted)]">Nome antigo → Nome novo</dt>
                <dd className="mt-1 break-all font-mono text-[var(--text-primary)]">
                  <span className="line-through opacity-75">{renameResult.oldName}</span>{' '}
                  →{' '}
                  <strong className="text-[var(--status-success)]">
                    {renameResult.newName}
                  </strong>
                </dd>
              </div>

              <div className="rounded-lg border border-[var(--status-success-border)] bg-white p-3">
                <dt className="text-[var(--text-muted)]">File ID antes e depois</dt>
                <dd className="mt-1 break-all font-mono text-[var(--text-primary)]">
                  {renameResult.fileIdBefore} (
                  {renameResult.fileIdBefore === renameResult.fileIdAfter
                    ? 'idêntico'
                    : 'divergente'}
                  )
                </dd>
              </div>

              <div className="rounded-lg border border-[var(--status-success-border)] bg-white p-3">
                <dt className="text-[var(--text-muted)]">Integridade do conteúdo JSON</dt>
                <dd className="mt-1 font-semibold text-[var(--status-success)]">
                  {renameResult.contentIdentical
                    ? 'Conteúdo 100% idêntico (SHA-256 conferido)'
                    : 'Divergência detectada'}
                </dd>
                <dd
                  className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]"
                  title={renameResult.afterRawSha256}
                >
                  SHA-256: {renameResult.afterRawSha256}
                </dd>
              </div>
            </dl>

            <p className="mt-3 text-xs text-[var(--text-secondary)]">
              Leitura posterior ao PATCH:{' '}
              {renameResult.afterValidation
                ? `arquivo "${renameResult.afterValidation.fileName}" relido e validado (${renameResult.afterValidation.summary.totalItemsCount} registro(s) nas 7 estruturas). Vínculo local atualizado para o mesmo File ID.`
                : `arquivo "${renameResult.newName}" relido com sucesso e vínculo local atualizado para o mesmo File ID.`}
            </p>
          </div>
        )}
      </section>

      {/* Diagnóstico temporário de origem OAuth (erro 400: origin_mismatch) */}
      <section
        aria-label="Diagnóstico temporário de origem OAuth"
        className="ui-card border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h2 className="ui-section-title">
              Diagnóstico temporário — Origem OAuth (origin_mismatch)
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Compare a origem real abaixo com as Origens JavaScript autorizadas do
              OAuth Client ID no Google Cloud Console.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyOrigin()}
            className="ui-btn-secondary shrink-0"
          >
            {originCopied ? (
              <Check className="h-4 w-4 text-[var(--status-success)]" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            <span>{originCopied ? 'Origem copiada' : 'Copiar origem'}</span>
          </button>
        </div>

        <dl className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <dt className="text-[var(--text-muted)]">window.location.origin</dt>
            <dd className="mt-1 break-all font-mono font-semibold text-[var(--text-primary)]">
              {runtimeOrigin}
            </dd>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <dt className="text-[var(--text-muted)]">OAuth Client ID (parcial)</dt>
            <dd className="mt-1 break-all font-mono font-semibold text-[var(--text-primary)]">
              {maskedClientId}
            </dd>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <dt className="text-[var(--text-muted)]">window.location.hostname</dt>
            <dd className="mt-1 break-all font-mono text-[var(--text-secondary)]">
              {runtimeHostname}
            </dd>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <dt className="text-[var(--text-muted)]">window.location.protocol</dt>
            <dd className="mt-1 font-mono text-[var(--text-secondary)]">
              {runtimeProtocol}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
