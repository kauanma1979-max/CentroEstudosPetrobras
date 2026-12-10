import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BackupSyncView } from '../../components/BackupSyncView';
import {
  clearDriveAccessToken,
  DRIVE_FILE_SCOPE,
  getValidDriveAccessToken,
  hasGoogleDriveOAuthConfig,
  requestDriveAccessToken,
} from './googleIdentity';
import { GOOGLE_DRIVE_INTEGRATION_CONFIG } from './driveIntegrationConfig';
import { hasGoogleDrivePickerConfig } from './googlePicker';
import { BACKUP_AUTOSAVE_ENABLED } from './syncController';
import {
  deriveBackupFlowStage,
  deriveBackupUiControls,
  deriveSyncStateAfterAuthChange,
  type BackupUiStateInput,
} from './uiStateMachine';
import { createEmptyBackupSyncData, type BackupSyncMetadata } from './types';

function makeBaseInput(overrides: Partial<BackupUiStateInput> = {}): BackupUiStateInput {
  return {
    firebaseConfigured: true,
    authLoading: false,
    authAvailable: true,
    isAuthenticated: false,
    userEmail: null,
    driveAuthorized: false,
    hasDriveOAuthConfig: hasGoogleDriveOAuthConfig(),
    hasPickerConfig: hasGoogleDrivePickerConfig(),
    fileId: null,
    isOnline: true,
    busyLabel: '',
    hasPendingLink: false,
    autosaveEnabled: BACKUP_AUTOSAVE_ENABLED,
    ...overrides,
  };
}

function makeMetadata(fileId: string | null = null): BackupSyncMetadata {
  return {
    fileId,
    installationId: 'test-pc',
    lastSyncedDataHash: null,
    lastSyncedRemoteHash: null,
    lastSyncedRevision: null,
    lastSyncedAt: null,
  };
}

function getRenderedButtonDisabled(html: string, buttonLabel: string): boolean {
  const escaped = buttonLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = html.match(
    new RegExp(`<button([^>]*)>(?:(?!</button>)[\\s\\S])*?${escaped}(?:(?!</button>)[\\s\\S])*?</button>`)
  );
  assert.ok(match, `Botão "${buttonLabel}" não encontrado no HTML renderizado.`);
  return /\bdisabled(?:="")?(?:\s|$|>)/.test(match[1]);
}

function withMockWindow(
  mockWindow: unknown,
  fn: () => Promise<void>
): Promise<void> {
  const prevWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: mockWindow,
  });
  return fn().finally(() => {
    clearDriveAccessToken();
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: prevWindow,
      });
    }
  });
}

test('scenarios 1, 3, 7, 8: 4-state UI state machine governs Firebase login, Drive OAuth, Picker, and File ID sync locks accurately', () => {
  // Estado 1 — Sem login: apenas Conectar Google habilitado
  const estado1 = deriveBackupUiControls(makeBaseInput());
  assert.equal(estado1.stage, 'estado_1_sem_login');
  assert.equal(estado1.controls.signIn.disabled, false);
  assert.equal(estado1.controls.authorizeDrive.disabled, true);
  assert.equal(estado1.controls.openPicker.disabled, true);
  assert.equal(estado1.controls.createOfficialFile.disabled, true);
  assert.equal(estado1.controls.syncManual.disabled, true);
  assert.ok(estado1.sectionHints.account);
  assert.ok(estado1.sectionHints.file);
  assert.ok(estado1.sectionHints.sync);

  // Cenário 1 & 3 — Após login Firebase, sem Drive e sem File ID:
  // "Autorizar Google Drive" DEVE estar habilitado e NUNCA exige File ID
  const estado2 = deriveBackupUiControls(
    makeBaseInput({
      isAuthenticated: true,
      userEmail: 'usuario@gmail.com',
      driveAuthorized: false,
      fileId: null,
    })
  );
  assert.equal(estado2.stage, 'estado_2_firebase_conectado_sem_drive');
  assert.equal(estado2.controls.authorizeDrive.disabled, false);
  assert.equal(estado2.controls.disconnect.disabled, false);
  assert.equal(estado2.controls.openPicker.disabled, true);
  assert.equal(estado2.controls.createOfficialFile.disabled, true);
  assert.equal(estado2.controls.syncManual.disabled, true);
  assert.match(estado2.controls.openPicker.reason || '', /Autorize o Google Drive/);

  // Cenário 1b — Mesmo com authLoading=true residual, se o usuário já autenticou, Autorizar Drive NÃO fica bloqueado
  const estado2AuthLoading = deriveBackupUiControls(
    makeBaseInput({
      authLoading: true,
      isAuthenticated: true,
      userEmail: 'usuario@gmail.com',
      driveAuthorized: false,
    })
  );
  assert.equal(estado2AuthLoading.controls.authorizeDrive.disabled, false);

  // Cenário 7 & 8 — Drive autorizado, sem File ID vinculado:
  // Picker e Criar arquivo oficial liberados; apenas sincronização/restauração bloqueadas
  const estado3 = deriveBackupUiControls(
    makeBaseInput({
      isAuthenticated: true,
      userEmail: 'usuario@gmail.com',
      driveAuthorized: true,
      fileId: null,
    })
  );
  assert.equal(estado3.stage, 'estado_3_drive_autorizado_sem_arquivo');
  assert.equal(estado3.controls.authorizeDrive.disabled, false);
  assert.equal(estado3.controls.openPicker.disabled, false);
  assert.equal(estado3.controls.createOfficialFile.disabled, false);
  assert.equal(estado3.controls.syncManual.disabled, true);
  assert.equal(estado3.controls.restoreFromDrive.disabled, true);
  assert.equal(estado3.controls.checkUpdates.disabled, true);
  assert.match(estado3.controls.syncManual.reason || '', /CENTRAL_DE_PROVAS_BACKUP\.json/);

  // Estado 4 — Drive autorizado + File ID vinculado: sincronização manual liberada; autosave continua desativado
  assert.equal(BACKUP_AUTOSAVE_ENABLED, false);
  const estado4 = deriveBackupUiControls(
    makeBaseInput({
      isAuthenticated: true,
      userEmail: 'usuario@gmail.com',
      driveAuthorized: true,
      fileId: 'drive-file-123',
    })
  );
  assert.equal(estado4.stage, 'estado_4_drive_autorizado_com_arquivo');
  assert.equal(estado4.controls.authorizeDrive.disabled, false);
  assert.equal(estado4.controls.openPicker.disabled, false);
  assert.equal(estado4.controls.createOfficialFile.disabled, true);
  assert.equal(estado4.controls.syncManual.disabled, false);
  assert.equal(estado4.controls.restoreFromDrive.disabled, false);
  assert.equal(estado4.controls.checkUpdates.disabled, false);
});

test('scenarios 2, 4, 5, 6: valid Client ID initiates Drive OAuth, updates state on success, and clears cleanly on cancel or error', async () => {
  assert.equal(hasGoogleDriveOAuthConfig(), true);
  assert.ok(GOOGLE_DRIVE_INTEGRATION_CONFIG.clientId.includes('.apps.googleusercontent.com'));

  let behavior: 'success' | 'cancel' | 'error' | 'throw_sync' = 'success';
  let capturedClientId = '';
  let capturedScope = '';

  const mockWindow = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    google: {
      accounts: {
        oauth2: {
          initTokenClient: (opts: {
            client_id: string;
            scope: string;
            callback: (res: { access_token?: string; expires_in?: number; scope?: string; error?: string }) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => {
            capturedClientId = opts.client_id;
            capturedScope = opts.scope;
            if (behavior === 'throw_sync') {
              throw new Error('Falha síncrona simulada no GIS');
            }
            return {
              requestAccessToken: () => {
                if (behavior === 'success') {
                  opts.callback({
                    access_token: 'mem-oauth-token',
                    expires_in: 3600,
                    scope: DRIVE_FILE_SCOPE,
                  });
                } else if (behavior === 'cancel') {
                  opts.error_callback?.({ type: 'popup_closed' });
                } else {
                  opts.callback({ error: 'access_denied' });
                }
              },
            };
          },
        },
      },
    },
  };

  await withMockWindow(mockWindow, async () => {
    // Cenário 2 & 4 — Client ID válido inicia OAuth e conclui autorização -> desbloqueia Etapa 3
    behavior = 'success';
    const token = await requestDriveAccessToken('usuario@gmail.com');
    assert.equal(token, 'mem-oauth-token');
    assert.equal(capturedClientId, GOOGLE_DRIVE_INTEGRATION_CONFIG.clientId);
    assert.equal(capturedScope, DRIVE_FILE_SCOPE);
    assert.equal(getValidDriveAccessToken(), 'mem-oauth-token');

    const nextSyncState = deriveSyncStateAfterAuthChange({
      previousState: 'drive_not_authorized',
      isAuthenticated: true,
      driveAuthorized: Boolean(getValidDriveAccessToken()),
      fileId: null,
      isOnline: true,
    });
    assert.equal(nextSyncState, 'not_linked');
    assert.equal(
      deriveBackupFlowStage({
        isAuthenticated: true,
        driveAuthorized: Boolean(getValidDriveAccessToken()),
        fileId: null,
      }),
      'estado_3_drive_autorizado_sem_arquivo'
    );

    // Cenário 5 — OAuth cancelado pelo usuário: token limpo e botões NÃO ficam bloqueados
    clearDriveAccessToken();
    behavior = 'cancel';
    await assert.rejects(
      requestDriveAccessToken('usuario@gmail.com'),
      /fechada antes da conclusão/
    );
    assert.equal(getValidDriveAccessToken(), null);
    const afterCancel = deriveBackupUiControls(
      makeBaseInput({
        isAuthenticated: true,
        userEmail: 'usuario@gmail.com',
        driveAuthorized: false,
        busyLabel: '',
      })
    );
    assert.equal(afterCancel.controls.authorizeDrive.disabled, false);

    // Cenário 6 — OAuth com erro ou exceção síncrona: limpa corretamente e permite nova tentativa
    behavior = 'error';
    await assert.rejects(requestDriveAccessToken('usuario@gmail.com'), /access_denied/);
    behavior = 'throw_sync';
    await assert.rejects(
      requestDriveAccessToken('usuario@gmail.com'),
      /Falha síncrona simulada/
    );
    const afterError = deriveBackupUiControls(
      makeBaseInput({
        isAuthenticated: true,
        userEmail: 'usuario@gmail.com',
        driveAuthorized: false,
        busyLabel: '',
      })
    );
    assert.equal(afterError.controls.authorizeDrive.disabled, false);
  });
});

test('scenario 9 & rendered BackupSyncView: verifies real component button disabled states across all 4 states and no residual locks', () => {
  const emptyData = createEmptyBackupSyncData();
  const baseProps = {
    data: emptyData,
    baseQuestions: [],
    onApplyData: async () => true,
    onExportManual: () => {},
    onImportManual: () => {},
  };

  // Estado 1 renderizado
  const htmlEstado1 = renderToStaticMarkup(
    React.createElement(BackupSyncView, {
      ...baseProps,
      initialViewState: {
        authAvailable: true,
        authLoading: false,
        userEmail: null,
        driveAuthorized: false,
        metadata: makeMetadata(null),
      },
    })
  );
  assert.match(htmlEstado1, /NÃO CONECTADO/);
  assert.equal(getRenderedButtonDisabled(htmlEstado1, 'Conectar Google'), false);
  assert.equal(getRenderedButtonDisabled(htmlEstado1, 'Vincular arquivo oficial'), true);
  assert.equal(getRenderedButtonDisabled(htmlEstado1, 'Criar arquivo oficial'), true);
  assert.equal(getRenderedButtonDisabled(htmlEstado1, 'Sincronizar agora'), true);

  // Estado 2 renderizado (login Firebase concluído, sem Drive e sem File ID)
  const htmlEstado2 = renderToStaticMarkup(
    React.createElement(BackupSyncView, {
      ...baseProps,
      initialViewState: {
        authAvailable: true,
        authLoading: false,
        userEmail: 'estudante@gmail.com',
        driveAuthorized: false,
        metadata: makeMetadata(null),
      },
    })
  );
  assert.match(htmlEstado2, /estudante@gmail\.com/);
  assert.match(htmlEstado2, /DRIVE NÃO AUTORIZADO/);
  assert.equal(getRenderedButtonDisabled(htmlEstado2, 'Autorizar Google Drive'), false);
  assert.equal(getRenderedButtonDisabled(htmlEstado2, 'Desconectar Google'), false);
  assert.equal(getRenderedButtonDisabled(htmlEstado2, 'Vincular arquivo oficial'), true);
  assert.equal(getRenderedButtonDisabled(htmlEstado2, 'Criar arquivo oficial'), true);
  assert.equal(getRenderedButtonDisabled(htmlEstado2, 'Sincronizar agora'), true);

  // Estado 3 renderizado (Drive autorizado, sem File ID)
  const htmlEstado3 = renderToStaticMarkup(
    React.createElement(BackupSyncView, {
      ...baseProps,
      initialViewState: {
        authAvailable: true,
        authLoading: false,
        userEmail: 'estudante@gmail.com',
        driveAuthorized: true,
        metadata: makeMetadata(null),
      },
    })
  );
  assert.match(htmlEstado3, /NÃO VINCULADO/);
  assert.equal(getRenderedButtonDisabled(htmlEstado3, 'Autorizar Google Drive'), false);
  assert.equal(getRenderedButtonDisabled(htmlEstado3, 'Vincular arquivo oficial'), false);
  assert.equal(getRenderedButtonDisabled(htmlEstado3, 'Criar arquivo oficial'), false);
  assert.equal(getRenderedButtonDisabled(htmlEstado3, 'Sincronizar agora'), true);
  assert.equal(getRenderedButtonDisabled(htmlEstado3, 'Restaurar backup'), true);
  assert.equal(getRenderedButtonDisabled(htmlEstado3, 'Conferir atualizações'), true);

  // Estado 4 renderizado (Drive autorizado + File ID vinculado)
  const htmlEstado4 = renderToStaticMarkup(
    React.createElement(BackupSyncView, {
      ...baseProps,
      initialViewState: {
        authAvailable: true,
        authLoading: false,
        userEmail: 'estudante@gmail.com',
        driveAuthorized: true,
        metadata: makeMetadata('official-file-id-1'),
      },
    })
  );
  assert.match(htmlEstado4, /SINCRONIZADO/);
  assert.equal(getRenderedButtonDisabled(htmlEstado4, 'Autorizar Google Drive'), false);
  assert.equal(getRenderedButtonDisabled(htmlEstado4, 'Vincular arquivo oficial'), false);
  assert.equal(getRenderedButtonDisabled(htmlEstado4, 'Criar arquivo oficial'), true);
  assert.equal(getRenderedButtonDisabled(htmlEstado4, 'Sincronizar agora'), false);
  assert.equal(getRenderedButtonDisabled(htmlEstado4, 'Restaurar backup'), false);
  assert.equal(getRenderedButtonDisabled(htmlEstado4, 'Conferir atualizações'), false);

  // Cenário 9: Nenhum estado residual bloqueia após limpar busyLabel / pendingLink / desconexão
  const busyState = deriveBackupUiControls(
    makeBaseInput({
      isAuthenticated: true,
      userEmail: 'estudante@gmail.com',
      driveAuthorized: true,
      busyLabel: 'Aguardando autorização do Drive…',
    })
  );
  assert.equal(busyState.controls.authorizeDrive.disabled, true);
  const clearedBusyState = deriveBackupUiControls(
    makeBaseInput({
      isAuthenticated: true,
      userEmail: 'estudante@gmail.com',
      driveAuthorized: true,
      busyLabel: '',
      hasPendingLink: false,
    })
  );
  assert.equal(clearedBusyState.controls.authorizeDrive.disabled, false);
  assert.equal(clearedBusyState.controls.openPicker.disabled, false);
  assert.equal(clearedBusyState.controls.createOfficialFile.disabled, false);

  // Após desconexão -> retorna ao Estado 1 sem bloqueio residual
  const afterDisconnect = deriveSyncStateAfterAuthChange({
    previousState: 'error',
    isAuthenticated: false,
    driveAuthorized: false,
    fileId: 'official-file-id-1',
    isOnline: true,
  });
  assert.equal(afterDisconnect, 'not_connected');
  const controlsAfterDisconnect = deriveBackupUiControls(
    makeBaseInput({
      isAuthenticated: false,
      driveAuthorized: false,
      fileId: 'official-file-id-1',
      busyLabel: '',
      hasPendingLink: false,
    })
  );
  assert.equal(controlsAfterDisconnect.controls.signIn.disabled, false);
});
