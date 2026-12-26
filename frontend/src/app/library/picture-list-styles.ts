/** How the pictures are shown: as large icons, as small ones (more at once), or as a list, one line each. */
export type LibraryView = 'large' | 'small' | 'list';

/**
 * The looks shared by the lists of pictures in the image library, the library's own and the samples: a list with the
 * class {@code pictures} and that of its {@link LibraryView}, whose cards hold a {@code picture}, a {@code name} and,
 * shown in a list only, the facts ({@code meta}) and a {@code download}. The columns are the same in both, so that the
 * lists line up under each other.
 */
export const PICTURE_LIST_STYLES = `
  .pictures.large,
  .pictures.small {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
    gap: var(--space-md);
  }
  .pictures.small {
    grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
    gap: var(--space-sm);
  }
  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 0;
  }
  .picture {
    display: block;
    width: 100%;
    aspect-ratio: 1;
    object-fit: contain;
    padding: 0;
    background: repeating-conic-gradient(#9a9a9a 0 25%, #d6d6d6 0 50%) 0 0 / 12px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  button.picture {
    cursor: pointer;
  }
  button.picture img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .meta {
    display: none;
    color: var(--muted);
    font-size: var(--text-sm);
    white-space: nowrap;
  }
  .download {
    display: none;
    align-items: center;
    justify-content: center;
    padding: 0.2rem;
    color: var(--accent);
    border-radius: var(--radius-sm);
  }
  /* Small icons: just the pictures and their names; what else there is to them is in the panel. */
  .small .name {
    font-size: var(--text-sm);
  }
  /* A list: one line each, the picture small and first, then its check box, name, labels and facts. */
  .pictures.list {
    display: flex;
    flex-direction: column;
  }
  .list .card {
    display: grid;
    grid-template-columns:
      2.5rem 1.1rem minmax(8rem, 2fr) minmax(0, 3fr)
      6.5rem 3.5rem 8.5rem 1.75rem;
    gap: var(--space-sm);
    align-items: center;
    padding: 0.2rem 0.35rem;
    border-bottom: 1px solid var(--border);
  }
  .list .picture {
    width: 2.5rem;
    height: 2.5rem;
  }
  .list .meta,
  .list .download {
    display: inline-flex;
  }
`;
