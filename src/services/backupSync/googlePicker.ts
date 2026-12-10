import { hasGoogleDriveOAuthConfig } from './googleIdentity';
import { GOOGLE_DRIVE_INTEGRATION_CONFIG } from './driveIntegrationConfig';
import { OFFICIAL_BACKUP_FILENAME } from './driveApi';
import type { GooglePickerApi, GooglePickerView } from './googleBrowserTypes';

export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType?: string;
}

const PICKER_SCRIPT = 'https://apis.google.com/js/api.js';
let pickerPromise: Promise<GooglePickerApi> | null = null;

function loadPicker(): Promise<GooglePickerApi> {
  if (window.google?.picker) return Promise.resolve(window.google.picker);
  if (pickerPromise) return pickerPromise;
  const pending = new Promise<GooglePickerApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="' + PICKER_SCRIPT + '"]'
    );
    const script = existing || document.createElement('script');
    const onLoad = () => {
      if (!window.gapi) {
        reject(new Error('A biblioteca do Google Picker não foi carregada.'));
        return;
      }
      window.gapi.load('picker', {
        callback: () => {
          if (window.google?.picker) resolve(window.google.picker);
          else reject(new Error('O Google Picker não ficou disponível.'));
        },
        onerror: () => {
          reject(new Error('Falha ao inicializar o módulo do Google Picker.'));
        },
        timeout: 20_000,
        ontimeout: () => {
          reject(new Error('Tempo esgotado ao carregar o Google Picker.'));
        },
      });
    };
    script.onload = onLoad;
    script.onerror = () => {
      script.remove();
      reject(new Error('Não foi possível carregar o Google Picker.'));
    };
    if (!existing) {
      script.src = PICKER_SCRIPT;
      script.async = true;
      document.head.appendChild(script);
    } else if (window.gapi) {
      onLoad();
    }
  }).catch((error: unknown) => {
    pickerPromise = null;
    throw error;
  });
  pickerPromise = pending;
  return pending;
}

export async function pickOfficialBackupFile(token: string): Promise<PickedDriveFile | null> {
  const apiKey = GOOGLE_DRIVE_INTEGRATION_CONFIG.pickerApiKey.trim();
  const projectNumber = GOOGLE_DRIVE_INTEGRATION_CONFIG.projectNumber.trim();
  if (!hasGoogleDriveOAuthConfig() || !apiKey || !projectNumber) {
    throw new Error(
      'Preencha clientId, pickerApiKey e projectNumber em src/services/backupSync/driveIntegrationConfig.ts.'
    );
  }
  const pickerApi = await loadPicker();
  return new Promise((resolve, reject) => {
    let finished = false;
    const finish = (file: PickedDriveFile | null) => {
      if (finished) return;
      finished = true;
      resolve(file);
    };
    const view: GooglePickerView = new pickerApi.DocsView(pickerApi.ViewId.DOCS)
      .setMimeTypes('application/json')
      .setIncludeFolders(false);
    const picker = new pickerApi.PickerBuilder()
      .setAppId(projectNumber)
      .setOAuthToken(token)
      .setDeveloperKey(apiKey)
      .setTitle('Selecione ' + OFFICIAL_BACKUP_FILENAME)
      .addView(view)
      .setCallback((data) => {
        if (data.action === pickerApi.Action.CANCEL) {
          finish(null);
          return;
        }
        if (data.action !== pickerApi.Action.PICKED) return;
        const selected = data.docs?.[0];
        if (!selected?.id || !selected.name) {
          reject(new Error('O Google Picker não retornou um arquivo válido.'));
          return;
        }
        finish({
          id: selected.id,
          name: selected.name,
          mimeType: selected.mimeType,
        });
      })
      .build();
    picker.setVisible(true);
  });
}
