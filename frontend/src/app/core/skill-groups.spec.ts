import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { CampaignSkill } from './models';
import { groupComments, skillsWithGroups } from './skill-groups';

const skill = (name: string): CampaignSkill => ({ name, group: false }) as CampaignSkill;
const group = (name: string): CampaignSkill => ({ name, group: true }) as CampaignSkill;

describe('groupComments', () => {
  it('writes each group as a comment above its first skill, and trailing groups after the list', () => {
    const doc = parseDocument('skills:\n  - Dodge\n  - Climb\n  - Sword\n');
    const skills = doc.get('skills', true);

    groupComments(skills, [
      group('Agility'),
      skill('Dodge'),
      skill('Climb'),
      group('Combat'),
      skill('Sword'),
      group('Magic'),
    ]);

    expect(doc.toString()).toBe(
      'skills:\n  # Agility\n  - Dodge\n  - Climb\n  # Combat\n  - Sword\n  # Magic\n',
    );
  });

  it('puts a group above the key of a map of skills', () => {
    const doc = parseDocument('skills:\n  Dodge: 40\n  Sword: 55\n');

    groupComments(doc.get('skills', true), [skill('Dodge'), group('Combat'), skill('Sword')]);

    expect(doc.toString()).toBe('skills:\n  Dodge: 40\n  # Combat\n  Sword: 55\n');
  });

  it('leaves anything that is no list or map alone', () => {
    expect(() =>
      groupComments(parseDocument('skills: none').get('skills', true), [group('A')]),
    ).not.toThrow();
  });
});

describe('skillsWithGroups', () => {
  const read = (text: string) => skillsWithGroups(parseDocument(text), text);

  it('reads the comments among the skills as their groups, in order', () => {
    const text =
      'name: Pip\nskills:\n  # Agility\n  - Dodge\n  - Climb\n  # Combat\n  - Sword\n  # Magic\nhp: 9\n';

    expect(read(text)).toEqual([
      { name: 'Agility', group: true },
      { name: 'Dodge', group: false },
      { name: 'Climb', group: false },
      { name: 'Combat', group: true },
      { name: 'Sword', group: false },
      { name: 'Magic', group: true },
    ]);
  });

  it('takes a comment less indented than the list as a group only when a skill follows it', () => {
    const text = 'skills:\n# Agility\n  - Dodge\n# Notes about the sheet\n';

    expect(read(text)).toEqual([
      { name: 'Agility', group: true },
      { name: 'Dodge', group: false },
    ]);
  });

  it('keeps the skills as they are written, whatever they hold', () => {
    expect(read('skills:\n  - name: Dodge\n    value: 40\n')).toEqual([
      { name: { name: 'Dodge', value: 40 }, group: false },
    ]);
  });

  it('finds no skills in a file without a list of them', () => {
    expect(read('skills: none\n')).toEqual([]);
    expect(read('- Dodge\n')).toEqual([]);
  });
});
