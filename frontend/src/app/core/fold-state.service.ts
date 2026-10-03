import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'rrpg.folds';

function load(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}

/** Remembers which collapsible panel sections are open, across page loads. Sections are open by default. */
@Injectable({ providedIn: 'root' })
export class FoldStateService {
  private readonly state = signal<Record<string, boolean>>(load());

  isOpen(key: string): boolean {
    return this.state()[key] ?? true;
  }

  setOpen(key: string, open: boolean): void {
    if (this.isOpen(key) === open) {
      return;
    }
    this.state.update((state) => ({ ...state, [key]: open }));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state()));
    } catch {
      // Remembering the layout is a convenience only.
    }
  }
}
