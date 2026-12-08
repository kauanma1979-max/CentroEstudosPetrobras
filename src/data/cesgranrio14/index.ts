import { SPECIFIC_QUESTIONS_DATA } from './specificQuestionsData';
import type { Cesgranrio14QuestionAnalysis } from '../../types/cesgranrio14Analysis';

export * from './overviewAndDnaData';
export * from './strategyAndDiagnosisData';

export const ALL_CESGRANRIO14_QUESTIONS: Cesgranrio14QuestionAnalysis[] = [
  ...SPECIFIC_QUESTIONS_DATA,
].sort((a, b) => a.number - b.number);

export const CESGRANRIO14_QUESTION_BY_NUMBER: Record<
  number,
  Cesgranrio14QuestionAnalysis
> = Object.fromEntries(
  ALL_CESGRANRIO14_QUESTIONS.map((q) => [q.number, q])
);

/**
 * Norma ANSI/ISA-5.1: letras do bloco de Instrumentação (Cap. 8)
 * e comparação direta de TAGs comuns solicitada para o módulo de Instrumentação.
 */
export const ISA_51_LETTERS_TABLE = [
  { letter: 'F', meaning: 'Flow — vazão' },
  { letter: 'I', meaning: 'Indicator — indicador' },
  { letter: 'T', meaning: 'Transmitter — transmissor' },
  { letter: 'C', meaning: 'Controller — controlador' },
  { letter: 'E', meaning: 'Elemento primário' },
  { letter: 'P', meaning: 'Pressure — pressão' },
  { letter: 'L', meaning: 'Level — nível' },
];

export const ISA_51_TAG_COMPARISON_TABLE = [
  {
    tag: 'FIT',
    variable: 'Vazão (Flow)',
    functions: 'Indica e transmite (Indicator + Transmitter)',
    role: 'Mede a vazão local e envia o sinal (ex.: 4–20 mA) ao sistema de controle — caso da Q42 (FIT-2103).',
  },
  {
    tag: 'FIC',
    variable: 'Vazão (Flow)',
    functions: 'Indica e controla (Indicator + Controller)',
    role: 'Exibe o valor da vazão e atua na malha calculando a saída para o elemento final.',
  },
  {
    tag: 'PIT',
    variable: 'Pressão (Pressure)',
    functions: 'Indica e transmite (Indicator + Transmitter)',
    role: 'Indica a pressão medida e transmite o sinal proporcional (ex.: transmissor 4–20 mA da Q44).',
  },
  {
    tag: 'PIC',
    variable: 'Pressão (Pressure)',
    functions: 'Indica e controla (Indicator + Controller)',
    role: 'Recebe a leitura de pressão, indica o valor e comanda a válvula/atuador de controle de pressão.',
  },
  {
    tag: 'LIT',
    variable: 'Nível (Level)',
    functions: 'Indica e transmite (Indicator + Transmitter)',
    role: 'Mede e indica o nível de tanque/vaso e transmite o sinal ao painel/CLP.',
  },
  {
    tag: 'LIC',
    variable: 'Nível (Level)',
    functions: 'Indica e controla (Indicator + Controller)',
    role: 'Indica e controla o nível do tanque — em modo manual (Q43), mantém a abertura fixa sem corrigir desvios.',
  },
];
