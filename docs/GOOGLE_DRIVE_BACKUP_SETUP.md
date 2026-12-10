# Configurar backup e sincronização pelo Google Drive

A configuração da integração Firebase Authentication + Google Drive / Google Picker é centralizada em um único arquivo, sem `.env.local` e sem variáveis `VITE_*` adicionais:

- `src/services/backupSync/driveIntegrationConfig.ts`

Nenhum projeto externo foi criado ou alterado por este repositório.

## 1. Preencher a configuração do Firebase (`CENTRAL DE PROVAS PETROBRAS`)

No arquivo `src/services/backupSync/driveIntegrationConfig.ts`, preencha `CENTRAL_PROVAS_FIREBASE_CONFIG` com os dados públicos do aplicativo Web criado no Firebase (Authentication Google ativado, domínios autorizados `localhost` e produção, plano gratuito Spark):

- `apiKey`
- `authDomain`
- `projectId`
- `appId`

O login usa `inMemoryPersistence`: após recarregar a página, o usuário conecta a conta novamente.

## 2. Preencher a configuração do Google Drive e Picker (`CentroEstudosPetrobras Drive`)

No mesmo arquivo (`GOOGLE_DRIVE_INTEGRATION_CONFIG`), preencha:

- `clientId`: Client ID OAuth Web (sem Client Secret no frontend)
- `pickerApiKey`: API Key pública com restrição por referenciador HTTP e APIs Drive/Picker
- `projectNumber`: número do projeto Google Cloud

O aplicativo solicita apenas o escopo mínimo `https://www.googleapis.com/auth/drive.file` e mantém o `access_token` exclusivamente em memória.

## 3. Ativar no primeiro dispositivo e nos demais

1. Abra **Dados e conta → Backup e sincronização**.
2. Conecte a conta Google via Firebase Authentication e autorize o acesso `drive.file`.
3. No primeiro dispositivo, use **Criar arquivo oficial** para criar `CENTRAL_DE_PROVAS_BACKUP.json` no Drive.
4. Nos demais computadores, conecte a mesma conta, autorize `drive.file` e use **Vincular arquivo oficial** pelo Google Picker para reutilizar o mesmo `File ID`.
