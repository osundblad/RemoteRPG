import { describe, expect, it } from 'vitest';
import { isYamlName } from './file-names';

describe('isYamlName', () => {
  it('holds for .yaml and .yml in any case, and for nothing else', () => {
    expect(isYamlName('orch.yaml')).toBe(true);
    expect(isYamlName('Orch.YML')).toBe(true);
    expect(isYamlName('gear/armor.yml')).toBe(true);
    expect(isYamlName('fälla.txt')).toBe(false);
    expect(isYamlName('notes.md')).toBe(false);
    expect(isYamlName('yaml')).toBe(false);
  });
});
