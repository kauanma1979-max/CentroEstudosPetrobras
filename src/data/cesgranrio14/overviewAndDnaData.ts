import type {
  ChargingComparisonPair,
  DnaMechanismDetail,
  SpecificBlockRow,
} from '../../types/cesgranrio14Analysis';

export const EXAM_ANALYSIS_METADATA = {
  title: 'Análise da última prova Transpetro',
  subtitle:
    'CESGRANRIO 14 — TRANSPETRO — Ênfase 4: Dutos e Terminais (Conhecimentos Específicos · Q21 a Q60)',
  processName: 'TRANSPETRO/PSP/TERRA/NÍVEL MÉDIO-2026.3',
  emphasis: 'Prova 14 — Ênfase 4: Dutos e Terminais',
  bookletDate: '11 de agosto de 2026',
  totalSpecificQuestions: 40,
  totalSpecificPoints: 40,
  answerKeyDisclaimer:
    'Gabarito oficial integrado (CESGRANRIO — Prova 14 · Ênfase 4: Dutos e Terminais, 11/08/2026, pág. 2), validado integralmente com as demonstrações técnicas das 40 questões específicas (Q21–Q60).',
  emphasisNote:
    'Análise filtrada exclusivamente para as 40 questões de Conhecimentos Específicos (Q21 a Q60) da Prova 14 — Ênfase 4: Dutos e Terminais.',
};

export const MULTIDISCIPLINARY_AREAS: string[] = [
  'Química geral e físico-química',
  'Química orgânica e inorgânica',
  'Estequiometria e soluções',
  'Mecânica',
  'Hidrostática e hidráulica',
  'Instrumentação e controle',
  'Termodinâmica',
  'Eletricidade e magnetismo',
  'Mecânica dos fluidos',
  'Operação e manutenção de bombas',
];

export const SPECIFIC_BLOCKS_MAPPING: SpecificBlockRow[] = [
  {
    id: 'quim-geral-solucoes',
    nucleus: 'Química geral, soluções e reações',
    questionsRange: '21–25',
    quantity: 5,
    percentageOfSpecific: (5 / 40) * 100,
    linkedModule: 'quimica',
  },
  {
    id: 'quim-atomica-organica',
    nucleus: 'Estrutura atômica e Química Orgânica',
    questionsRange: '26–28',
    quantity: 3,
    percentageOfSpecific: (3 / 40) * 100,
    linkedModule: 'quimica',
  },
  {
    id: 'estequiometria-gases-eq',
    nucleus: 'Estequiometria, gases e equilíbrio',
    questionsRange: '29–31',
    quantity: 3,
    percentageOfSpecific: (3 / 40) * 100,
    linkedModule: 'quimica',
  },
  {
    id: 'separacao-petroleo',
    nucleus: 'Separação de misturas e petróleo',
    questionsRange: '32–33',
    quantity: 2,
    percentageOfSpecific: (2 / 40) * 100,
    linkedModule: 'quimica',
  },
  {
    id: 'mecanica-hidraulica',
    nucleus: 'Mecânica e sistemas hidráulicos',
    questionsRange: '34–41',
    quantity: 8,
    percentageOfSpecific: (8 / 40) * 100,
    linkedModule: 'fisica-mecanica',
  },
  {
    id: 'instrumentacao-controle',
    nucleus: 'Instrumentação e controle',
    questionsRange: '42–46',
    quantity: 5,
    percentageOfSpecific: (5 / 40) * 100,
    linkedModule: 'instrumentacao',
  },
  {
    id: 'medidas-fluidos-termo',
    nucleus: 'Medidas, fluidos e termodinâmica',
    questionsRange: '47–50',
    quantity: 4,
    percentageOfSpecific: (4 / 40) * 100,
    linkedModule: 'metrologia-fluidos',
  },
  {
    id: 'eletricidade-magnetismo-rad',
    nucleus: 'Eletricidade, magnetismo e radiação',
    questionsRange: '51–56',
    quantity: 6,
    percentageOfSpecific: (6 / 40) * 100,
    linkedModule: 'eletricidade-radiacao',
  },
  {
    id: 'termo-carnot',
    nucleus: 'Termodinâmica e ciclo de Carnot',
    questionsRange: '57',
    quantity: 1,
    percentageOfSpecific: (1 / 40) * 100,
    linkedModule: 'termo-bombas',
  },
  {
    id: 'escoamento-bombas',
    nucleus: 'Escoamento e bombas',
    questionsRange: '58–60',
    quantity: 3,
    percentageOfSpecific: (3 / 40) * 100,
    linkedModule: 'termo-bombas',
  },
];

export const SPECIFIC_BLOCKS_FOOTNOTE =
  'Classificação temática própria, elaborada a partir dos enunciados e das figuras das 40 questões específicas do caderno.';

export const DNA_TRADITIONAL_VS_FOUND: ChargingComparisonPair[] = [
  {
    traditional: 'Defina pressão.',
    foundInExam:
      'Calcule a pressão necessária para sustentar uma carga em um pistão hidráulico.',
  },
  {
    traditional: 'O que é corrente elétrica?',
    foundInExam:
      'Calcule a corrente média a partir da quantidade de carga transportada.',
  },
  {
    traditional: 'O que é equilíbrio químico?',
    foundInExam:
      'Determine a constante de equilíbrio utilizando dados de pressão e temperatura.',
  },
  {
    traditional: 'O que é um transmissor?',
    foundInExam:
      'Calcule a pressão correspondente a uma corrente de 13,6 mA.',
  },
  {
    traditional: 'O que é cavitação?',
    foundInExam:
      'Identifique qual intervenção aumenta o NPSH disponível da bomba.',
  },
  {
    traditional: 'O que é perda de carga?',
    foundInExam:
      'Diferencie as perdas predominantes em um oleoduto extenso e em um manifold.',
  },
];

export const DNA_CORE_THESIS = {
  summary:
    'A banca procurou avaliar a capacidade de utilizar conhecimentos científicos básicos para compreender problemas de natureza industrial. Não foi uma prova puramente teórica de Química ou Física.',
  highlight:
    'O contexto industrial não é decoração. Ele ajuda a determinar qual conceito precisa ser aplicado.',
  pedagogicalDisclaimer:
    'Essa divisão nos cinco mecanismos é uma interpretação pedagógica da prova, não uma classificação oficial da organizadora.',
};

export const DNA_FIVE_MECHANISMS: DnaMechanismDetail[] = [
  {
    id: 'reconhecimento-conceitos',
    order: '01',
    title: 'Reconhecimento de conceitos',
    description:
      'A banca apresenta uma situação e exige que você reconheça o fenômeno científico.',
    didacticExplanation:
      'Em vez de pedir definições diretas de livro didático, a CESGRANRIO descreve um cenário operacional ou físico (íons Na⁺/Cl⁻, cadeia carbônica, refino de petróleo, propagação de calor ou eletrização) e pede para identificar o conceito ou classificação subjacente.',
    exampleQuestions: [21, 27, 33, 49, 51],
    whatBoardAssesses:
      'Domínio conceitual preciso para distinguir fenômenos parecidos sem confundir termos técnicos (ex.: cátion vs ânion, destilação vs craqueamento, condução vs convecção vs radiação).',
    howToSolve: [
      'Leia a situação descrita e isole a variável física ou química principal (ex.: transferência de elétrons, quebra molecular, atrito).',
      'Descarte definições decoradas que ignoram o comportamento descrito no enunciado.',
      'Associe o comportamento observado à definição científica exata.',
    ],
    commonTrap:
      'Confundir fenômenos próximos (ex.: transferência de elétrons com transferência de prótons na Q21, ou separação física com transformação química na Q33).',
  },
  {
    id: 'aplicacao-formulas',
    order: '02',
    title: 'Aplicação direta de fórmulas',
    description: 'O candidato identifica os dados, seleciona a fórmula e calcula.',
    didacticExplanation:
      'Os dados estão explícitos no enunciado, mas frequentemente em unidades não compatíveis (cm² vs m², kN vs N, % em massa + densidade) ou com faixas deslocadas (4–20 mA em vez de 0–20 mA).',
    exampleQuestions: [24, 35, 36, 40, 44, 54],
    whatBoardAssesses:
      'Capacidade de selecionar a relação matemática correta, converter unidades no SI ou unidades industriais equivalentes e executar o cálculo sem erros operacionais.',
    howToSolve: [
      'Liste todas as grandezas fornecidas com suas respectivas unidades.',
      'Converta todas as unidades antes de substituir (ex.: 100 cm² = 0,01 m²; 1 cm² = 0,0001 m²; 1,2 kN = 1.200 N).',
      'Substitua na equação e confira a ordem de grandeza do resultado.',
    ],
    commonTrap:
      'Erros de conversão de área (1 cm² = 10⁻⁴ m², não 10⁻² m²), interpretar porcentagem em massa como g/L sem usar a densidade, ou esquecer o zero vivo (4 mA) do transmissor.',
  },
  {
    id: 'interpretacao-diagramas',
    order: '03',
    title: 'Interpretação de diagramas',
    description:
      'A resposta depende de compreender uma representação gráfica, não apenas memorizar conceitos.',
    didacticExplanation:
      'Diagramas T-S (Ciclo de Carnot) ou diagramas P-V trazem parâmetros visuais ou leituras de estado inicial e final que definem o cálculo termodinâmico.',
    exampleQuestions: [57, 59],
    whatBoardAssesses:
      'Leitura técnica de eixos, estados termodinâmicos e parâmetros em diagramas, diferenciando o dado útil do dado supérfluo.',
    howToSolve: [
      'Identifique exatamente o que está nos eixos do diagrama antes de fazer qualquer conta.',
      'Verifique o que a pergunta realmente pede (ex.: na Q59 pede ΔU entre estados 1 e 2, e não o trabalho; na Q57 bastam Th e Tc em Kelvin).',
      'Converta escalas quando necessário (ex.: Kelvin para Carnot; kPa·L = J para gases).',
    ],
    commonTrap:
      'Calcular grandeza errada a partir do gráfico (como calcular área/trabalho quando se pede variação de energia interna na Q59) ou usar temperatura em °C na fórmula de Carnot.',
  },
  {
    id: 'raciocinio-multietapas',
    order: '04',
    title: 'Raciocínio em várias etapas',
    description:
      'É preciso resolver uma sequência de operações, respeitando relações físicas e químicas.',
    didacticExplanation:
      'Um único cálculo não resolve a questão. É necessário encadear etapas intermediárias (ex.: massa → mols → proporção estequiométrica → massa pura → correção pela pureza comercial, ou ΔP → ρgh).',
    exampleQuestions: [22, 29, 31, 48],
    whatBoardAssesses:
      'Organização lógica, domínio encadeado de fundamentos e capacidade de transportar o resultado intermediário para a etapa seguinte sem perder informações restritivas (como reagente limitante ou pureza).',
    howToSolve: [
      'Mapeie o caminho completo antes de calcular (ex.: balanço → mols → limitante/pureza → gás ideal).',
      'Resolva etapa por etapa mantendo as unidades explícitas em cada passo.',
      'Verifique se o dado final responde à pergunta (ex.: massa comercial vs massa pura na Q22).',
    ],
    commonTrap:
      'Interromper o cálculo na penúltima etapa (ex.: responder a massa pura de 840 g em vez dos 933,33 g comerciais na Q22) ou ignorar reagente limitante na Q29.',
  },
  {
    id: 'decisao-operacional',
    order: '05',
    title: 'Tomada de decisão operacional',
    description:
      'O candidato precisa compreender o funcionamento de um equipamento e escolher a intervenção correta.',
    didacticExplanation:
      'Questões típicas da rotina de dutos, terminais e operação industrial: balanço de massa com controlador em manual, posição de falha (Fail Open), independência de sistemas de segurança (SIS) e aumento de NPSH disponível.',
    exampleQuestions: [43, 45, 46, 60],
    whatBoardAssesses:
      'Raciocínio operacional de planta: entendimento da dinâmica de processo, risco, filosofia de falha segura e prevenção de danos a equipamentos.',
    howToSolve: [
      'Sublinhe a condição operacional restritiva (ex.: "modo manual", "perda de ar de instrumento", "elevar NPSH disponível").',
      'Analise a consequência física da condição no equipamento ou na malha.',
      'Escolha a ação que garante integridade do processo ou satisfaz a equação de balanço/hidráulica.',
    ],
    commonTrap:
      'Aplicar comportamento automático quando a questão diz "modo manual", escolher posição de falha por preferência e não por risco, ou confundir NPSHa com NPSHr.',
  },
];
