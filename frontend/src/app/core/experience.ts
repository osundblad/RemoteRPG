/** The names of an experience stepper's value and buttons (see {@link experienceStepNames}). */
export interface ExperienceStepNames {
  /** The value, e.g. "Held experience in Dodge for Pip". */
  label: string;
  /** The − button, e.g. "Less held experience in Dodge for Pip". */
  less: string;
  /** The + button, e.g. "More held experience in Dodge for Pip". */
  more: string;
}

/**
 * The names of a stepper for the experience in a skill, for screen readers and tooltips: the experience the player
 * has, or what the GM holds back from them ({@code held}). The owner says whose skill it is, where the same skill of
 * several PCs/NPCs is shown side by side.
 */
export function experienceStepNames(
  skill: string,
  held: boolean,
  owner: string | null = null,
): ExperienceStepNames {
  const what = `${held ? 'held experience' : 'experience'} in ${owner ? `${skill} for ${owner}` : skill}`;
  return {
    label: what.charAt(0).toUpperCase() + what.slice(1),
    less: `Less ${what}`,
    more: `More ${what}`,
  };
}
