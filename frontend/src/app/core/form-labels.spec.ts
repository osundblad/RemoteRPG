import cases from './form-labels.cases.json';
import { formLabels, labelsBlock, withFormLabels, withoutLabels } from './form-labels';

/** A case's form under a name of its kind. */
const nameOf = (yaml: boolean) => (yaml ? 'form.yaml' : 'form.txt');

describe('form labels', () => {
  // The same cases as the server's FormLabelsTests, so both take out the same lines.
  describe.each(cases.map((c) => [c.case, c] as const))('%s', (_, c) => {
    it('are found where the server finds them', () => {
      const block = labelsBlock(nameOf(c.yaml), c.form);

      expect(withoutLabels(nameOf(c.yaml), c.form)).toBe(c.stripped);
      expect(block?.removed ?? 0).toBe(c.removed);
      if (block) {
        expect(block.from).toBe(c.from);
      }
    });

    it('are read', () => {
      expect(formLabels(nameOf(c.yaml), c.form)).toEqual(c.labels);
    });
  });

  it('are read once each whatever their case, and not from an entry that is not YAML', () => {
    expect(formLabels('a.yaml', 'labels: [Skog, skog, " ", Fälla]\n')).toEqual(['Skog', 'Fälla']);
    expect(formLabels('a.yaml', 'labels: [Skog\n')).toEqual([]);
    expect(formLabels('a.yaml', 'labels:\n')).toEqual([]);
    expect(formLabels('a.yaml', null)).toEqual([]);
  });

  it('are none when the entry is very long or holds very many maps in maps', () => {
    expect(formLabels('orc.yaml', `labels: [${'a: '.repeat(66_000)}\nz: 1`)).toEqual([]);
    expect(formLabels('orc.yaml', `labels: [${'a: '.repeat(3000)}\nz: 1`)).toEqual([]);
    expect(formLabels('orc.yaml', `labels: [a${', b'.repeat(3000)}]\n`)).toEqual(['a', 'b']);
    expect(formLabels('orc.yaml', `labels: [a${', b'.repeat(4000)}]\n`)).toEqual([]);
  });

  it('go after the name of a YAML form, keeping every other character', () => {
    const form = 'type: NPC\nname: Orch\n# Svartfolk\ndescription: |\n  En orch.\n';

    expect(withFormLabels('orch.yaml', form, ['Svartfolk', 'Övriga humanoider', 'a, b'])).toBe(
      'type: NPC\nname: Orch\nlabels: [Svartfolk, Övriga humanoider, "a, b"]\n# Svartfolk\ndescription: |\n  En orch.\n',
    );
    expect(withFormLabels('x.yaml', 'type: NPC\nhp: 3', ['A'])).toBe(
      'type: NPC\nlabels: [A]\nhp: 3',
    );
    expect(withFormLabels('x.yaml', 'type: NPC', ['A'])).toBe('type: NPC\nlabels: [A]\n');
    expect(withFormLabels('x.yaml', 'hp: 3\r\n', ['A'])).toBe('labels: [A]\r\nhp: 3\r\n');
  });

  it("replace a YAML form's labels where they are, or take them out", () => {
    const form = 'type: NPC\nlabels:\n  - A\n  - B\nname: X\n';

    expect(withFormLabels('x.yaml', form, ['B', 'C'])).toBe('type: NPC\nlabels: [B, C]\nname: X\n');
    expect(withFormLabels('x.yaml', form, [])).toBe('type: NPC\nname: X\n');
    expect(withFormLabels('x.yaml', 'type: NPC\nlabels: [A]', ['B'])).toBe(
      'type: NPC\nlabels: [B]',
    );
    expect(withFormLabels('x.yaml', 'type: NPC\n', [])).toBe('type: NPC\n');
  });

  it("are another form's front matter", () => {
    expect(withFormLabels('trap.txt', 'En fälla.\n', ['Fällor'])).toBe(
      '---\nlabels: [Fällor]\n---\nEn fälla.\n',
    );
    expect(withFormLabels('trap.txt', '---\nlabels: [A]\n---\nEn fälla.\n', ['B'])).toBe(
      '---\nlabels: [B]\n---\nEn fälla.\n',
    );
    expect(withFormLabels('trap.txt', '---\nlabels: [A]\n---\nEn fälla.\n', [])).toBe(
      'En fälla.\n',
    );
    expect(withFormLabels('trap.md', '\uFEFF# Fälla\r\n', ['A'])).toBe(
      '\uFEFF---\r\nlabels: [A]\r\n---\r\n# Fälla\r\n',
    );
    // A rule at the top is the text's own.
    expect(withFormLabels('notes.md', '---\n# Rubrik\n', ['A'])).toBe(
      '---\nlabels: [A]\n---\n---\n# Rubrik\n',
    );
  });

  it('are read back as written', () => {
    const labeled = withFormLabels('orch.yaml', 'type: NPC\nname: Orch\n', ['Svartfolk', '12']);

    expect(formLabels('orch.yaml', labeled)).toEqual(['Svartfolk', '12']);
  });
});
