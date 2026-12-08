import type {
  ConfusionPair,
  DifficultyProfileRow,
  StrategyContextPair,
  StudyPriorityTier,
} from '../../types/cesgranrio14Analysis';

export const STRATEGY_CONTEXT_PAIRS: StrategyContextPair[] = [
  {
    industrialContext: 'Neutralização de vazamento em duto',
    requiredKnowledge: 'Estequiometria',
  },
  {
    industrialContext: 'Solução de limpeza de equipamentos',
    requiredKnowledge: 'Concentração molar',
  },
  {
    industrialContext: 'Processamento do petróleo',
    requiredKnowledge: 'Destilação e craqueamento',
  },
  {
    industrialContext: 'Elevação de uma carga',
    requiredKnowledge: 'Mecânica',
  },
  {
    industrialContext: 'Pistão hidráulico',
    requiredKnowledge: 'Pressão',
  },
  {
    industrialContext: 'Enchimento de reservatório',
    requiredKnowledge: 'Vazão',
  },
  {
    industrialContext: 'Transmissor de pressão',
    requiredKnowledge: 'Proporcionalidade',
  },
  {
    industrialContext: 'Controle de nível',
    requiredKnowledge: 'Balanço de vazão',
  },
  {
    industrialContext: 'Inspeção de soldas',
    requiredKnowledge: 'Radiação eletromagnética',
  },
  {
    industrialContext: 'Oleoduto entre terminais',
    requiredKnowledge: 'Perda de carga',
  },
  {
    industrialContext: 'Bomba centrífuga',
    requiredKnowledge: 'Cavitação e NPSH',
  },
];

export const DETERMINING_CONDITIONS: { question: number; condition: string }[] = [
  { question: 43, condition: 'Controlador em modo manual' },
  { question: 45, condition: 'Perda do ar de instrumento' },
  { question: 46, condition: 'Separação integral das cadeias' },
  { question: 50, condition: 'Mesmo estado inicial e final' },
  {
    question: 58,
    condition: 'Trecho extenso e retilíneo versus trecho curto com acessórios',
  },
  { question: 60, condition: 'Elevar o NPSH disponível' },
];

export const CONFUSION_PAIRS_LIST: ConfusionPair[] = [
  {
    conceptA: 'Dissolução',
    conceptB: 'Dissociação',
    additional: 'Ionização',
    tip: 'Dissolução apenas dispersa; dissociação separa íons já existentes (sais); ionização forma íons a partir de moléculas.',
  },
  {
    conceptA: 'Isótopos',
    conceptB: 'Isóbaros',
    additional: 'Isótonos',
    tip: 'Mesmo nº de prótons (Z), mesmo nº de massa (A) e mesmo nº de nêutrons (N), respectivamente.',
  },
  {
    conceptA: 'Destilação',
    conceptB: 'Craqueamento',
    tip: 'Destilação é separação física por faixa de ebulição; craqueamento é transformação química com quebra de moléculas.',
  },
  {
    conceptA: 'Velocidade angular',
    conceptB: 'Velocidade linear',
    tip: 'v = ω·r relaciona rotação do tambor com deslocamento tangencial do cabo; na roldana móvel a carga sobe com v/2.',
  },
  {
    conceptA: 'Pressão',
    conceptB: 'Força',
    tip: 'P = F / A; sempre converter área para m² quando se busca Pa ou MPa.',
  },
  {
    conceptA: 'Vazão',
    conceptB: 'Volume',
    tip: 'Q = V / t; vazão é volume por unidade de tempo, não volume acumulado.',
  },
  {
    conceptA: 'Controle automático',
    conceptB: 'Controle manual',
    tip: 'Em manual, o controlador mantém a saída fixa e não corrige desvios automaticamente.',
  },
  {
    conceptA: 'Transmissor',
    conceptB: 'Controlador',
    tip: 'FIT indica e transmite (T); FIC indica e controla (C).',
  },
  {
    conceptA: 'Fail Open',
    conceptB: 'Fail Close',
    tip: 'Definido por análise de risco: na perda de ar, Fail Open abre por ação da mola; Fail Close fecha.',
  },
  {
    conceptA: 'Calor',
    conceptB: 'Temperatura',
    tip: 'Calor depende do caminho do processo (ΔU = Q − W); temperatura mede estado térmico e determina ΔU em gás ideal.',
  },
  {
    conceptA: 'Condução',
    conceptB: 'Convecção',
    additional: 'Radiação',
    tip: 'Condução = sem transporte de matéria; Convecção = movimento de fluidos; Radiação = ondas eletromagnéticas.',
  },
  {
    conceptA: 'Força elétrica',
    conceptB: 'Força magnética',
    tip: 'Força magnética F = |q|vB senθ depende da velocidade da carga e da intensidade local de B.',
  },
  {
    conceptA: 'NPSH disponível',
    conceptB: 'NPSH requerido',
    tip: 'NPSHa depende da instalação/sucção (pode ser elevado reduzindo hf,s); NPSHr é característica da bomba definida pelo fabricante.',
  },
  {
    conceptA: 'Perda distribuída',
    conceptB: 'Perda localizada',
    tip: 'Distribuída = atrito ao longo do duto extenso; Localizada = válvulas, curvas, reduções e acessórios (não significa perda pequena).',
  },
];

export const DIFFICULTY_PROFILE_ROWS: DifficultyProfileRow[] = [
  { questionsRange: '21–28', characteristic: 'Fundamentos químicos e classificação' },
  { questionsRange: '29–31', characteristic: 'Química quantitativa e físico-química' },
  { questionsRange: '32–33', characteristic: 'Aplicação de conhecimentos industriais' },
  { questionsRange: '34–41', characteristic: 'Física e mecânica aplicada' },
  { questionsRange: '42–46', characteristic: 'Instrumentação e controle' },
  { questionsRange: '47–56', characteristic: 'Fundamentos de Física e aplicações' },
  { questionsRange: '57–60', characteristic: 'Termodinâmica, fluidos e bombas' },
];

export const COMBINATION_DIFFICULTY_EXAMPLES: { question: number; combination: string }[] = [
  { question: 22, combination: 'Exige Química e cálculo estequiométrico com pureza' },
  { question: 29, combination: 'Exige estequiometria e equação dos gases ideais' },
  { question: 34, combination: 'Exige cinemática e interpretação mecânica' },
  { question: 43, combination: 'Exige instrumentação e balanço de vazão' },
  { question: 59, combination: 'Exige termodinâmica e interpretação gráfica' },
  { question: 60, combination: 'Exige hidráulica e conhecimento de bombas' },
];

export const STUDY_PRIORITY_TIERS: StudyPriorityTier[] = [
  {
    priority: 1,
    title: 'Base de cálculos aplicada às específicas (SI e unidades)',
    topics: [
      'Conversão de unidades (cm² ↔ m², kN ↔ N, kPa ↔ MPa, °C ↔ K)',
      'Notação científica e algarismos significativos',
      'Grandezas e unidades do SI',
      'Razão, proporção e regra de três em fórmulas físicas/químicas',
      'Potenciação, radiciação e isolamento de variáveis',
    ],
    rationale:
      'Ferramentas quantitativas usadas diretamente nos cálculos de Química, Mecânica, Instrumentação e Termodinâmica das questões Q21–Q60.',
  },
  {
    priority: 2,
    title: 'Química fundamental e aplicada',
    topics: [
      'Estrutura atômica',
      'Tabela periódica',
      'Ligações químicas',
      'Funções inorgânicas',
      'Reações químicas',
      'Balanceamento',
      'Estequiometria e pureza',
      'Soluções e concentração',
      'Gases ideais',
      'Equilíbrio químico',
      'Oxirredução',
      'Química orgânica',
      'Petróleo: destilação e craqueamento',
    ],
    rationale: 'Constrói a base dos 13 itens de Química das específicas (Q21 a Q33).',
  },
  {
    priority: 3,
    title: 'Mecânica e hidráulica',
    topics: [
      'Cinemática e roldanas',
      'Dinâmica (2ª Lei de Newton em rampa)',
      'Forças e vetores',
      'Pressão e Princípio de Pascal',
      'Vazão volumétrica',
      'Hidrostática',
      'Tensão normal e flexão de vigas',
      'Sistemas de bombeamento',
    ],
    rationale: 'Forma o núcleo quantitativo de sistemas mecânicos e hidráulicos (Q34 a Q41 e Q48).',
  },
  {
    priority: 4,
    title: 'Instrumentação e controle',
    topics: [
      'Transmissores',
      'Sinais 4–20 mA',
      'TAGs e ANSI/ISA-5.1',
      'Sensores',
      'Válvulas de controle',
      'Atuadores pneumáticos (Fail Open / Close / Last)',
      'Malhas de controle',
      'Modo manual e automático',
      'Intertravamentos',
      'Sistemas instrumentados de segurança (SIS)',
    ],
    rationale:
      'Representa conhecimentos industriais diretos de planta além da Física escolar (Q42 a Q46).',
  },
  {
    priority: 5,
    title: 'Termodinâmica e eletricidade',
    topics: [
      'Calor e temperatura',
      'Transferência de calor',
      'Primeira Lei da Termodinâmica',
      'Gases ideais',
      'Ciclo de Carnot',
      'Corrente elétrica',
      'Lei de Ohm',
      'Eletrização',
      'Magnetismo',
      'Radiação eletromagnética (raios X)',
    ],
    rationale: 'Reúne fundamentos de energia, ciclos térmicos e fenômenos eletromagnéticos (Q49 a Q57, Q59).',
  },
  {
    priority: 6,
    title: 'Operação de dutos e terminais',
    topics: [
      'Perda de carga distribuída e localizada',
      'Cavitação',
      'NPSH disponível vs requerido',
      'Bombas centrífugas',
      'Escoamento interno',
      'Manifolds',
      'Linhas de sucção e descarga',
      'Armazenamento e transferência de produtos',
    ],
    rationale:
      'Consolida todos os fundamentos aplicados diretamente à rotina da Ênfase 4 (Q58 e Q60).',
  },
];

export const STUDY_PRIORITY_DISCLAIMER =
  'Essa ordem é uma recomendação pedagógica baseada nas dependências entre os conhecimentos das questões específicas. Não representa uma previsão oficial de incidência em uma próxima prova.';

export const ESSENTIAL_15_SKILLS: string[] = [
  'Trabalhar com proporções, frações e porcentagens em problemas industriais.',
  'Converter unidades sem cometer erros (cm² ↔ m², °C ↔ K, kN ↔ N).',
  'Calcular mols e massas em reações químicas com pureza e limitante.',
  'Interpretar equações químicas balanceadas.',
  'Calcular concentração molar a partir de % em massa e densidade.',
  'Reconhecer ácidos, bases, sais e óxidos.',
  'Interpretar gráficos e diagramas termodinâmicos (T-S e P-V).',
  'Aplicar a segunda Lei de Newton com decomposição de forças.',
  'Calcular pressão hidráulica, vazão e tensão normal.',
  'Relacionar tensão, corrente e resistência (Lei de Ohm e corrente média).',
  'Compreender instrumentos, TAGs ISA-5.1 e sinais 4–20 mA.',
  'Diferenciar controle manual e automático em malhas de processo.',
  'Calcular relações termodinâmicas (1ª Lei, Carnot e ΔU).',
  'Distinguir perdas distribuídas em dutos e localizadas em manifolds.',
  'Compreender cavitação e elevar o NPSH disponível na sucção.',
];

export const CESGRANRIO_CORE_PILLARS = {
  headline: 'O QUE A CESGRANRIO REALMENTE QUER DO CANDIDATO',
  lead: 'A CESGRANRIO não está cobrando apenas se você sabe Física e Química. Está cobrando se consegue utilizar Física e Química para interpretar situações de uma instalação industrial.',
  pressureExamples: [
    'Pressão em um pistão.',
    'Pressão em uma coluna de fluido.',
    'Pressão em um transmissor.',
    'Pressão na sucção de uma bomba.',
  ],
  pillars: [
    {
      title: 'Raciocínio quantitativo',
      description: 'Fórmulas, proporções, cálculos e unidades.',
    },
    {
      title: 'Fundamentos científicos',
      description: 'Química, Física e propriedades da matéria.',
    },
    {
      title: 'Compreensão operacional',
      description: 'Bombas, válvulas, instrumentos e processos.',
    },
    {
      title: 'Interpretação técnica',
      description: 'Gráficos, condições de operação e tomada de decisão.',
    },
  ],
  closingQuote:
    'O candidato preparado não apenas conhece a fórmula. Ele reconhece quando, por que e como utilizá-la.',
};

export const NEXT_STEPS_RECOMMENDATIONS = [
  {
    title: 'Mapa de incidência',
    description:
      'Cada uma das 40 questões específicas identificada por assunto, subassunto, operação mental e grau de dificuldade.',
  },
  {
    title: 'Banco de questões inéditas',
    description:
      'Questões no padrão CESGRANRIO, preservando a contextualização industrial, com cinco alternativas e distratores técnicos.',
  },
  {
    title: 'Diagnóstico de domínio',
    description:
      'Acompanhamento dos assuntos específicos que você acerta, erra, esquece e precisa reaprender.',
  },
];

export const CHAPTER_SUMMARIES = {
  quimica: {
    overview:
      'A CESGRANRIO não cobrou somente nomenclatura ou classificação de substâncias. Ela utilizou situações ligadas à água, petróleo, dutos, armazenamento, resíduos industriais e processos químicos. São 13 questões de Química, com diferentes níveis de raciocínio.',
  },
  fisicaMecanica: {
    overview:
      'Aqui começa um dos blocos mais importantes da prova. A banca deixa de cobrar apenas conceitos e começa a trabalhar com sistemas mecânicos, forças, movimento, pressão e resistência dos materiais. São oito questões.',
  },
  instrumentacao: {
    overview:
      'Este é um dos blocos mais reveladores da prova. A CESGRANRIO introduz conhecimentos que vão além da Física escolar. Ela apresenta instrumentos, malhas de controle, válvulas, transmissores e sistemas de segurança. Isso mostra que o candidato precisa compreender a função dos equipamentos presentes em uma instalação industrial.',
  },
  eletricidade: {
    overview:
      'Esse bloco possui seis questões. A CESGRANRIO utiliza exemplos simples, mas exige que você diferencie fenômenos físicos.',
  },
  termoBombas: {
    overview:
      'Este bloco é particularmente importante para a Ênfase 4. Ele reúne conhecimentos que se aproximam bastante das operações de transporte e bombeamento de produtos.',
  },
};
