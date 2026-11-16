/*
 * Files imported with Angular's import attributes, e.g. {@code import text from './x.yaml' with { loader: 'text' }}.
 * Only the specs use them, to check the files bundled in systems/.
 */
declare module '*.yaml' {
  const content: string;
  export default content;
}

declare module '*.zip' {
  const content: Uint8Array;
  export default content;
}
