import type {
  QuestionStudyEntry,
  QuestionStudyMap,
  StudyStatus,
} from '../types/cesgranrio14Analysis';

export const LS_CESGRANRIO14_STUDY = 'exam_intel_cesgranrio14_study_v1';

export const DEFAULT_STUDY_ENTRY: QuestionStudyEntry = {
  status: 'nao_estudada',
  difficult: false,
  favorite: false,
  note: '',
  opened: false,
  updatedAt: '',
};

export const STUDY_STATUS_LABELS: Record<StudyStatus, string> = {
  nao_estudada: 'Não estudada',
  em_estudo: 'Em estudo',
  revisada: 'Revisada',
  dominada: 'Dominada',
  reaprender: 'Precisa reaprender',
};

export function safeReadCesgranrio14StudyMap(): QuestionStudyMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(LS_CESGRANRIO14_STUDY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<QuestionStudyEntry>>;
    const normalized: QuestionStudyMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      const num = Number(k);
      // Apenas questões específicas (Q21 a Q60)
      if (Number.isInteger(num) && num >= 21 && num <= 60 && v && typeof v === 'object') {
        normalized[num] = {
          status:
            v.status === 'nao_estudada' ||
            v.status === 'em_estudo' ||
            v.status === 'revisada' ||
            v.status === 'dominada' ||
            v.status === 'reaprender'
              ? v.status
              : 'nao_estudada',
          difficult: Boolean(v.difficult),
          favorite: Boolean(v.favorite),
          note: typeof v.note === 'string' ? v.note : '',
          opened: Boolean(v.opened),
          updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : '',
        };
      }
    }
    return normalized;
  } catch {
    return {};
  }
}

export function safeWriteCesgranrio14StudyMap(map: QuestionStudyMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LS_CESGRANRIO14_STUDY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors gracefully
  }
}

// ============================================================================
// Simulador 4–20 mA (Instrumentação — Q44)
// ============================================================================

export function calculateTransmitter4to20mA(params: {
  currentMa: number;
  lrv: number;
  urv: number;
}) {
  const clampedMa = Math.min(20, Math.max(4, params.currentMa));
  const spanFraction = (clampedMa - 4) / 16;
  const spanPct = spanFraction * 100;
  const range = params.urv - params.lrv;
  const pv = params.lrv + spanFraction * range;
  return {
    clampedMa,
    spanFraction,
    spanPct,
    range,
    pv,
  };
}

// ============================================================================
// Simulador NPSH Disponível (Escoamento e Bombas — Q60)
// ============================================================================

export function calculateNpshAvailable(params: {
  patmKpa: number;
  pvKpa: number;
  rhoKgM3: number;
  gravity: number;
  elevationDiffM: number; // (z_s - z_b)
  suctionHeadLossM: number; // h_{f,s} >= 0
}) {
  const rhoG = Math.max(1, params.rhoKgM3) * Math.max(0.1, params.gravity);
  const patmHead = (params.patmKpa * 1000) / rhoG;
  const pvHead = (params.pvKpa * 1000) / rhoG;
  const elevationTerm = params.elevationDiffM;
  const frictionLossTerm = Math.max(0, params.suctionHeadLossM);
  const npshAvailable = patmHead + elevationTerm - pvHead - frictionLossTerm;
  return {
    patmHead,
    pvHead,
    elevationTerm,
    frictionLossTerm,
    npshAvailable,
  };
}
