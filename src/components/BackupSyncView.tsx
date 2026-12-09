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
  BackupEnvelopeV2,
  BackupSyncData,
  BackupSyncMetadata,
  BackupSyncState,
  ParsedBackupDocument,
  PreservedBackupFields,
} from '../services/backupSync/types';
import {
  createBackupEnvelope,
  hashBackupData,
  parseBackupDocument,
} from '../services/backupSync/schema';
import {
  readPreservedFields,
  listSafetySnapshots,
  readSafetySnapshot,
  readSyncMetadata,
  savePreservedFields,
  saveSafetySnapshot,
  type SafetySnapshotSummary,
  writeSyncMetadata,
} from '../services/backupSync/backupStore';
import {
  createOfficialBackupFile,
  DriveApiError,
  OFFICIAL_BACKUP_FILENAME,
  readDriveBackup,
  updateOfficialBackupContent,
  type DriveBackupDocument,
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
import { pickOfficialBackupFile } from '../services/backupSync/googlePicker';
import {
  classifyBackupState,
  isBackupDataEmpty,
  mergeBackupData,
  mergePreservedFields,
  type SyncClassification,
} from '../services/backupSync/syncEngine';

const AUTOSAVE_INTERVAL_MS = 20 * 60 * 1000;

interface RemoteSnapshot {
  document: DriveBackupDocument;
  parsed: ParsedBackupDocument;
  dataHash: string;
  envelopeHash: string;
}

interface BackupSyncViewProps {
  data: BackupSyncData;
  baseQuestions: QuestionRecord[];
  onApplyData: (
    data: BackupSyncData,
    fields: PreservedBackupFields,
    reason: string,
    remoteDocument?: unknown
  ) => Promise<boolean>;
  onExportManual: () => void;
  onImportManual: () => void;
}

const STATE_LABELS: Record<BackupSyncState, string> = {
  not_connected: 'NÃO CONECTADO',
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
}) => {
  const [auth, setAuth] = useState<Auth | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [driveAuthorized, setDriveAuthorized] = useState(false);
  const [metadata, setMetadata] = useState<BackupSyncMetadata>(() =>
    readSyncMetadata()
  );
  const [preservedFields, setPreservedFields] =
    useState<PreservedBackupFields>(createEmptyPreservedFields);
  const [remote, setRemote] = useState<RemoteSnapshot | null>(null);
  const [localHash, setLocalHash] = useState('');
  const [syncState, setSyncState] = useState<BackupSyncState>('not_connected');
  const [message, setMessage] = useState('');
  const [busyLabel, setBusyLabel] = useState('');
  const [nextAutoSyncAt, setNextAutoSyncAt] = useState<number | null>(null);
  const [safetySnapshots, setSafetySnapshots] = useState<SafetySnapshotSummary[]>([]);
  const [snapshotMessage, setSnapshotMessage] = useState('');
  const [loadingSnapshots, setLoadingSnapshots] = useState(false);
  const busyRef = useRef(false);
  const syncNowRef = useRef<(automatic?: boolean) => Promise<void>>(async () => {});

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

  const missingFirebaseConfig = useMemo(
    () => getFirebaseMissingConfig(),
    []
  );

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
            setUser(nextUser);
            if (!nextUser) {
              clearDriveAccessToken();
              setDriveAuthorized(false);
              setSyncState('not_connected');
            }
            setAuthLoading(false);
          },
          (error) => {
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

  useEffect(() => {
    let active = true;
    void hashBackupData(data, preservedFields)
      .then((hash) => {
        if (!active) return;
        setLocalHash(hash);
        if (
          metadata.fileId &&
          metadata.lastSyncedDataHash &&
          hash !== metadata.lastSyncedDataHash &&
          syncState === 'in_sync'
        ) {
          setSyncState('local_ahead');
          setMessage('Há alterações locais que ainda não foram enviadas.');
        }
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
  }, [data, metadata.fileId, metadata.lastSyncedDataHash, preservedFields, syncState]);

  const readRemote = useCallback(
    async (
      fileId: string,
      token: string,
      currentData: BackupSyncData,
      currentFields: PreservedBackupFields
    ): Promise<RemoteSnapshot> => {
      const document = await readDriveBackup(token, fileId);
      const parsed = await parseBackupDocument(
        document.content,
        baseQuestions,
        currentData
      );
      const dataHash = await hashBackupData(parsed.data, parsed.preservedFields);
      return {
        document,
        parsed,
        dataHash,
        envelopeHash: parsed.envelope.sha256 || dataHash,
      };
    },
    [baseQuestions]
  );

  const updateBaseline = useCallback(
    (snapshot: RemoteSnapshot, hash: string) => {
      setMetadata((previous) => ({
        ...previous,
        fileId: snapshot.document.metadata.id,
        lastSyncedDataHash: hash,
        lastSyncedRemoteHash: snapshot.envelopeHash,
        lastSyncedRevision: snapshot.parsed.envelope.revision,
        lastSyncedAt: new Date().toISOString(),
      }));
    },
    []
  );

  const loadRemoteForCurrentFile = useCallback(
    async (token: string, fileId: string, metadataForFile: BackupSyncMetadata) => {
      const snapshot = await readRemote(fileId, token, data, preservedFields);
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
        updateBaseline(snapshot, currentHash);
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
    [data, preservedFields, readRemote, updateBaseline]
  );

  const writeDataToRemote = useCallback(
    async (
      token: string,
      baseSnapshot: RemoteSnapshot,
      dataToWrite: BackupSyncData,
      fieldsToWrite: PreservedBackupFields,
      reason: string
    ): Promise<boolean> => {
      const fileId = baseSnapshot.document.metadata.id;
      await saveSafetySnapshot(
        {
          localData: data,
          preservedFields,
          remoteDocument: baseSnapshot.document.content,
        },
        reason
      );
      const latest = await readRemote(fileId, token, data, preservedFields);
      if (latest.dataHash !== baseSnapshot.dataHash) {
        setRemote(latest);
        setSyncState('conflict');
        setMessage(
          'O arquivo mudou durante a sincronização. O envio foi interrompido; use as opções de conflito.'
        );
        return false;
      }
      const nextEnvelope = await createBackupEnvelope(
        dataToWrite,
        Math.max(1, baseSnapshot.parsed.envelope.revision + 1),
        metadata.installationId,
        fieldsToWrite,
        baseSnapshot.parsed.envelope
      );
      await updateOfficialBackupContent(
        token,
        fileId,
        JSON.stringify(nextEnvelope)
      );
      const verified = await readRemote(fileId, token, dataToWrite, fieldsToWrite);
      const expectedHash = await hashBackupData(dataToWrite, fieldsToWrite);
      if (verified.dataHash !== expectedHash) {
        setRemote(verified);
        setSyncState('conflict');
        setMessage(
          'A verificação após o envio encontrou uma versão diferente. O snapshot local e a leitura do Drive foram preservados para recuperação.'
        );
        return false;
      }
      setRemote(verified);
      updateBaseline(verified, expectedHash);
      setSyncState('in_sync');
      setMessage('Backup enviado e conferido no Google Drive.');
      return true;
    },
    [data, metadata.installationId, preservedFields, readRemote, updateBaseline]
  );

  const syncNow = useCallback(
    async (automatic = false): Promise<void> => {
      if (busyRef.current) return;
      const token = getValidDriveAccessToken();
      if (!token) {
        setDriveAuthorized(false);
        setSyncState('authorization_expired');
        setMessage('Autorize o Google Drive novamente para sincronizar.');
        return;
      }
      if (!navigator.onLine) {
        setSyncState('offline');
        setMessage('Sem conexão. As alterações continuam salvas neste navegador.');
        return;
      }
      const currentMetadata = readSyncMetadata();
      if (!currentMetadata.fileId) {
        setSyncState('not_linked');
        setMessage('Vincule ou crie o arquivo oficial antes de sincronizar.');
        return;
      }
      busyRef.current = true;
      setBusyLabel(automatic ? 'Autosave em andamento…' : 'Conferindo o Drive…');
      setSyncState('syncing');
      try {
        const snapshot = await readRemote(
          currentMetadata.fileId,
          token,
          data,
          preservedFields
        );
        setRemote(snapshot);
        const currentHash = await hashBackupData(data, preservedFields);
        const classification = classifyBackupState(
          currentHash,
          snapshot.dataHash,
          isBackupDataEmpty(data, preservedFields),
          isBackupDataEmpty(snapshot.parsed.data, snapshot.parsed.preservedFields),
          currentMetadata
        );
        const effectiveClassification: SyncClassification = snapshot.parsed.isLegacy
          ? 'local_ahead'
          : classification;
        if (effectiveClassification === 'in_sync') {
          updateBaseline(snapshot, currentHash);
          setSyncState('in_sync');
          setMessage(
            automatic
              ? 'Autosave: nenhuma alteração para enviar.'
              : 'Já está sincronizado; nenhum upload foi feito.'
          );
          return;
        }
        if (effectiveClassification === 'remote_ahead') {
          setSyncState('remote_ahead');
          setMessage('O Google Drive tem uma atualização. Confira antes de restaurar ou mesclar.');
          return;
        }
        if (effectiveClassification === 'conflict') {
          setSyncState('conflict');
          setMessage('Há mudanças diferentes nos dois lados. Nenhum dado foi enviado.');
          return;
        }
        const fieldsMerge = mergePreservedFields(
          preservedFields,
          snapshot.parsed.preservedFields
        );
        if (fieldsMerge.conflicts.length > 0) {
          setSyncState('conflict');
          setMessage(
            'Existem campos desconhecidos diferentes no backup. Escolha uma versão para preservar esses campos.'
          );
          return;
        }
        setBusyLabel('Salvando snapshot e enviando…');
        await writeDataToRemote(
          token,
          snapshot,
          data,
          fieldsMerge.fields,
          automatic ? 'autosave antes de sincronizar' : 'snapshot antes de sincronizar'
        );
      } catch (error) {
        if (error instanceof DriveApiError && error.status === 401) {
          setDriveAuthorized(false);
          setSyncState('authorization_expired');
        } else if (!navigator.onLine) {
          setSyncState('offline');
        } else {
          setSyncState('error');
        }
        setMessage(error instanceof Error ? error.message : 'Falha ao sincronizar.');
      } finally {
        busyRef.current = false;
        setBusyLabel('');
      }
    },
    [data, preservedFields, readRemote, updateBaseline, writeDataToRemote]
  );

  useEffect(() => {
    syncNowRef.current = syncNow;
  }, [syncNow]);

  useEffect(() => {
    if (!driveAuthorized || !metadata.fileId) {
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
    const attemptPendingSync = () => {
      if (document.visibilityState === 'hidden') {
        void syncNowRef.current(true);
      }
    };
    document.addEventListener('visibilitychange', attemptPendingSync);
    window.addEventListener('pagehide', attemptPendingSync);
    return () => {
      document.removeEventListener('visibilitychange', attemptPendingSync);
      window.removeEventListener('pagehide', attemptPendingSync);
    };
  }, []);

  const handleSignIn = async () => {
    if (!auth) return;
    setBusyLabel('Conectando a conta Google…');
    try {
      await signInWithGoogle(auth);
      setMessage('Conta Google conectada. Autorize o acesso ao Drive separadamente.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha no login Google.');
    } finally {
      setBusyLabel('');
    }
  };

  const handleDriveAuthorization = async () => {
    setBusyLabel('Aguardando autorização do Drive…');
    try {
      const token = await requestDriveAccessToken();
      setDriveAuthorized(Boolean(token));
      setSyncState(metadata.fileId ? 'syncing' : 'not_linked');
      setMessage('Acesso drive.file autorizado apenas nesta sessão do navegador.');
      if (metadata.fileId) {
        await loadRemoteForCurrentFile(token, metadata.fileId, metadata);
      }
    } catch (error) {
      setDriveAuthorized(false);
      setSyncState('authorization_expired');
      setMessage(error instanceof Error ? error.message : 'Autorização não concluída.');
    } finally {
      setBusyLabel('');
    }
  };

  const handleSelectFile = async () => {
    const token = getValidDriveAccessToken();
    if (!token) {
      setSyncState('authorization_expired');
      setMessage('Autorize o Drive antes de selecionar o arquivo oficial.');
      return;
    }
    setBusyLabel('Abrindo o Google Picker…');
    try {
      const selected = await pickOfficialBackupFile(token);
      if (!selected) {
        setMessage('Seleção cancelada; o vínculo atual foi mantido.');
        return;
      }
      if (selected.name !== OFFICIAL_BACKUP_FILENAME) {
        throw new Error('Selecione o arquivo ' + OFFICIAL_BACKUP_FILENAME + '.');
      }
      if (metadata.fileId && metadata.fileId !== selected.id) {
        const approved = window.confirm(
          'Este computador já está vinculado a outro arquivo. Deseja trocar o vínculo local para o arquivo selecionado?'
        );
        if (!approved) return;
      }
      const snapshot = await readRemote(selected.id, token, data, preservedFields);
      const nextMetadata: BackupSyncMetadata = {
        ...metadata,
        fileId: selected.id,
        lastSyncedDataHash: null,
        lastSyncedRemoteHash: null,
        lastSyncedRevision: null,
        lastSyncedAt: null,
      };
      setMetadata(nextMetadata);
      setRemote(snapshot);
      const localDataHash = await hashBackupData(data, preservedFields);
      const classification = snapshot.parsed.isLegacy
        ? 'local_ahead'
        : classifyBackupState(
            localDataHash,
            snapshot.dataHash,
            isBackupDataEmpty(data, preservedFields),
            isBackupDataEmpty(snapshot.parsed.data, snapshot.parsed.preservedFields),
            nextMetadata
          );
      setSyncState(classification);
      if (classification === 'in_sync') {
        updateBaseline(snapshot, localDataHash);
        setMessage('Arquivo oficial vinculado e dados locais conferidos.');
      } else if (classification === 'remote_ahead') {
        setMessage('Arquivo vinculado. O Drive contém dados que este computador ainda não tem.');
      } else if (classification === 'local_ahead') {
        setMessage('Arquivo vinculado. As alterações locais podem ser enviadas após a conferência.');
      } else {
        setMessage('Arquivo vinculado. Há dados diferentes; escolha como resolver o conflito.');
      }
    } catch (error) {
      setSyncState('error');
      setMessage(error instanceof Error ? error.message : 'Falha ao vincular arquivo.');
    } finally {
      setBusyLabel('');
    }
  };

  const handleCreateOfficialFile = async () => {
    const token = getValidDriveAccessToken();
    if (!token) {
      setSyncState('authorization_expired');
      setMessage('Autorize o Drive antes de criar o arquivo oficial.');
      return;
    }
    if (metadata.fileId) {
      setMessage('Já há um arquivo vinculado. Selecione outro pelo Picker para trocar o vínculo.');
      return;
    }
    const approved = window.confirm(
      'Será criado no seu Google Drive um único arquivo chamado ' +
        OFFICIAL_BACKUP_FILENAME +
        ' com os dados atuais deste navegador. Continuar?'
    );
    if (!approved) return;
    setBusyLabel('Criando o arquivo oficial…');
    setSyncState('syncing');
    try {
      const envelope = await createBackupEnvelope(
        data,
        1,
        metadata.installationId,
        preservedFields
      );
      const content = JSON.stringify(envelope);
      const created = await createOfficialBackupFile(token, content);
      const nextMetadata: BackupSyncMetadata = {
        ...metadata,
        fileId: created.id,
        lastSyncedDataHash: null,
        lastSyncedRemoteHash: null,
        lastSyncedRevision: null,
        lastSyncedAt: null,
      };
      setMetadata(nextMetadata);
      const verified = await readRemote(created.id, token, data, preservedFields);
      const expectedHash = await hashBackupData(data, preservedFields);
      if (verified.dataHash !== expectedHash) {
        setRemote(verified);
        setSyncState('conflict');
        setMessage(
          'O arquivo foi criado, mas a conferência retornou outra versão. O vínculo foi mantido e nenhum dado local foi removido.'
        );
        return;
      }
      setRemote(verified);
      updateBaseline(verified, expectedHash);
      setSyncState('in_sync');
      setMessage('Arquivo oficial criado, vinculado e conferido.');
    } catch (error) {
      if (error instanceof DriveApiError && error.status === 401) {
        setDriveAuthorized(false);
        setSyncState('authorization_expired');
      } else {
        setSyncState('error');
      }
      setMessage(error instanceof Error ? error.message : 'Falha ao criar o arquivo oficial.');
    } finally {
      setBusyLabel('');
    }
  };

  const handleUseRemote = async () => {
    if (!remote) return;
    try {
      const applied = await onApplyData(
        remote.parsed.data,
        remote.parsed.preservedFields,
        'restauração do Google Drive',
        remote.document.content
      );
      if (!applied) {
        setMessage('Restauração cancelada; os dados locais foram mantidos.');
        return;
      }
      await savePreservedFields(remote.parsed.preservedFields);
      updateBaseline(remote, remote.dataHash);
      setSyncState('in_sync');
      setMessage('Dados do Drive aplicados após snapshot local e verificação.');
    } catch (error) {
      setSyncState('error');
      setMessage(error instanceof Error ? error.message : 'Falha ao restaurar do Drive.');
    }
  };

  const handleKeepLocal = async () => {
    if (!remote) return;
    const token = getValidDriveAccessToken();
    if (!token) {
      setSyncState('authorization_expired');
      return;
    }
    if (
      !window.confirm(
        'Os dados locais vão substituir o conteúdo atual do arquivo oficial. Um snapshot local será gravado antes do envio. Deseja continuar?'
      )
    ) {
      return;
    }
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
      await writeDataToRemote(
        token,
        remote,
        data,
        fieldsMerge.fields,
        'substituição confirmada pelo usuário'
      );
    } catch (error) {
      setSyncState('error');
      setMessage(error instanceof Error ? error.message : 'Falha ao manter os dados locais.');
    } finally {
      setBusyLabel('');
    }
  };

  const handleSafeMerge = async () => {
    if (!remote) return;
    const result = mergeBackupData(data, remote.parsed.data);
    const fields = mergePreservedFields(
      preservedFields,
      remote.parsed.preservedFields
    );
    const conflicts = [...result.conflicts, ...fields.conflicts];
    if (conflicts.length > 0) {
      setMessage(
        'Mesclagem segura interrompida: ' +
          conflicts.length +
          ' registro(s) têm versões diferentes. Escolha os dados locais ou os do Drive.'
      );
      setSyncState('conflict');
      return;
    }
    const token = getValidDriveAccessToken();
    if (!token) {
      setSyncState('authorization_expired');
      return;
    }
    setBusyLabel('Mesclando os registros sem duplicação…');
    try {
      const applied = await onApplyData(
        result.data,
        fields.fields,
        'mesclagem segura de backup',
        remote.document.content
      );
      if (!applied) {
        setMessage('Mesclagem cancelada; os dados locais foram mantidos.');
        return;
      }
      const mergedHash = await hashBackupData(result.data, fields.fields);
      await writeDataToRemote(
        token,
        remote,
        result.data,
        fields.fields,
        'snapshot antes de mesclar os dois dispositivos'
      );
      setLocalHash(mergedHash);
    } catch (error) {
      setSyncState('error');
      setMessage(error instanceof Error ? error.message : 'Falha ao mesclar os backups.');
    } finally {
      setBusyLabel('');
    }
  };

  const handleDisconnect = async () => {
    clearDriveAccessToken();
    setDriveAuthorized(false);
    if (auth) {
      try {
        await disconnectFirebaseUser(auth);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Falha ao desconectar.');
      }
    }
    setUser(null);
    setSyncState('not_connected');
    setMessage('Conta desconectada. Os dados locais e o vínculo do arquivo foram mantidos.');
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

  const nextSyncLabel = nextAutoSyncAt
    ? new Date(nextAutoSyncAt).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Aguardando autorização e vínculo do arquivo';

  return (
    <section className="space-y-5" aria-labelledby="backup-sync-title">
      <header className="ui-card flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--brand-primary)]">
            <Cloud className="h-4 w-4" />
            Proteção de dados pessoais
          </div>
          <h1 id="backup-sync-title" className="ui-page-title mt-2">
            Backup e sincronização Google Drive
          </h1>
          <p className="ui-page-subtitle mt-2 max-w-3xl">
            Sincronize provas próprias, respostas, desempenho, simulados e marcações de estudo.
            O banco original do aplicativo fica nos arquivos da aplicação e não é duplicado no backup.
          </p>
        </div>
        <div className={'rounded-xl border px-3 py-2 text-xs font-bold tracking-wide ' + statusTone}>
          {STATE_LABELS[syncState]}
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <article className="ui-card space-y-4 p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <ShieldCheck className="h-4 w-4 text-[var(--brand-primary)]" />
            Conta Google e autorização
          </h2>
          {!isFirebaseConfigured() && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">Firebase ainda não configurado</p>
              <p className="mt-1">Crie um projeto exclusivo e preencha estas variáveis no ambiente local:</p>
              <ul className="mt-2 list-inside list-disc font-mono text-xs">
                {missingFirebaseConfig.map((key) => <li key={key}>{key}</li>)}
              </ul>
            </div>
          )}
          <div className="space-y-1 text-sm text-[var(--text-secondary)]">
            <p>
              <span className="font-medium text-[var(--text-primary)]">Firebase:</span>{' '}
              {authLoading ? 'verificando…' : user?.email || 'desconectado'}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Drive:</span>{' '}
              {driveAuthorized ? 'autorizado nesta sessão' : 'não autorizado nesta sessão'}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Escopo:</span>{' '}
              drive.file
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Token Drive:</span>{' '}
              somente memória; não é salvo no navegador
            </p>
          </div>
          {user ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="ui-btn-secondary"
                onClick={handleDriveAuthorization}
                disabled={Boolean(busyLabel) || !hasGoogleDriveOAuthConfig()}
              >
                <ShieldCheck className="h-4 w-4" />
                Autorizar Google Drive
              </button>
              <button
                type="button"
                className="ui-btn-secondary"
                onClick={handleDisconnect}
                disabled={Boolean(busyLabel)}
              >
                <LogOut className="h-4 w-4" />
                Desconectar
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="ui-btn-primary"
              onClick={handleSignIn}
              disabled={!auth || authLoading || Boolean(busyLabel)}
            >
              <LogIn className="h-4 w-4" />
              Conectar Google
            </button>
          )}
          {!hasGoogleDriveOAuthConfig() && (
            <p className="text-xs text-[var(--text-muted)]">
              Configure VITE_GOOGLE_CLIENT_ID antes da autorização. Escolha no OAuth a mesma conta exibida acima.
            </p>
          )}
        </article>

        <article className="ui-card space-y-4 p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <FileCheck2 className="h-4 w-4 text-[var(--brand-primary)]" />
            Arquivo oficial
          </h2>
          <div className="space-y-1 text-sm text-[var(--text-secondary)]">
            <p>
              <span className="font-medium text-[var(--text-primary)]">Nome:</span>{' '}
              {OFFICIAL_BACKUP_FILENAME}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">File ID:</span>{' '}
              <span className="break-all font-mono text-xs">
                {metadata.fileId || 'Ainda não vinculado'}
              </span>
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Última confirmação:</span>{' '}
              {formatDate(metadata.lastSyncedAt)}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">Próximo autosave:</span>{' '}
              {nextSyncLabel}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-btn-secondary"
              onClick={() => void handleSelectFile()}
              disabled={!driveAuthorized || Boolean(busyLabel)}
            >
              <Link2 className="h-4 w-4" />
              Vincular pelo Picker
            </button>
            <button
              type="button"
              className="ui-btn-secondary"
              onClick={() => void handleCreateOfficialFile()}
              disabled={!driveAuthorized || Boolean(busyLabel) || Boolean(metadata.fileId)}
            >
              <CloudUpload className="h-4 w-4" />
              Criar arquivo oficial
            </button>
          </div>
        </article>
      </div>

      <article className="ui-card space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Estado da sincronização</h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {message || 'Conecte a conta, autorize drive.file e vincule o arquivo oficial.'}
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
              disabled={!driveAuthorized || !metadata.fileId || Boolean(busyLabel)}
            >
              <RefreshCw className="h-4 w-4" />
              Sincronizar agora
            </button>
            <button
              type="button"
              className="ui-btn-secondary"
              onClick={() => {
                const token = getValidDriveAccessToken();
                if (!token) {
                  setSyncState('authorization_expired');
                  setMessage('Autorize novamente para consultar o Drive.');
                  return;
                }
                if (!metadata.fileId) {
                  setSyncState('not_linked');
                  return;
                }
                setBusyLabel('Consultando a versão remota…');
                void loadRemoteForCurrentFile(token, metadata.fileId, metadata)
                  .catch((error: unknown) => {
                    setSyncState('error');
                    setMessage(error instanceof Error ? error.message : 'Falha ao consultar o Drive.');
                  })
                  .finally(() => setBusyLabel(''));
              }}
              disabled={!driveAuthorized || !metadata.fileId || Boolean(busyLabel)}
            >
              Conferir atualizações
            </button>
          </div>
        </div>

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
              <button type="button" className="ui-btn-secondary" onClick={() => void handleKeepLocal()} disabled={Boolean(busyLabel)}>
                Manter dados deste computador
              </button>
              <button type="button" className="ui-btn-secondary" onClick={() => void handleUseRemote()} disabled={Boolean(busyLabel)}>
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
        <h2 className="text-base font-semibold">Backup local e preparação dos serviços</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="ui-btn-secondary" onClick={onExportManual}>
            Exportar JSON
          </button>
          <button type="button" className="ui-btn-secondary" onClick={onImportManual}>
            Importar JSON com snapshot
          </button>
        </div>
        <p className="text-xs leading-5 text-[var(--text-muted)]">
          O autosave tenta enviar a cada 20 minutos somente se houver mudanças e a autorização continuar válida.
          Se o token expirar ou a rede cair, os dados permanecem locais e o envio fica pendente.
          O login Firebase usa sessão somente em memória; após recarregar a página, conecte-se novamente.
        </p>
        <p className="text-xs leading-5 text-[var(--text-muted)]">
          Para evitar perda em edições simultâneas, o app lê o arquivo antes e depois do envio, guarda snapshot
          local e interrompe conflitos detectados. O Drive v3 não documenta um compare-and-swap atômico para
          essa atualização de conteúdo; por isso, evite sincronizar dois dispositivos ao mesmo tempo.
          O envio ao fechar a página é apenas uma tentativa e não é garantido pelo navegador.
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
