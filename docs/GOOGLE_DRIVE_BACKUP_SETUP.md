# Configurar backup e sincronização pelo Google Drive

O código de backup já está no aplicativo. Para ativar login e Drive, configure um projeto Firebase/Google Cloud exclusivo para esta aplicação e forneça as variáveis públicas abaixo. Nenhum projeto externo foi criado ou alterado por este repositório.

## 1. Criar e configurar Firebase

1. Crie um projeto Firebase para a Central de Provas e registre um aplicativo Web.
2. Em **Authentication → Sign-in method**, habilite Google.
3. Em **Authentication → Settings → Authorized domains**, adicione `localhost` para desenvolvimento e o domínio de produção da Vercel.
4. Copie a configuração do aplicativo Web. Ela deve preencher `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` e `VITE_FIREBASE_APP_ID`.
5. O código usa persistência de autenticação somente em memória. Depois de recarregar a página, o usuário precisa conectar a conta novamente.

## 2. Configurar Google Drive, OAuth e Picker

1. No Google Cloud Console do mesmo projeto, habilite **Google Drive API** e configure o Google Picker para o projeto.
2. Crie um cliente OAuth do tipo **Aplicativo da Web**. Cadastre as origens JavaScript usadas, incluindo `http://localhost:3000` e o domínio de produção. O fluxo do app usa o token client do Google Identity Services.
3. Na tela de consentimento OAuth, configure o nome do app e os usuários permitidos. Solicite somente o escopo `https://www.googleapis.com/auth/drive.file`.
4. Preencha `VITE_GOOGLE_CLIENT_ID` com o ID OAuth, `VITE_GOOGLE_API_KEY` com a chave do Picker e `VITE_GOOGLE_CLOUD_PROJECT_NUMBER` com o número do projeto.
5. Restrinja a chave de API por referenciadores HTTP aos domínios de desenvolvimento e produção. Restrinja também as APIs permitidas ao Drive/Picker que o projeto usa. Não coloque chave privada, chave de conta de serviço ou segredo OAuth no frontend.

`drive.file` limita o acesso aos arquivos que o usuário cria com este app ou escolhe pelo Picker. O app não pede acesso geral ao Drive.

## 3. Configurar os ambientes

Para desenvolvimento, copie `.env.example` para `.env.local`, mantenha as chaves já usadas pelo projeto e preencha as sete variáveis `VITE_...` com os valores do seu projeto. Reinicie `npm run dev` após alterar o arquivo.

Na Vercel, adicione as mesmas variáveis em **Project → Settings → Environment Variables** para os ambientes desejados e faça um novo deployment. A Vercel injeta `VITE_...` durante a compilação do frontend; trate esses valores como públicos e proteja-os pelas restrições de domínio/API. Não há configuração de servidor ou de banco de dados neste recurso.

## 4. Ativar no primeiro dispositivo e nos demais

1. Abra **Dados e conta → Backup e sincronização**.
2. Conecte a conta Google. Em seguida, autorize o Drive separadamente.
3. No primeiro dispositivo, use **Criar arquivo oficial** para criar `CENTRAL_DE_PROVAS_BACKUP.json` no Drive.
4. Em cada dispositivo seguinte, conecte a mesma conta, autorize `drive.file` e use **Vincular pelo Picker** para escolher o arquivo oficial.
5. Se houver dados diferentes, confira o status. A mesclagem só combina registros sem duplicação quando os IDs e valores não divergem; nos demais casos escolha explicitamente a versão local ou do Drive.

O app verifica o JSON por SHA-256, guarda snapshots locais antes de aplicar/substituir dados e tenta autosave a cada 20 minutos quando a autorização está válida. Também há exportação/importação manual de JSON. Snapshots ficam no IndexedDB daquele navegador; a lista permite restaurar a cópia local verificada ou baixar a versão remota capturada antes de um envio.

## Dados incluídos e limites

O backup sincroniza provas próprias, desempenho e respostas, classificações de raciocínio, análises de distratores, tentativas de simulados e marcações da análise CESGRANRIO 14. As bases originais, PDFs/imagens do aplicativo e PDFs escolhidos localmente não entram no arquivo; os PDFs locais continuam como URLs temporárias do navegador.

O navegador mantém o token Drive somente em memória. Quando ele expira, a sincronização pausa até nova autorização; os dados continuam no armazenamento local. O envio no fechamento da página é apenas uma tentativa do navegador.

O Drive API v3 não documenta uma atualização de conteúdo com compare-and-swap atômico usada por este app. Ele lê antes e depois do envio e interrompe conflitos detectados, mas dois dispositivos gravando exatamente ao mesmo tempo ainda podem disputar a atualização. Sincronize um dispositivo por vez e use os snapshots para recuperação.

Esta implementação não habilita faturamento nem cria recursos pagos. Consulte os limites e políticas atuais do Firebase, Google Cloud e Drive antes de aumentar uso; o consumo de APIs pode depender da configuração e das políticas vigentes.
