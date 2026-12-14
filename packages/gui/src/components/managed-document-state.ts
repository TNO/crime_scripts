export type ManagedShareAction = 'approve' | 'accept' | 'deny' | 'revoke' | 'fork';

export const refreshAfterManagedShareAction = async (
  action: ManagedShareAction,
  onDocumentsChanged: () => Promise<void>,
): Promise<void> => {
  if (action === 'fork' || action === 'revoke') await onDocumentsChanged();
};

export const clearUnavailableManagedDocument = <T extends { id: string }>(
  documents: readonly T[],
  activeDocumentId: string,
  clearActiveDocument: () => void,
  onClearManagedContent: () => void,
): boolean => {
  if (!activeDocumentId || documents.some(({ id }) => id === activeDocumentId)) return false;
  clearActiveDocument();
  onClearManagedContent();
  return true;
};
