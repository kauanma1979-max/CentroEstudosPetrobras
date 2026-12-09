import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyBackupState,
  isBackupDataEmpty,
  mergeBackupData,
} from './syncEngine';
import { createEmptyBackupSyncData, type BackupSyncMetadata } from './types';

const synced: BackupSyncMetadata = {
  fileId: 'drive-file',
  installationId: 'install-test',
  lastSyncedDataHash: 'baseline',
  lastSyncedRemoteHash: 'remote-baseline',
  lastSyncedRevision: 2,
  lastSyncedAt: '2026-01-01T00:00:00.000Z',
};

test('classifies one-sided changes and detects simultaneous edits', () => {
  assert.equal(classifyBackupState('baseline', 'baseline', false, false, synced), 'in_sync');
  assert.equal(classifyBackupState('local-new', 'baseline', false, false, synced), 'local_ahead');
  assert.equal(classifyBackupState('baseline', 'remote-new', false, false, synced), 'remote_ahead');
  assert.equal(classifyBackupState('local-new', 'remote-new', false, false, synced), 'conflict');
});

test('recognizes preserved extension fields as data', () => {
  assert.equal(isBackupDataEmpty(createEmptyBackupSyncData()), true);
  assert.equal(
    isBackupDataEmpty(createEmptyBackupSyncData(), {
      data: { futureDataset: [1] },
      envelope: {},
    }),
    false
  );
});

test('merges distinct records without duplication and stops on divergent values', () => {
  const local = createEmptyBackupSyncData();
  const remote = createEmptyBackupSyncData();
  local.performanceMap['question-1'] = { status: 'acerto', updatedAt: '2026-01-01' };
  remote.performanceMap['question-2'] = { status: 'erro', updatedAt: '2026-01-02' };

  const safe = mergeBackupData(local, remote);
  assert.deepEqual(safe.conflicts, []);
  assert.deepEqual(Object.keys(safe.data.performanceMap).sort(), ['question-1', 'question-2']);

  remote.performanceMap['question-1'] = { status: 'erro', updatedAt: '2026-01-03' };
  const conflict = mergeBackupData(local, remote);
  assert.ok(conflict.conflicts.includes('desempenho:question-1'));
});
