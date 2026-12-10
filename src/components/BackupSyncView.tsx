import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  FileCheck2,
  History,
  Link2,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type { Auth, User } from 'firebase/auth';
import type { QuestionRecord } from '../types/exam';
import type {
  BackupSyncData,
  BackupSyncMetadata,
  BackupSyncState,
  PreservedBackupFields,
} from '../services/backupSync/types';
import {
  hashBackupData,
} from '../services/backupSync/schema';
import {
  listSafetySnapshots,
  readPreservedFields,
  readSafetySnapshot,
  readSyncMetadata,
  savePreservedFields,
  saveSafetySnapshot,
  type SafetySnapshotSummary,
  writeSyncMetadata,
} from '../services/backupSync/backupStore';
import {
  DriveApiError,
  OFFICIAL_BACKUP_FILENAME,
} from '../services/backupSync/driveApi';
import {
  disconnectFirebaseUser,
  getCentralFirebaseAuth,
  getFirebaseMissingConfig,
  isFirebaseConfigured,
  signInWithGoogle,
  subscribeToCentralAuth,
} from '../services/backupSync/firebaseClient';
import {
  clearDriveAccessToken,
  getDriveTokenExpiry,
  getValidDriveAccessToken,
  hasGoogleDriveOAuthConfig,
  requestDriveAccessToken,
} from '../services/backupSync/googleIdentity';
import {
  hasGoogleDrivePickerConfig,
  pickOfficialBackupFile,
} from '../services/backupSync/googlePicker';
import {
  deriveBackupUiControls,
  deriveSyncStateAfterAuthChange,
} from '../services/backupSync/uiStateMachine';
import {
  classifyBackupState,
  isBackupDataEmpty,
  mergePreservedFields,
  type SyncClassification,
} from '../services/backupSync/syncEngine';
import {
  BACKUP_AUTOSAVE_ENABLED,
  BACKUP_AUTOSAVE_INTERVAL_MS,
  buildUpdatedMetadata,
  confirmPendingFileLink,
  createOrLinkOfficialBackupFile,
  executeSyncCycle,
  preparePendingFileLink,
  prepareSafeMerge,
  readRemoteSnapshot,
  writeBackupToDriveWithGuard,
  type PendingLinkCandidate,
  type PendingLinkDecision,
  type RemoteBackupSnapshot,
} from '../services/backupSync/syncController';

const AUTOSAVE_INTERVAL_MS = BACKUP_AUTOSAVE_INTERVAL_MS;
/**
 * Desativado temporariamente para a homologação inicial.
 * Para reativar o autosave de 20 minutos posteriormente mediante autorização, altere BACKUP_AUTOSAVE_ENABLED para true.
 */
const AUTOSAVE_ENABLED = BACKUP_AUTOSAVE_ENABLED;

export interface BackupSyncInitialViewState {
  authAvailable?: boolean;
  authLoading?: boolean;
  userEmail?: string | null;
  driveAuthorized?: boolean;
  metadata?: BackupSyncMetadata;
  busyLabel?: string;
  syncState?: BackupSyncState;
  isOnline?: boolean;
  hasPendingLink?: boolean;
}

interface BackupSyncViewProps {
  data: BackupSyncData;
  baseQuestions: QuestionRecord[];
  onApplyData: (
    data: BackupSyncData,
    fields: PreservedBackupFields,
    reason: string,
    remoteDocument?: unknown,
    options?: { skipConfirm?: boolean }
  ) => Promise<boolean>;
  onExportManual: () => void;
  onImportManual: () => void;
  initialViewState?: BackupSyncInitialViewState;
}

interface PendingConfirmation {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

const STATE_LABELS: Record<BackupSyncState, string> = {
  not_connected: 'NÃO CONECTADO',
  drive_not_authorized: 'DRIVE NÃO AUTORIZADO',
  not_linked: 'NÃO VINCULADO',
  in_sync: 'SINCRONIZADO',
  local_ahead: 'SINCRONIZAÇÃO PENDENTE',
  remote_ahead: 'ATUALIZAÇÃO DISPONÍVEL',
  conflict: 'CONFLITO DETECTADO',
  syncing: 'SINCRONIZANDO',
  offline: 'OFFLINE',
  authorization_expired: 'AUTORIZAÇÃO EXPIRADA',
  error: 'ERRO',
};

function formatDate(value: string | null): string {
  if (!value) return 'Ainda não sincronizado';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Data indisponível';
  return date.toLocaleString('pt-BR');
}

function createEmptyPreservedFields(): PreservedBackupFields {
  return { data: {}, envelope: {} };
}

function countData(data: BackupSyncData): number {
  return (
    data.customQuestions.length +
    data.studentAttempts.length +
    data.simuladoAttempts.length +
    Object.keys(data.performanceMap).length +
    Object.keys(data.reasoningOverrides).length +
    Object.keys(data.studiesMap).length +
    Object.keys(data.cesgranrio14StudyMap).length
  );
}

export const BackupSyncView: React.FC<BackupSyncViewProps> = ({
  data,
  baseQuestions,
  onApplyData,
  onExportManual,
  onImportManual,
  initialViewState,
}) => {
  const [auth, setAuth] = useState<Auth | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [testUserEmail, setTestUserEmail] = useState<string | null>(
    () => initialViewState?.userEmail ?? null
  );
  const [authAvailableOverride] = useState<boolean | undefined>(
    () => initialViewState?.authAvailable
  );
  const [authLoading, setAuthLoading] = useState<boolean>(
    () => initialViewState?.authLoading ?? true
  );
  const [driveAuthorized, setDriveAuthorized] = useState<boolean>(
    () => initialViewState?.driveAuthorized ?? false
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    initialViewState?.isOnline !== undefined
      ? initialViewState.isOnline
      : typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
        ? navigator.onLine
        : true
  );
  const [metadata, setMetadata] = useState<BackupSyncMetadata>(() =>
    initialViewState?.metadata ?? readSyncMetadata()
  );
  const [preservedFields, setPreservedFields] =
    useState<PreservedBackupFields>(createEmptyPreservedFields);
  const [remote, setRemote] = useState<RemoteBackupSnapshot | null>(null);
  const [localHash, setLocalHash] = useState('');
  const [syncState, setSyncState] = useState<BackupSyncState>(() => {
    if (initialViewState?.syncState) return initialViewState.syncState;
    return deriveSyncStateAfterAuthChange({
      previousState: 'not_connected',
      isAuthenticated: Boolean(initialViewState?.userEmail),
      driveAuthorized: Boolean(initialViewState?.driveAuthorized),
      fileId: initialViewState?.metadata?.fileId ?? null,
      isOnline: initialViewState?.isOnline ?? true,
    });
  });
  const [message, setMessage] = useState('');
  const [busyLabel, setBusyLabel] = useState(() => initialViewState?.busyLabel ?? '');
  const [nextAutoSyncAt, setNextAutoSyncAt] = useState<number | null>(null);
  const [safetySnapshots, setSafetySnapshots] = useState<SafetySnapshotSummary[]>([]);
  const [snapshotMessage, setSnapshotMessage] = useState('');
  const [loadingSnapshots, setLoadingSnapshots] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [pendingLink, setPendingLink] = useState<PendingLinkCandidate | null>(null);

  const busyRef = useRef(false);
  const syncNowRef = useRef<(automatic?: boolean) => Promise<void>>(async () => {});
  const hasPendingChangesRef = useRef(false);
  const metadataFileIdRef = useRef<string | null>(metadata.fileId);
  const onlineRef = useRef<boolean>(isOnline);

  const isAuthenticated = Boolean(user || testUserEmail);
  const connectedEmail = user?.email || testUserEmail || null;

  useEffect(() => {
    metadataFileIdRef.current = metadata.fileId;
  }, [metadata.fileId]);

  useEffect(() => {
    onlineRef.current = isOnline;
  }, [isOnline]);

  const refreshSafetySnapshots = useCallback(async () => {
    setLoadingSnapshots(true);
    try {
      setSafetySnapshots(await listSafetySnapshots());
      setSnapshotMessage('');
    } catch (error) {
      setSnapshotMessage(
        error instanceof Error ? error.message : 'Não foi possível ler os snapshots locais.'
      );
    } finally {
      setLoadingSnapshots(false);
    }
  }, []);

  useEffect(() => {
    void refreshSafetySnapshots();
    window.addEventListener('backup-snapshot-saved', refreshSafetySnapshots);
    return () => window.removeEventListener('backup-snapshot-saved', refreshSafetySnapshots);
  }, [refreshSafetySnapshots]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setSyncState((prev) => {
        if (prev !== 'offline') return prev;
        return deriveSyncStateAfterAuthChange({
          previousState: prev,
          isAuthenticated,
          driveAuthorized,
          fileId: metadata.fileId,
          isOnline: true,
          hasPendingChanges: hasPendingChangesRef.current,
        });
      });
      setMessage((prev) =>
        prev.includes('Sem conexão')
          ? 'Conexão restabelecida. Clique em "Sincronizar agora" quando desejar enviar.'
          : prev
      );
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncState('offline');
      setMessage('Sem conexão. As alterações continuam salvas neste navegador.');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [driveAuthorized, isAuthenticated, metadata.fileId]);

  const missingFirebaseConfig = useMemo(() => getFirebaseMissingConfig(), []);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    if (!isFirebaseConfigured()) {
      setAuthLoading(false);
      return () => {
        active = false;
      };
    }
    void getCentralFirebaseAuth()
      .then(async (instance) => {
        if (!active) return;
        setAuth(instance);
        const stopListening = await subscribeToCentralAuth(
          instance,
          (nextUser) => {
            if (!active) return;
            setUser(nextUser);
            if (!nextUser) {
              setTestUserEmail(null);
              clearDriveAccessToken();
              setDriveAuthorized(false);
              setPendingLink(null);
              setPendingConfirm(null);
              setRemote(null);
              busyRef.current = false;
              setBusyLabel('');
              setSyncState('not_connected');
            } else {
              setTestUserEmail(null);
              const hasValidToken = Boolean(getValidDriveAccessToken());
              setDriveAuthorized(hasValidToken);
              setSyncState((prev) =>
                deriveSyncStateAfterAuthChange({
                  previousState: prev,
                  isAuthenticated: true,
                  driveAuthorized: hasValidToken,
                  fileId: metadataFileIdRef.current,
                  isOnline: onlineRef.current,
                  hasPendingChanges: hasPendingChangesRef.current,
                })
              );
            }
            setAuthLoading(false);
          },
          (error) => {
            if (!active) return;
            setMessage(error.message);
            setSyncState('error');
            setAuthLoading(false);
          }
        );
        if (!active) {
          stopListening();
          return;
        }
        unsubscribe = stopListening;
      })
      .catch((error: unknown) => {
        if (!active) return;
        setMessage(error instanceof Error ? error.message : 'Falha ao iniciar Firebase.');
        setSyncState('error');
        setAuthLoading(false);
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    void readPreservedFields()
      .then(setPreservedFields)
      .catch((error: unknown) => {
        setMessage(
          error instanceof Error
            ? error.message
            : 'Não foi possível abrir os campos extras do backup.'
        );
      });
  }, []);

  useEffect(() => {
    try {
      writeSyncMetadata(metadata);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha ao salvar o vínculo local.');
    }
  }, [metadata]);

  const hasPendingChanges = useMemo(() => {
    if (!localHash) return false;
    if (!metadata.fileId) return !isBackupDataEmpty(data, preservedFields);
    if (!metadata.lastSyncedDataHash) return true;
    return localHash !== metadata.lastSyncedDataHash;
  }, [data, localHash, metadata.fileId, metadata.lastSyncedDataHash, preservedFields]);

  useEffect(() => {
    hasPendingChangesRef.current = hasPendingChanges;
  }, [hasPendingChanges]);

  useEffect(() => {
    let active = true;
    void hashBackupData(data, preservedFields)
      .then((hash) => {
        if (active) setLocalHash(hash);
      })
      .catch((error: unknown) => {
        if (active) {
          setSyncState('error');
          setMessage(error instanceof Error ? error.message : 'Falha ao calcular o hash local.');
        }
      });
    return () => {
      active = false;
    };
  }, [data, preservedFields]);

  useEffect(() => {
    if (!localHash || !metadata.fileId || !metadata.lastSyncedDataHash) return;
    if (localHash !== metadata.lastSyncedDataHash && syncState === 'in_sync') {
      setSyncState('local_ahead');
      setMessage('Há alterações locais que ainda não foram enviadas.');
    } else if (
      localHash === metadata.lastSyncedDataHash &&
      syncState === 'local_ahead' &&
      (!remote || remote.dataHash === localHash)
    ) {
      setSyncState('in_sync');
      setMessage('O estado local voltou a coincidir com o último backup sincronizado.');
    }
  }, [localHash, metadata.fileId, metadata.lastSyncedDataHash, remote, syncState]);

  const loadRemoteForCurrentFile = useCallback(
    async (token: string, fileId: string, metadataForFile: BackupSyncMetadata) => {
      const snapshot = await readRemoteSnapshot(fileId, token, baseQuestions, data);
      setRemote(snapshot);
      const currentHash = await hashBackupData(data, preservedFields);
      const classification = classifyBackupState(
        currentHash,
        snapshot.dataHash,
        isBackupDataEmpty(data, preservedFields),
        isBackupDataEmpty(snapshot.parsed.data, snapshot.parsed.preservedFields),
        metadataForFile
      );
      const state: SyncClassification = snapshot.parsed.isLegacy
        ? 'local_ahead'
        : classification;
      setSyncState(state);
      if (state === 'in_sync') {
        const updated = buildUpdatedMetadata(metadataForFile, snapshot, currentHash);
        setMetadata(updated);
        setMessage('O estado local e o Google Drive estão sincronizados.');
      } else if (state === 'local_ahead') {
        setMessage(
          snapshot.parsed.isLegacy
            ? 'Este arquivo usa o formato anterior. Sincronizar vai atualizá-lo mantendo os dados locais.'
            : 'Há alterações locais pendentes de envio.'
        );
      } else if (state === 'remote_ahead') {
        setMessage('O Google Drive tem dados mais recentes. Escolha como aplicar.');
      } else {
        setMessage('Os dois lados mudaram desde a última sincronização. Nenhum dado foi enviado.');
      }
      return snapshot;
    },
    [baseQuestions, data, preservedFields]
  );

  const syncNow = useCallback(
    async (automatic = false): Promise<void> => {
      if (automatic && !AUTOSAVE_ENABLED) return;
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyLabel(automatic ? 'Autosave em andamento…' : 'Sincronizando com o Google Drive…');
      setSyncState('syncing');
      try {
        const outcome = await executeSyncCycle({
          data,
          preservedFields,
          baseQuestions,
          automatic,
          deps: {
            getToken: getValidDriveAccessToken,
            isOnline: () =>
              typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
                ? navigator.onLine
                : true,
            readMetadata: readSyncMetadata,
            writeMetadata: writeSyncMetadata,
            saveSnapshot: saveSafetySnapshot,
            autosaveEnabled: AUTOSAVE_ENABLED,
          },
        });
        setDriveAuthorized(outcome.driveAuthorized);
        setSyncState(outcome.syncState);
        setMessage(outcome.message);
        setMetadata(outcome.metadata);
        if (outcome.remote) {
          setRemote(outcome.remote);
        }
        if (
          AUTOSAVE_ENABLED &&
          outcome.syncState === 'in_sync' &&
          outcome.driveAuthorized &&
          outcome.metadata.fileId
        ) {
          setNextAutoSyncAt(Date.now() + AUTOSAVE_INTERVAL_MS);
        }
      } finally {
        busyRef.current = false;
        setBusyLabel('');
      }
    },
    [baseQuestions, data, preservedFields]
  );

  useEffect(() => {
    syncNowRef.current = syncNow;
  }, [syncNow]);

  useEffect(() => {
    if (!AUTOSAVE_ENABLED || !driveAuthorized || !metadata.fileId) {
      setNextAutoSyncAt(null);
      return;
    }
    const tick = () => {
      const expiry = getDriveTokenExpiry();
      if (!expiry) {
        setDriveAuthorized(false);
        setSyncState('authorization_expired');
        setMessage('A autorização expirou. Reautorize para continuar o autosave.');
        setNextAutoSyncAt(null);
        return;
      }
      setNextAutoSyncAt(Date.now() + AUTOSAVE_INTERVAL_MS);
      void syncNowRef.current(true);
    };
    setNextAutoSyncAt(Date.now() + AUTOSAVE_INTERVAL_MS);
    const interval = window.setInterval(tick, AUTOSAVE_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [driveAuthorized, metadata.fileId]);

  useEffect(() => {
    if (!AUTOSAVE_ENABLED) return;
    const attemptPendingSync = () => {
      if (!hasPendingChangesRef.current) return;
      if (document.visibilityState === 'hidden') {
        void syncNowRef.current(true);
      }
    };
    const handlePageHide = () => {
      if (hasPendingChangesRef.current) {
        void syncNowRef.current(true);
      }
    };
    document.addEventListener('visibilitychange', attemptPendingSync);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', attemptPendingSync);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  const handleSignIn = async () => {
    if (!auth || busyRef.current) return;
    busyRef.current = true;
    setBusyLabel('Conectando a conta Google…');
    try {
      await signInWithGoogle(auth);
      setSyncState((prev) =>
        deriveSyncStateAfterAuthChange({
          previousState: prev === 'error' ? 'not_connected' : prev,
          isAuthenticated: true,
          driveAuthorized: Boolean(getValidDriveAccessToken()),
          fileId: metadata.fileId,
          isOnline,
          hasPendingChanges: hasPendingChangesRef.current,
        })
      );
      setMessage('Conta Google conectada. Clique em "Autorizar Google Drive" para liberar o acesso ao Drive.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha no login Google.');
    } finally {
      busyRef.current = false;
      setBusyLabel('');
    }
  };

  const handleDriveAuthorization = async () => {
    if (!isAuthenticated || !hasGoogleDriveOAuthConfig() || busyRef.current) return;
    busyRef.current = true;
    setBusyLabel('Aguardando autorização do Drive…');
    let obtainedToken = false;
    try {
      const token = await requestDriveAccessToken(connectedEmail || undefined);
      obtainedToken = Boolean(token);
      setDriveAuthorized(obtainedToken);
      setSyncState(metadata.fileId ? 'syncing' : 'not_linked');
      setMessage('Acesso drive.file autorizado apenas nesta sessão do navegador.');
      if (metadata.fileId) {
        await loadRemoteForCurrentFile(token, metadata.fileId, metadata);
      }
    } catch (error) {
      if (!obtainedToken) {
        setDriveAuthorized(false);
        setSyncState('drive_not_authorized');
      } else if (error instanceof DriveApiError && error.status === 401) {
        setDriveAuthorized(false);
        setSyncState('authorization_expired');
      } else {
        setSyncState('error');
      }
      setMessage(error instanceof Error ? error.message : 'Autorização não concluída.');
    } finally {
      busyRef.current = false;
      setBusyLabel('');
    }
  };

  const handleSelectFile = async () => {
    if (busyRef.current) return;
    const token = getValidDriveAccessToken();
    if (!token) {
      setDriveAuthorized(false);
      setSyncState('authorization_expired');
      setMessage('Autorize o Drive antes de vincular o arquivo oficial.');
      return;
    }
    busyRef.current = true;
    setBusyLabel('Abrindo o Google Picker…');
    try {
      const selected = await pickOfficialBackupFile(token);
      if (!selected) {
        setMessage('Seleção cancelada; nenhum vínculo foi alterado.');
        return;
      }
      if (selected.name !== OFFICIAL_BACKUP_FILENAME) {
        throw new Error('Selecione o arquivo ' + OFFICIAL_BACKUP_FILENAME + '.');
      }
      setBusyLabel('Lendo e validando o arquivo selecionado…');
      const candidate = await preparePendingFileLink({
        fileId: selected.id,
        token,
        data,
        preservedFields,
        baseQuestions,
        metadata,
      });
      setPendingLink(candidate);
      setMessage(
        'Arquivo oficial localizado (' +
          selected.id +
          '). Confirme a vinculação e escolha como proceder; nenhum File ID foi gravado ainda.'
      );
    } catch (error) {
      if (error instanceof DriveApiError && error.status === 401) {
        setDriveAuthorized(false);
        setSyncState('authorization_expired');
      } else {
        setSyncState('error');
      }
      setMessage(error instanceof Error ? error.message : 'Falha ao ler o arquivo selecionado.');
    } finally {
      busyRef.current = false;
      setBusyLabel('');
    }
  };

  const handleCreateOfficialFile = () => {
    const token = getValidDriveAccessToken();
    if (!token) {
      setDriveAuthorized(false);
      setSyncState('authorization_expired');
      setMessage('Autorize o Drive antes de criar o arquivo oficial.');
      return;
    }
    if (metadata.fileId) {
      setMessage(
        'Já há um arquivo vinculado. Use "Vincular arquivo oficial" pelo Picker se precisar trocar o vínculo.'
      );
      return;
    }
    setPendingConfirm({
      title: 'Criar ou localizar arquivo oficial único',
      message:
        'Será verificado se já existe ' +
        OFFICIAL_BACKUP_FILENAME +
        ' no seu Google Drive. Se existir, a criação será interrompida e você escolherá se deseja vincular sem duplicar; caso contrário, será criado um único arquivo oficial com os dados atuais.',
      confirmLabel: 'Continuar',
      onConfirm: async () => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusyLabel('Verificando/criando arquivo oficial…');
        setSyncState('syncing');
        try {
          const result = await createOrLinkOfficialBackupFile({
            token,
            data,
            preservedFields,
            baseQuestions,
            metadata,
            writeMetadata: writeSyncMetadata,
          });
          if (result.requiresLinkConfirmation && result.pendingLink) {
            setPendingLink(result.pendingLink);
            setSyncState(metadata.fileId ? result.syncState : 'not_linked');
            setMessage(result.message);
            return;
          }
          setMetadata(result.metadata);
          setRemote(result.remote);
          setSyncState(result.syncState);
          setMessage(result.message);
        } catch (error) {
          if (error instanceof DriveApiError && error.status === 401) {
            setDriveAuthorized(false);
            setSyncState('authorization_expired');
          } else {
            setSyncState('error');
          }
          setMessage(
            error instanceof Error ? error.message : 'Falha ao criar o arquivo oficial.'
          );
        } finally {
          busyRef.current = false;
          setBusyLabel('');
        }
      },
    });
  };

  const handleCancelPendingLink = () => {
    setPendingLink(null);
    setSyncState(
      metadata.fileId ? (hasPendingChanges ? 'local_ahead' : 'in_sync') : 'not_linked'
    );
    setMessage('Vinculação cancelada; nenhum File ID foi gravado e os dados locais permanecem intactos.');
  };

  const handleResolvePendingLink = async (decision: PendingLinkDecision) => {
    if (!pendingLink || busyRef.current) return;
    const token = getValidDriveAccessToken();
    if (!token) {
      setDriveAuthorized(false);
      setSyncState('authorization_expired');
      setMessage('Autorize o Google Drive novamente para confirmar a vinculação.');
      return;
    }
    busyRef.current = true;
    setBusyLabel('Aplicando decisão de vinculação…');
    try {
      const outcome = await confirmPendingFileLink({
        candidate: pendingLink,
        decision,
        token,
        data,
        preservedFields,
        baseQuestions,
        metadata,
        applyRemoteData: async (nextData, nextFields, reason, remoteDoc) =>
          onApplyData(nextData, nextFields, reason, remoteDoc, { skipConfirm: true }),
        saveSnapshot: saveSafetySnapshot,
        writeMetadata: writeSyncMetadata,
      });
      if (outcome.applied) {
        setPendingLink(null);
        setMetadata(outcome.metadata);
        setRemote(outcome.remote);
      }
      setSyncState(outcome.syncState);
      setMessage(outcome.message);
    } catch (error) {
      if (error instanceof DriveApiError && error.status === 401) {
        setDriveAuthorized(false);
        setSyncState('authorization_expired');
      } else {
        setSyncState('error');
      }
      setMessage(
        error instanceof Error ? error.message : 'Falha ao confirmar a vinculação do arquivo.'
      );
    } finally {
      busyRef.current = false;
      setBusyLabel('');
    }
  };

  const applyRemoteSnapshotWithSafety = useCallback(
    async (targetRemote: RemoteBackupSnapshot) => {
      const applied = await onApplyData(
        targetRemote.parsed.data,
        targetRemote.parsed.preservedFields,
        'restauração do Google Drive',
        targetRemote.document.content,
        { skipConfirm: true }
      );
      if (!applied) {
        setMessage('Restauração cancelada; os dados locais foram mantidos.');
        return;
      }
      await savePreservedFields(targetRemote.parsed.preservedFields);
      const updated = buildUpdatedMetadata(metadata, targetRemote, targetRemote.dataHash);
      setMetadata(updated);
      setSyncState('in_sync');
      setMessage('Backup do Google Drive restaurado com snapshot local prévio e verificação SHA-256.');
    },
    [metadata, onApplyData]
  );

  const handleRestoreFromDrive = async () => {
    if (busyRef.current) return;
    const token = getValidDriveAccessToken();
    if (!token) {
      setDriveAuthorized(false);
      setSyncState('authorization_expired');
      setMessage('Autorize o Google Drive antes de restaurar o backup.');
      return;
    }
    if (!metadata.fileId) {
      setSyncState('not_linked');
      setMessage('Vincule o arquivo oficial antes de restaurar.');
      return;
    }
    busyRef.current = true;
    setBusyLabel('Lendo e validando o backup do Google Drive…');
    try {
      const latestRemote = await readRemoteSnapshot(
        metadata.fileId,
        token,
        baseQuestions,
        data
      );
      setRemote(latestRemote);
      const remoteEmpty = isBackupDataEmpty(
        latestRemote.parsed.data,
        latestRemote.parsed.preservedFields
      );
      const localEmpty = isBackupDataEmpty(data, preservedFields);
      if (remoteEmpty && !localEmpty) {
        setPendingConfirm({
          title: 'Atenção: backup do Drive está vazio',
          message:
            'O arquivo no Google Drive possui 0 registros, enquanto este computador possui ' +
            countData(data) +
            ' registro(s). Restaurar um backup vazio substituirá os dados atuais (um snapshot local será salvo antes). Deseja realmente aplicar?',
          confirmLabel: 'Aplicar mesmo assim',
          danger: true,
          onConfirm: async () => {
            await applyRemoteSnapshotWithSafety(latestRemote);
          },
        });
        return;
      }
      if (!localEmpty) {
        setPendingConfirm({
          title: 'Restaurar backup do Google Drive',
          message:
            'O arquivo oficial possui ' +
            countData(latestRemote.parsed.data) +
            ' registro(s) (revisão ' +
            latestRemote.parsed.envelope.revision +
            '). Antes de restaurar, um snapshot local completo será salvo no IndexedDB. Deseja continuar?',
          confirmLabel: 'Restaurar backup',
          onConfirm: async () => {
            await applyRemoteSnapshotWithSafety(latestRemote);
          },
        });
        return;
      }
      await applyRemoteSnapshotWithSafety(latestRemote);
    } catch (error) {
      if (error instanceof DriveApiError && error.status === 401) {
        setDriveAuthorized(false);
        setSyncState('authorization_expired');
      } else {
        setSyncState('error');
      }
      setMessage(
        error instanceof Error ? error.message : 'Falha ao ler/restaurar backup do Drive.'
      );
    } finally {
      busyRef.current = false;
      setBusyLabel('');
    }
  };

  const handleUseRemote = () => {
    if (!remote) return;
    const remoteEmpty = isBackupDataEmpty(remote.parsed.data, remote.parsed.preservedFields);
    const localEmpty = isBackupDataEmpty(data, preservedFields);
    setPendingConfirm({
      title: remoteEmpty && !localEmpty ? 'Atenção: backup do Drive está vazio' : 'Utilizar dados do Google Drive',
      message:
        remoteEmpty && !localEmpty
          ? 'O backup remoto está vazio e este computador possui ' +
            countData(data) +
            ' registro(s). Um snapshot local será salvo antes. Confirmar substituição?'
          : 'Os dados do Google Drive (' +
            countData(remote.parsed.data) +
            ' registro(s), revisão ' +
            remote.parsed.envelope.revision +
            ') serão aplicados após salvar um snapshot local. Confirmar?',
      confirmLabel: 'Aplicar dados do Drive',
      danger: remoteEmpty && !localEmpty,
      onConfirm: async () => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusyLabel('Criando snapshot e aplicando dados do Drive…');
        try {
          await applyRemoteSnapshotWithSafety(remote);
        } catch (error) {
          setSyncState('error');
          setMessage(error instanceof Error ? error.message : 'Falha ao restaurar do Drive.');
        } finally {
          busyRef.current = false;
          setBusyLabel('');
        }
      },
    });
  };

  const handleKeepLocal = () => {
    if (!remote) return;
    const token = getValidDriveAccessToken();
    if (!token) {
      setDriveAuthorized(false);
      setSyncState('authorization_expired');
      return;
    }
    setPendingConfirm({
      title: 'Manter dados deste computador',
      message:
        'Os dados locais (' +
        countData(data) +
        ' registro(s)) vão substituir a versão atual do arquivo oficial no Google Drive. Um snapshot local e uma cópia da versão do Drive serão salvos antes do envio.',
      confirmLabel: 'Enviar dados locais',
      onConfirm: async () => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusyLabel('Salvando snapshot e enviando…');
        setSyncState('syncing');
        try {
          const fieldsMerge = mergePreservedFields(
            preservedFields,
            remote.parsed.preservedFields
          );
          if (fieldsMerge.conflicts.length > 0) {
            setSyncState('conflict');
            setMessage('Campos desconhecidos divergentes impedem a substituição segura.');
            return;
          }
          const result = await writeBackupToDriveWithGuard({
            token,
            baseSnapshot: remote,
            localData: data,
            localFields: preservedFields,
            dataToWrite: data,
            fieldsToWrite: fieldsMerge.fields,
            baseQuestions,
            metadata,
            reason: 'substituição confirmada pelo usuário',
            deps: {
              saveSnapshot: saveSafetySnapshot,
              writeMetadata: writeSyncMetadata,
            },
          });
          setRemote(result.remote);
          setMetadata(result.metadata);
          setSyncState(result.syncState);
          setMessage(result.message);
        } catch (error) {
          if (error instanceof DriveApiError && error.status === 401) {
            setDriveAuthorized(false);
            setSyncState('authorization_expired');
          } else {
            setSyncState('error');
          }
          setMessage(error instanceof Error ? error.message : 'Falha ao manter os dados locais.');
        } finally {
          busyRef.current = false;
          setBusyLabel('');
        }
      },
    });
  };

  const handleSafeMerge = async () => {
    if (!remote || busyRef.current) return;
    const prepared = prepareSafeMerge(data, preservedFields, remote);
    if (prepared.conflicts.length > 0) {
      setMessage(
        'Mesclagem segura interrompida: ' +
          prepared.conflicts.length +
          ' registro(s) têm versões divergentes. Escolha explicitamente manter os dados locais ou usar os do Drive.'
      );
      setSyncState('conflict');
      return;
    }
    const token = getValidDriveAccessToken();
    if (!token) {
      setDriveAuthorized(false);
      setSyncState('authorization_expired');
      return;
    }
    busyRef.current = true;
    setBusyLabel('Mesclando os registros sem duplicação…');
    try {
      const applied = await onApplyData(
        prepared.mergedData,
        prepared.mergedFields,
        'mesclagem segura de backup',
        remote.document.content,
        { skipConfirm: true }
      );
      if (!applied) {
        setMessage('Mesclagem cancelada; os dados locais foram mantidos.');
        return;
      }
      const mergedHash = await hashBackupData(prepared.mergedData, prepared.mergedFields);
      const result = await writeBackupToDriveWithGuard({
        token,
        baseSnapshot: remote,
        localData: data,
        localFields: preservedFields,
        dataToWrite: prepared.mergedData,
        fieldsToWrite: prepared.mergedFields,
        baseQuestions,
        metadata,
        reason: 'snapshot antes de mesclar os dois dispositivos',
        deps: {
          saveSnapshot: saveSafetySnapshot,
          writeMetadata: writeSyncMetadata,
        },
      });
      setLocalHash(mergedHash);
      setRemote(result.remote);
      setMetadata(result.metadata);
      setSyncState(result.syncState);
      setMessage(result.message);
    } catch (error) {
      if (error instanceof DriveApiError && error.status === 401) {
        setDriveAuthorized(false);
        setSyncState('authorization_expired');
      } else {
        setSyncState('error');
      }
      setMessage(error instanceof Error ? error.message : 'Falha ao mesclar os backups.');
    } finally {
      busyRef.current = false;
      setBusyLabel('');
    }
  };

  const handleDisconnect = async () => {
    clearDriveAccessToken();
    setDriveAuthorized(false);
    setPendingLink(null);
    setPendingConfirm(null);
    setRemote(null);
    busyRef.current = false;
    setBusyLabel('');
    if (auth) {
      try {
        await disconnectFirebaseUser(auth);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Falha ao desconectar.');
      }
    }
    setUser(null);
    setTestUserEmail(null);
    setSyncState('not_connected');
    setMessage('Conta Google desconectada. Os dados locais e o vínculo do arquivo foram mantidos.');
  };

  const handleRestoreSafetySnapshot = async (id: string) => {
    try {
      const snapshot = await readSafetySnapshot(id);
      const applied = await onApplyData(
        snapshot.snapshot.localData,
        snapshot.snapshot.preservedFields || (await readPreservedFields()),
        'restauração de snapshot local',
        snapshot.snapshot.remoteDocument
      );
      if (!applied) {
        setSnapshotMessage('Restauração cancelada; os dados atuais foram mantidos.');
        return;
      }
      setSyncState(metadata.fileId ? 'local_ahead' : 'not_linked');
      setSnapshotMessage(
        'Snapshot restaurado após validação SHA-256. Confira e sincronize quando estiver pronto.'
      );
    } catch (error) {
      setSnapshotMessage(error instanceof Error ? error.message : 'Falha ao restaurar snapshot.');
    }
  };

  const handleDownloadSnapshotRemote = async (id: string) => {
    try {
      const snapshot = await readSafetySnapshot(id);
      if (typeof snapshot.snapshot.remoteDocument !== 'string') {
        setSnapshotMessage('Este snapshot não contém uma cópia anterior do arquivo no Drive.');
        return;
      }
      const blob = new Blob([snapshot.snapshot.remoteDocument], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `central-provas-drive-snapshot-${snapshot.createdAt.slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSnapshotMessage('Cópia anterior do arquivo do Drive exportada.');
    } catch (error) {
      setSnapshotMessage(error instanceof Error ? error.message : 'Falha ao exportar snapshot.');
    }
  };

  const statusTone =
    syncState === 'in_sync'
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
      : syncState === 'conflict' || syncState === 'error'
        ? 'text-rose-700 bg-rose-50 border-rose-200'
        : syncState === 'syncing'
          ? 'text-blue-700 bg-blue-50 border-blue-200'
          : 'text-amber-800 bg-amber-50 border-amber-200';

  const nextSyncLabel = !AUTOSAVE_ENABLED
    ? 'Desativado temporariamente (homologação — apenas sincronização manual)'
    : nextAutoSyncAt
      ? new Date(nextAutoSyncAt).toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        })
      : 'Aguardando autorização e vínculo do arquivo';

  const uiControls = useMemo(
    () =>
      deriveBackupUiControls({
        firebaseConfigured: isFirebaseConfigured(),
        authLoading,
        authAvailable: authAvailableOverride ?? Boolean(auth),
        isAuthenticated,
        userEmail: connectedEmail,
        driveAuthorized,
        hasDriveOAuthConfig: hasGoogleDriveOAuthConfig(),
        hasPickerConfig: hasGoogleDrivePickerConfig(),
        fileId: metadata.fileId,
        isOnline,
        busyLabel,
        hasPendingLink: Boolean(pendingLink) || Boolean(initialViewState?.hasPendingLink),
        autosaveEnabled: AUTOSAVE_ENABLED,
      }),
    [
      auth,
      authAvailableOverride,
      authLoading,
      busyLabel,
      connectedEmail,
      driveAuthorized,
      initialViewState?.hasPendingLink,
      isAuthenticated,
      isOnline,
      metadata.fileId,
      pendingLink,
    ]
  );

  const connectionLabel = !isOnline
    ? 'Offline (sem internet)'
    : isAuthenticated && driveAuthorized
      ? 'Conectado (Firebase + Google Drive)'
      : isAuthenticated
        ? 'Conectado ao Google (Drive aguardando autorização)'
        : 'Desconectado';

  const pendingChangesLabel = !metadata.fileId
    ? isBackupDataEmpty(data, preservedFields)
      ? 'Nenhum registro local pendente'
      : countData(data) + ' registro(s) locais aguardando vínculo do arquivo oficial'
    : hasPendingChanges
      ? 'Sim — alterações locais aguardando envio (' + countData(data) + ' registro(s))'
      : 'Não — dados locais em dia com a última sincronização';

  const flowSteps: Array<{ step: 1 | 2 | 3 | 4; label: string }> = [
    { step: 1, label: 'Login Google' },
    { step: 2, label: 'Autorizar Drive' },
    { step: 3, label: 'Arquivo oficial' },
    { step: 4, label: 'Sincronizar' },
  ];

  return (
    <section className="space-y-5" aria-labelledby="backup-sync-title">
      <header className="ui-card space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--brand-primary)]">
              <Cloud className="h-4 w-4" />
              Proteção de dados pessoais
            </div>
            <h1 id="backup-sync-title" className="ui-page-title mt-2">
              BACKUP E SINCRONIZAÇÃO GOOGLE DRIVE
            </h1>
            <p className="ui-page-subtitle mt-2 max-w-3xl">
              Sincronize provas próprias, respostas, desempenho, simulados e marcações de estudo.
              O banco original do aplicativo fica nos arquivos da aplicação e não é duplicado no backup.
            </p>
          </div>
          <div className="text-right">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Estado atual
            </div>
            <div className={'rounded-xl border px-3 py-2 text-xs font-bold tracking-wide ' + statusTone}>
              {STATE_LABELS[syncState]}
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--text-primary)]">{uiControls.stageTitle}</p>
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Etapas de configuração do backup">
              {flowSteps.map(({ step, label }) => {
                const isDone = uiControls.stageStepNumber > step;
                const isCurrent = uiControls.stageStepNumber === step;
                return (
                  <span
                    key={step}
                    className={
                      'rounded-md border px-2 py-0.5 text-[11px] font-medium ' +
                      (isDone
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : isCurrent
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary-ink)] font-semibold'
                          : 'border-[var(--border-subtle)] bg-white text-[var(--text-muted)]')
                    }
                  >
                    {step}. {label}
                  </span>
                );
              })}
            </div>
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">{uiControls.stageDescription}</p>
        </div>
      </header>

      {pendingLink && (
        <div
          role="alertdialog"
          aria-labelledby="backup-pending-link-title"
          className="ui-card space-y-3 border-2 border-amber-300 bg-amber-50/80 p-5"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div className="space-y-1">
              <h2 id="backup-pending-link-title" className="text-sm font-bold text-[var(--text-primary)]">
                Confirmar vinculação com {OFFICIAL_BACKUP_FILENAME}
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Arquivo encontrado no Google Drive (File ID:{' '}
                <span className="break-all font-mono text-xs">{pendingLink.fileId}</span>). Nenhum
                vínculo foi salvo neste navegador ainda e nenhum dado local ou remoto foi alterado.
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Este computador: {countData(data)} registro(s) · Google Drive:{' '}
                {countData(pendingLink.remote.parsed.data)} registro(s) · revisão{' '}
                {pendingLink.remote.parsed.envelope.revision} · atualizado em{' '}
                {formatDate(pendingLink.remote.parsed.envelope.updatedAt)}
              </p>
              {!pendingLink.canSafeMerge && pendingLink.mergeConflicts.length > 0 && (
                <p className="text-xs font-medium text-rose-700">
                  Há {pendingLink.mergeConflicts.length} registro(s) divergente(s); escolha restaurar do Drive, manter os dados deste computador ou apenas vincular.
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="ui-btn-secondary"
              disabled={Boolean(busyLabel)}
              onClick={handleCancelPendingLink}
            >
              Cancelar
            </button>
            {pendingLink.classification !== 'in_sync' && (
              <>
                <button
                  type="button"
                  className="ui-btn-secondary"
                  disabled={Boolean(busyLabel)}
                  onClick={() => void handleResolvePendingLink('use_remote')}
                >
                  Vincular e restaurar do Drive
                </button>
                <button
                  type="button"
                  className="ui-btn-secondary"
                  disabled={Boolean(busyLabel) || !pendingLink.canSafeMerge}
                  onClick={() => void handleResolvePendingLink('safe_merge')}
                >
                  Vincular e mesclar (seguro)
                </button>
                <button
                  type="button"
                  className="ui-btn-secondary"
                  disabled={Boolean(busyLabel)}
                  onClick={() => void handleResolvePendingLink('keep_local')}
                >
                  Vincular e manter dados deste PC
                </button>
              </>
            )}
            <button
              type="button"
              className="ui-btn-primary"
              disabled={Boolean(busyLabel)}
              onClick={() => void handleResolvePendingLink('link_only')}
            >
              {pendingLink.classification === 'in_sync'
                ? 'Confirmar vínculo'
                : 'Apenas vincular File ID'}
            </button>
          </div>
        </div>
      )}

      {pendingConfirm && (
        <div
          role="alertdialog"
          aria-labelledby="backup-inline-confirm-title"
          className={
            'ui-card space-y-3 border-2 p-5 ' +
            (pendingConfirm.danger
              ? 'border-rose-300 bg-rose-50/70'
              : 'border-amber-300 bg-amber-50/70')
          }
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <h2 id="backup-inline-confirm-title" className="text-sm font-bold text-[var(--text-primary)]">
                {pendingConfirm.title}
              </h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                {pendingConfirm.message}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="ui-btn-secondary"
              disabled={Boolean(busyLabel)}
              onClick={() => setPendingConfirm(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="ui-btn-primary"
              disabled={Boolean(busyLabel)}
              onClick={() => {
                const action = pendingConfirm.onConfirm;
                setPendingConfirm(null);
                void action();
              }}
            >
              {pendingConfirm.confirmLabel}
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <article className="ui-card space-y-4 p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <ShieldCheck className="h-4 w-4 text-[var(--brand-primary)]" />
            Conta Google e autorização
          </h2>
          {!isFirebaseConfigured() && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">Firebase ainda não configurado</p>
              <p className="mt-1">
                Preencha os campos públicos abaixo em{' '}
                <code className="font-mono text-xs">src/services/backupSync/driveIntegrationConfig.ts</code>:
              </p>
              <ul className="mt-2 list-inside list-disc font-mono text-xs">
                {missingFirebaseConfig.map((key) => <li key={key}>{key}</li>)}
              </ul>
            </div>
          )}
          <div className="space-y-1.5 text-sm text-[var(--text-secondary)]">
            <p>
              <span className="font-medium text-[var(--text-primary)]">Status da conexão:</span>{' '}
              {authLoading ? 'verificando…' : connectionLabel}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Conta conectada:</span>{' '}
              {authLoading ? 'verificando…' : connectedEmail || 'Nenhuma conta conectada'}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Autorização Drive:</span>{' '}
              {driveAuthorized ? 'autorizado nesta sessão' : 'não autorizado nesta sessão'}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Escopo mínimo:</span>{' '}
              https://www.googleapis.com/auth/drive.file
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Token Drive:</span>{' '}
              somente memória; não é salvo no navegador
            </p>
          </div>
          {isAuthenticated ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={
                  uiControls.stage === 'estado_2_firebase_conectado_sem_drive'
                    ? 'ui-btn-primary'
                    : 'ui-btn-secondary'
                }
                onClick={() => void handleDriveAuthorization()}
                disabled={uiControls.controls.authorizeDrive.disabled}
                title={uiControls.controls.authorizeDrive.reason || undefined}
              >
                <ShieldCheck className="h-4 w-4" />
                Autorizar Google Drive
              </button>
              <button
                type="button"
                className="ui-btn-secondary"
                onClick={() => void handleDisconnect()}
                disabled={uiControls.controls.disconnect.disabled}
                title={uiControls.controls.disconnect.reason || undefined}
              >
                <LogOut className="h-4 w-4" />
                Desconectar Google
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="ui-btn-primary"
              onClick={() => void handleSignIn()}
              disabled={uiControls.controls.signIn.disabled}
              title={uiControls.controls.signIn.reason || undefined}
            >
              <LogIn className="h-4 w-4" />
              Conectar Google
            </button>
          )}
          {uiControls.sectionHints.account && (
            <p className="text-xs text-[var(--text-muted)]" role="note">
              {uiControls.sectionHints.account}
            </p>
          )}
        </article>

        <article className="ui-card space-y-4 p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <FileCheck2 className="h-4 w-4 text-[var(--brand-primary)]" />
            Arquivo oficial único
          </h2>
          <div className="space-y-1.5 text-sm text-[var(--text-secondary)]">
            <p>
              <span className="font-medium text-[var(--text-primary)]">Nome do arquivo oficial:</span>{' '}
              {OFFICIAL_BACKUP_FILENAME}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">File ID:</span>{' '}
              <span className="break-all font-mono text-xs">
                {metadata.fileId || 'Ainda não vinculado'}
              </span>
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Última sincronização:</span>{' '}
              {formatDate(metadata.lastSyncedAt)}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Alterações pendentes:</span>{' '}
              {pendingChangesLabel}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Próxima sincronização automática:</span>{' '}
              {nextSyncLabel}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={
                uiControls.stage === 'estado_3_drive_autorizado_sem_arquivo'
                  ? 'ui-btn-primary'
                  : 'ui-btn-secondary'
              }
              onClick={() => void handleSelectFile()}
              disabled={uiControls.controls.openPicker.disabled}
              title={uiControls.controls.openPicker.reason || undefined}
            >
              <Link2 className="h-4 w-4" />
              Vincular arquivo oficial
            </button>
            <button
              type="button"
              className="ui-btn-secondary"
              onClick={handleCreateOfficialFile}
              disabled={uiControls.controls.createOfficialFile.disabled}
              title={uiControls.controls.createOfficialFile.reason || undefined}
            >
              <CloudUpload className="h-4 w-4" />
              Criar arquivo oficial
            </button>
          </div>
          {uiControls.sectionHints.file && (
            <p className="text-xs text-[var(--text-muted)]" role="note">
              {uiControls.sectionHints.file}
            </p>
          )}
        </article>
      </div>

      <article className="ui-card space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Estado da sincronização</h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {message || 'Conecte a conta Google, autorize o acesso ao Drive e vincule ou crie o arquivo oficial.'}
            </p>
            {busyLabel && (
              <p className="mt-2 flex items-center gap-2 text-sm text-blue-700">
                <RefreshCw className="h-4 w-4 animate-spin" />
                {busyLabel}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-btn-primary"
              onClick={() => void syncNow(false)}
              disabled={uiControls.controls.syncManual.disabled}
              title={uiControls.controls.syncManual.reason || undefined}
            >
              <RefreshCw className="h-4 w-4" />
              Sincronizar agora
            </button>
            <button
              type="button"
              className="ui-btn-secondary"
              onClick={() => void handleRestoreFromDrive()}
              disabled={uiControls.controls.restoreFromDrive.disabled}
              title={uiControls.controls.restoreFromDrive.reason || undefined}
            >
              <CloudDownload className="h-4 w-4" />
              Restaurar backup
            </button>
            <button
              type="button"
              className="ui-btn-secondary"
              onClick={() => {
                if (busyRef.current) return;
                const token = getValidDriveAccessToken();
                if (!token) {
                  setDriveAuthorized(false);
                  setSyncState('authorization_expired');
                  setMessage('Autorize novamente para consultar o Drive.');
                  return;
                }
                if (!metadata.fileId) {
                  setSyncState('not_linked');
                  return;
                }
                busyRef.current = true;
                setBusyLabel('Consultando a versão remota…');
                void loadRemoteForCurrentFile(token, metadata.fileId, metadata)
                  .catch((error: unknown) => {
                    if (error instanceof DriveApiError && error.status === 401) {
                      setDriveAuthorized(false);
                      setSyncState('authorization_expired');
                    } else {
                      setSyncState('error');
                    }
                    setMessage(error instanceof Error ? error.message : 'Falha ao consultar o Drive.');
                  })
                  .finally(() => {
                    busyRef.current = false;
                    setBusyLabel('');
                  });
              }}
              disabled={uiControls.controls.checkUpdates.disabled}
              title={uiControls.controls.checkUpdates.reason || undefined}
            >
              Conferir atualizações
            </button>
          </div>
        </div>
        {uiControls.sectionHints.sync && (
          <p className="text-xs text-[var(--text-muted)]" role="note">
            {uiControls.sectionHints.sync}
          </p>
        )}

        {(syncState === 'remote_ahead' || syncState === 'conflict') && remote && (
          <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
            <div className="flex items-start gap-2 text-sm text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                Drive: {countData(remote.parsed.data)} registros · revisão {remote.parsed.envelope.revision} ·
                {' '}atualizado em {formatDate(remote.parsed.envelope.updatedAt)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="ui-btn-secondary" onClick={() => void handleSafeMerge()} disabled={Boolean(busyLabel)}>
                Mesclar quando for seguro
              </button>
              <button type="button" className="ui-btn-secondary" onClick={handleKeepLocal} disabled={Boolean(busyLabel)}>
                Manter dados deste computador
              </button>
              <button type="button" className="ui-btn-secondary" onClick={handleUseRemote} disabled={Boolean(busyLabel)}>
                Utilizar dados do Google Drive
              </button>
            </div>
          </div>
        )}

        {syncState === 'in_sync' && (
          <p className="flex items-center gap-2 text-sm font-medium text-emerald-700">
            <CheckCircle2 className="h-4 w-4" />
            Hash local e remoto conferidos.
          </p>
        )}
      </article>

      <article className="ui-card space-y-3 p-5">
        <h2 className="text-base font-semibold">Backup manual e segurança</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="ui-btn-secondary" onClick={onExportManual}>
            Exportar JSON
          </button>
          <button type="button" className="ui-btn-secondary" onClick={onImportManual}>
            Importar JSON
          </button>
        </div>
        <p className="text-xs leading-5 text-[var(--text-muted)]">
          {AUTOSAVE_ENABLED
            ? 'O autosave tenta enviar a cada 20 minutos somente se houver mudanças e a autorização continuar válida. Se o token expirar ou a rede cair, os dados permanecem locais e o envio fica pendente.'
            : 'Nesta etapa de homologação inicial, o envio automático (autosave de 20 minutos e envio ao fechar/ocultar a página) está temporariamente desativado. Utilize "Sincronizar agora" manualmente quando desejar enviar.'}{' '}
          O login Firebase usa sessão somente em memória; após recarregar a página, conecte-se novamente.
        </p>
        <p className="text-xs leading-5 text-[var(--text-muted)]">
          Para evitar perda em edições simultâneas, o app lê o arquivo antes e depois do envio, guarda snapshot
          local e interrompe conflitos detectados. O Drive v3 não documenta um compare-and-swap atômico para
          essa atualização de conteúdo; por isso, evite sincronizar dois dispositivos ao mesmo tempo.
        </p>
        <p className="text-xs leading-5 text-[var(--text-muted)]">
          Configure separadamente Firebase, Drive API e Picker no projeto exclusivo. As chaves públicas do
          Picker devem ter restrições de domínio e API; nenhuma chave privada entra no frontend.
        </p>
      </article>

      <article className="ui-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <History className="h-4 w-4 text-[var(--brand-primary)]" />
            Snapshots locais verificados
          </h2>
          <button
            type="button"
            className="ui-btn-secondary"
            onClick={() => void refreshSafetySnapshots()}
            disabled={loadingSnapshots}
          >
            <RefreshCw className={'h-4 w-4 ' + (loadingSnapshots ? 'animate-spin' : '')} />
            Atualizar lista
          </button>
        </div>
        <p className="text-xs leading-5 text-[var(--text-muted)]">
          Os snapshots ficam neste navegador. Cada restauração valida o hash antes de aplicar os dados.
          Quando disponível, também é possível baixar a versão remota guardada antes do envio.
        </p>
        {snapshotMessage && (
          <p role="status" className="text-sm text-[var(--text-secondary)]">{snapshotMessage}</p>
        )}
        {safetySnapshots.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            {loadingSnapshots ? 'Carregando snapshots…' : 'Nenhum snapshot salvo neste navegador ainda.'}
          </p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {safetySnapshots.map((snapshot) => (
              <li
                key={snapshot.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] p-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">{formatDate(snapshot.createdAt)}</p>
                  <p className="break-words text-xs text-[var(--text-muted)]">{snapshot.reason}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="ui-btn-secondary"
                    onClick={() => void handleRestoreSafetySnapshot(snapshot.id)}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Restaurar local
                  </button>
                  <button
                    type="button"
                    className="ui-btn-secondary"
                    onClick={() => void handleDownloadSnapshotRemote(snapshot.id)}
                  >
                    <CloudDownload className="h-4 w-4" />
                    Baixar cópia do Drive
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </article>
    </section>
  );
};
