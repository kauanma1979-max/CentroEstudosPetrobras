/**
 * Configuração centralizada e pública da integração Firebase + Google Drive
 * para o Central de Provas (sem arquivos .env adicionais e sem Client Secret).
 *
 * Preencha apenas com os identificadores públicos dos projetos:
 * - Firebase: CENTRAL DE PROVAS PETROBRAS (Authentication Google, plano Spark)
 * - Google Cloud: CentroEstudosPetrobras Drive (Drive API v3 + Picker API)
 */
export const CENTRAL_PROVAS_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCPFf9ze67ikrc5y8KZoPIqLVgoI3ooDZE',
  authDomain: 'central-de-provas-petrobras.firebaseapp.com',
  projectId: 'central-de-provas-petrobras',
  appId: '1:808861759491:web:f39270d97805e803c97636',
} as const;

export const GOOGLE_DRIVE_INTEGRATION_CONFIG = {
  /** Client ID OAuth Web (nunca colocar Client Secret no frontend). */
  clientId: '663808272885-esnga75ubrver1qnibpk8l8mpvjs7rij.apps.googleusercontent.com',
  /** Chave pública restrita por domínio/APIs usada exclusivamente pelo Google Picker. */
  pickerApiKey: 'AIzaSyAVQA_YYyMst5xIypebnOPJpYPYL9yGDkE',
  /** Número do projeto Google Cloud (necessário para o Google Picker com drive.file). */
  projectNumber: '663808272885',
  /** Escopo mínimo para criar e ler apenas arquivos do app ou escolhidos no Picker. */
  driveScope: 'https://www.googleapis.com/auth/drive.file',
} as const;

export function getMissingFirebaseFields(): string[] {
  return Object.entries(CENTRAL_PROVAS_FIREBASE_CONFIG)
    .filter(([, value]) => !value.trim())
    .map(([key]) => key);
}

export function getMissingGoogleDriveFields(): string[] {
  return (['clientId', 'pickerApiKey', 'projectNumber'] as const).filter(
    (key) => !GOOGLE_DRIVE_INTEGRATION_CONFIG[key].trim()
  );
}
