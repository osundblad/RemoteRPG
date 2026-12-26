import { describe, expect, it } from 'vitest';
import { isYamlName, isZipName } from './file-names';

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

describe('isZipName', () => {
  it('holds for .zip in any case, and for nothing else', () => {
    expect(isZipName('orcs.zip')).toBe(true);
    expect(isZipName('Orcs.ZIP')).toBe(true);
    expect(isZipName('orcs.zip.yaml')).toBe(false);
    expect(isZipName('zip')).toBe(false);
  });
});
