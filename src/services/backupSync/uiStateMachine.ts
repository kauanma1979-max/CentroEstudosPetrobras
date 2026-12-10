import { OFFICIAL_BACKUP_FILENAME } from './driveApi';
import type { BackupSyncState } from './types';

export type BackupFlowStage =
  | 'estado_1_sem_login'
  | 'estado_2_firebase_conectado_sem_drive'
  | 'estado_3_drive_autorizado_sem_arquivo'
  | 'estado_4_drive_autorizado_com_arquivo';

export interface ButtonControlState {
  disabled: boolean;
  reason: string | null;
}

export interface BackupUiStateInput {
  firebaseConfigured: boolean;
  authLoading: boolean;
  authAvailable: boolean;
  isAuthenticated: boolean;
  userEmail: string | null;
  driveAuthorized: boolean;
  hasDriveOAuthConfig: boolean;
  hasPickerConfig: boolean;
  fileId: string | null;
  isOnline: boolean;
  busyLabel: string;
  hasPendingLink: boolean;
  autosaveEnabled: boolean;
}

export interface BackupUiControlsState {
  stage: BackupFlowStage;
  stageStepNumber: 1 | 2 | 3 | 4;
  stageTitle: string;
  stageDescription: string;
  isBusy: boolean;
  controls: {
    signIn: ButtonControlState;
    authorizeDrive: ButtonControlState;
    disconnect: ButtonControlState;
    openPicker: ButtonControlState;
    createOfficialFile: ButtonControlState;
    syncManual: ButtonControlState;
    restoreFromDrive: ButtonControlState;
    checkUpdates: ButtonControlState;
  };
  sectionHints: {
    account: string | null;
    file: string | null;
    sync: string | null;
  };
}

function enabledControl(): ButtonControlState {
  return { disabled: false, reason: null };
}

function disabledControl(reason: string): ButtonControlState {
  return { disabled: true, reason };
}

export function deriveBackupFlowStage(
  input: Pick<BackupUiStateInput, 'isAuthenticated' | 'driveAuthorized' | 'fileId'>
): BackupFlowStage {
  if (!input.isAuthenticated) {
    return 'estado_1_sem_login';
  }
  if (!input.driveAuthorized) {
    return 'estado_2_firebase_conectado_sem_drive';
  }
  if (!input.fileId) {
    return 'estado_3_drive_autorizado_sem_arquivo';
  }
  return 'estado_4_drive_autorizado_com_arquivo';
}

export function deriveBackupUiControls(input: BackupUiStateInput): BackupUiControlsState {
  const busyText = input.busyLabel.trim();
  const isBusy = Boolean(busyText);
  const stage = deriveBackupFlowStage(input);

  const stageMeta: Record<
    BackupFlowStage,
    { step: 1 | 2 | 3 | 4; title: string; description: string }
  > = {
    estado_1_sem_login: {
      step: 1,
      title: 'Etapa 1 de 4 — Conectar conta Google',
      description:
        'Conecte sua conta Google no Firebase para liberar a autorização do Google Drive.',
    },
    estado_2_firebase_conectado_sem_drive: {
      step: 2,
      title: 'Etapa 2 de 4 — Autorizar Google Drive',
      description:
        'Conta conectada' +
        (input.userEmail ? ` (${input.userEmail})` : '') +
        '. Clique em "Autorizar Google Drive" para liberar o seletor (Picker) e a criação/vinculação do arquivo oficial — nenhum File ID é exigido nesta etapa.',
    },
    estado_3_drive_autorizado_sem_arquivo: {
      step: 3,
      title: 'Etapa 3 de 4 — Vincular ou criar arquivo oficial',
      description:
        'Google Drive autorizado nesta sessão. Escolha "Vincular arquivo oficial" (Picker) ou "Criar arquivo oficial" para configurar ' +
        OFFICIAL_BACKUP_FILENAME +
        '.',
    },
    estado_4_drive_autorizado_com_arquivo: {
      step: 4,
      title: 'Etapa 4 de 4 — Pronto para sincronização manual',
      description: input.autosaveEnabled
        ? 'Google Drive autorizado e arquivo oficial vinculado. Sincronização manual e autosave ativos.'
        : 'Google Drive autorizado e arquivo oficial vinculado. Utilize "Sincronizar agora", "Restaurar backup" ou "Conferir atualizações" manualmente.',
    },
  };

  // Sign-in button (Estado 1)
  const signIn: ButtonControlState = input.isAuthenticated
    ? disabledControl('Conta Google já conectada.')
    : !input.firebaseConfigured
      ? disabledControl(
          'Preencha a configuração pública do Firebase em src/services/backupSync/driveIntegrationConfig.ts.'
        )
      : input.authLoading
        ? disabledControl('Inicializando sessão do Firebase Authentication…')
        : !input.authAvailable
          ? disabledControl(
              'O serviço de login Firebase não ficou disponível neste navegador. Recarregue ou verifique sua rede.'
            )
          : isBusy
            ? disabledControl(busyText)
            : enabledControl();

  // Disconnect button (Estados 2, 3, 4)
  const disconnect: ButtonControlState = !input.isAuthenticated
    ? disabledControl('Nenhuma conta Google conectada.')
    : isBusy
      ? disabledControl(busyText)
      : enabledControl();

  // Authorize Google Drive button (Estados 2, 3, 4 — NEVER requires File ID!)
  const authorizeDrive: ButtonControlState = !input.isAuthenticated
    ? disabledControl('Conecte sua conta Google primeiro para autorizar o Google Drive.')
    : !input.hasDriveOAuthConfig
      ? disabledControl(
          'Client ID OAuth ausente em src/services/backupSync/driveIntegrationConfig.ts.'
        )
      : isBusy
        ? disabledControl(busyText)
        : enabledControl();

  // Open Picker button (Estados 3, 4)
  const openPicker: ButtonControlState = !input.isAuthenticated
    ? disabledControl('Conecte sua conta Google na etapa 1.')
    : !input.driveAuthorized
      ? disabledControl(
          'Autorize o Google Drive acima (etapa 2) para habilitar o Google Picker.'
        )
      : !input.hasPickerConfig
        ? disabledControl(
            'Configuração do Google Picker incompleta em src/services/backupSync/driveIntegrationConfig.ts.'
          )
        : !input.isOnline
          ? disabledControl('Sem conexão com a internet para abrir o Google Picker.')
          : input.hasPendingLink
            ? disabledControl('Confirme ou cancele a vinculação pendente acima antes de abrir o Picker.')
            : isBusy
              ? disabledControl(busyText)
              : enabledControl();

  // Create Official File button (Estado 3 only)
  const createOfficialFile: ButtonControlState = !input.isAuthenticated
    ? disabledControl('Conecte sua conta Google na etapa 1.')
    : !input.driveAuthorized
      ? disabledControl(
          'Autorize o Google Drive acima (etapa 2) antes de criar o arquivo oficial.'
        )
      : Boolean(input.fileId)
        ? disabledControl(
            'Já existe um arquivo oficial vinculado. Use "Vincular arquivo oficial" apenas se precisar trocar o arquivo.'
          )
        : !input.isOnline
          ? disabledControl('Sem conexão com a internet para criar o arquivo no Drive.')
          : input.hasPendingLink
            ? disabledControl('Confirme ou cancele a vinculação pendente acima.')
            : isBusy
              ? disabledControl(busyText)
              : enabledControl();

  // Sync / Restore / Check Updates buttons (Estado 4 only)
  const syncBlockerReason = !input.isAuthenticated
    ? 'Conecte sua conta Google (etapa 1) e autorize o Google Drive (etapa 2) para sincronizar.'
    : !input.driveAuthorized
      ? 'Autorize o Google Drive (etapa 2) para habilitar a sincronização e restauração.'
      : !input.fileId
        ? `Vincule ou crie o arquivo oficial ${OFFICIAL_BACKUP_FILENAME} (etapa 3) para habilitar a sincronização.`
        : !input.isOnline
          ? 'Sem conexão com a internet. Os dados locais continuam salvos neste navegador.'
          : input.hasPendingLink
            ? 'Conclua a confirmação de vínculo do arquivo acima antes de sincronizar.'
            : isBusy
              ? busyText
              : null;

  const syncControl = syncBlockerReason
    ? disabledControl(syncBlockerReason)
    : enabledControl();

  const accountHint =
    stage === 'estado_1_sem_login'
      ? signIn.reason || 'Conecte sua conta Google no Firebase para liberar a autorização do Google Drive.'
      : !input.hasDriveOAuthConfig
        ? authorizeDrive.reason
        : stage === 'estado_2_firebase_conectado_sem_drive'
          ? 'Firebase conectado. Autorize o acesso drive.file nesta sessão para liberar o Picker e o backup no Drive.'
          : null;

  const fileHint =
    stage === 'estado_1_sem_login' || stage === 'estado_2_firebase_conectado_sem_drive'
      ? openPicker.reason
      : stage === 'estado_3_drive_autorizado_sem_arquivo'
        ? input.hasPendingLink
          ? 'Confirme ou cancele a vinculação pendente exibida no topo desta tela.'
          : !input.hasPickerConfig
            ? openPicker.reason
            : 'Nenhum arquivo vinculado ainda. Use "Vincular arquivo oficial" ou "Criar arquivo oficial".'
        : createOfficialFile.reason;

  const syncHint = syncBlockerReason;

  return {
    stage,
    stageStepNumber: stageMeta[stage].step,
    stageTitle: stageMeta[stage].title,
    stageDescription: stageMeta[stage].description,
    isBusy,
    controls: {
      signIn,
      authorizeDrive,
      disconnect,
      openPicker,
      createOfficialFile,
      syncManual: syncControl,
      restoreFromDrive: syncControl,
      checkUpdates: syncControl,
    },
    sectionHints: {
      account: accountHint,
      file: fileHint,
      sync: syncHint,
    },
  };
}

export function deriveSyncStateAfterAuthChange(params: {
  previousState: BackupSyncState;
  isAuthenticated: boolean;
  driveAuthorized: boolean;
  fileId: string | null;
  isOnline: boolean;
  hasPendingChanges?: boolean;
}): BackupSyncState {
  const {
    previousState,
    isAuthenticated,
    driveAuthorized,
    fileId,
    isOnline,
    hasPendingChanges = false,
  } = params;

  if (!isOnline) return 'offline';
  if (!isAuthenticated) return 'not_connected';
  if (!driveAuthorized) {
    return previousState === 'authorization_expired'
      ? 'authorization_expired'
      : 'drive_not_authorized';
  }
  if (!fileId) return 'not_linked';
  if (
    previousState === 'not_connected' ||
    previousState === 'drive_not_authorized' ||
    previousState === 'not_linked' ||
    previousState === 'authorization_expired'
  ) {
    return hasPendingChanges ? 'local_ahead' : 'in_sync';
  }
  return previousState;
}
