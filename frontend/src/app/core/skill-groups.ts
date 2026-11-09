import { Document, isMap, isNode, isScalar, isSeq } from 'yaml';
import { CampaignSkill } from './models';

/**
 * Writes the campaign's skill groups as comments into {@code node}, the skills of a file (a list, or a map keyed by
 * skill name) whose items are the campaign's skills in order, maybe followed by more: each group goes above its first
 * skill, and groups after the last skill go after the list.
 */
export function groupComments(node: unknown, skills: readonly CampaignSkill[]): void {
  if (!isSeq(node) && !isMap(node)) {
    return;
  }
  let pending: string[] = [];
  let index = 0;
  for (const entry of skills) {
    if (entry.group) {
      pending.push(entry.name);
      continue;
    }
    const item = node.items[index++];
    const target = isMap(node) ? (item as { key: unknown }).key : item;
    if (pending.length && isNode(target)) {
      target.commentBefore = pending.map((g) => ` ${g}`).join('\n');
    }
    pending = [];
  }
  if (pending.length) {
    node.comment = pending.map((g) => ` ${g}`).join('\n');
  }
}

/**
 * The entries of the file's {@code skills} list in order, with the groups: the full-line comments among the skills,
 * and those after them that are indented at least as far as the list. A comment less indented than that only names
 * a group when a skill follows it.
 */
export function skillsWithGroups(doc: Document, text: string): { name: unknown; group: boolean }[] {
  const contents = doc.contents;
  if (!isMap(contents)) {
    return [];
  }
  const at = contents.items.findIndex((p) => isScalar(p.key) && p.key.value === 'skills');
  const pair = contents.items[at];
  if (!pair || !isSeq(pair.value) || !isNode(pair.key) || !pair.key.range) {
    return [];
  }
  const lines = text.split('\n');
  const lineStarts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }
  const lineOf = (position: number) => {
    let line = 0;
    while (line + 1 < lineStarts.length && lineStarts[line + 1] <= position) {
      line++;
    }
    return line;
  };
  const indent = (line: number) => lines[line].length - lines[line].trimStart().length;
  const isComment = (line: number) => lines[line].trimStart().startsWith('#');
  const isBlank = (line: number) => !lines[line].trim();

  const items = pair.value.items.map((item) => ({
    line: isNode(item) && item.range ? lineOf(item.range[0]) : -1,
    name: isNode(item) ? item.toJS(doc) : item,
  }));
  const first = lineOf(pair.key.range[0]) + 1;
  const next = contents.items[at + 1];
  const end = next && isNode(next.key) && next.key.range ? lineOf(next.key.range[0]) : lines.length;
  const itemIndent = items.length
    ? Math.min(...items.filter((i) => i.line >= first).map((i) => indent(i.line)), Infinity)
    : 1;

  const entries: { name: unknown; group: boolean }[] = [];
  let index = 0;
  const skillsUpTo = (line: number) => {
    while (index < items.length && items[index].line <= line) {
      entries.push({ name: items[index++].name, group: false });
    }
  };
  const skillFollows = (line: number) => {
    let next = line + 1;
    while (next < end && (isBlank(next) || isComment(next))) {
      next++;
    }
    return index < items.length && items[index].line === next;
  };
  skillsUpTo(first - 1);
  for (let line = first; line < end; line++) {
    skillsUpTo(line);
    if (!isComment(line) || items.some((i) => i.line === line)) {
      continue;
    }
    const name = lines[line].trimStart().slice(1).trim();
    if (name && (indent(line) >= itemIndent || skillFollows(line))) {
      entries.push({ name, group: true });
    }
  }
  skillsUpTo(Infinity);
  return entries;
}
