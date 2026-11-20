/*
 * Files imported with Angular's import attributes, e.g. {@code import text from './x.yaml' with { loader: 'text' }}.
 * The specs use them to check the copies of the systems/ files in src/test/resources/data and the statue parts'
 * pictures in public/statue-parts, and run public/telegram-login.js; the help page shows USAGE.md with one.
 */
declare module '*.yaml' {
  const content: string;
  export default content;
}

declare module '*.zip' {
  const content: Uint8Array;
  export default content;
}

declare module '*.svg' {
  const content: string;
  export default content;
}

declare module '*.png' {
  const content: Uint8Array;
  export default content;
}

declare module '*.webp' {
  const content: Uint8Array;
  export default content;
}

declare module '*.md' {
  const content: string;
  export default content;
}

declare module '*/telegram-login.js' {
  const content: string;
  export default content;
}
