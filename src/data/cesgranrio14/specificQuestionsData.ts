import type { Cesgranrio14QuestionAnalysis } from '../../types/cesgranrio14Analysis';

export const SPECIFIC_QUESTIONS_DATA: Cesgranrio14QuestionAnalysis[] = [
  // =========================================================================
  // QUÍMICA (Q21 a Q33)
  // =========================================================================
  {
    number: 21,
    code: 'Q21',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Química geral, soluções e reações',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 21 — Formação de íons (Na⁺ e Cl⁻)',
    subject: 'Íons',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: '01 — Reconhecimento de conceitos',
    hasCalculation: false,
    industrialContext: 'Situação utilizando os íons Na⁺ e Cl⁻ para avaliar formação de espécies carregadas.',
    scientificConceptOrFormula: 'Formação de cátions e ânions por transferência de elétrons.',
    formulas: [
      {
        id: 'q21-f1',
        label: 'Sódio perde um elétron (cátion)',
        expression: 'Na → Na⁺ + e⁻',
      },
      {
        id: 'q21-f2',
        label: 'Cloro recebe um elétron (ânion)',
        expression: 'Cl + e⁻ → Cl⁻',
      },
    ],
    givenData: ['Espécies envolvidas: Na⁺ e Cl⁻'],
    stepByStepMethod: [
      'Identificar que o número de prótons define a identidade do elemento químico e não muda na formação de íons.',
      'Associar perda de elétron à carga positiva (cátion Na⁺) e ganho de elétron à carga negativa (ânion Cl⁻).',
    ],
    commonTrap:
      'Confundir transferência de elétrons com transferência de prótons.',
    whatBoardAssessed:
      'Compreensão física de como espécies químicas neutras tornam-se cátions ou ânions.',
    recommendedStudyStrategy:
      'Memorizar: Cátion (+) perde elétrons; Ânion (−) recebe elétrons; prótons não se transferem em reações químicas.',
    tables: [
      {
        headers: ['Tipo de íon', 'Comportamento'],
        rows: [
          ['Cátion (+)', 'Perde elétrons'],
          ['Ânion (−)', 'Recebe elétrons'],
        ],
      },
    ],
    deducedOptionNote:
      'Alternativa D — o átomo de sódio transforma-se em Na⁺ ao perder um elétron, enquanto o átomo de cloro transforma-se em Cl⁻ ao receber... (gabarito oficial CESGRANRIO).',
    linkedModule: 'quimica',
  },
  {
    number: 22,
    code: 'Q22',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Química geral, soluções e reações',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 22 — Estequiometria e pureza (neutralização de H₂SO₄)',
    subject: 'Estequiometria',
    reasoningType: 'raciocinio-multietapas',
    reasoningLabel: '04 — Raciocínio em várias etapas',
    hasCalculation: true,
    industrialContext:
      'Vazamento de ácido sulfúrico (H₂SO₄) neutralizado com bicarbonato de sódio (NaHCO₃) comercial.',
    scientificConceptOrFormula: 'Balanceamento, mol, massa molar, proporção estequiométrica e pureza.',
    formulas: [
      {
        id: 'q22-eq',
        label: 'Equação fornecida',
        expression: '2 NaHCO₃ + H₂SO₄ → Na₂SO₄ + 2 CO₂ + 2 H₂O',
      },
      {
        id: 'q22-p1',
        label: 'Passo 1 — Mols do ácido',
        expression: 'n = m / M = 490 / 98 = 5 mol',
      },
      {
        id: 'q22-p2',
        label: 'Passo 2 — Proporção estequiométrica (1 : 2)',
        expression: '1 mol H₂SO₄ → 2 mol NaHCO₃  ⇒  5 × 2 = 10 mol',
      },
      {
        id: 'q22-p3',
        label: 'Passo 3 — Massa pura de NaHCO₃',
        expression: 'm = 10 × 84 = 840 g',
      },
      {
        id: 'q22-p4',
        label: 'Passo 4 — Correção pela pureza (90%)',
        expression: 'm_comercial = 840 / 0,90',
        boxedResult: '933,33 g',
      },
    ],
    givenData: [
      'Ácido sulfúrico (H₂SO₄): 490 g',
      'Pureza do bicarbonato (NaHCO₃): 90%',
      'Massa molar do ácido sulfúrico: 98 g/mol',
      'Massa molar do bicarbonato: 84 g/mol',
    ],
    stepByStepMethod: [
      'Passo 1 — Encontrar os mols do ácido: n = 490 / 98 = 5 mol.',
      'Passo 2 — Aplicar a proporção estequiométrica da equação (1 mol H₂SO₄ para 2 mol NaHCO₃): 5 × 2 = 10 mol.',
      'Passo 3 — Calcular a massa pura de NaHCO₃: m = 10 × 84 = 840 g.',
      'Passo 4 — Corrigir pela pureza de 90%: m_comercial = 840 / 0,90 = 933,33 g.',
    ],
    commonTrap:
      'Esquecer que a massa comercial não é igual à massa de bicarbonato puro (parar nos 840 g ou multiplicar por 0,90 em vez de dividir).',
    whatBoardAssessed:
      'Domínio do método encadeado: balanceamento → mols → proporção → massa → pureza.',
    recommendedStudyStrategy:
      'Praticar estequiometria com reagentes impuros envolvendo neutralização de vazamentos industriais.',
    deducedOptionNote: 'Alternativa C (confirmada pelo gabarito oficial CESGRANRIO e demonstrada matematicamente).',
    linkedModule: 'quimica',
  },
  {
    number: 23,
    code: 'Q23',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Química geral, soluções e reações',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 23 — Dissolução molecular e dissociação iônica',
    subject: 'Soluções',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: '01 — Reconhecimento de conceitos',
    hasCalculation: false,
    industrialContext: 'Comportamento de NaCl, sacarose e etanol em solução aquosa.',
    scientificConceptOrFormula:
      'Diferenciar substâncias que formam íons livres em solução (condutoras) daquelas que apenas se dissolvem.',
    formulas: [],
    givenData: ['Substâncias apresentadas: NaCl, Sacarose e Etanol'],
    stepByStepMethod: [
      'Identificar NaCl como composto iônico que sofre dissociação em Na⁺ e Cl⁻.',
      'Identificar Sacarose e Etanol como compostos moleculares que se dissolvem sem formar íons livres significativos.',
    ],
    commonTrap:
      'Confundir dissolução (dispersão no solvente) com dissociação (separação de íons já presentes no composto iônico) ou ionização (formação de íons a partir de moléculas).',
    whatBoardAssessed:
      'Compreensão do comportamento das substâncias em solução, inclusive sua capacidade de conduzir corrente elétrica.',
    recommendedStudyStrategy:
      'Estudar o quadro comparativo Dissolução × Dissociação × Ionização e condutividade elétrica de soluções.',
    tables: [
      {
        headers: ['Substância', 'Comportamento em água'],
        rows: [
          ['NaCl', 'Dissocia-se em Na⁺ e Cl⁻'],
          ['Sacarose', 'Dissolve-se sem formar íons'],
          ['Etanol', 'Dissolve-se, permanecendo predominantemente molecular'],
        ],
      },
    ],
    memorizePoints: [
      'Dissolução: dispersão do soluto no solvente.',
      'Dissociação: separação de íons que já estavam presentes no composto iônico.',
      'Ionização: formação de íons a partir de moléculas.',
    ],
    deducedOptionNote:
      'Alternativa B — no sistema I, a dissociação do NaCl em água envolve a separação dos íons presentes no sólido e sua solvatação, enquan... (gabarito oficial CESGRANRIO).',
    linkedModule: 'quimica',
  },
  {
    number: 24,
    code: 'Q24',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Química geral, soluções e reações',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 24 — Concentração molar a partir de % em massa e densidade',
    subject: 'Concentração',
    reasoningType: 'aplicacao-formulas',
    reasoningLabel: '02 — Aplicação direta de fórmulas',
    hasCalculation: true,
    industrialContext: 'Solução de limpeza de equipamentos com 20% de NaOH em massa.',
    scientificConceptOrFormula:
      'Relacionar porcentagem em massa, densidade e massa molar para encontrar molaridade (mol/L).',
    formulas: [
      {
        id: 'q24-p1',
        label: 'Passo 1 — Massa de 1 L de solução',
        expression: 'm = d × V = 1,20 × 1.000 = 1.200 g',
      },
      {
        id: 'q24-p2',
        label: 'Passo 2 — Massa de NaOH (20%)',
        expression: 'm_NaOH = 0,20 × 1.200 = 240 g',
      },
      {
        id: 'q24-p3',
        label: 'Passo 3 — Número de mols',
        expression: 'n = 240 / 40 = 6 mol',
      },
      {
        id: 'q24-p4',
        label: 'Passo 4 — Molaridade',
        expression: 'M = n / V',
        boxedResult: 'M = 6 mol/L',
      },
    ],
    givenData: [
      '20% de NaOH em massa',
      'Densidade = 1,20 g/mL',
      'Massa molar = 40 g/mol',
      'Base de cálculo adotada: V = 1 litro (1.000 mL)',
    ],
    stepByStepMethod: [
      'Adotar 1 litro de solução (1.000 mL) como base de cálculo.',
      'Calcular massa da solução pela densidade: 1,20 × 1.000 = 1.200 g.',
      'Extrair 20% em massa de NaOH: 0,20 × 1.200 = 240 g.',
      'Converter massa para mols: 240 / 40 = 6 mol; logo M = 6 mol/L.',
    ],
    commonTrap:
      '20% não significa 20 g por litro. A porcentagem é em massa, e a densidade permite encontrar a massa total da solução.',
    whatBoardAssessed:
      'Conversão entre unidades de concentração usando densidade e massa molar.',
    recommendedStudyStrategy:
      'Treinar problemas de concentração adotando 1 L (1.000 mL) como referência padrão.',
    deducedOptionNote: 'Alternativa D (confirmada pelo gabarito oficial CESGRANRIO e demonstrada matematicamente).',
    linkedModule: 'quimica',
  },
  {
    number: 25,
    code: 'Q25',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Química geral, soluções e reações',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 25 — Funções inorgânicas e reações de óxidos',
    subject: 'Funções inorgânicas',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: '01 — Reconhecimento de conceitos',
    hasCalculation: false,
    industrialContext: 'Classificação de três reações inorgânicas envolvendo ácidos, bases e óxidos.',
    scientificConceptOrFormula: 'Reconhecer ácidos, bases, sais, óxidos básicos, óxidos ácidos e neutralização.',
    formulas: [],
    givenData: ['Reações fornecidas: HCl + NaOH; CaO + H₂O; CO₂ + H₂O'],
    stepByStepMethod: [
      'Classificar HCl + NaOH como neutralização ácido-base (forma sal e água).',
      'Reconhecer CaO como óxido básico que reage com água formando base Ca(OH)₂.',
      'Reconhecer CO₂ como óxido ácido que reage com água formando ácido H₂CO₃.',
    ],
    commonTrap:
      'Classificar a reação pela substância inicial sem analisar o comportamento químico dos óxidos em água.',
    whatBoardAssessed:
      'Reconhecimento do comportamento químico de ácidos, bases e óxidos.',
    recommendedStudyStrategy:
      'Memorizar: óxido básico + água → base; óxido ácido + água → ácido; ácido + base → sal + água.',
    tables: [
      {
        headers: ['Reação', 'Classificação'],
        rows: [
          ['HCl + NaOH', 'Neutralização ácido-base'],
          ['CaO + H₂O', 'Formação de base a partir de óxido básico'],
          ['CO₂ + H₂O', 'Formação de ácido a partir de óxido ácido'],
        ],
      },
    ],
    deducedOptionNote:
      'Alternativa E — de neutralização entre um ácido e uma base; na II, o CaO apresenta comportamento de óxido básico; e, na III, o CO2 ap... (gabarito oficial CESGRANRIO).',
    linkedModule: 'quimica',
  },
  {
    number: 26,
    code: 'Q26',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Estrutura atômica e Química Orgânica',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 26 — Isótopos, isóbaros e isótonos (INCONSISTÊNCIA DETECTADA)',
    subject: 'Estrutura atômica',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: '01 — Reconhecimento de conceitos',
    hasCalculation: false,
    industrialContext: 'Classificação atômica envolvendo espécies I, II e III.',
    scientificConceptOrFormula:
      'Definições de isótopos (mesmo nº de prótons), isóbaros (mesmo nº de massa) e isótonos (mesmo nº de nêutrons).',
    formulas: [],
    givenData: [
      'Enunciado impresso apresenta: I e III são isótopos; II e III são isóbaros; I e III são isótonos.',
    ],
    stepByStepMethod: [
      'Analisar as definições: se I e III são isótopos, possuem o mesmo Z (prótons).',
      'Se I e III também fossem isótonos, possuiriam o mesmo N (nêutrons).',
      'Logo, teriam A = Z + N idêntico (seriam o mesmo nuclídeo, e não dois isótopos distintos).',
      'Não corrigir silenciosamente: conferir eventual errata ou manifestação oficial da banca antes de fechar resolução.',
    ],
    commonTrap:
      'Ignorar a contradição lógica do enunciado impresso ou confundir prótons (isótopos), massa (isóbaros) e nêutrons (isótonos).',
    whatBoardAssessed:
      'Conceitos fundamentais de estrutura atômica (material de nivelamento de Química).',
    recommendedStudyStrategy:
      'Dominar o quadro Isótopos / Isóbaros / Isótonos no nivelamento de Química e conferir o caderno/errata oficial.',
    tables: [
      {
        headers: ['Conceito', 'Significado'],
        rows: [
          ['Isótopos', 'Mesmo número de prótons'],
          ['Isóbaros', 'Mesmo número de massa'],
          ['Isótonos', 'Mesmo número de nêutrons'],
        ],
      },
    ],
    reviewAlert: {
      badge: 'REVISAR / CONFERIR NO CADERNO ORIGINAL',
      title: 'Inconsistência lógica no enunciado impresso',
      description:
        'O enunciado impresso afirma simultaneamente que "I e III são isótopos" (mesmo nº de prótons) e "I e III são isótonos" (mesmo nº de nêutrons). Logo, teriam o mesmo nº de massa e seriam o mesmo nuclídeo. Verificar eventual errata ou manifestação oficial da banca antes de estabelecer resolução definitiva.',
    },
    deducedOptionNote:
      'Alternativa E — 4º período, grupo 8 (gabarito oficial CESGRANRIO).',
    linkedModule: 'quimica',
  },
  {
    number: 27,
    code: 'Q27',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Estrutura atômica e Química Orgânica',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 27 — Classificação de cadeias carbônicas',
    subject: 'Química Orgânica',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: '01 — Reconhecimento de conceitos',
    hasCalculation: false,
    industrialContext: 'Leitura de fórmula estrutural condensada de composto orgânico.',
    scientificConceptOrFormula:
      'Classificar cadeia quanto ao fechamento, ramificação, homogeneidade e saturação.',
    formulas: [
      {
        id: 'q27-f1',
        label: 'Composto analisado',
        expression: '(CH₃)₃C−(CH₂)₂−CH=CH₂',
        boxedResult: 'Acíclica, ramificada, homogênea e insaturada',
      },
    ],
    givenData: ['Fórmula estrutural condensada: (CH₃)₃C−(CH₂)₂−CH=CH₂'],
    stepByStepMethod: [
      'Aberta ou cíclica? Não existe ciclo → acíclica.',
      'Normal ou ramificada? Grupo (CH₃)₃C− gera ramificações → ramificada.',
      'Homogênea ou heterogênea? Não há heteroátomo entre carbonos → homogênea.',
      'Saturada ou insaturada? Existe ligação dupla C=C → insaturada.',
    ],
    commonTrap:
      'Não expandir mentalmente o grupo (CH₃)₃C− na fórmula condensada e achar que a cadeia é normal.',
    whatBoardAssessed: 'Leitura da fórmula estrutural condensada em Química Orgânica.',
    recommendedStudyStrategy:
      'Sempre redesenhar fórmulas condensadas para enxergar ramificações e ligações múltiplas.',
    deducedOptionNote: 'Alternativa E (confirmada pelo gabarito oficial CESGRANRIO e pela análise estrutural).',
    linkedModule: 'quimica',
  },
  {
    number: 28,
    code: 'Q28',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Estrutura atômica e Química Orgânica',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 28 — Hibridização, geometria e ligação química (SO₂)',
    subject: 'Ligações químicas',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: '01 — Reconhecimento de conceitos',
    hasCalculation: false,
    industrialContext: 'Análise estrutural da molécula de dióxido de enxofre (SO₂).',
    scientificConceptOrFormula:
      'Estrutura de Lewis, pares eletrônicos, geometria molecular, hibridização e polaridade das ligações.',
    formulas: [
      {
        id: 'q28-f1',
        label: 'Molécula',
        expression: 'SO₂  →  3 regiões eletrônicas (sp²) · Geometria angular · Ligações S−O covalentes polares',
      },
    ],
    givenData: ['Molécula: SO₂'],
    stepByStepMethod: [
      'Montar a estrutura de Lewis considerando ressonância: o enxofre central possui 3 regiões eletrônicas (2 ligantes + 1 par não ligante).',
      'Identificar hibridização sp² e geometria molecular angular.',
      'Classificar as ligações S−O entre ametais distintos como covalentes polares.',
    ],
    commonTrap:
      'Confundir geometria molecular (angular) com geometria eletrônica (trigonal plana) e confundir ligação covalente polar com ligação iônica.',
    whatBoardAssessed:
      'Integração de Lewis, teoria VSEPR, hibridização e polaridade.',
    recommendedStudyStrategy:
      'Diferenciar sempre arranjo eletrônico de geometria molecular quando há par isolado no átomo central.',
    deducedOptionNote: 'Alternativa B (confirmada pelo gabarito oficial CESGRANRIO e pela análise técnica).',
    linkedModule: 'quimica',
  },
  {
    number: 29,
    code: 'Q29',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Estequiometria, gases e equilíbrio',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 29 — Combustão do etanol, reagente limitante e gases ideais (CONFERIR)',
    subject: 'Estequiometria e gases',
    reasoningType: 'raciocinio-multietapas',
    reasoningLabel: '04 — Raciocínio em várias etapas',
    hasCalculation: true,
    industrialContext:
      'Combustão do etanol em recipiente de 4 L a 125 °C com massas dadas de etanol e O₂.',
    scientificConceptOrFormula: 'Estequiometria com reagente limitante + Equação de Clapeyron (PV = nRT).',
    formulas: [
      {
        id: 'q29-eq',
        label: 'Equação química',
        expression: 'C₂H₅OH + 3 O₂ → 2 CO₂ + 3 H₂O',
      },
      {
        id: 'q29-p1',
        label: 'Passos 1 e 2 — Mols e limitante',
        expression: 'n_etanol = 16,6 / 46 ≈ 0,361 mol  |  n_O2 = 38,4 / 32 = 1,2 mol  (O₂ em excesso)',
      },
      {
        id: 'q29-p2',
        label: 'Passo 3 — Produtos gasosos totais',
        expression: 'n_CO2 = 0,722  ;  n_H2O = 1,083  ⇒  n_total ≈ 1,805 mol',
      },
      {
        id: 'q29-p3',
        label: 'Passos 4 e 5 — Pressão pela Lei dos Gases',
        expression: 'T = 125 + 273 = 398 K  |  P = nRT / V = (1,805 × 0,082 × 398) / 4',
        boxedResult: 'P ≈ 14,7 atm',
      },
    ],
    givenData: [
      'Etanol (C₂H₅OH): 16,6 g (M = 46 g/mol)',
      'Oxigênio (O₂): 38,4 g (M = 32 g/mol)',
      'Volume do recipiente: V = 4 L',
      'Temperatura: 125 °C (398 K)',
    ],
    stepByStepMethod: [
      'Passo 1 — Calcular mols de etanol: 16,6 / 46 ≈ 0,361 mol.',
      'Passo 2 — Calcular mols de O₂: 38,4 / 32 = 1,2 mol. Como seriam necessários 0,361 × 3 = 1,083 mol de O₂, o oxigênio está em excesso e o etanol é o reagente limitante.',
      'Passo 3 — Calcular produtos gasosos a partir do limitante: n_CO2 = 0,722 mol; n_H2O = 1,083 mol; n_total ≈ 1,805 mol.',
      'Passo 4 — Converter temperatura para Kelvin: 125 + 273 = 398 K.',
      'Passo 5 — Aplicar PV = nRT: P = (1,805 × 0,082 × 398) / 4 ≈ 14,7 atm.',
    ],
    commonTrap:
      'Usar o reagente em excesso, esquecer de somar o O₂ restante ou esquecer de converter °C para Kelvin.',
    whatBoardAssessed:
      'Integração em 5 etapas de estequiometria, reagente limitante e equação dos gases ideais.',
    recommendedStudyStrategy:
      'Resolver sempre a partir dos dados originais passo a passo e verificar se o gás residual em excesso entra na pressão total.',
    deducedOptionNote:
      'Alternativa D (15,7 atm — confirmada pelo gabarito oficial CESGRANRIO; inclui o O₂ residual em excesso na mistura gasosa: 1,922 mol total → 15,68 atm ≈ 15,7 atm).',
    reviewAlert: {
      badge: 'REVISAR / CONFERIR NO CADERNO ORIGINAL',
      title: 'Diferença entre valor calculado (14,7 atm) e alternativa próxima (15,7 atm)',
      description:
        'Utilizando os dados impressos e somando os produtos gasosos, o cálculo fornece aproximadamente 14,7 atm, e a opção mais próxima mencionada é D (15,7 atm). A diferença não deve ser ignorada; é necessário conferir o enunciado integral, o gabarito e o arredondamento/precisão adotada pela banca.',
    },
    linkedModule: 'quimica',
  },
  {
    number: 30,
    code: 'Q30',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Estequiometria, gases e equilíbrio',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 30 — Oxirredução do iodato em meio ácido',
    subject: 'Oxirredução',
    reasoningType: 'raciocinio-multietapas',
    reasoningLabel: 'Balanceamento redox / NOX',
    hasCalculation: true,
    industrialContext: 'Semirreação de redução do íon iodato (IO₃⁻) em meio ácido.',
    scientificConceptOrFormula: 'Variação do número de oxidação (NOX) e contagem de elétrons transferidos.',
    formulas: [
      {
        id: 'q30-f1',
        label: 'Semirreação apresentada',
        expression: '2 IO₃⁻ + 12 H⁺ + n e⁻ → 6 H₂O + I₂',
      },
      {
        id: 'q30-f2',
        label: 'Variação de NOX e elétrons',
        expression: '+5 → 0  (5 e⁻ por átomo de I × 2 átomos)',
        boxedResult: 'n = 10',
      },
    ],
    givenData: ['Semirreação: 2 IO₃⁻ + 12 H⁺ + n e⁻ → 6 H₂O + I₂'],
    stepByStepMethod: [
      'Determinar o NOX do iodo no IO₃⁻: x + 3·(−2) = −1 ⇒ NOX = +5.',
      'Determinar o NOX do iodo no I₂ (substância simples): NOX = 0.',
      'Constatar redução (+5 → 0), com ganho de 5 elétrons por átomo de iodo.',
      'Como há 2 átomos de iodo na equação balanceada, n = 2 × 5 = 10 elétrons.',
    ],
    commonTrap:
      'Calcular a variação para apenas 1 átomo de iodo (responder n = 5) e esquecer o coeficiente estequiométrico 2.',
    whatBoardAssessed:
      'Reconhecimento de variação do NOX, conservação de carga e conceito de redução.',
    recommendedStudyStrategy:
      'Ponto de ouro: redução = diminuição do NOX = ganho de elétrons; multiplicar sempre pelo nº de átomos envolvidos.',
    deducedOptionNote:
      'Alternativa B — o IO₃⁻ é reduzido. (gabarito oficial CESGRANRIO).',
    linkedModule: 'quimica',
  },
  {
    number: 31,
    code: 'Q31',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Estequiometria, gases e equilíbrio',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 31 — Constante de equilíbrio Kc (NH₄HS)',
    subject: 'Equilíbrio químico',
    reasoningType: 'raciocinio-multietapas',
    reasoningLabel: '04 — Raciocínio em várias etapas',
    hasCalculation: true,
    industrialContext: 'Decomposição térmica de sólido em reator fechado de 1 L a 488 K.',
    scientificConceptOrFormula:
      'Montagem da expressão de Kc (excluindo sólido puro) e cálculo das concentrações via pressão total e PV = nRT.',
    formulas: [
      {
        id: 'q31-eq',
        label: 'Equilíbrio heterogêneo',
        expression: 'NH₄HS(s) ⇌ H₂S(g) + NH₃(g)',
      },
      {
        id: 'q31-kc',
        label: 'Expressão de Kc (sólido puro não entra)',
        expression: 'Kc = [H₂S][NH₃]',
      },
    ],
    givenData: [
      'Volume do reator: 1 L',
      'Temperatura: 488 K',
      'Pressão total no equilíbrio: 0,80 atm',
    ],
    stepByStepMethod: [
      '1. Interpretar a proporção estequiométrica 1:1 dos gases formados (n_H2S = n_NH3).',
      '2. Relacionar a pressão total (0,80 atm) com as pressões parciais (cada gás exerce 0,40 atm).',
      '3. Aplicar PV = nRT para encontrar o nº de mols de cada gás em 1 L a 488 K.',
      '4. Determinar as concentrações molares [H₂S] e [NH₃] em mol/L.',
      '5. Montar e calcular Kc = [H₂S][NH₃], lembrando que NH₄HS(s) não entra na expressão.',
    ],
    commonTrap:
      'Incluir o sólido puro na expressão de Kc ou utilizar a pressão total (0,80 atm) diretamente como pressão parcial de um único gás.',
    whatBoardAssessed:
      'Capacidade de montar expressão de equilíbrio heterogêneo e integrar leis dos gases.',
    recommendedStudyStrategy:
      'Praticar diferenciação entre Kc e Kp e remoção de sólidos/líquidos puros da lei de ação das massas.',
    deducedOptionNote:
      'Alternativa D — 1 x 10⁻⁴ (gabarito oficial CESGRANRIO).',
    linkedModule: 'quimica',
  },
  {
    number: 32,
    code: 'Q32',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Separação de misturas e petróleo',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 32 — Separação de mistura (água, acetona e sólido)',
    subject: 'Separação de misturas',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: 'Seleção de operação unitária',
    hasCalculation: false,
    industrialContext:
      'Mistura contendo água, acetona e sólido particulado não volátil.',
    scientificConceptOrFormula:
      'Selecionar a sequência de métodos de separação conforme estados físicos e propriedades (solubilidade, ponto de ebulição).',
    formulas: [],
    givenData: ['Componentes: água, acetona e sólido particulado não volátil.'],
    stepByStepMethod: [
      '1. Filtração para separar o sólido particulado não volátil da fase líquida.',
      '2. Destilação para separar água e acetona (líquidos miscíveis) pela diferença dos pontos de ebulição.',
    ],
    commonTrap:
      'Tentar separar água e acetona por decantação (são miscíveis) ou fazer destilação antes de reter o sólido quando a sequência pede separação em ordem lógica.',
    whatBoardAssessed:
      'Seleção do método adequado conforme propriedades físicas das substâncias.',
    recommendedStudyStrategy:
      'Revisar o quadro Filtração × Decantação × Destilação × Centrifugação.',
    tables: [
      {
        headers: ['Processo', 'Utilização'],
        rows: [
          ['Filtração', 'Separar sólido de fluido'],
          ['Decantação', 'Separar fases por diferença de densidade'],
          ['Destilação', 'Separar componentes por diferença de volatilidade/ponto de ebulição'],
          ['Centrifugação', 'Acelerar separação por diferença de densidade'],
        ],
      },
    ],
    deducedOptionNote:
      'Alternativa E — passar a mistura por um meio poroso para reter partículas e separar os solventes em função da diferença nos pontos de... (gabarito oficial CESGRANRIO).',
    linkedModule: 'quimica',
  },
  {
    number: 33,
    code: 'Q33',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Química',
    thematicCore: 'Separação de misturas e petróleo',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 33 — Processamento de petróleo (Destilação × Craqueamento)',
    subject: 'Processamento de petróleo',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: '01 — Reconhecimento de conceitos',
    hasCalculation: false,
    industrialContext:
      'Operações de refino fundamentais para Dutos e Terminais: destilação fracionada e craqueamento catalítico.',
    scientificConceptOrFormula:
      'Diferenciar separação física (destilação fracionada) de transformação química (craqueamento catalítico).',
    formulas: [],
    givenData: ['Operações comparadas: Destilação fracionada e Craqueamento catalítico'],
    stepByStepMethod: [
      'Destilação fracionada: separa componentes do petróleo de acordo com suas faixas de temperatura de ebulição (processo físico, não altera as moléculas).',
      'Craqueamento catalítico: promove a quebra de moléculas maiores de hidrocarbonetos em moléculas menores, aumentando frações de maior valor econômico (transformação química).',
    ],
    commonTrap:
      'Confundir destilação com reação química ou acreditar que o craqueamento apenas separa frações já existentes.',
    whatBoardAssessed:
      'Distinção essencial entre separação física e transformação química no processamento do petróleo.',
    recommendedStudyStrategy:
      'Fixar a diferença operacional e química entre torres de destilação e unidades de craqueamento.',
    deducedOptionNote:
      'Alternativa E — separação dos componentes de acordo com a faixa de temperatura de ebulição e quebra dos hidrocarbonetos com temperatu... (gabarito oficial CESGRANRIO).',
    linkedModule: 'quimica',
  },

  // =========================================================================
  // FÍSICA, MECÂNICA E HIDRÁULICA (Q34 a Q41)
  // =========================================================================
  {
    number: 34,
    code: 'Q34',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Física, Mecânica e Hidráulica',
    thematicCore: 'Mecânica e sistemas hidráulicos',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 34 — Roldanas, tambor e velocidade angular/linear',
    subject: 'Roldanas e velocidade angular',
    reasoningType: 'raciocinio-multietapas',
    reasoningLabel: 'Cinemática + Interpretação mecânica',
    hasCalculation: true,
    industrialContext:
      'Sistema de elevação de carga com tambor motorizado e roldana móvel sustentada por dois cabos.',
    scientificConceptOrFormula:
      'Diferenciar velocidade angular do tambor, velocidade tangencial do cabo e velocidade da carga na roldana móvel.',
    formulas: [
      {
        id: 'q34-f1',
        label: 'Velocidade linear do cabo no tambor',
        expression: 'v = ω · r = 10 × 20 = 200 cm/s',
      },
      {
        id: 'q34-f2',
        label: 'Velocidade da carga (roldana móvel com 2 segmentos de cabo)',
        expression: 'v_carga = 200 / 2',
        boxedResult: '100 cm/s',
      },
    ],
    givenData: [
      'Raio do tambor: r = 20 cm',
      'Raio da roldana móvel: 25 cm (distrator geométrico para velocidade linear do cabo)',
      'Velocidade angular do tambor: ω = 10 rad/s',
    ],
    stepByStepMethod: [
      'Entender o fenômeno físico: o cabo é tracionado pela periferia do tambor, logo v_cabo = ω · r_tambor = 10 × 20 = 200 cm/s.',
      'Analisar a roldana móvel: sustentada por dois segmentos de cabo, cada metro de cabo recolhido eleva a carga apenas metade desse comprimento.',
      'Dividir a velocidade do cabo por 2: v_carga = 200 / 2 = 100 cm/s.',
    ],
    commonTrap:
      'Usar o raio da roldana móvel (25 cm) na fórmula v = ω·r ou esquecer a divisão por 2 da roldana móvel.',
    whatBoardAssessed:
      'Diferença entre velocidade angular, velocidade linear do cabo e velocidade de deslocamento da carga.',
    recommendedStudyStrategy:
      'Entender primeiro a cinemática física dos cabos na polia antes de aplicar fórmulas.',
    deducedOptionNote:
      'Alternativa A — 100 (gabarito oficial CESGRANRIO).',
    linkedModule: 'fisica-mecanica',
  },
  {
    number: 35,
    code: 'Q35',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Física, Mecânica e Hidráulica',
    thematicCore: 'Mecânica e sistemas hidráulicos',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 35 — Princípio de Pascal / Pressão em pistão hidráulico',
    subject: 'Pressão hidráulica',
    reasoningType: 'aplicacao-formulas',
    reasoningLabel: '02 — Aplicação direta de fórmulas',
    hasCalculation: true,
    industrialContext: 'Pressão necessária para sustentar uma carga em um pistão hidráulico.',
    scientificConceptOrFormula: 'Relação P = F / A com conversão de cm² para m² e Pa para MPa.',
    formulas: [
      {
        id: 'q35-f1',
        label: 'Conversão de área e pressão',
        expression: 'A = 100 cm² = 0,01 m²  |  P = F / A = 2.000 / 0,01 = 200.000 Pa',
        boxedResult: '0,20 MPa',
      },
    ],
    givenData: ['Força: F = 2.000 N', 'Área: A = 100 cm²'],
    stepByStepMethod: [
      'Converter área de cm² para m² (1 m² = 10.000 cm²): 100 cm² = 0,01 m².',
      'Aplicar P = F / A = 2.000 / 0,01 = 200.000 Pa.',
      'Converter Pa para MPa (÷ 10⁶): 0,20 MPa.',
    ],
    commonTrap: 'Conversão errada de cm² para m² (dividir por 100 em vez de 10.000).',
    whatBoardAssessed: 'Aplicação de pressão hidráulica com domínio de unidades do SI.',
    recommendedStudyStrategy:
      'Memorizar: 1 cm² = 10⁻⁴ m² e 1 MPa = 10⁶ Pa = 10⁶ N/m².',
    deducedOptionNote:
      'Alternativa B — 0,20 (gabarito oficial CESGRANRIO).',
    linkedModule: 'fisica-mecanica',
  },
  {
    number: 36,
    code: 'Q36',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Física, Mecânica e Hidráulica',
    thematicCore: 'Mecânica e sistemas hidráulicos',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 36 — Vazão volumétrica em reservatório',
    subject: 'Vazão volumétrica',
    reasoningType: 'aplicacao-formulas',
    reasoningLabel: '02 — Aplicação direta de fórmulas',
    hasCalculation: true,
    industrialContext: 'Enchimento de reservatório retangular em 60 minutos.',
    scientificConceptOrFormula: 'Calcular o volume geométrico e dividir pelo tempo para obter vazão.',
    formulas: [
      {
        id: 'q36-f1',
        label: 'Volume do reservatório',
        expression: 'V = 1,8 × 1 × 1 = 1,8 m³',
      },
      {
        id: 'q36-f2',
        label: 'Vazão volumétrica',
        expression: 'Q = V / t = 1,8 / 60',
        boxedResult: '0,03 m³/min',
      },
    ],
    givenData: [
      'Comprimento: 1,8 m',
      'Largura: 1 m',
      'Altura: 1 m',
      'Tempo: 60 minutos',
    ],
    stepByStepMethod: [
      'Calcular volume: V = 1,8 × 1 × 1 = 1,8 m³.',
      'Dividir pelo tempo em minutos: Q = 1,8 / 60 = 0,03 m³/min.',
    ],
    commonTrap: 'Confundir volume (m³) com vazão (m³/min) ou errar conversão de minutos para segundos/horas.',
    whatBoardAssessed: 'Domínio da relação entre volume, tempo e vazão.',
    recommendedStudyStrategy: 'Checar sempre a unidade pedida nas alternativas (m³/min, m³/h ou L/s).',
    deducedOptionNote:
      'Alternativa B — 0,03 (gabarito oficial CESGRANRIO).',
    linkedModule: 'fisica-mecanica',
  },
  {
    number: 37,
    code: 'Q37',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Física, Mecânica e Hidráulica',
    thematicCore: 'Mecânica e sistemas hidráulicos',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 37 — Frequência e equivalência da unidade hertz',
    subject: 'Frequência',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: 'Conceito de grandeza / unidade',
    hasCalculation: false,
    industrialContext: 'Definição física da unidade hertz (Hz).',
    scientificConceptOrFormula: 'Reconhecer que 1 Hz equivale a 1 ciclo por segundo (s⁻¹).',
    formulas: [
      {
        id: 'q37-f1',
        label: 'Equivalência dimensional',
        expression: '1 Hz = 1 ciclo/segundo',
      },
    ],
    givenData: ['Grandeza: frequência em hertz (Hz).'],
    stepByStepMethod: [
      'Associar hertz a rotações/oscilações/ciclos completos por segundo.',
      'Descartar unidades angulares (rad/s) ou por minuto (rpm).',
    ],
    commonTrap: 'Não confundir hertz (ciclos/s) com radianos por segundo (rad/s) ou rotações por minuto (rpm).',
    whatBoardAssessed: 'Compreensão conceitual da unidade SI de frequência.',
    recommendedStudyStrategy:
      'Relacionar f (Hz), ω = 2πf (rad/s) e n (rpm = 60·f).',
    deducedOptionNote:
      'Alternativa A — ciclos por segundo (gabarito oficial CESGRANRIO).',
    linkedModule: 'fisica-mecanica',
  },
  {
    number: 38,
    code: 'Q38',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Física, Mecânica e Hidráulica',
    thematicCore: 'Mecânica e sistemas hidráulicos',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 38 — Segunda Lei de Newton em plano inclinado (rampa 30°)',
    subject: 'Dinâmica',
    reasoningType: 'raciocinio-multietapas',
    reasoningLabel: 'Decomposição de forças + 2ª Lei',
    hasCalculation: true,
    industrialContext: 'Tração de corpo sobre rampa com inclinação de 30°.',
    scientificConceptOrFormula: 'Decompor o peso na direção da rampa e aplicar F_R = m·a.',
    formulas: [
      {
        id: 'q38-f1',
        label: 'Componente do peso contrária ao movimento',
        expression: 'P_x = P · sen 30° = 1.000 × 0,5 = 500 N',
      },
      {
        id: 'q38-f2',
        label: 'Força resultante e aceleração',
        expression: 'F_R = 700 − 500 = 200 N  ⇒  a = F_R / m = 200 / 100',
        boxedResult: '2 m/s²',
      },
    ],
    givenData: [
      'Peso: P = 1.000 N',
      'Massa: m = 100 kg',
      'Inclinação: 30°',
      'Força de tração: 700 N',
    ],
    stepByStepMethod: [
      'Decompor o peso ao longo da rampa: P_x = P·sen 30° = 1.000 × 0,5 = 500 N.',
      'Calcular a força resultante paralela à rampa: F_R = 700 − 500 = 200 N.',
      'Aplicar F_R = m·a: a = 200 / 100 = 2 m/s².',
    ],
    commonTrap:
      'Usar o peso total (1.000 N) ou cosseno (P·cos 30°) na direção do movimento em vez do seno.',
    whatBoardAssessed:
      'Capacidade de decompor forças fisicamente no plano inclinado antes de aplicar F = m·a.',
    recommendedStudyStrategy:
      'Desenhar sempre o diagrama de corpo livre da rampa indicando P_x = P·senθ e P_y = P·cosθ.',
    deducedOptionNote:
      'Alternativa D — 2,0 (gabarito oficial CESGRANRIO).',
    linkedModule: 'fisica-mecanica',
  },
  {
    number: 39,
    code: 'Q39',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Física, Mecânica e Hidráulica',
    thematicCore: 'Mecânica e sistemas hidráulicos',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 39 — Resultante de forças perpendiculares (300 N e 400 N)',
    subject: 'Vetores',
    reasoningType: 'aplicacao-formulas',
    reasoningLabel: 'Soma vetorial ortogonal',
    hasCalculation: true,
    industrialContext: 'Duas forças aplicadas a 90° entre si.',
    scientificConceptOrFormula: 'Calcular resultante de forças perpendiculares via Teorema de Pitágoras.',
    formulas: [
      {
        id: 'q39-f1',
        label: 'Resultante vetorial (θ = 90°)',
        expression: 'R = √(F₁² + F₂²) = √(300² + 400²) = √250.000',
        boxedResult: '500 N',
      },
    ],
    givenData: ['F₁ = 300 N', 'F₂ = 400 N', 'Ângulo entre as forças = 90°'],
    stepByStepMethod: [
      'Reconhecer que vetores a 90° formam os catetos de um triângulo retângulo (triângulo 3-4-5).',
      'Aplicar R = √(300² + 400²) = √250.000 = 500 N.',
    ],
    commonTrap: 'Somar algebricamente (300 + 400 = 700 N) ignorando o caráter vetorial das forças.',
    whatBoardAssessed: 'Aplicação direta de decomposição/composição vetorial perpendicular.',
    recommendedStudyStrategy: 'Fixar o triângulo pitagórico clássico 3–4–5 e a lei dos cossenos para ângulos gerais.',
    deducedOptionNote:
      'Alternativa D — 500 (gabarito oficial CESGRANRIO).',
    linkedModule: 'fisica-mecanica',
  },
  {
    number: 40,
    code: 'Q40',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Física, Mecânica e Hidráulica',
    thematicCore: 'Mecânica e sistemas hidráulicos',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 40 — Tensão normal média (1,2 kN em 1 cm × 1 cm)',
    subject: 'Resistência dos materiais',
    reasoningType: 'aplicacao-formulas',
    reasoningLabel: '02 — Aplicação direta de fórmulas',
    hasCalculation: true,
    industrialContext: 'Barra submetida a força axial de 1,2 kN com seção quadrada de 1 cm × 1 cm.',
    scientificConceptOrFormula: 'Calcular tensão normal média σ = F / A com conversão de kN e cm² para SI.',
    formulas: [
      {
        id: 'q40-f1',
        label: 'Conversões e tensão normal',
        expression: 'F = 1.200 N  ;  A = 1 cm² = 0,0001 m²  ⇒  σ = 1.200 / 0,0001 = 12.000.000 Pa',
        boxedResult: '12 MPa',
      },
    ],
    givenData: ['Força axial: 1,2 kN', 'Seção transversal: 1 cm × 1 cm (1 cm²)'],
    stepByStepMethod: [
      'Converter força: 1,2 kN = 1.200 N.',
      'Converter área: 1 cm² = 0,0001 m² (10⁻⁴ m²).',
      'Dividir: σ = 1.200 / 0,0001 = 12.000.000 Pa = 12 MPa.',
    ],
    commonTrap: 'Errar o expoente na conversão de 1 cm² para m² (10⁻⁴ m²) ou confundir kN com N.',
    whatBoardAssessed: 'Domínio de tensão mecânica normal e conversões de unidades.',
    recommendedStudyStrategy: 'Praticar conversões rápidas kN ↔ N, cm² ↔ m² e Pa ↔ MPa.',
    deducedOptionNote:
      'Alternativa C — 12,00 (gabarito oficial CESGRANRIO).',
    linkedModule: 'fisica-mecanica',
  },
  {
    number: 41,
    code: 'Q41',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Física, Mecânica e Hidráulica',
    thematicCore: 'Mecânica e sistemas hidráulicos',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 41 — Flexão de vigas e cisalhamento',
    subject: 'Flexão de vigas',
    reasoningType: 'interpretacao-diagramas',
    reasoningLabel: 'Interpretação física da peça',
    hasCalculation: false,
    industrialContext: 'Peça biapoiada recebendo força transversal perpendicular ao eixo.',
    scientificConceptOrFormula:
      'Identificar tensões nas fibras superiores (compressão), inferiores (tração) e cortante (cisalhamento).',
    formulas: [],
    givenData: ['Peça biapoiada submetida a carregamento transversal; pergunta sobre fibras superiores.'],
    stepByStepMethod: [
      'Visualizar a curvatura da viga biapoiada sob carga descendente: ela encurva com concavidade para cima.',
      'As fibras superiores encurtam → sofrem compressão.',
      'As fibras inferiores alongam → sofrem tração.',
      'Simultaneamente, o esforço cortante gera tensões de cisalhamento na seção.',
    ],
    commonTrap:
      'Memorizar nomes de tensões sem visualizar fisicamente qual lado da viga encurta (compressão) e qual estica (tração).',
    whatBoardAssessed:
      'Interpretação física do comportamento de uma viga à flexão combinada com cisalhamento.',
    recommendedStudyStrategy:
      'Desenhar a linha elástica da viga fletida para deduzir compressão e tração em qualquer apoio.',
    deducedOptionNote:
      'Alternativa B — normal de compressão, apenas (gabarito oficial CESGRANRIO).',
    linkedModule: 'fisica-mecanica',
  },

  // =========================================================================
  // INSTRUMENTAÇÃO E CONTROLE INDUSTRIAL (Q42 a Q46)
  // =========================================================================
  {
    number: 42,
    code: 'Q42',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Instrumentação e Controle',
    thematicCore: 'Instrumentação e controle',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 42 — Identificação funcional ANSI/ISA-5.1 (FIT-2103)',
    subject: 'Instrumentação ANSI/ISA-5.1',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: 'Leitura funcional de TAG',
    hasCalculation: false,
    industrialContext:
      'A malha 2103 mede vazão e o instrumento deve indicar o valor instantâneo e transmitir o sinal ao sistema de controle.',
    scientificConceptOrFormula:
      'Decodificar letras funcionais da norma ANSI/ISA-5.1: F (Flow), I (Indicator), T (Transmitter).',
    formulas: [
      {
        id: 'q42-f1',
        label: 'TAG funcional resultante',
        expression: 'F (Vazão) + I (Indicador) + T (Transmissor) + Malha 2103',
        boxedResult: 'FIT-2103',
      },
    ],
    givenData: [
      'Número da malha: 2103',
      'Variável medida: vazão',
      'Funções descritas: indicar valor instantâneo e transmitir sinal ao sistema de controle',
    ],
    stepByStepMethod: [
      'Identificar a primeira letra pela variável medida: Vazão = F (Flow).',
      'Identificar as funções subsequentes: Indicar = I (Indicator); Transmitir = T (Transmitter).',
      'Compor o TAG: FIT-2103.',
    ],
    commonTrap:
      'Confundir transmissor indicador (FIT: transmite e indica) com controlador indicador (FIC: indica e controla).',
    whatBoardAssessed:
      'Identificação das funções descritas no enunciado e aplicação correta da norma ANSI/ISA-5.1.',
    recommendedStudyStrategy:
      'Dominar primeiras letras (F, P, L, T) e letras subsequentes (I, T, C, E) na prática de malhas.',
    deducedOptionNote: 'Alternativa C (confirmada pelo gabarito oficial CESGRANRIO e pela análise funcional).',
    linkedModule: 'instrumentacao',
  },
  {
    number: 43,
    code: 'Q43',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Instrumentação e Controle',
    thematicCore: 'Instrumentação e controle',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 43 — Controle de nível (LIC) em modo manual e balanço de vazão',
    subject: 'Malhas de controle',
    reasoningType: 'decisao-operacional',
    reasoningLabel: '05 — Tomada de decisão operacional',
    hasCalculation: true,
    industrialContext:
      'Tanque com vazão de entrada Qe = 320 m³/h, saída Qs = 260 m³/h e controlador LIC em modo manual com abertura de válvula fixa.',
    scientificConceptOrFormula:
      'Balanço volumétrico (dV/dt = Qe − Qs) combinado com comportamento do controlador em modo manual.',
    formulas: [
      {
        id: 'q43-f1',
        label: 'Equação de acumulação no tanque',
        expression: 'dV / dt = Q_e − Q_s = 320 − 260 = +60 m³/h',
      },
    ],
    givenData: [
      'Vazão de entrada: Qe = 320 m³/h',
      'Vazão de saída: Qs = 260 m³/h',
      'Controlador LIC em modo manual (abertura da válvula mantida fixa)',
    ],
    stepByStepMethod: [
      'Reconhecer que modo manual significa saída de controle fixa pelo operador — o LIC não corrige o desvio de nível automaticamente.',
      'Aplicar o balanço de vazão: Qe − Qs = 320 − 260 = +60 m³/h.',
      'Concluir que o volume/nível do tanque sobe continuamente enquanto a diferença positiva permanecer.',
    ],
    commonTrap:
      'Achar que o LIC abrirá a válvula automaticamente para manter o nível estável (ignorando a condição "modo manual").',
    whatBoardAssessed:
      'Compreensão integrada da dinâmica do processo: vazão de entrada, saída, acumulação e diferença entre modo manual e automático.',
    recommendedStudyStrategy:
      'Sublinhar imediatamente o modo de operação do controlador (MAN vs AUTO) antes de prever o comportamento da variável controlada.',
    deducedOptionNote:
      'Alternativa D — sobe continuamente, porque a diferença positiva entre as vazões de entrada e de saída não é corrigida por ação do con... (gabarito oficial CESGRANRIO).',
    linkedModule: 'instrumentacao',
  },
  {
    number: 44,
    code: 'Q44',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Instrumentação e Controle',
    thematicCore: 'Instrumentação e controle',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 44 — Transmissor linear 4–20 mA (13,6 mA)',
    subject: 'Sinais 4–20 mA',
    reasoningType: 'aplicacao-formulas',
    reasoningLabel: '02 — Aplicação direta de fórmulas',
    hasCalculation: true,
    industrialContext: 'Transmissor de pressão calibrado de 200 kPa a 1.200 kPa enviando sinal de 13,6 mA.',
    scientificConceptOrFormula:
      'Conversão linear entre corrente elétrica 4–20 mA (zero vivo) e variável de processo PV entre LRV e URV.',
    formulas: [
      {
        id: 'q44-f1',
        label: 'Equação do transmissor 4–20 mA',
        expression: 'PV = LRV + [(I − 4) / 16] · (URV − LRV)',
      },
      {
        id: 'q44-f2',
        label: 'Substituição numérica',
        expression: 'PV = 200 + [(13,6 − 4) / 16] · (1.200 − 200) = 200 + 0,6 × 1.000',
        boxedResult: '800 kPa',
      },
    ],
    givenData: [
      'Faixa inferior (LRV): 200 kPa',
      'Faixa superior (URV): 1.200 kPa',
      'Corrente medida (I): 13,6 mA',
    ],
    stepByStepMethod: [
      'Calcular a fração da faixa (span de corrente é 20 − 4 = 16 mA): (13,6 − 4) / 16 = 9,6 / 16 = 0,6 (60% da faixa).',
      'Multiplicar pelo span da variável: 0,6 × (1.200 − 200) = 600 kPa.',
      'Somar o limite inferior (LRV): PV = 200 + 600 = 800 kPa.',
    ],
    commonTrap:
      'Esquecer que 4 mA representa o LRV (200 kPa), e não zero absoluto, ou dividir a corrente por 20 mA em vez de subtrair 4 e dividir por 16.',
    whatBoardAssessed: 'Domínio prático de escalonamento de transmissores 4–20 mA.',
    recommendedStudyStrategy:
      'Memorizar os marcos: 4 mA = 0%, 12 mA = 50%, 20 mA = 100%, e usar o simulador interativo deste módulo.',
    deducedOptionNote: 'Alternativa B (confirmada pelo gabarito oficial CESGRANRIO e demonstrada matematicamente).',
    tables: [
      {
        headers: ['Corrente', 'Percentual da faixa'],
        rows: [
          ['4 mA', '0%'],
          ['12 mA', '50%'],
          ['20 mA', '100%'],
        ],
      },
    ],
    linkedModule: 'instrumentacao',
  },
  {
    number: 45,
    code: 'Q45',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Instrumentação e Controle',
    thematicCore: 'Instrumentação e controle',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 45 — Válvula de controle e posição de falha (Fail Open)',
    subject: 'Válvulas e posição de falha',
    reasoningType: 'decisao-operacional',
    reasoningLabel: '05 — Tomada de decisão operacional',
    hasCalculation: false,
    industrialContext:
      'Bomba centrífuga protegida contra operação abaixo da vazão mínima contínua estável por linha de recirculação com válvula pneumática.',
    scientificConceptOrFormula:
      'Configuração Fail Open (ar para fechar / mola abre na perda do ar de instrumento).',
    formulas: [],
    givenData: [
      'Exigência: na perda do ar de instrumento, a válvula abre para manter o caminho de recirculação.',
    ],
    stepByStepMethod: [
      'Avaliar o risco: se a bomba perder vazão mínima, sofre superaquecimento/danos; logo a recirculação deve ficar aberta na emergência.',
      'Selecionar configuração: ar para fechar e mola conduz à abertura na perda pneumática → Fail Open.',
    ],
    commonTrap:
      'Achar que a posição de segurança é escolhida por preferência, ou confundir Fail Open (abre na falha) com Fail Close (fecha na falha).',
    whatBoardAssessed:
      'Compreensão de atuação pneumática por mola e filosofia de segurança operacional.',
    recommendedStudyStrategy:
      'Analisar sempre qual estado da válvula protege o equipamento ou processo quando falta energia/ar.',
    tables: [
      {
        headers: ['Configuração', 'Comportamento na perda do ar'],
        rows: [
          ['Fail Open', 'Abre'],
          ['Fail Close', 'Fecha'],
          ['Fail Last', 'Tenta manter a última posição, quando o projeto possui recursos adequados'],
        ],
      },
    ],
    deducedOptionNote:
      'Alternativa A — abrir (ação ar-para-fechar), no qual a mola conduz a válvula à abertura ao cessar a pressão pneumática. (gabarito oficial CESGRANRIO).',
    linkedModule: 'instrumentacao',
  },
  {
    number: 46,
    code: 'Q46',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Instrumentação e Controle',
    thematicCore: 'Instrumentação e controle',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 46 — Independência do Sistema Instrumentado de Segurança (SIS)',
    subject: 'Sistemas de Segurança (SIS)',
    reasoningType: 'decisao-operacional',
    reasoningLabel: '05 — Tomada de decisão operacional',
    hasCalculation: false,
    industrialContext:
      'Planta com duas cadeias: sistema convencional de controle de pressão e sistema instrumentado de segurança contra sobrepressão.',
    scientificConceptOrFormula:
      'Independência física e funcional entre controle de processo (BPCS) e proteção/segurança (SIS) para evitar falhas de modo comum.',
    formulas: [],
    givenData: [
      'Especificação: sensores, lógica, fiação e elementos finais independentes entre controle e SIS.',
    ],
    stepByStepMethod: [
      'Distinguir controle regulatório (mantém operação) de sistema de segurança (atua em condição anormal para levar a estado seguro).',
      'Identificar a finalidade da separação integral: evitar que um único componente compartilhado cause perda simultânea de controle e proteção (modo de falha comum).',
    ],
    commonTrap:
      'Considerar que compartilhar transmissor ou válvula reduz custos sem comprometer a proteção.',
    whatBoardAssessed:
      'Conceitos de camadas de proteção, intertravamentos, modos de falha comuns e independência de SIS.',
    recommendedStudyStrategy:
      'Estudar malhas de controle vs intertravamentos, alarmes, SIS e estados seguros.',
    deducedOptionNote:
      'Alternativa E — supressão do modo de falha em que um componente comum às duas funções incapacite, em um mesmo evento, a regulação e a... (gabarito oficial CESGRANRIO).',
    linkedModule: 'instrumentacao',
  },

  // =========================================================================
  // METROLOGIA, FLUIDOS E TERMODINÂMICA (Q47 a Q50)
  // =========================================================================
  {
    number: 47,
    code: 'Q47',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Metrologia, Fluidos e Termodinâmica',
    thematicCore: 'Medidas, fluidos e termodinâmica',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 47 — Algarismos significativos (0,02040 m)',
    subject: 'Algarismos significativos',
    reasoningType: 'aplicacao-formulas',
    reasoningLabel: 'Regra metrológica',
    hasCalculation: false,
    industrialContext: 'Registro de medida experimental: L = 0,02040 m.',
    scientificConceptOrFormula: 'Contagem correta de algarismos significativos.',
    formulas: [
      {
        id: 'q47-f1',
        label: 'Medida analisada',
        expression: 'L = 0,02040 m  (dígitos significativos: 2, 0, 4, 0)',
        boxedResult: '4 algarismos significativos',
      },
    ],
    givenData: ['Valor medido: L = 0,02040 m'],
    stepByStepMethod: [
      'Descartar os zeros à esquerda antes do primeiro algarismo diferente de zero (0,0...).',
      'Contar todos os algarismos a partir do 2: 2 (sig.), 0 intermediário (sig.), 4 (sig.), 0 final à direita após vírgula (sig.) → 4 algarismos.',
    ],
    commonTrap: 'Contar os zeros à esquerda ou ignorar o zero final após a vírgula.',
    whatBoardAssessed: 'Precisão metrológica e leitura de medidas experimentais.',
    recommendedStudyStrategy:
      'Fixar a regra: zeros à esquerda NÃO contam; zeros entre não nulos e zeros finais após vírgula CONTAM.',
    deducedOptionNote: 'Alternativa C (confirmada pelo gabarito oficial CESGRANRIO e pela regra metrológica).',
    linkedModule: 'metrologia-fluidos',
  },
  {
    number: 48,
    code: 'Q48',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Metrologia, Fluidos e Termodinâmica',
    thematicCore: 'Medidas, fluidos e termodinâmica',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 48 — Barômetro, hidrostática e diferença de altitude',
    subject: 'Hidrostática e pressão atmosférica',
    reasoningType: 'raciocinio-multietapas',
    reasoningLabel: '04 — Raciocínio em várias etapas',
    hasCalculation: true,
    industrialContext:
      'Medição barométrica na entrada e no terraço de uma edificação para determinar o desnível.',
    scientificConceptOrFormula: 'Transformar diferença de pressão em altura de coluna de fluido via ΔP = ρ·g·h.',
    formulas: [
      {
        id: 'q48-f1',
        label: 'Diferença de pressão',
        expression: 'ΔP = 101.325 − 100.845 = 480 Pa',
      },
      {
        id: 'q48-f2',
        label: 'Equação hidrostática isolando h',
        expression: 'ΔP = ρ·g·h  ⇒  h = ΔP / (ρ·g) = 480 / (1,20 × 10)',
        boxedResult: '40 m',
      },
    ],
    givenData: [
      'Pressão na entrada: 1,01325 × 10⁵ Pa (101.325 Pa)',
      'Pressão no terraço: 1,00845 × 10⁵ Pa (100.845 Pa)',
      'Densidade do ar: ρ = 1,20 kg/m³',
      'Gravidade: g = 10 m/s²',
    ],
    stepByStepMethod: [
      'Converter notação científica e calcular ΔP = 101.325 − 100.845 = 480 Pa.',
      'Aplicar ΔP = ρ·g·h ⇒ h = 480 / (1,20 × 10) = 480 / 12 = 40 m.',
    ],
    commonTrap:
      'Errar as potências de 10 ao subtrair as pressões ou usar pressão absoluta em vez de ΔP.',
    whatBoardAssessed:
      'Relação hidrostática entre diferença de pressão barométrica e diferença de altitude.',
    recommendedStudyStrategy:
      'Praticar manometria e colunas de fluido em notação científica.',
    deducedOptionNote: 'Alternativa B (confirmada pelo gabarito oficial CESGRANRIO e demonstrada matematicamente).',
    linkedModule: 'metrologia-fluidos',
  },
  {
    number: 49,
    code: 'Q49',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Metrologia, Fluidos e Termodinâmica',
    thematicCore: 'Medidas, fluidos e termodinâmica',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 49 — Mecanismos de transferência de calor',
    subject: 'Transferência de calor',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: '01 — Reconhecimento de conceitos',
    hasCalculation: false,
    industrialContext: 'Três situações térmicas industriais/físicas descritas em sequência.',
    scientificConceptOrFormula: 'Identificar Condução → Convecção → Radiação.',
    formulas: [],
    givenData: [
      'Situação 1: energia passa pela parede metálica sem transporte de matéria.',
      'Situação 2: movimento de porções de líquido por diferenças de densidade.',
      'Situação 3: superfície emite ondas eletromagnéticas.',
    ],
    stepByStepMethod: [
      'Associar passagem por parede sólida sem transporte de matéria à Condução.',
      'Associar movimento de fluido por diferença de densidade à Convecção.',
      'Associar emissão de ondas eletromagnéticas à Radiação.',
    ],
    commonTrap: 'Inverter a ordem dos mecanismos ou confundir convecção com condução em líquidos.',
    whatBoardAssessed:
      'Distinção física clara entre os três modos de propagação do calor.',
    recommendedStudyStrategy:
      'Memorizar: Condução = interação microscópica/contato; Convecção = movimento de fluidos; Radiação = ondas eletromagnéticas.',
    tables: [
      {
        headers: ['Situação', 'Mecanismo'],
        rows: [
          ['Energia passa pela parede metálica sem transporte de matéria', 'Condução'],
          ['Movimento de porções de líquido por diferenças de densidade', 'Convecção'],
          ['Superfície emite ondas eletromagnéticas', 'Radiação'],
        ],
      },
    ],
    deducedOptionNote:
      'Alternativa A — condução, convecção e radiação (gabarito oficial CESGRANRIO).',
    linkedModule: 'metrologia-fluidos',
  },
  {
    number: 50,
    code: 'Q50',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Metrologia, Fluidos e Termodinâmica',
    thematicCore: 'Medidas, fluidos e termodinâmica',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 50 — Primeira Lei da Termodinâmica (dois caminhos)',
    subject: 'Primeira Lei da Termodinâmica',
    reasoningType: 'raciocinio-multietapas',
    reasoningLabel: 'Conservação de energia',
    hasCalculation: true,
    industrialContext:
      'Sistema termodinâmico levado do mesmo estado inicial ao mesmo estado final por dois caminhos (Processos I e II).',
    scientificConceptOrFormula:
      'ΔU = Q − W; energia interna depende apenas dos estados inicial e final, enquanto calor e trabalho dependem do caminho.',
    formulas: [
      {
        id: 'q50-f1',
        label: 'Processo I — Variação de energia interna',
        expression: 'ΔU = Q − W = 600 − 400 = 200 J',
      },
      {
        id: 'q50-f2',
        label: 'Processo II — Mesmo ΔU (= 200 J)',
        expression: '200 = Q − 250',
        boxedResult: 'Q = 450 J',
      },
    ],
    givenData: [
      'Processo I: recebe Q = 600 J e realiza W = 400 J',
      'Processo II (mesmos estados inicial e final): realiza W = 250 J',
    ],
    stepByStepMethod: [
      'Calcular ΔU no Processo I: ΔU = 600 − 400 = 200 J.',
      'Como os estados inicial e final são iguais, ΔU no Processo II também vale 200 J.',
      'Substituir W = 250 J no Processo II: 200 = Q − 250 ⇒ Q = 450 J.',
    ],
    commonTrap:
      'Achar que o calor Q é igual nos dois processos, esquecendo que Q e W dependem do caminho e apenas ΔU é função de estado.',
    whatBoardAssessed:
      'Compreensão conceitual e quantitativa da 1ª Lei e da natureza de ΔU como função de estado.',
    recommendedStudyStrategy:
      'Sublinhar a condição determinante "mesmo estado inicial e final" para igualar ΔU entre trajetórias.',
    deducedOptionNote: 'Alternativa D (confirmada pelo gabarito oficial CESGRANRIO e demonstrada matematicamente).',
    linkedModule: 'metrologia-fluidos',
  },

  // =========================================================================
  // ELETRICIDADE, MAGNETISMO E RADIAÇÃO (Q51 a Q56)
  // =========================================================================
  {
    number: 51,
    code: 'Q51',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Eletricidade, Magnetismo e Radiação',
    thematicCore: 'Eletricidade, magnetismo e radiação',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 51 — Eletrização por atrito',
    subject: 'Eletrização',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: '01 — Reconhecimento de conceitos',
    hasCalculation: false,
    industrialContext:
      'Roupa de criança entra em contato e fricção com escorregador, gerando transferência de elétrons.',
    scientificConceptOrFormula: 'Identificar eletrização por atrito versus contato e indução.',
    formulas: [],
    givenData: ['Transferência de elétrons por contato e fricção entre materiais distintos.'],
    stepByStepMethod: [
      'Identificar a presença de fricção entre dois materiais isolantes/diferentes.',
      'Classificar como eletrização por atrito.',
    ],
    commonTrap: 'Confundir atrito com eletrização por contato ou por indução.',
    whatBoardAssessed: 'Diferenciação entre os três processos de eletrização.',
    recommendedStudyStrategy: 'Memorizar a tabela Atrito × Contato × Indução.',
    tables: [
      {
        headers: ['Processo', 'Característica'],
        rows: [
          ['Atrito', 'Contato e fricção entre materiais'],
          ['Contato', 'Transferência de cargas por contato'],
          [
            'Indução',
            'Separação de cargas pela influência de um corpo eletrizado, sem contato direto',
          ],
        ],
      },
    ],
    deducedOptionNote:
      'Alternativa B — eletrização por atrito (gabarito oficial CESGRANRIO).',
    linkedModule: 'eletricidade-radiacao',
  },
  {
    number: 52,
    code: 'Q52',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Eletricidade, Magnetismo e Radiação',
    thematicCore: 'Eletricidade, magnetismo e radiação',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 52 — Lei de Ohm em resistor ôhmico',
    subject: 'Lei de Ohm',
    reasoningType: 'aplicacao-formulas',
    reasoningLabel: 'Proporcionalidade elétrica',
    hasCalculation: true,
    industrialContext: 'Resistor ôhmico mantido a temperatura constante.',
    scientificConceptOrFormula: 'Relação linear U = R · I (I = U / R).',
    formulas: [
      {
        id: 'q52-f1',
        label: 'Lei de Ohm',
        expression: 'U = R · I   ⇒   I = U / R',
      },
    ],
    givenData: ['Resistor ôhmico a temperatura constante (R constante).'],
    stepByStepMethod: [
      'Verificar que R é constante porque o resistor é ôhmico e está em temperatura constante.',
      'Concluir que aumentar a tensão U provoca aumento diretamente proporcional da corrente I.',
    ],
    commonTrap: 'Confundir relação direta entre U e I com relação inversa entre R e I.',
    whatBoardAssessed:
      'Proporcionalidade direta entre tensão e corrente na Lei de Ohm.',
    recommendedStudyStrategy:
      'Construir rapidamente uma tabela numérica (ex.: R = 10 Ω: 10V→1A, 20V→2A, 30V→3A) para testar alternativas.',
    tables: [
      {
        caption: 'Exemplo didático (R = 10 Ω)',
        headers: ['Tensão', 'Corrente com R = 10 Ω'],
        rows: [
          ['10 V', '1 A'],
          ['20 V', '2 A'],
          ['30 V', '3 A'],
        ],
      },
    ],
    deducedOptionNote:
      'Alternativa D — aumenta na mesma proporção que a diferença de potencial. (gabarito oficial CESGRANRIO).',
    linkedModule: 'eletricidade-radiacao',
  },
  {
    number: 53,
    code: 'Q53',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Eletricidade, Magnetismo e Radiação',
    thematicCore: 'Eletricidade, magnetismo e radiação',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 53 — Segregação de resíduos industriais',
    subject: 'Resíduos industriais',
    reasoningType: 'decisao-operacional',
    reasoningLabel: 'Critério de segurança industrial',
    hasCalculation: false,
    industrialContext:
      'Manutenção industrial exigindo critério de segurança mais importante para separar resíduos.',
    scientificConceptOrFormula:
      'Compatibilidade química, características químicas, possibilidade de reação e riscos de armazenamento conjunto.',
    formulas: [],
    givenData: ['Situação de segregação de resíduos em manutenção industrial.'],
    stepByStepMethod: [
      'Avaliar critérios possíveis (local de geração, quantidade vs compatibilidade química).',
      'Priorizar características químicas e compatibilidade para evitar misturas que provoquem reações perigosas.',
    ],
    commonTrap:
      'Separar resíduos apenas pelo local de geração ou pela quantidade/volume gerado.',
    whatBoardAssessed:
      'Lógica de segurança industrial e prevenção de reações perigosas no armazenamento.',
    recommendedStudyStrategy:
      'Sempre priorizar compatibilidade química e risco de reação ao decidir segregação ou estocagem.',
    deducedOptionNote:
      'Alternativa B — características e a compatibilidade dos resíduos. (gabarito oficial CESGRANRIO).',
    linkedModule: 'eletricidade-radiacao',
  },
  {
    number: 54,
    code: 'Q54',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Eletricidade, Magnetismo e Radiação',
    thematicCore: 'Eletricidade, magnetismo e radiação',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 54 — Corrente elétrica média (26 C em 5 s)',
    subject: 'Corrente elétrica',
    reasoningType: 'aplicacao-formulas',
    reasoningLabel: '02 — Aplicação direta de fórmulas',
    hasCalculation: true,
    industrialContext: 'Transporte de carga elétrica em dois intervalos totalizando 5 s.',
    scientificConceptOrFormula: 'Corrente média igual à carga elétrica total dividida pelo intervalo total de tempo.',
    formulas: [
      {
        id: 'q54-f1',
        label: 'Carga total e corrente média',
        expression: 'Q = Q₁ + Q₂ = 8 + 18 = 26 C  |  I = Q / t = 26 / 5',
        boxedResult: '5,2 A',
      },
    ],
    givenData: ['Q₁ = 8 C', 'Q₂ = 18 C', 'Tempo total: t = 5 s'],
    stepByStepMethod: [
      'Somar as cargas dos dois intervalos: Q = 8 + 18 = 26 C.',
      'Dividir pelo tempo total: I = 26 / 5 = 5,2 A.',
    ],
    commonTrap: 'Somar as cargas parcialmente ou dividir apenas pelo intervalo errado.',
    whatBoardAssessed: 'Aplicação direta de I = Q / t.',
    recommendedStudyStrategy:
      'Somar todas as cargas e todos os intervalos de tempo antes de calcular a corrente média.',
    deducedOptionNote: 'Alternativa C (confirmada pelo gabarito oficial CESGRANRIO e demonstrada matematicamente).',
    linkedModule: 'eletricidade-radiacao',
  },
  {
    number: 55,
    code: 'Q55',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Eletricidade, Magnetismo e Radiação',
    thematicCore: 'Eletricidade, magnetismo e radiação',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 55 — Força magnética sobre partícula carregada (AMAS)',
    subject: 'Magnetismo',
    reasoningType: 'aplicacao-formulas',
    reasoningLabel: 'Proporcionalidade física',
    hasCalculation: false,
    industrialContext:
      'Partícula carregada perpendicular ao campo magnético na região da Anomalia Magnética do Atlântico Sul (AMAS).',
    scientificConceptOrFormula: 'Força magnética F = |q|·v·B·senθ e dependência direta com B.',
    formulas: [
      {
        id: 'q55-f1',
        label: 'Força magnética perpendicular (θ = 90°, sen 90° = 1)',
        expression: 'F = |q| · v · B · sen θ   ⇒   F = |q| · v · B',
      },
    ],
    givenData: [
      'Velocidade perpendicular ao campo (θ = 90°)',
      'Intensidade do campo B na AMAS é menor do que na região adjacente',
      'Carga e velocidade mantidas iguais',
    ],
    stepByStepMethod: [
      'Aplicar θ = 90° (sen 90° = 1) na fórmula F = |q|·v·B·senθ.',
      'Observar que F é diretamente proporcional a B para |q| e v constantes.',
      'Como B é menor na AMAS, a força magnética será menor (sem se anular).',
    ],
    commonTrap: 'Confundir diminuição do campo magnético com ausência total de campo.',
    whatBoardAssessed:
      'Proporcionalidade entre força magnética e intensidade do campo magnético.',
    recommendedStudyStrategy:
      'Analisar variações proporcionais em fórmulas físicas diferenciando redução de anulação.',
    deducedOptionNote:
      'Alternativa D — menor, porque o módulo da força magnética é diretamente proporcional ao módulo do campo. (gabarito oficial CESGRANRIO).',
    linkedModule: 'eletricidade-radiacao',
  },
  {
    number: 56,
    code: 'Q56',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Eletricidade, Magnetismo e Radiação',
    thematicCore: 'Eletricidade, magnetismo e radiação',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 56 — Raios X na inspeção industrial de soldas',
    subject: 'Radiação',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: 'Aplicação industrial de Física',
    hasCalculation: false,
    industrialContext:
      'Equipamento que acelera elétrons contra um alvo metálico produzindo radiação para inspeção de soldas.',
    scientificConceptOrFormula: 'Identificação dos raios X aplicados em ensaios não destrutivos (END).',
    formulas: [],
    givenData: [
      'Equipamento acelera elétrons contra alvo metálico; aplicação: inspeção de soldas.',
    ],
    stepByStepMethod: [
      'Associar frenagem/aceleração de elétrons contra alvo metálico à geração de raios X.',
      'Relacionar à radiografia industrial em ensaios não destrutivos de soldas em dutos/equipamentos.',
    ],
    commonTrap: 'Confundir raios X produzidos por tubo de elétrons com radiação térmica/infravermelha ou ultrassom mecânico.',
    whatBoardAssessed:
      'Conexão entre física das radiações e ensaios não destrutivos industriais.',
    recommendedStudyStrategy:
      'Estudar espectro eletromagnético, raios X, radiação ionizante, atenuação e aplicações industriais da radiografia.',
    deducedOptionNote:
      'Alternativa E — aos raios-X (gabarito oficial CESGRANRIO).',
    linkedModule: 'eletricidade-radiacao',
  },

  // =========================================================================
  // TERMODINÂMICA, ESCOAMENTO E BOMBAS (Q57 a Q60)
  // =========================================================================
  {
    number: 57,
    code: 'Q57',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Termodinâmica, Escoamento e Bombas',
    thematicCore: 'Termodinâmica e ciclo de Carnot',
    pageRef: 'Página 15',
    title: 'Questão 57 — Ciclo de Carnot e rendimento térmico (66,7%)',
    subject: 'Ciclo de Carnot',
    reasoningType: 'interpretacao-diagramas',
    reasoningLabel: '03 — Interpretação de diagramas',
    hasCalculation: true,
    industrialContext: 'Diagrama T-S na página 15 entre reservatórios de 900 K e 300 K.',
    scientificConceptOrFormula: 'Rendimento térmico máximo de uma máquina de Carnot: η = 1 − Tc / Th.',
    formulas: [
      {
        id: 'q57-f1',
        label: 'Rendimento de Carnot',
        expression: 'η = 1 − (T_c / T_h) = 1 − (300 / 900) = 1 − 1/3',
        boxedResult: 'η = 66,7%',
      },
    ],
    givenData: [
      'Temperatura quente: Th = 900 K',
      'Temperatura fria: Tc = 300 K',
      'Entropia inicial: 1 kJ/K (não necessária para o cálculo direto de η)',
      'Entropia final: 3 kJ/K (não necessária para o cálculo direto de η)',
    ],
    stepByStepMethod: [
      'Identificar as temperaturas absolutas Th = 900 K e Tc = 300 K no diagrama.',
      'Reconhecer que não é preciso calcular a área do diagrama para achar o rendimento de Carnot.',
      'Aplicar η = 1 − 300/900 = 2/3 ≈ 66,7%.',
    ],
    commonTrap:
      'Utilizar temperaturas em graus Celsius (a fórmula exige temperatura absoluta em Kelvin) ou perder tempo calculando área/calores.',
    whatBoardAssessed:
      'Leitura de diagrama T-S e reconhecimento da fórmula de Carnot filtrando dados supérfluos.',
    recommendedStudyStrategy:
      'Sempre converter temperaturas para Kelvin em fórmulas de rendimento termodinâmico.',
    deducedOptionNote: 'Alternativa C (confirmada pelo gabarito oficial CESGRANRIO e demonstrada matematicamente).',
    linkedModule: 'termo-bombas',
  },
  {
    number: 58,
    code: 'Q58',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Termodinâmica, Escoamento e Bombas',
    thematicCore: 'Escoamento e bombas',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 58 — Perda de carga distribuída (oleoduto) vs localizada (manifold)',
    subject: 'Perda de carga',
    reasoningType: 'reconhecimento-conceitos',
    reasoningLabel: 'Escoamento em dutos e acessórios',
    hasCalculation: false,
    industrialContext:
      'Comparação entre Trecho A (oleoduto de ~120 km retilíneo, diâmetro constante, poucas válvulas) e Trecho B (trecho curto com válvula de controle, redução e curvas de 90°).',
    scientificConceptOrFormula:
      'Diferenciar perda de carga distribuída (atrito contínuo em grande extensão) de perda localizada (acessórios/singularidades).',
    formulas: [],
    givenData: [
      'Trecho A: ~120 km, retilíneo, diâmetro constante, poucas válvulas de bloqueio.',
      'Trecho B: trecho curto, válvula de controle, redução de diâmetro, duas curvas de 90°.',
    ],
    stepByStepMethod: [
      'Analisar Trecho A: grande comprimento (120 km) faz o atrito contínuo ao longo da parede dominar → predominam perdas distribuídas.',
      'Analisar Trecho B: extensão pequena repleta de singularidades (válvula, redução, curvas) → predominam perdas localizadas.',
    ],
    commonTrap:
      'Achar que "perda localizada" significa perda pequena; uma válvula ou acessório pode produzir perda muito relevante.',
    whatBoardAssessed:
      'Aplicação de mecânica dos fluidos à realidade de oleodutos e manifolds em terminais.',
    recommendedStudyStrategy:
      'Fixar a tabela comparativa Perda distribuída × Perda localizada.',
    deducedOptionNote: 'Alternativa B (confirmada pelo gabarito oficial CESGRANRIO e pela análise hidráulica).',
    tables: [
      {
        headers: ['Perda distribuída', 'Perda localizada'],
        rows: [
          ['Atrito ao longo da tubulação', 'Válvulas'],
          ['Extensão do tubo', 'Curvas'],
          ['Rugosidade', 'Reduções'],
          ['Diâmetro e velocidade', 'Conexões e acessórios'],
        ],
      },
    ],
    linkedModule: 'termo-bombas',
  },
  {
    number: 59,
    code: 'Q59',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Termodinâmica, Escoamento e Bombas',
    thematicCore: 'Escoamento e bombas',
    pageRef: 'Página 16',
    title: 'Questão 59 — Diagrama P-V e variação da energia interna (ΔU = 10 kJ)',
    subject: 'Termodinâmica de gases',
    reasoningType: 'interpretacao-diagramas',
    reasoningLabel: '03 — Interpretação de diagramas',
    hasCalculation: true,
    industrialContext: 'Diagrama pressão-volume na página 16 com estados 1 e 2 de um gás ideal.',
    scientificConceptOrFormula: 'Extrair T₁ e T₂ via PV = nRT e calcular ΔU = n·Cv·ΔT.',
    formulas: [
      {
        id: 'q59-f1',
        label: 'Passo 1 — Temperatura inicial (kPa × L = J)',
        expression: 'T₁ = (P₁ · V₁) / (nR) = (200 × 30) / 20 = 300 K',
      },
      {
        id: 'q59-f2',
        label: 'Passo 2 — Temperatura final',
        expression: 'T₂ = (P₂ · V₂) / (nR) = (500 × 20) / 20 = 500 K',
      },
      {
        id: 'q59-f3',
        label: 'Passo 3 — Variação da energia interna',
        expression: 'ΔU = n·C_v·ΔT = 50 · (500 − 300) = 10.000 J',
        boxedResult: 'ΔU = 10 kJ',
      },
    ],
    givenData: [
      'Estado 1: P₁ = 200 kPa, V₁ = 30 L',
      'Estado 2: P₂ = 500 kPa, V₂ = 20 L',
      'nR = 20 J/K',
      'nCv = 50 J/K',
    ],
    stepByStepMethod: [
      'Extrair P₁, V₁, P₂ e V₂ do diagrama P-V.',
      'Calcular T₁ = (200 × 30)/20 = 300 K (usando kPa · L = J).',
      'Calcular T₂ = (500 × 20)/20 = 500 K.',
      'Calcular ΔU = nCv(T₂ − T₁) = 50 × (500 − 300) = 10.000 J = 10 kJ.',
    ],
    commonTrap:
      'Calcular a área sob a curva (que fornece o trabalho W) quando a questão pede a variação da energia interna ΔU.',
    whatBoardAssessed:
      'Extração de valores de gráfico P-V relacionando pressão, volume, temperatura e energia interna.',
    recommendedStudyStrategy:
      'Confirmar sempre se o diagrama P-V pede trabalho (área), calor ou ΔU (função só de T₁ e T₂ em gás ideal).',
    deducedOptionNote: 'Alternativa D (confirmada pelo gabarito oficial CESGRANRIO e demonstrada matematicamente).',
    linkedModule: 'termo-bombas',
  },
  {
    number: 60,
    code: 'Q60',
    blockGroup: 'Conhecimentos Específicos',
    discipline: 'Termodinâmica, Escoamento e Bombas',
    thematicCore: 'Escoamento e bombas',
    pageRef: 'Não detalhado na análise original',
    title: 'Questão 60 — Cavitação em bomba centrífuga e aumento do NPSH disponível',
    subject: 'Cavitação e NPSH',
    reasoningType: 'decisao-operacional',
    reasoningLabel: '05 — Tomada de decisão operacional',
    hasCalculation: true,
    industrialContext:
      'Bomba apresentando queda repentina de vazão, ruído semelhante a pedras, vibração anormal e erosão nas pás do rotor.',
    scientificConceptOrFormula:
      'Diagnóstico de cavitação e análise operacional da equação do NPSHa = Patm/(ρg) + (zs − zb) − Pv/(ρg) − hf,s.',
    formulas: [
      {
        id: 'q60-f1',
        label: 'NPSH disponível (reservatório aberto)',
        expression: 'NPSH_a = P_atm / (ρ·g) + (z_s − z_b) − P_v / (ρ·g) − h_{f,s}',
      },
      {
        id: 'q60-f2',
        label: 'Ação operacional correta',
        expression: '↓ h_{f,s} (reduzir perda de carga na sucção)  ⇒  ↑ NPSH_a',
        boxedResult: 'Reduzir a perda de carga na linha de sucção da bomba',
      },
    ],
    givenData: [
      'Sintomas: queda repentina de vazão, ruído semelhante a pedras, vibração anormal, erosão nas pás do rotor.',
      'Variáveis do NPSHa: Patm, (zs − zb), Pv e hf,s.',
    ],
    stepByStepMethod: [
      'Identificar os sintomas como cavitação (formação de bolhas de vapor onde a pressão cai abaixo de Pv e colapso violento em região de maior pressão).',
      'Analisar os sinais da fórmula de NPSHa: Patm/(ρg) e (zs − zb) somam; Pv/(ρg) e a perda de carga na sucção hf,s subtraem.',
      'Concluir que reduzir a perda de carga na linha de sucção (−hf,s) eleva diretamente o NPSH disponível.',
    ],
    commonTrap:
      'Confundir NPSH disponível (propriedade da instalação/sucção) com NPSH requerido (característica da bomba) ou propor aumentar perda/estrangular válvula na sucção.',
    whatBoardAssessed:
      'Relação operacional entre hidráulica de sucção, cavitação e proteção de bombas centrífugas.',
    recommendedStudyStrategy:
      'Dominar a equação do NPSHa, simular o efeito de cada termo (especialmente hf,s, temperatura/Pv e altura zs − zb) e comparar sempre com o NPSHr do fabricante.',
    deducedOptionNote:
      'Alternativa D — Reduzir a perda de carga na linha de sucção da bomba (confirmada pelo gabarito oficial CESGRANRIO).',
    linkedModule: 'termo-bombas',
  },
];
