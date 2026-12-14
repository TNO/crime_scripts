import assert from 'node:assert/strict';
import test from 'node:test';
import {
  refreshAfterManagedShareAction,
  clearUnavailableManagedDocument,
} from '../src/components/managed-document-state.ts';

test('revoking a share refreshes the active workspace document list', async () => {
  let refreshed = false;
  await refreshAfterManagedShareAction('revoke', async () => { refreshed = true; });
  assert.equal(refreshed, true);
});

test('a received document missing after refresh clears the active managed model', () => {
  const state = {
    activeDocumentId: 'received-script',
    selectedDocument: { id: 'received-script' } as { id: string } | undefined,
    editorModel: { crimeScripts: [{ id: 'received-script' }] } as { crimeScripts: Array<{ id: string }> } | undefined,
  };
  let clearedContent = false;

  const cleared = clearUnavailableManagedDocument(
    [],
    state.activeDocumentId,
    () => {
      state.activeDocumentId = '';
      state.selectedDocument = undefined;
      state.editorModel = undefined;
    },
    () => { clearedContent = true; },
  );

  assert.equal(cleared, true);
  assert.equal(state.activeDocumentId, '');
  assert.equal(state.selectedDocument, undefined);
  assert.equal(state.editorModel, undefined);
  assert.equal(clearedContent, true);
});

test('a document that remains authorized keeps its active managed model', () => {
  let cleared = false;
  const activeDocument = { id: 'still-authorized' };
  assert.equal(
    clearUnavailableManagedDocument(
      [activeDocument],
      activeDocument.id,
      () => { cleared = true; },
      () => { cleared = true; },
    ),
    false,
  );
  assert.equal(cleared, false);
});
