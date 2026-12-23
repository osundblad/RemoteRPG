const EMOJI =
  /[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Emoji_Modifier}\p{Regional_Indicator}\p{Me}\u{FE0F}]/u;

/**
 * Check marks and shields drawn as text, not as emoji, which pass for the shield the board draws by an admin's name:
 * the same as the server's (`DisplayNames.SHIELDS`).
 */
const SHIELDS: ReadonlySet<number> = new Set([
  0x2713, 0x2714, 0x1f5f8, 0x1f5f9, 0x1fbb1, 0x10102, 0x237b, 0x2c71, 0x221a, 0x221b, 0x221c,
  0x26c9, 0x26ca, 0x26e8, 0x101db, 0x2616, 0x2617, 0x2b1f, 0x2b20, 0x2bc2, 0x2bc3, 0x2bc4, 0x2b53,
  0x2b54, 0x23b7, 0x0606, 0x0607, 0x27e4, 0x27e5,
]);

/**
 * Whether text holds an emoji, or a part of one, as the server judges it (`DisplayNames.holdsEmoji`): a pictograph
 * (Unicode's Extended_Pictographic), a character shown as an emoji by default, a skin tone, a regional indicator (half
 * a flag), an enclosing mark (the keycap, a circle or a square round the character before), the selector that asks
 * for the emoji look, or a check mark or a shield drawn as text ({@link SHIELDS}). The server refuses dice that hold
 * one, as their parts named in quotes show beside the shield the board draws by an admin's name.
 */
export function holdsEmoji(text: string): boolean {
  for (const char of text) {
    if (EMOJI.test(char) || SHIELDS.has(char.codePointAt(0)!)) {
      return true;
    }
  }
  return false;
}
