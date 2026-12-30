import MarkdownIt, { Token } from 'markdown-it';

/** The longest text that is formatted: twice what a note may hold, as a sheet fills values into its description. */
const MAX_LENGTH = 20_000;

/** How many quotes, lists and their items (a list and its item count as two), or marks, may stand inside each other. */
const MAX_NESTING = 40;

/** How many cells short table rows may be filled up with, in all the tables of a text. */
const MAX_ADDED_CELLS = 5_000;

/** An address whose path comes where its host should be, which a browser would take as the host. */
const HOST_LOST = /^((https?|ftp):)?\/\/\//i;

/**
 * Markdown as users write it: a line break is kept, an address or email becomes a link, and HTML is shown as the text
 * it is. A name with a dot in it (`readme.md`, `goblin.it`) is no address.
 */
const markdown = new MarkdownIt({
  html: false,
  breaks: true,
  linkify: true,
  maxNesting: MAX_NESTING,
});
markdown.linkify.set({ fuzzyLink: false });
markdown.linkify.add('//', null);

// The library's reading of an address leaves out a host of more than 255 characters: the link would lead elsewhere
const mayLink = markdown.validateLink;
markdown.validateLink = (url) => mayLink(url) && !HOST_LOST.test(url);

// <del>, as GitHub has it, and the columns of a table told by an attribute: inline styles are not kept
markdown.renderer.rules['s_open'] = () => '<del>';
markdown.renderer.rules['s_close'] = () => '</del>';
for (const cell of ['th_open', 'td_open']) {
  markdown.renderer.rules[cell] = (tokens, index, options, _env, renderer) => {
    const align = /^text-align:(left|center|right)$/.exec(String(tokens[index].attrGet('style')));
    tokens[index].attrs = align && [['align', align[1]]];
    return renderer.renderToken(tokens, index, options);
  };
}

/**
 * Users' Markdown as HTML that is not cleaned yet, or null for a text to show as it is written, since formatting it
 * would keep whoever opens it waiting, or lose words: texts come from players and imported files too.
 */
export function formattedMarkdown(source: string): string | null {
  if (source.length > MAX_LENGTH) {
    return null;
  }
  const env = { tableCellBudget: MAX_ADDED_CELLS };
  const tokens = markdown.parse(source, env);
  // Quotes and lists deeper than the limit are left out by the library, without a word; marks it does not limit
  if (tokens.some((token) => tooDeep(token) || token.children?.some(tooDeep))) {
    return null;
  }
  return markdown.renderer.render(tokens, markdown.options, env);
}

/** Whether what a token opens is as deep as the library reads. */
function tooDeep(token: Token): boolean {
  return token.nesting === 1 && token.level >= MAX_NESTING - 1;
}
