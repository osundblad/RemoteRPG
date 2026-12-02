import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../core/admin-api.service';
import { errorText } from '../core/api-error';
import { AuthService } from '../core/auth.service';

/** The longest notice the server takes. */
export const NOTICE_MAX_LENGTH = 500;

/**
 * The notice at the top of the home page, for admins and superadmins on the Users page: plain text everybody sees,
 * such as an evening the server is down or new terms of use; saving it empty takes it down. The notice shown comes
 * with the sign-in status, which is asked again once it is saved.
 */
@Component({
  selector: 'app-admin-notice',
  template: `
    <section class="notice" aria-labelledby="notice-heading">
      <h2 id="notice-heading">Notice on the home page</h2>
      <p class="muted">
        Shown to everybody at the top of the home page, e.g. when the server will be down or the
        terms of use change. Empty: none.
      </p>
      <form (submit)="$event.preventDefault(); save(draft())">
        <textarea
          name="notice"
          rows="3"
          aria-labelledby="notice-heading"
          [attr.maxlength]="maxLength"
          [value]="draft()"
          (input)="typed.set(valueOf($event))"
        ></textarea>
        @if (error(); as message) {
          <p class="problem" role="alert">{{ message }}</p>
        }
        <div class="actions">
          <button type="submit" [disabled]="busy() || !changed()">Save</button>
          @if (shown()) {
            <button type="button" [disabled]="busy()" (click)="save('')">Take down</button>
          }
        </div>
      </form>
    </section>
  `,
  styles: `
    .notice {
      margin-top: var(--space-lg);
      max-width: 40rem;
    }
    textarea {
      width: 100%;
      box-sizing: border-box;
    }
    .actions {
      display: flex;
      gap: var(--space-xs);
      margin-top: var(--space-xs);
    }
    .muted {
      color: var(--muted);
    }
  `,
})
export class AdminNotice {
  private readonly adminApi = inject(AdminApiService);
  private readonly auth = inject(AuthService);

  protected readonly maxLength = NOTICE_MAX_LENGTH;
  /** The notice on the home page now; null for none. */
  protected readonly shown = computed(() => this.auth.status()?.notice ?? null);
  /** What is typed; the notice shown until something is. */
  protected readonly typed = signal<string | null>(null);
  protected readonly draft = computed(() => this.typed() ?? this.shown() ?? '');
  protected readonly changed = computed(() => this.draft().trim() !== (this.shown() ?? ''));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Puts up the notice, or takes it down (empty). */
  protected async save(text: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.adminApi.setNotice(text));
      await this.auth.refresh();
      this.typed.set(null);
    } catch (e) {
      this.error.set(errorText(e, 'Could not save the notice.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }
}
