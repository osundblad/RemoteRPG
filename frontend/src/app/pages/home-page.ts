import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  ElementRef,
  inject,
  InjectionToken,
  input,
  isDevMode,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  AuthApiService,
  DISCORD_LOGIN_URL,
  GOOGLE_LOGIN_URL,
  telegramLoginUrl,
} from '../core/auth-api.service';
import { apiError, errorText } from '../core/api-error';
import { AuthService } from '../core/auth.service';
import { BoardStore } from '../core/board.store';
import { AccountDeletionPreview, SessionInfo, SignInProvider } from '../core/models';
import { RejoinKeysService, RememberedParticipant } from '../core/rejoin-keys.service';
import { readString, remove, write } from '../core/storage';
import { setTabParticipant, tabParticipant } from '../core/tab-login';
import { LEAVE_FOR, TELEGRAM_NONCE_KEY } from '../core/telegram-sign-in';
import { DeleteAccountDialog } from '../ui/delete-account-dialog';
import { InlineEdit } from '../ui/inline-edit';
import { valueOf } from '../ui/dom-events';

/** A way to sign in, as a link that starts it. */
interface SignInOption {
  provider: SignInProvider;
  label: string;
  href: string;
}

/**
 * Kept in the tab's storage when its account has just been deleted, across the page's loading anew, so the home page
 * says so once.
 */
export const ACCOUNT_DELETED_KEY = 'rrpg.accountDeleted';

/** Whether this is a development build (ng serve), where the development-only sign-in is offered. */
export const DEV_BUILD = new InjectionToken<boolean>('DEV_BUILD', { factory: () => isDevMode() });

@Component({
  selector: 'app-home-page',
  imports: [NgTemplateOutlet, RouterLink, InlineEdit, DeleteAccountDialog],
  template: `
    <main class="home">
      <h1><img class="logo" src="logo.svg" alt="" width="72" height="72" />RemoteRPG</h1>
      <p class="tagline">A shared tabletop for your paper RPG, over the internet.</p>

      @if (auth.status()?.notice; as notice) {
        <p class="banner warning site-notice" role="status">{{ notice }}</p>
      }
      @if (error()) {
        <p class="banner error" role="alert">{{ error() }}</p>
      }
      @if (accountDeleted()) {
        <p class="banner success" role="status">Your account has been deleted.</p>
      }

      <div class="cards">
        @if (logins().length) {
          <section class="card continue">
            <h2>Continue</h2>
            <p class="hint">
              {{
                auth.signedIn()
                  ? 'Your games, and the ones this browser is in.'
                  : 'This browser is in these games.'
              }}
              Each tab can be in a different one.
            </p>
            <ul>
              @for (login of logins(); track login.participantId) {
                <li>
                  <span class="who">
                    <strong>{{ login.sessionName }}</strong>
                    <span class="hint"
                      >{{ login.displayName }} ({{
                        login.role === 'GM' ? 'Game Master' : 'player'
                      }})</span
                    >
                  </span>
                  <span class="login-actions">
                    <button
                      type="button"
                      [attr.aria-label]="'Open ' + login.sessionName + ' as ' + login.displayName"
                      (click)="open(login)"
                    >
                      Open
                    </button>
                    @if (login.role === 'GM') {
                      <button
                        type="button"
                        [attr.aria-label]="'Open ' + login.sessionName + ' as a player'"
                        title="Enter with only a player's rights, to see and do what your players can"
                        (click)="open(login, true)"
                      >
                        As player
                      </button>
                    }
                  </span>
                </li>
              }
            </ul>
          </section>
        }
        @if (awaitingApproval()) {
          <section class="card">
            <h2>Run a game</h2>
            <ng-container *ngTemplateOutlet="signedIn" />
            <p class="hint">
              Your account is waiting for an admin to approve it. Until then you can join games as a
              player.
            </p>
            <ng-container *ngTemplateOutlet="addSignIn" />
          </section>
        } @else if (needsSignIn() && !invited()) {
          <section class="card">
            <h2>Run a game</h2>
            <p class="hint">
              Running a game is restricted. Sign in; an admin approves new accounts. Signing in
              means you accept the <a routerLink="/terms">terms of use</a>.
            </p>
            <div class="sign-in">
              @for (option of signInOptions(); track option.provider) {
                <a class="button" [href]="option.href" (click)="signIn($event, option)"
                  >Sign in with {{ option.label }}</a
                >
              }
            </div>
            <ng-container *ngTemplateOutlet="devSignIn" />
          </section>
        } @else if (!needsSignIn()) {
          <!-- A section, not a form: the name form in "signedIn" must not be nested in the create form, or saving a
               name would submit both. -->
          <section class="card">
            <h2>Run a game</h2>
            @if (auth.displayName()) {
              <ng-container *ngTemplateOutlet="signedIn" />
              @if (isAdmin()) {
                <p class="hint">
                  <a routerLink="/admin/users">Manage users</a> ·
                  <a routerLink="/admin">Game sessions</a>
                </p>
              }
              <ng-container *ngTemplateOutlet="addSignIn" />
            }
            <form class="create" (submit)="$event.preventDefault(); create()">
              <label>
                Campaign name
                <input
                  name="sessionName"
                  maxlength="100"
                  required
                  [value]="sessionName()"
                  (input)="sessionName.set(valueOf($event))"
                />
              </label>
              @if (!signedInName()) {
                <label>
                  Your name
                  <input
                    name="gmName"
                    maxlength="50"
                    required
                    [value]="gmName()"
                    (input)="gmName.set(valueOf($event))"
                  />
                </label>
              }
              <button
                type="submit"
                [disabled]="
                  busy() || !sessionName().trim() || (!signedInName() && !gmName().trim())
                "
              >
                Create game as Game Master
              </button>
            </form>
          </section>
        }

        <form
          class="card join"
          [class.invited]="invited()"
          (submit)="$event.preventDefault(); join()"
        >
          <h2>
            {{
              invited() ? (inviteName() ? 'Join ' + inviteName() : 'Join the game') : 'Join a game'
            }}
          </h2>
          @if (inviteGone()) {
            <p class="problem" role="alert">
              This invite link does not work any more: the GM may have made a new join code. Ask
              them for a new link.
            </p>
          } @else if (invited() && !returning()) {
            <p class="hint">
              You have been invited to
              @if (inviteName(); as name) {
                <strong>{{ name }}</strong
                >.
              } @else {
                a game.
              }
              {{ invitationNext() }}
            </p>
          }
          <label>
            Join code
            <input
              name="joinCode"
              maxlength="16"
              required
              autocapitalize="characters"
              [value]="joinCode()"
              (input)="onJoinCode(valueOf($event))"
            />
          </label>
          @if (returning(); as who) {
            <p class="hint">
              {{ who.role === 'GM' ? 'Welcome back, Game Master!' : 'Welcome back!' }} Joining as
              <strong>{{ who.displayName }}</strong> gives you your own characters again.
            </p>
          }
          @if (signedInName(); as name) {
            <p class="hint">
              You join as <strong>{{ name }}</strong
              >.
            </p>
          } @else {
            <label>
              Your name
              <input
                #playerNameField
                name="playerName"
                maxlength="50"
                required
                [value]="playerName()"
                (input)="playerName.set(valueOf($event))"
              />
            </label>
          }
          <button
            #joinButton
            type="submit"
            [disabled]="busy() || !joinCode().trim() || (!signedInName() && !playerName().trim())"
          >
            {{ returning()?.role === 'GM' ? 'Rejoin as Game Master' : 'Join as player' }}
          </button>
          <p class="hint terms">
            Joining means you accept the <a routerLink="/terms">terms of use</a>.
          </p>
        </form>
      </div>
      <!-- Someone invited came to join; running a game of their own is just a line under it. -->
      @if (invited() && needsSignIn() && !awaitingApproval()) {
        <p class="hint run-own">
          Run a game of your own? An admin approves new accounts:
          @for (option of signInOptions(); track option.provider) {
            <a [href]="option.href" (click)="signIn($event, option)"
              >sign in with {{ option.label }}</a
            >{{ $last ? '.' : ' or' }}
          }
        </p>
      }
      <p class="hint tools">
        <a routerLink="/help">Help</a>: how everything works.
        <a routerLink="/objects">Object generator</a>: trees, ponds, pools, furniture, statues,
        buildings, effects, barrels and chests for your maps.
        <a routerLink="/backgrounds">Background generator</a>: seamless map backgrounds of grass,
        stone, water and more. <a routerLink="/library">Image library</a>: ready-made pictures for
        objects, tokens and backgrounds, once you are signed in or in a campaign.
        <a routerLink="/about">About</a>: who made it, and the open source it is made with.
        <a routerLink="/terms">Terms of use</a>: the rules of this server, and what it keeps about
        you.
      </p>
    </main>

    <!-- Who is signed in, by the name they are shown by, which they can change. Its form is never inside another. -->
    <ng-template #signedIn>
      <app-inline-edit
        class="signed-in"
        name="displayName"
        [maxLength]="50"
        label="Your name"
        triggerLabel="Change your name"
        [value]="signedInName() ?? ''"
        [busy]="busy()"
        [error]="nameError()"
        [editing]="editingName()"
        (editingChange)="editName($event)"
        (save)="saveName($event)"
        >Signed in as <strong>{{ signedInName() }}</strong></app-inline-edit
      >
      <p class="hint sign-out">
        <button type="button" class="link" [disabled]="busy()" (click)="signOut()">Sign out</button>
        on this browser, and of its campaigns.
        <button
          type="button"
          class="link delete-account"
          [disabled]="busy()"
          (click)="openAccountDeletion()"
        >
          Delete account...
        </button>
      </p>
      @if (accountDeletion(); as deletion) {
        <app-delete-account-dialog
          [preview]="deletion.preview"
          [busy]="busy()"
          [error]="deletion.error"
          (confirmed)="deleteAccount()"
          (cancelled)="accountDeletion.set(null)"
        />
      }
    </ng-template>

    <!-- Signed in already: signing in another way from here makes it another way in to the same account. -->
    <ng-template #addSignIn>
      @if (otherSignInOptions().length) {
        <p class="hint">
          Also sign in with
          @for (option of otherSignInOptions(); track option.provider; let last = $last) {
            <a [href]="option.href" (click)="signIn($event, option, true)">{{ option.label }}</a
            >{{ last ? '' : ' or ' }}
          }
          to use it next time.
        </p>
      }
      <ng-container *ngTemplateOutlet="devSignIn" />
    </ng-template>

    <!-- Development builds only: the made-up users of the dev-sign-in profile (see README). -->
    <ng-template #devSignIn>
      @if (offerDevSignIn()) {
        <p class="hint"><a [href]="devSignInUrl">Development sign-in</a>: switch made-up user</p>
      }
    </ng-template>
  `,
  styles: `
    .home {
      max-width: 880px;
      margin: 0 auto;
      padding: 3rem var(--space-lg);
    }
    h1 {
      display: flex;
      align-items: center;
      gap: var(--space-md);
      margin-bottom: 0;
      font-size: 2.4rem;
    }
    .logo {
      filter: drop-shadow(0 0 14px color-mix(in srgb, var(--accent) 33%, transparent));
    }
    .tagline {
      color: var(--muted);
      margin-top: var(--space-xs);
    }
    /* The admins' notice keeps the lines it was written in. */
    .site-notice {
      white-space: pre-line;
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: var(--space-xl);
      margin-top: var(--space-2xl);
    }
    .card {
      display: flex;
      flex-direction: column;
      gap: var(--space-lg);
      background: var(--panel);
      padding: var(--space-xl);
      border-radius: var(--radius-lg);
    }
    .card h2 {
      margin: 0;
    }
    .create {
      display: flex;
      flex-direction: column;
      gap: var(--space-lg);
    }
    label {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .tools,
    .run-own {
      margin-top: var(--space-xl);
      text-align: center;
    }
    .continue {
      grid-column: 1 / -1;
    }
    /* Someone who followed an invite link came to join: that card comes first. */
    .join.invited {
      order: -1;
    }
    .continue ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .continue li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-lg);
    }
    .login-actions {
      display: flex;
      gap: var(--space-sm);
    }
    .who {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
    }
    .card .problem {
      margin: 0;
    }
    a.button {
      display: inline-block;
      text-align: center;
      text-decoration: none;
      font: inherit;
      padding: var(--space-sm) var(--space-md);
      border-radius: var(--radius);
      border: 1px solid transparent;
      background: var(--accent-fill);
      color: #fff;
    }
    a.button:hover {
      filter: brightness(1.1);
    }
    /* As wide as the card, its field taking the room; a hint while it only shows the name. */
    .signed-in {
      display: block;
    }
    .sign-out {
      margin: 0;
    }
    .signed-in:not(.editing) {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .sign-in {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
  `,
})
export class HomePage implements OnInit {
  private readonly authApi = inject(AuthApiService);
  private readonly store = inject(BoardStore);
  private readonly router = inject(Router);
  private readonly rejoinKeys = inject(RejoinKeysService);

  /** Bound from the route `join/:code`, so invite links prefill the join form. */
  readonly code = input<string>();
  /** From a rejoin link (`?key=...&name=...`) the GM sent: brings the player back as themselves. */
  readonly key = input<string>();
  readonly name = input<string>();
  /**
   * Present (empty) when the server sent the browser here because it refused a Google or Discord sign-in: the account
   * is blocked. A refused Telegram sign-in says so on its own return page.
   */
  readonly denied = input<string>();

  protected readonly sessionName = signal('');
  protected readonly gmName = signal('');
  protected readonly joinCode = signal('');
  protected readonly playerName = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Who this browser was in the game with the entered join code, if it has been there before. */
  protected readonly returning = signal<RememberedParticipant | null>(null);
  /** Whether hosting needs a Google sign-in, whether this visitor may, and who is signed in. */
  protected readonly auth = inject(AuthService);
  /** The games this browser is logged in to, offered to a tab that is in none yet. */
  protected readonly logins = signal<SessionInfo[]>([]);
  /** The ways to sign in besides Google, offered to someone signed in to add to their account. */
  protected readonly otherSignInOptions = computed(() =>
    this.signInOptions().filter((option) => option.provider !== 'GOOGLE'),
  );

  /** The ways to sign in this server offers, as links to start each. */
  protected readonly signInOptions = computed((): SignInOption[] => {
    const auth = this.auth.status();
    const providers = auth?.providers?.length ? auth.providers : (['GOOGLE'] as SignInProvider[]);
    return providers.flatMap((provider): SignInOption[] => {
      if (provider === 'GOOGLE') {
        return [{ provider, label: 'Google', href: GOOGLE_LOGIN_URL }];
      }
      if (provider === 'DISCORD') {
        return [{ provider, label: 'Discord', href: DISCORD_LOGIN_URL }];
      }
      return auth?.telegramBotId
        ? [{ provider, label: 'Telegram', href: telegramLoginUrl(auth.telegramBotId) }]
        : [];
    });
  });
  private linkKey: string | null = null;
  private readonly leaveFor = inject(LEAVE_FOR);

  /** Whether the visitor came with an invite (or rejoin) link, which brings the join code. */
  protected readonly invited = computed(() => !!this.code());
  /** The name of the campaign the invite link is for, once the server has told it. */
  protected readonly inviteName = signal<string | null>(null);
  /** Whether the invite link's join code belongs to no campaign (any more). */
  protected readonly inviteGone = signal(false);

  /** What an invited visitor does next. */
  protected readonly invitationNext = computed(() =>
    this.signedInName() ? 'Press Join to take your seat.' : 'Enter your name and press Join.',
  );
  private readonly playerNameField = viewChild<ElementRef<HTMLInputElement>>('playerNameField');
  private readonly joinButton = viewChild<ElementRef<HTMLButtonElement>>('joinButton');

  /**
   * Follows a sign-in link. With {@code add}, the server is told first that this sign-in is to be another way in to the
   * account signed in now; without, a sign-in the server has not seen is an account of its own. Telegram's is started
   * on the server first, and its nonce kept in this tab for the page Telegram sends the user back to; Google's and
   * Discord's are plain links otherwise (the server starts those sign-ins itself).
   */
  protected async signIn(event: MouseEvent, option: SignInOption, add = false): Promise<void> {
    if (option.provider !== 'TELEGRAM' && !add) {
      return;
    }
    event.preventDefault();
    this.error.set(null);
    try {
      if (add) {
        await firstValueFrom(this.authApi.addNextSignIn());
      }
      if (option.provider === 'TELEGRAM') {
        const { nonce } = await firstValueFrom(this.authApi.startTelegramSignIn());
        write(TELEGRAM_NONCE_KEY, nonce, 'session');
        if (readString(TELEGRAM_NONCE_KEY, 'session') !== nonce) {
          this.error.set('Signing in with Telegram needs site data allowed in this browser.');
          return;
        }
      }
      this.leaveFor(option.href);
    } catch {
      this.error.set(`Could not start signing in with ${option.label}. Try again.`);
    }
  }

  /**
   * Signs this browser out of the account and every campaign it is in, then starts the app afresh: on a shared
   * computer, the next person finds nobody signed in.
   */
  /** The dialog that confirms deleting the account: what goes with it (null while it loads), and why it failed. */
  protected readonly accountDeletion = signal<{
    preview: AccountDeletionPreview | null;
    error: string | null;
  } | null>(null);
  /** Whether this tab's account was deleted just before the page loaded again: said once. */
  protected readonly accountDeleted = signal(false);

  /** Opens the dialog that confirms deleting the account, saying what goes with it. */
  protected async openAccountDeletion(): Promise<void> {
    this.accountDeletion.set({ preview: null, error: null });
    try {
      const preview = await firstValueFrom(this.authApi.accountDeletion());
      this.accountDeletion.update((open) => open && { preview, error: null });
    } catch (e) {
      this.accountDeletion.update(
        (open) => open && { preview: null, error: errorText(e, 'Could not ask the server.') },
      );
    }
  }

  /**
   * Deletes the account, then loads the page afresh as signing out does (the server has signed this browser out of
   * it and its campaigns), which then says the account is gone.
   */
  protected async deleteAccount(): Promise<void> {
    const open = this.accountDeletion();
    this.busy.set(true);
    try {
      await firstValueFrom(this.authApi.deleteAccount());
      setTabParticipant(null);
      write(ACCOUNT_DELETED_KEY, '1', 'session');
      this.leaveFor('/');
    } catch (e) {
      this.accountDeletion.set(
        open && { ...open, error: errorText(e, 'Could not delete the account. Try again.') },
      );
      this.busy.set(false);
    }
  }

  protected async signOut(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.authApi.signOut());
      setTabParticipant(null);
      this.leaveFor('/');
    } catch (e) {
      this.error.set(errorText(e, 'Could not sign out. Try again.'));
      this.busy.set(false);
    }
  }

  async ngOnInit(): Promise<void> {
    if (readString(ACCOUNT_DELETED_KEY, 'session')) {
      remove(ACCOUNT_DELETED_KEY, 'session');
      this.accountDeleted.set(true);
    }
    if (this.denied() !== undefined) {
      this.error.set('That account is blocked.');
      // Said once: not again on a reload, nor from the browser's history.
      void this.router.navigate([], {
        queryParams: { denied: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
    // Asked afresh, not from the cache: an account an admin approved meanwhile can host without a reload. If the
    // server cannot be asked, hosting is assumed open; the server still enforces the real rule.
    await this.auth.refresh();

    const code = this.code();
    if (code) {
      this.joinCode.set(code.toUpperCase());
    }
    const key = this.key();
    if (code && key) {
      // A rejoin link from the GM wins over whatever this browser is logged in as.
      this.linkKey = key;
      // The key is a secret: kept here, not in the address bar or the browser's history
      void this.router.navigate([], {
        queryParams: { key: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      this.playerName.set(this.name() ?? '');
      this.returning.set({ rejoinKey: key, displayName: this.name() ?? '', role: 'PLAYER' });
      // Not logging in with the existing session, but this call also hands out the CSRF cookie that joining needs.
      await firstValueFrom(this.authApi.me()).catch(() => undefined);
      this.focusJoin();
      void this.lookUpInvite();
      return;
    }
    this.onJoinCode(this.joinCode());
    // A tab that is in a game goes back to it (e.g. on reload); a new tab may pick one, or join or create another.
    if (tabParticipant() && (await this.store.restore())) {
      await this.router.navigate(['/board']);
      return;
    }
    if (this.invited()) {
      this.focusJoin();
      void this.lookUpInvite();
    }
    try {
      this.logins.set(await firstValueFrom(this.authApi.logins()));
    } catch {
      this.logins.set([]);
    }
  }

  /**
   * Opens a game of the list in this tab, logging this browser in to it if it is the user's from another device; a
   * GM may enter as a player, with only a player's rights.
   */
  protected async open(login: SessionInfo, asPlayer = false): Promise<void> {
    this.error.set(null);
    try {
      this.store.enter(
        await firstValueFrom(this.authApi.enterLogin(login.participantId, asPlayer)),
      );
    } catch {
      this.error.set(`Could not open ${login.sessionName}.`);
      return;
    }
    await this.router.navigate(['/board']);
  }

  /** Asks the server which campaign the invite link is for; says so when its code belongs to none. */
  private async lookUpInvite(): Promise<void> {
    try {
      this.inviteName.set((await firstValueFrom(this.authApi.invite(this.joinCode()))).sessionName);
    } catch (e) {
      this.inviteGone.set(apiError(e)?.status === 404);
    }
  }

  /** Puts the cursor where an invited visitor goes next: their name, or Join when it is filled in or not asked. */
  private focusJoin(): void {
    // The fields show once the sign-in status has rendered.
    setTimeout(() => {
      const name = this.playerNameField()?.nativeElement;
      if (name && !name.value) {
        name.focus();
      } else {
        this.joinButton()?.nativeElement.focus();
      }
    });
  }

  /** The name the signed-in user is shown by; they are not asked for a name. Null for a guest. */
  protected readonly signedInName = this.auth.displayName;
  /** Whether the signed-in user is changing their name. */
  protected readonly editingName = signal(false);
  /** Why the last new name was refused, shown under the name being typed. */
  protected readonly nameError = signal<string | null>(null);

  /** Opens the signed-in user's name for changing, or closes it, without the last refusal. */
  protected editName(editing: boolean): void {
    this.editingName.set(editing);
    this.nameError.set(null);
  }

  /** Saves the signed-in user's new name; their name in their campaigns changes too. */
  protected async saveName(name: string): Promise<void> {
    this.busy.set(true);
    this.nameError.set(null);
    try {
      await firstValueFrom(this.authApi.setDisplayName(name));
      await this.auth.refresh();
      this.editingName.set(false);
    } catch (e) {
      this.nameError.set(errorText(e, 'Could not change your name.'));
    } finally {
      this.busy.set(false);
    }
  }

  /** An admin or superadmin: they manage the users. */
  protected readonly isAdmin = this.auth.isAdmin;

  /** Signed in, but not approved yet: hosting waits for an admin. */
  protected awaitingApproval(): boolean {
    const auth = this.auth.status();
    return auth !== null && auth.loginRequired && auth.role === 'PENDING';
  }

  /** The page of the development-only sign-in (DevSignInConfiguration in the backend's test sources). */
  protected readonly devSignInUrl = '/api/auth/dev';
  private readonly devBuild = inject(DEV_BUILD);
  /** Offered in a development build when the server asks for sign-in: there it can only be the made-up users. */
  protected readonly offerDevSignIn = computed(
    () => this.devBuild && !!this.auth.status()?.loginRequired,
  );

  /** Hosting is blocked until the visitor signs in with an approved Google account. */
  protected needsSignIn(): boolean {
    return !this.auth.canHost();
  }

  protected readonly valueOf = valueOf;

  /** Typing a join code from a game this browser has been in before offers to come back as the same person. */
  protected onJoinCode(code: string): void {
    this.joinCode.set(code);
    if (this.linkKey) {
      return; // the link already says who this is
    }
    const remembered = this.rejoinKeys.get(code);
    this.returning.set(remembered);
    if (remembered && !this.playerName().trim()) {
      this.playerName.set(remembered.displayName);
    }
  }

  protected create(): Promise<void> {
    return this.enter(
      () =>
        this.authApi.createSession(
          this.sessionName().trim(),
          this.signedInName() ? null : this.gmName().trim(),
        ),
      (info) => info.joinCode,
    );
  }

  protected join(): Promise<void> {
    const code = this.joinCode().trim();
    const key = this.linkKey ?? this.rejoinKeys.get(code)?.rejoinKey ?? null;
    return this.enter(
      () =>
        this.authApi.joinSession(code, this.signedInName() ? null : this.playerName().trim(), key),
      () => code,
    );
  }

  private async enter(
    request: () => ReturnType<AuthApiService['me']>,
    joinCodeOf: (info: SessionInfo) => string | null,
  ): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const info: SessionInfo = await firstValueFrom(request());
      const joinCode = joinCodeOf(info);
      // So that joining again with this code from this browser gives the same person back. The server hands out the
      // key only when it is made or was just used (it keeps only its hash), and a signed-in user needs none.
      if (joinCode && info.rejoinKey) {
        this.rejoinKeys.remember(joinCode, {
          rejoinKey: info.rejoinKey,
          displayName: info.displayName,
          role: info.role,
          sessionId: info.sessionId,
        });
      }
      this.store.enter(info);
      await this.router.navigate(['/board']);
    } catch (e) {
      this.error.set(this.describe(e));
    } finally {
      this.busy.set(false);
    }
  }

  private describe(e: unknown): string {
    const failed = apiError(e);
    if (failed?.status === 404) {
      return 'No game found with that join code.';
    }
    if (failed?.status === 429) {
      return 'Too many wrong join codes. Wait a few minutes, then try again.';
    }
    if (failed?.unreachable) {
      return 'Cannot reach the server.';
    }
    return 'Something went wrong. Please try again.';
  }
}
