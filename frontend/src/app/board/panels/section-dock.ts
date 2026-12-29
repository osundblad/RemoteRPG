import { computed, Signal, signal, WritableSignal } from '@angular/core';
import { readString, write } from '../../core/storage';
import {
  inSavedOrder,
  loadSection,
  loadSectionOrder,
  saveSection,
  saveSectionOrder,
  withSectionMoved,
} from './section-strip';

/** Where a section dock remembers its layout in this browser. */
export interface SectionDockKeys {
  /** The section picked last; empty while the panel is hidden. */
  section: string;
  /** The order the sections were dragged into. */
  order: string;
  /** Whether the pinnable section is pinned: "false" once unpinned, pinned while nothing is kept. */
  pinned: string;
  /** The section picked last while the pinnable one is not there; needed with {@link SectionDockOptions.instead}. */
  sectionInstead?: string;
}

/** What a section dock is made of: its sections, the one it falls back on, the one that can be pinned, its keys. */
export interface SectionDockOptions<T extends string> {
  /** Every section the panel can have, for reading the remembered order back. */
  names: readonly T[];
  /** The sections the viewer has (by role and rules) in their own order; read in a computed, so it may use signals. */
  available: () => readonly T[];
  /**
   * The section shown in a browser that never picked one, and in place of a picked one the viewer does not have; the
   * first one they do have where this is not among them (on a travel map).
   */
  fallback: T;
  /** The section that can be pinned, to stay in view beside whichever section is shown (Play, Dice). */
  pinnable: T;
  /**
   * The section shown while the viewer does not have the pinnable one (Travel, on a travel map, which has no Play), until
   * another is picked there. What is picked there is remembered on its own, so that the panel is as it was once the
   * pinnable section is back. The two have one place among the icons: where one is dragged, the other is too.
   */
  instead?: T;
  keys: SectionDockKeys;
}

/**
 * What a board panel with a strip of section icons shows: one section at a time, picked with the icons, which can be
 * dragged into another order; one section can be pinned to stay in view beside the one shown; and the whole panel can
 * be put away (on a narrow screen, so the board stays in sight) and brought back. The section picked, the order and
 * the pin are remembered in this browser under the keys given. The tools panel on the left and the side panel on the
 * right each keep one; the page reads {@link open} and {@link shown} to arrange them.
 */
export class SectionDock<T extends string> {
  /** The sections the viewer has, in the order they chose by dragging (remembered across page loads). */
  readonly sections: Signal<readonly T[]>;
  /** Whether the pinnable section stays in view beside the section shown; remembered in this browser. */
  readonly pinned: Signal<boolean>;
  /**
   * The section picked, or the fallback when the viewer does not have the one picked (drawing was taken away, a
   * player on the GM's browser); null while the panel is hidden, and while the pinned section is picked, as it is in
   * view already.
   */
  readonly shown: Signal<T | null>;
  /** Whether the panel shows anything: a section, or the pinned one, unless it was put away by {@link hide}. */
  readonly open: Signal<boolean>;

  private readonly options: SectionDockOptions<T>;
  private readonly order: WritableSignal<readonly T[]>;
  /** The section picked last, remembered across page loads; null while the panel is hidden. */
  private readonly pickedWithPinnable: WritableSignal<T | null>;
  /** The same while the pinnable section is not there. */
  private readonly pickedInstead: WritableSignal<T | null>;
  /** Whether the pinnable section is not there, and another stands in for it. */
  private readonly away: Signal<boolean>;
  private readonly pinnedState: WritableSignal<boolean>;
  /** Put away by {@link hide} (the pinned section too), until an icon is picked or a section is asked for. */
  private readonly stowed = signal(false);
  /** The section shown when the panel was last put away, to show again by {@link unhide}. */
  private beforeHidden: T | null = null;

  constructor(options: SectionDockOptions<T>) {
    this.options = options;
    const { keys, names, fallback, pinnable } = options;
    this.order = signal(this.inOnePlace(loadSectionOrder(keys.order, names)));
    this.away = computed(() => !!options.instead && !options.available().includes(pinnable));
    this.pickedWithPinnable = signal(loadSection<T>(keys.section, fallback));
    this.pickedInstead = signal(
      options.instead && keys.sectionInstead
        ? loadSection<T>(keys.sectionInstead, options.instead)
        : null,
    );
    this.pinnedState = signal(loadPinned(keys.pinned));
    this.pinned = computed(() => this.pinnedState() && !this.away());
    this.sections = computed(() => {
      const available = options.available();
      const order = inSavedOrder(this.inOnePlace(available), this.order());
      return this.away()
        ? order.map((name) => (name === pinnable && options.instead ? options.instead : name))
        : order;
    });
    this.shown = computed(() => {
      const picked = this.picked();
      const sections = this.sections();
      const section =
        picked === null
          ? null
          : ([picked, (this.away() && options.instead) || fallback].find((name) =>
              sections.includes(name),
            ) ??
            sections[0] ??
            null);
      return section === pinnable && this.pinned() ? null : section;
    });
    this.open = computed(() => !this.stowed() && (this.shown() !== null || this.pinned()));
  }

  /**
   * Shows the section of the clicked icon; clicking the shown one hides the panel. The pinned section's icon leaves it
   * alone in the panel, the section shown beside it hidden, and brings back a panel that was put away.
   */
  pick(id: string): void {
    if (id === this.options.pinnable && this.pinned()) {
      this.show(null);
      return;
    }
    this.show(this.shown() === id ? null : (id as T));
  }

  /** Shows a section, as when its icon is picked, or hides the panel (null); brings back a panel put away. */
  show(section: T | null): void {
    this.stowed.set(false);
    const { section: key, sectionInstead } = this.options.keys;
    if (this.away() && sectionInstead) {
      this.pickedInstead.set(section);
      saveSection(sectionInstead, section);
    } else {
      this.pickedWithPinnable.set(section);
      saveSection(key, section);
    }
  }

  /**
   * Pins the pinnable section, or takes it back among the others. Pinning it from its own section leaves it alone in
   * the panel until another section is picked; unpinning it while nothing else is shown shows it as the section it was.
   */
  setPinned(pinned: boolean): void {
    this.pinnedState.set(pinned);
    savePinned(this.options.keys.pinned, pinned);
    if (pinned && this.picked() === this.options.pinnable) {
      this.show(null);
    } else if (!pinned && this.shown() === null) {
      this.show(this.options.pinnable);
    }
  }

  /** Hides the panel, the pinned section too, until an icon is picked (on a narrow screen, so the board is in sight). */
  hide(): void {
    const before = this.picked();
    this.show(null);
    this.stowed.set(true);
    this.beforeHidden = before ?? this.beforeHidden;
  }

  /** Shows again what {@link hide} put away, unless another section was picked since (the screen got wide). */
  unhide(): void {
    if (!this.stowed()) {
      return;
    }
    const section = this.beforeHidden;
    this.stowed.set(false);
    if (section && this.picked() === null && this.sections().includes(section)) {
      this.show(section);
    }
  }

  /** Puts the dragged section before or after the one it was dropped on. */
  move(id: string, target: string, after: boolean): void {
    this.saveOrder(withSectionMoved(this.sections(), id, target, after));
  }

  /** The section picked last, with the pinnable one there or not; null while the panel is hidden. */
  private picked(): T | null {
    return this.away() ? this.pickedInstead() : this.pickedWithPinnable();
  }

  /** The sections with the pinnable one where it or the one standing in for it comes first, and the latter left out. */
  private inOnePlace(sections: readonly T[]): readonly T[] {
    const { pinnable, instead } = this.options;
    return instead
      ? [...new Set(sections.map((name) => (name === instead ? pinnable : name)))]
      : sections;
  }

  private saveOrder(shown: readonly T[] | null): void {
    if (shown) {
      this.order.set(
        saveSectionOrder(this.options.keys.order, this.inOnePlace(shown), this.order()),
      );
    }
  }
}

/** Pinned unless this browser chose otherwise, so the pinnable section is in view from the start. */
function loadPinned(key: string): boolean {
  return readString(key) !== 'false';
}

function savePinned(key: string, pinned: boolean): void {
  write(key, String(pinned));
}
