import { describe, expect, it } from 'vitest';
import { PendingSheetImport } from './pending-sheet-import';

describe('PendingSheetImport', () => {
  it('hands the file over once', () => {
    const pending = new PendingSheetImport();
    const file = new File(['name: Pip'], 'pip.yaml');
    expect(pending.take()).toBeNull();

    pending.set(file);

    expect(pending.take()).toBe(file);
    expect(pending.take()).toBeNull();
  });
});
