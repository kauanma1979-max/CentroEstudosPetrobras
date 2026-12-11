import type { DriveIntegrationConfig } from './types';

export const OFFICIAL_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const OFFICIAL_BACKUP_FILENAME = 'CENTRAL_DE_PROVAS_BACKUP.json';
export const OFFICIAL_BACKUP_FILE_ID = '1ZrCTqWiNpExsBuCtIPnqztZlwRDnKLlK';

/**
 * Configuração pública direta da integração Google Drive da Central de Provas.
 * Preencha os três identificadores abaixo com as credenciais do projeto Google Cloud
 * antes da homologação real no navegador.
 *
 * ATENÇÃO:
 * - Não utilizar Firebase API Key.
 * - Não inserir Client Secret.
 * - Não utilizar arquivos .env ou variáveis VITE_*.
 */
export const GOOGLE_DRIVE_CONFIG: DriveIntegrationConfig = {
  clientId: '663808272885-esnga75ubrver1qnibpk8l8mpvjs7rij.apps.googleusercontent.com',
  pickerApiKey: 'AIzaSyAVQA_YYyMst5xIypebnOPJpYPYL9yGDkE',
  projectNumber: '663808272885',
  driveScope: OFFICIAL_DRIVE_SCOPE,
  officialFileName: OFFICIAL_BACKUP_FILENAME,
};

function isConfiguredCredentialValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  if (
    upper.startsWith('INSIRA_') ||
    upper.startsWith('PREENCHA_') ||
    upper.startsWith('TODO') ||
    upper.startsWith('PLACEHOLDER') ||
    trimmed.startsWith('<')
  ) {
    return false;
  }
  return true;
}

export function hasGoogleOAuthConfig(
  config: DriveIntegrationConfig = GOOGLE_DRIVE_CONFIG
): boolean {
  return (
    isConfiguredCredentialValue(config.clientId) &&
    config.driveScope === OFFICIAL_DRIVE_SCOPE
  );
}

export function hasGooglePickerConfig(
  config: DriveIntegrationConfig = GOOGLE_DRIVE_CONFIG
): boolean {
  return (
    isConfiguredCredentialValue(config.pickerApiKey) &&
    /^\d+$/.test(config.projectNumber.trim())
  );
}

export function hasCompleteDriveConfig(
  config: DriveIntegrationConfig = GOOGLE_DRIVE_CONFIG
): boolean {
  return hasGoogleOAuthConfig(config) && hasGooglePickerConfig(config);
}

export function getMissingDriveConfigFields(
  config: DriveIntegrationConfig = GOOGLE_DRIVE_CONFIG
): string[] {
  const missing: string[] = [];
  if (!isConfiguredCredentialValue(config.clientId)) {
    missing.push('Google OAuth Client ID (clientId)');
  }
  if (!isConfiguredCredentialValue(config.pickerApiKey)) {
    missing.push('Google Picker API Key (pickerApiKey)');
  }
  if (!/^\d+$/.test(config.projectNumber.trim())) {
    missing.push('Google Cloud Project Number (projectNumber)');
  }
  return missing;
}
