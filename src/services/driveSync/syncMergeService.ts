import type { QuestionStudyEntry, QuestionStudyMap } from '../../types/cesgranrio14Analysis';
import type {
  QuestionEngineeringStudy,
  QuestionPerformance,
  QuestionRecord,
  ReasoningType,
  StudentAttemptRecord,
} from '../../types/exam';
import type { SimuladoAttemptRecord } from '../../types/simulado';
import {
  EXPECTED_APP_ID,
  EXPECTED_SCHEMA_VERSION,
  EXPECTED_STRUCTURE_SPECS,
  canonicalJsonStringify,
  computeBackupDataSha256,
  computeSha256Hex,
  summarizeBackupData,
  validateAndSummarizeBackup,
} from './backupService';
import { OFFICIAL_BACKUP_FILENAME } from './driveConfig';
import type {
  BackupConflictDetail,
  BackupDataPayload,
  BackupReconciliationResult,
  BackupStructureKey,
  BackupValidationResult,
  RecoveryStructureDiffRow,
} from './types';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Remove valores não serializáveis e URLs temporárias de Blob/PDF para impedir
 * que referências efêmeras de sessão sejam gravadas no JSON do Google Drive.
 */
function stripEphemeralValues<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    if (/^blob:/i.test(value.trim())) {
      return '' as unknown as T;
    }
    return value;
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripEphemeralValues(item)) as unknown as T;
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (entry === undefined || typeof entry === 'function') continue;
    if (typeof entry === 'string' && /^blob:/i.test(entry.trim())) {
      continue;
    }
    out[key] = stripEphemeralValues(entry);
  }
  return out as T;
}

/**
 * Constrói uma cópia limpa contendo exclusivamente as sete estruturas oficiais
 * de evolução do estudante, descartando qualquer preferência de interface
 * (como exam_intel_sidebar_collapsed_v1) ou URLs temporárias de Blob.
 */
export function sanitizeBackupDataForDrive(
  input: BackupDataPayload
): BackupDataPayload {
  return {
    customQuestions: Array.isArray(input.customQuestions)
      ? stripEphemeralValues(input.customQuestions)
      : [],
    performanceMap: isPlainObject(input.performanceMap)
      ? stripEphemeralValues(input.performanceMap)
      : {},
    studentAttempts: Array.isArray(input.studentAttempts)
      ? stripEphemeralValues(input.studentAttempts)
      : [],
    reasoningOverrides: isPlainObject(input.reasoningOverrides)
      ? stripEphemeralValues(input.reasoningOverrides)
      : {},
    studiesMap: isPlainObject(input.studiesMap)
      ? stripEphemeralValues(input.studiesMap)
      : {},
    simuladoAttempts: Array.isArray(input.simuladoAttempts)
      ? stripEphemeralValues(input.simuladoAttempts)
      : [],
    cesgranrio14StudyMap: isPlainObject(input.cesgranrio14StudyMap)
      ? stripEphemeralValues(input.cesgranrio14StudyMap)
      : {},
  };
}

export function createEmptyBackupDataPayload(): BackupDataPayload {
  return {
    customQuestions: [],
    performanceMap: {},
    studentAttempts: [],
    reasoningOverrides: {},
    studiesMap: {},
    simuladoAttempts: [],
    cesgranrio14StudyMap: {},
  };
}

export async function buildOfficialBackupEnvelopeV1(input: {
  fileId: string;
  fileName?: string;
  data: BackupDataPayload;
  previousRevision: number;
  installationId: string;
  nowIso?: string;
  existingRemoteRoot?: Record<string, unknown> | null;
}): Promise<{
  envelopeObject: Record<string, unknown>;
  rawJsonText: string;
  sanitizedData: BackupDataPayload;
  dataSha256: string;
  rawSha256: string;
  byteLength: number;
  validation: BackupValidationResult;
}> {
  const fileName = input.fileName ?? OFFICIAL_BACKUP_FILENAME;
  const sanitizedData = sanitizeBackupDataForDrive(input.data);
  const dataSha256 = await computeBackupDataSha256(sanitizedData);
  const updatedAt = input.nowIso ?? new Date().toISOString();
  const baseRevision =
    typeof input.previousRevision === 'number' &&
    Number.isFinite(input.previousRevision) &&
    input.previousRevision >= 0
      ? Math.floor(input.previousRevision)
      : 0;
  const nextRevision = baseRevision + 1;

  // Preserva metadados legados da raiz (ex.: schema, version, exportedAt) se existirem
  // no arquivo remoto, sem carregar chaves de interface ou sobrescrever campos oficiais.
  const preservedRoot: Record<string, unknown> = {};
  if (isPlainObject(input.existingRemoteRoot)) {
    for (const [key, value] of Object.entries(input.existingRemoteRoot)) {
      if (
        key === 'schema' ||
        key === 'version' ||
        key === 'exportedAt'
      ) {
        preservedRoot[key] = value;
      }
    }
  }

  const envelopeObject: Record<string, unknown> = {
    ...preservedRoot,
    app: EXPECTED_APP_ID,
    schemaVersion: EXPECTED_SCHEMA_VERSION,
    revision: nextRevision,
    updatedAt,
    installationId: input.installationId.trim() || 'central-de-provas-web',
    sha256: dataSha256,
    data: sanitizedData,
  };

  if (isPlainObject(input.existingRemoteRoot) && 'counts' in input.existingRemoteRoot) {
    envelopeObject.counts = {
      customQuestions: sanitizedData.customQuestions.length,
      performanceEntries: Object.keys(sanitizedData.performanceMap).length,
      studentAttempts: sanitizedData.studentAttempts.length,
      reasoningOverrides: Object.keys(sanitizedData.reasoningOverrides).length,
      distractorStudies: Object.keys(sanitizedData.studiesMap).length,
      simuladoAttempts: sanitizedData.simuladoAttempts.length,
      cesgranrio14StudyEntries: Object.keys(sanitizedData.cesgranrio14StudyMap).length,
    };
  }

  const rawJsonText = JSON.stringify(envelopeObject, null, 2);
  const byteLength = new TextEncoder().encode(rawJsonText).byteLength;
  const rawSha256 = await computeSha256Hex(rawJsonText);

  const validation = await validateAndSummarizeBackup({
    fileId: input.fileId,
    fileName,
    rawJsonText,
    expectedFileName: OFFICIAL_BACKUP_FILENAME,
  });

  return {
    envelopeObject,
    rawJsonText,
    sanitizedData,
    dataSha256,
    rawSha256,
    byteLength,
    validation,
  };
}

function parseTimestampMs(raw: string | undefined | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function areCanonicallyEqual(a: unknown, b: unknown): boolean {
  return canonicalJsonStringify(a) === canonicalJsonStringify(b);
}

function formatPreview(value: unknown, maxLength = 120): string {
  const serialized = canonicalJsonStringify(value);
  if (serialized.length <= maxLength) return serialized;
  return `${serialized.slice(0, maxLength - 1)}…`;
}

function reconcileSimuladoAttemptPair(
  local: SimuladoAttemptRecord,
  remote: SimuladoAttemptRecord
): { resolved: SimuladoAttemptRecord | null; usedTimestamp: boolean; reason?: string } {
  const localTs = parseTimestampMs(local.updatedAt || local.finishedAt || local.startedAt);
  const remoteTs = parseTimestampMs(remote.updatedAt || remote.finishedAt || remote.startedAt);

  // Se apenas um foi concluído e seu timestamp não é mais antigo, preserva a finalização.
  if (local.status === 'completed' && remote.status !== 'completed') {
    if (localTs !== null && remoteTs !== null && localTs >= remoteTs) {
      return { resolved: local, usedTimestamp: true };
    }
    return {
      resolved: null,
      usedTimestamp: false,
      reason: 'Um dispositivo finalizou o simulado enquanto o outro tem atualização mais recente em andamento.',
    };
  }
  if (remote.status === 'completed' && local.status !== 'completed') {
    if (localTs !== null && remoteTs !== null && remoteTs >= localTs) {
      return { resolved: remote, usedTimestamp: true };
    }
    return {
      resolved: null,
      usedTimestamp: false,
      reason: 'Um dispositivo finalizou o simulado enquanto o outro tem atualização mais recente em andamento.',
    };
  }

  // Se ambos estão em andamento com respostas disjuntas, combina respostas sem descartar marcações.
  if (local.status === 'in_progress' && remote.status === 'in_progress') {
    const localAnswers = local.answers ?? {};
    const remoteAnswers = remote.answers ?? {};
    const sharedDivergentKeys = Object.keys(localAnswers).filter(
      (qId) => qId in remoteAnswers && localAnswers[qId] !== remoteAnswers[qId]
    );
    if (sharedDivergentKeys.length === 0) {
      const pickLocalMeta =
        localTs !== null && (remoteTs === null || localTs >= remoteTs);
      const base = pickLocalMeta ? local : remote;
      return {
        resolved: {
          ...base,
          answers: { ...remoteAnswers, ...localAnswers },
          elapsedSeconds: Math.max(local.elapsedSeconds || 0, remote.elapsedSeconds || 0),
          currentIndex: Math.max(local.currentIndex || 0, remote.currentIndex || 0),
        },
        usedTimestamp: true,
      };
    }
  }

  if (localTs !== null && remoteTs !== null && localTs !== remoteTs) {
    return {
      resolved: localTs > remoteTs ? local : remote,
      usedTimestamp: true,
    };
  }

  return {
    resolved: null,
    usedTimestamp: false,
    reason: 'Tentativa de simulado alterada nos dois dispositivos sem timestamp decisivo.',
  };
}

/**
 * Reconcilia de forma determinística e não destrutiva as sete estruturas oficiais
 * entre o estado local e o estado remoto do Google Drive.
 *
 * - Nunca descarta registros exclusivos de nenhum dispositivo.
 * - Utiliza `baseData` (quando conhecido) para resolução 3-way de overrides sem timestamp.
 * - Sempre que não for possível decidir com segurança, retorna `status: 'manual_required'`
 *   com a lista detalhada de conflitos para intervenção explícita do estudante.
 */
export async function reconcileBackupData(input: {
  local: BackupDataPayload;
  remote: BackupDataPayload;
  baseData?: BackupDataPayload | null;
}): Promise<BackupReconciliationResult> {
  const local = sanitizeBackupDataForDrive(input.local);
  const remote = sanitizeBackupDataForDrive(input.remote);
  const base = input.baseData ? sanitizeBackupDataForDrive(input.baseData) : null;

  const [localSha, remoteSha, baseSha] = await Promise.all([
    computeBackupDataSha256(local),
    computeBackupDataSha256(remote),
    base ? computeBackupDataSha256(base) : Promise.resolve(null),
  ]);

  if (localSha === remoteSha) {
    return {
      status: 'identical',
      mergedData: local,
      summary: summarizeBackupData(local),
      conflicts: [],
      addedFromRemoteCount: 0,
      addedFromLocalCount: 0,
      updatedByTimestampCount: 0,
      explanation: 'Os dados locais e o arquivo no Google Drive possuem o mesmo conteúdo (SHA-256 idêntico).',
    };
  }

  if (baseSha && remoteSha === baseSha) {
    return {
      status: 'local_ahead',
      mergedData: local,
      summary: summarizeBackupData(local),
      conflicts: [],
      addedFromRemoteCount: 0,
      addedFromLocalCount: 0,
      updatedByTimestampCount: 0,
      explanation: 'O arquivo remoto não mudou desde a última sincronização; apenas os dados locais avançaram.',
    };
  }

  if (baseSha && localSha === baseSha) {
    return {
      status: 'remote_ahead',
      mergedData: remote,
      summary: summarizeBackupData(remote),
      conflicts: [],
      addedFromRemoteCount: 0,
      addedFromLocalCount: 0,
      updatedByTimestampCount: 0,
      explanation: 'Não houve alteração local desde a última sincronização; o Google Drive contém atualizações mais recentes.',
    };
  }

  const conflicts: BackupConflictDetail[] = [];
  let addedFromRemoteCount = 0;
  let addedFromLocalCount = 0;
  let updatedByTimestampCount = 0;

  // 1. customQuestions (união por id; edição divergente do mesmo id sem timestamp exige revisão manual)
  const customMap = new Map<string, QuestionRecord>();
  const baseCustomMap = new Map<string, QuestionRecord>(
    (base?.customQuestions ?? []).map((q) => [q.id, q])
  );
  const remoteCustomMap = new Map<string, QuestionRecord>(
    remote.customQuestions.map((q) => [q.id, q])
  );
  for (const lq of local.customQuestions) {
    const rq = remoteCustomMap.get(lq.id);
    if (!rq) {
      customMap.set(lq.id, lq);
      addedFromLocalCount++;
    } else if (areCanonicallyEqual(lq, rq)) {
      customMap.set(lq.id, lq);
    } else {
      const bq = baseCustomMap.get(lq.id);
      if (bq && areCanonicallyEqual(lq, bq)) {
        customMap.set(lq.id, rq);
        updatedByTimestampCount++;
      } else if (bq && areCanonicallyEqual(rq, bq)) {
        customMap.set(lq.id, lq);
        updatedByTimestampCount++;
      } else {
        customMap.set(lq.id, lq);
        conflicts.push({
          structure: 'customQuestions',
          itemKey: lq.id,
          reason: 'Questão personalizada editada de forma diferente nos dois dispositivos.',
          localPreview: formatPreview({ prova: lq.prova, questao: lq.questao, tema: lq.tema }),
          remotePreview: formatPreview({ prova: rq.prova, questao: rq.questao, tema: rq.tema }),
        });
      }
    }
  }
  for (const rq of remote.customQuestions) {
    if (!customMap.has(rq.id)) {
      customMap.set(rq.id, rq);
      addedFromRemoteCount++;
    }
  }
  const customQuestions = Array.from(customMap.values());

  // 2. studentAttempts (união append-only por id; desempate por answeredAt quando divergente)
  const attemptMap = new Map<string, StudentAttemptRecord>();
  const remoteAttemptMap = new Map<string, StudentAttemptRecord>(
    remote.studentAttempts.map((a) => [a.id, a])
  );
  for (const la of local.studentAttempts) {
    const ra = remoteAttemptMap.get(la.id);
    if (!ra) {
      attemptMap.set(la.id, la);
      addedFromLocalCount++;
    } else if (areCanonicallyEqual(la, ra)) {
      attemptMap.set(la.id, la);
    } else {
      const lTs = parseTimestampMs(la.answeredAt);
      const rTs = parseTimestampMs(ra.answeredAt);
      if (lTs !== null && rTs !== null && lTs !== rTs) {
        attemptMap.set(la.id, lTs > rTs ? la : ra);
        updatedByTimestampCount++;
      } else {
        attemptMap.set(la.id, la);
        conflicts.push({
          structure: 'studentAttempts',
          itemKey: la.id,
          reason: 'Tentativa com mesmo identificador diverge sem timestamp mais recente.',
          localPreview: formatPreview({ status: la.status, resposta: la.minhaResposta, answeredAt: la.answeredAt }),
          remotePreview: formatPreview({ status: ra.status, resposta: ra.minhaResposta, answeredAt: ra.answeredAt }),
        });
      }
    }
  }
  for (const ra of remote.studentAttempts) {
    if (!attemptMap.has(ra.id)) {
      attemptMap.set(ra.id, ra);
      addedFromRemoteCount++;
    }
  }
  const studentAttempts = Array.from(attemptMap.values()).sort((a, b) =>
    (b.answeredAt || '').localeCompare(a.answeredAt || '')
  );

  // 3. performanceMap (união por questionId; desempate por updatedAt/answeredAt + coerência com studentAttempts)
  const performanceMap: Record<string, QuestionPerformance> = {};
  const perfKeys = new Set([
    ...Object.keys(local.performanceMap),
    ...Object.keys(remote.performanceMap),
  ]);
  for (const qId of perfKeys) {
    const lp = local.performanceMap[qId];
    const rp = remote.performanceMap[qId];
    if (lp && !rp) {
      performanceMap[qId] = lp;
      addedFromLocalCount++;
    } else if (!lp && rp) {
      performanceMap[qId] = rp;
      addedFromRemoteCount++;
    } else if (lp && rp) {
      if (areCanonicallyEqual(lp, rp)) {
        performanceMap[qId] = lp;
      } else {
        const lTs = parseTimestampMs(lp.updatedAt || lp.answeredAt);
        const rTs = parseTimestampMs(rp.updatedAt || rp.answeredAt);
        if (lTs !== null && rTs !== null && lTs !== rTs) {
          performanceMap[qId] = lTs > rTs ? lp : rp;
          updatedByTimestampCount++;
        } else {
          performanceMap[qId] = lp;
          conflicts.push({
            structure: 'performanceMap',
            itemKey: qId,
            reason: 'Desempenho da questão diverge nos dois dispositivos com mesmo timestamp.',
            localPreview: formatPreview({ status: lp.status, updatedAt: lp.updatedAt }),
            remotePreview: formatPreview({ status: rp.status, updatedAt: rp.updatedAt }),
          });
        }
      }
    }
  }

  for (const att of studentAttempts) {
    const existing = performanceMap[att.questionId];
    const attTs = parseTimestampMs(att.answeredAt);
    const existingTs = parseTimestampMs(existing?.answeredAt || existing?.updatedAt);
    if (!existing || (attTs !== null && (existingTs === null || attTs > existingTs))) {
      performanceMap[att.questionId] = {
        status: att.status,
        minhaResposta: att.minhaResposta,
        gabarito: att.gabarito,
        timeSeconds: att.timeSeconds,
        confianca: att.confianca,
        dificuldade: att.dificuldade,
        revisaoNecessaria: att.revisaoNecessaria,
        notes: att.notes,
        answeredAt: att.answeredAt,
        updatedAt: att.answeredAt,
      };
    }
  }

  // 4. reasoningOverrides (3-way com baseData quando disponível; divergência simultânea exige intervenção manual)
  const reasoningOverrides: Record<string, ReasoningType> = {};
  const overrideKeys = new Set([
    ...Object.keys(local.reasoningOverrides),
    ...Object.keys(remote.reasoningOverrides),
  ]);
  for (const qId of overrideKeys) {
    const lo = local.reasoningOverrides[qId];
    const ro = remote.reasoningOverrides[qId];
    if (lo && !ro) {
      reasoningOverrides[qId] = lo;
      addedFromLocalCount++;
    } else if (!lo && ro) {
      reasoningOverrides[qId] = ro;
      addedFromRemoteCount++;
    } else if (lo && ro) {
      if (lo === ro) {
        reasoningOverrides[qId] = lo;
      } else {
        const bo = base?.reasoningOverrides[qId];
        if (bo && lo === bo) {
          reasoningOverrides[qId] = ro;
          updatedByTimestampCount++;
        } else if (bo && ro === bo) {
          reasoningOverrides[qId] = lo;
          updatedByTimestampCount++;
        } else {
          reasoningOverrides[qId] = lo;
          conflicts.push({
            structure: 'reasoningOverrides',
            itemKey: qId,
            reason: 'Classificação manual de raciocínio alterada de forma diferente nos dois dispositivos.',
            localPreview: lo,
            remotePreview: ro,
          });
        }
      }
    }
  }

  // 5. studiesMap (união por questionId; desempate por updatedAt)
  const studiesMap: Record<string, QuestionEngineeringStudy> = {};
  const studyKeys = new Set([
    ...Object.keys(local.studiesMap),
    ...Object.keys(remote.studiesMap),
  ]);
  for (const qId of studyKeys) {
    const ls = local.studiesMap[qId];
    const rs = remote.studiesMap[qId];
    if (ls && !rs) {
      studiesMap[qId] = ls;
      addedFromLocalCount++;
    } else if (!ls && rs) {
      studiesMap[qId] = rs;
      addedFromRemoteCount++;
    } else if (ls && rs) {
      if (areCanonicallyEqual(ls, rs)) {
        studiesMap[qId] = ls;
      } else {
        const lTs = parseTimestampMs(ls.updatedAt);
        const rTs = parseTimestampMs(rs.updatedAt);
        if (lTs !== null && rTs !== null && lTs !== rTs) {
          studiesMap[qId] = lTs > rTs ? ls : rs;
          updatedByTimestampCount++;
        } else {
          studiesMap[qId] = ls;
          conflicts.push({
            structure: 'studiesMap',
            itemKey: qId,
            reason: 'Estudo de distratores diverge nos dois dispositivos com mesmo timestamp.',
            localPreview: formatPreview({ updatedAt: ls.updatedAt, mecanismos: ls.mecanismos.length }),
            remotePreview: formatPreview({ updatedAt: rs.updatedAt, mecanismos: rs.mecanismos.length }),
          });
        }
      }
    }
  }

  // 6. simuladoAttempts (união por attemptId; mesclagem segura de respostas disjuntas ou timestamp decisivo)
  const simMap = new Map<string, SimuladoAttemptRecord>();
  const remoteSimMap = new Map<string, SimuladoAttemptRecord>(
    remote.simuladoAttempts.map((s) => [s.attemptId, s])
  );
  for (const ls of local.simuladoAttempts) {
    const rs = remoteSimMap.get(ls.attemptId);
    if (!rs) {
      simMap.set(ls.attemptId, ls);
      addedFromLocalCount++;
    } else if (areCanonicallyEqual(ls, rs)) {
      simMap.set(ls.attemptId, ls);
    } else {
      const outcome = reconcileSimuladoAttemptPair(ls, rs);
      if (outcome.resolved) {
        simMap.set(ls.attemptId, outcome.resolved);
        if (outcome.usedTimestamp) updatedByTimestampCount++;
      } else {
        simMap.set(ls.attemptId, ls);
        conflicts.push({
          structure: 'simuladoAttempts',
          itemKey: ls.attemptId,
          reason: outcome.reason ?? 'Tentativa de simulado em conflito entre os dispositivos.',
          localPreview: formatPreview({ status: ls.status, updatedAt: ls.updatedAt }),
          remotePreview: formatPreview({ status: rs.status, updatedAt: rs.updatedAt }),
        });
      }
    }
  }
  for (const rs of remote.simuladoAttempts) {
    if (!simMap.has(rs.attemptId)) {
      simMap.set(rs.attemptId, rs);
      addedFromRemoteCount++;
    }
  }
  const simuladoAttempts = Array.from(simMap.values()).sort((a, b) =>
    (b.updatedAt || b.startedAt || '').localeCompare(a.updatedAt || a.startedAt || '')
  );

  // 7. cesgranrio14StudyMap (união por número da questão; desempate por updatedAt)
  const cesgranrio14StudyMap: QuestionStudyMap = {};
  const localCg = local.cesgranrio14StudyMap as Record<string, QuestionStudyEntry>;
  const remoteCg = remote.cesgranrio14StudyMap as Record<string, QuestionStudyEntry>;
  const cgKeys = new Set([...Object.keys(localCg), ...Object.keys(remoteCg)]);
  for (const key of cgKeys) {
    const lc = localCg[key];
    const rc = remoteCg[key];
    const target = cesgranrio14StudyMap as Record<string, QuestionStudyEntry>;
    if (lc && !rc) {
      target[key] = lc;
      addedFromLocalCount++;
    } else if (!lc && rc) {
      target[key] = rc;
      addedFromRemoteCount++;
    } else if (lc && rc) {
      if (areCanonicallyEqual(lc, rc)) {
        target[key] = lc;
      } else {
        const lTs = parseTimestampMs(lc.updatedAt);
        const rTs = parseTimestampMs(rc.updatedAt);
        if (lTs !== null && rTs !== null && lTs !== rTs) {
          target[key] = lTs > rTs ? lc : rc;
          updatedByTimestampCount++;
        } else {
          target[key] = lc;
          conflicts.push({
            structure: 'cesgranrio14StudyMap',
            itemKey: key,
            reason: 'Registro de estudo da prova Transpetro diverge com mesmo timestamp.',
            localPreview: formatPreview({ status: lc.status, updatedAt: lc.updatedAt }),
            remotePreview: formatPreview({ status: rc.status, updatedAt: rc.updatedAt }),
          });
        }
      }
    }
  }

  const mergedData: BackupDataPayload = {
    customQuestions,
    performanceMap,
    studentAttempts,
    reasoningOverrides,
    studiesMap,
    simuladoAttempts,
    cesgranrio14StudyMap,
  };
  const summary = summarizeBackupData(mergedData);

  if (conflicts.length > 0) {
    return {
      status: 'manual_required',
      mergedData,
      summary,
      conflicts,
      addedFromRemoteCount,
      addedFromLocalCount,
      updatedByTimestampCount,
      explanation: `Foram detectados ${conflicts.length} conflito(s) que não podem ser combinados automaticamente com segurança. A sobrescrita foi interrompida aguardando sua decisão.`,
    };
  }

  return {
    status: 'merged_safely',
    mergedData,
    summary,
    conflicts: [],
    addedFromRemoteCount,
    addedFromLocalCount,
    updatedByTimestampCount,
    explanation: `Reconciliação segura pronta sem perda de registros: ${addedFromLocalCount} exclusivo(s) local(is), ${addedFromRemoteCount} exclusivo(s) do Drive e ${updatedByTimestampCount} atualização(ões) resolvida(s) por timestamp/base.`,
  };
}

function countStructureItems(data: BackupDataPayload, key: BackupStructureKey): number {
  const val = data[key];
  if (Array.isArray(val)) return val.length;
  if (isPlainObject(val)) return Object.keys(val).length;
  return 0;
}

/**
 * Monta o comparativo item a item das sete estruturas oficiais entre os dados
 * locais e o backup remoto validado.
 */
export function buildRecoveryStructureDiffRows(
  local: BackupDataPayload,
  remote: BackupDataPayload
): RecoveryStructureDiffRow[] {
  const cleanLocal = sanitizeBackupDataForDrive(local);
  const cleanRemote = sanitizeBackupDataForDrive(remote);
  return EXPECTED_STRUCTURE_SPECS.map((spec) => {
    const localCount = countStructureItems(cleanLocal, spec.key);
    const remoteCount = countStructureItems(cleanRemote, spec.key);
    return {
      key: spec.key,
      label: spec.label,
      storageKey: spec.storageKey,
      localCount,
      remoteCount,
      delta: remoteCount - localCount,
      matches:
        localCount === remoteCount &&
        areCanonicallyEqual(cleanLocal[spec.key], cleanRemote[spec.key]),
    };
  });
}

export interface OfficialProgressStorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

export type RawOfficialStorageSnapshot = Record<string, string | null>;

/**
 * Captura uma cópia temporária em memória das sete chaves oficiais do localStorage
 * (sem tocar em preferências de interface como exam_intel_sidebar_collapsed_v1).
 */
export function captureRawOfficialProgressStorage(
  storage: OfficialProgressStorageAdapter
): RawOfficialStorageSnapshot {
  const snapshot: RawOfficialStorageSnapshot = {};
  for (const spec of EXPECTED_STRUCTURE_SPECS) {
    snapshot[spec.storageKey] = storage.getItem(spec.storageKey);
  }
  return snapshot;
}

/**
 * Restaura o snapshot temporário em memória caso ocorra erro durante a gravação
 * ou validação pós-recuperação no localStorage.
 */
export function restoreRawOfficialProgressStorage(
  storage: OfficialProgressStorageAdapter,
  snapshot: RawOfficialStorageSnapshot
): void {
  for (const spec of EXPECTED_STRUCTURE_SPECS) {
    const previous = snapshot[spec.storageKey];
    if (previous === null || previous === undefined) {
      if (typeof storage.removeItem === 'function') {
        storage.removeItem(spec.storageKey);
      } else {
        storage.setItem(
          spec.storageKey,
          spec.expectedType === 'array' ? '[]' : '{}'
        );
      }
    } else {
      storage.setItem(spec.storageKey, previous);
    }
  }
}

/**
 * Grava exclusivamente as sete estruturas oficiais no localStorage.
 */
export function writeOfficialProgressToStorage(
  storage: OfficialProgressStorageAdapter,
  data: BackupDataPayload
): void {
  const clean = sanitizeBackupDataForDrive(data);
  for (const spec of EXPECTED_STRUCTURE_SPECS) {
    storage.setItem(spec.storageKey, JSON.stringify(clean[spec.key]));
  }
}

/**
 * Lê e valida diretamente as sete chaves oficiais no localStorage, retornando
 * o payload consolidado e se todas as estruturas estão íntegras e bem tipadas.
 */
export function readAndValidateOfficialProgressFromStorage(
  storage: OfficialProgressStorageAdapter,
  options?: { requireAllKeysPresent?: boolean }
): {
  valid: boolean;
  data: BackupDataPayload;
  totalRecords: number;
  errors: string[];
} {
  const rawResult: Record<string, unknown> = {};
  const errors: string[] = [];

  for (const spec of EXPECTED_STRUCTURE_SPECS) {
    const raw = storage.getItem(spec.storageKey);
    if (raw === null) {
      if (options?.requireAllKeysPresent) {
        errors.push(`Chave obrigatória ausente no localStorage: ${spec.storageKey}.`);
      }
      rawResult[spec.key] = spec.expectedType === 'array' ? [] : {};
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      errors.push(`JSON inválido na chave local ${spec.storageKey}.`);
      rawResult[spec.key] = spec.expectedType === 'array' ? [] : {};
      continue;
    }

    if (spec.expectedType === 'array' && !Array.isArray(parsed)) {
      errors.push(`Tipo inválido em ${spec.storageKey}: esperado array.`);
      rawResult[spec.key] = [];
      continue;
    }
    if (spec.expectedType === 'object' && !isPlainObject(parsed)) {
      errors.push(`Tipo inválido em ${spec.storageKey}: esperado objeto.`);
      rawResult[spec.key] = {};
      continue;
    }

    rawResult[spec.key] = parsed;
  }

  const data = sanitizeBackupDataForDrive(rawResult as unknown as BackupDataPayload);
  return {
    valid: errors.length === 0,
    data,
    totalRecords: summarizeBackupData(data).totalItemsCount,
    errors,
  };
}

