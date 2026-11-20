/**
 * Styles the label picker and the label manager share: a row of labels that wraps like words in a sentence, each label
 * a button (the global {@code .tag} with the class {@code match}) with the number of pictures that carry it.
 */
export const LABEL_LIST_STYLES = `
  .matches {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
  }
  .match .count {
    color: var(--muted);
  }
`;
