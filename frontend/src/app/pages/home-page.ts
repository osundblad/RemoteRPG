import { formatDate, Location, NgTemplateOutlet } from '@angular/common';
import { NewCampaignTools } from './new-campaign-tools';
import { ToolDefaults } from '../core/tool-defaults';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  InjectionToken,
  Injector,
  input,
  isDevMode,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  AuthApiService,
  DISCORD_LOGIN_URL,
  GOOGLE_LOGIN_URL,
  telegramLoginUrl,
  trashedCampaignUrl,
} from '../core/auth-api.service';
import { apiError, changeErrorText, errorText } from '../core/api-error';
import { AdminApiService } from '../core/admin-api.service';
import { versionLine } from '../core/app-version';
import { AuthService } from '../core/auth.service';
import { BoardStore } from '../core/board.store';
import {
  AccountDeletionPreview,
  CampaignDeletionPreview,
  missingProviders,
  MOST_SIGN_IN_WAYS,
  Schedule,
  SessionInfo,
  SharedCampaigns,
  SIGN_IN_LABELS,
  SignInProvider,
  SignInWay,
  signInWayName,
  TrashedCampaign,
} from '../core/models';
import { ScheduleApiService } from '../core/schedule-api.service';
import { CalendarAddressDialog } from '../schedule/calendar-address-dialog';
import { RejoinKeysService, RememberedParticipant } from '../core/rejoin-keys.service';
import { readString, remove, write } from '../core/storage';
import { setTabParticipant, tabParticipant } from '../core/tab-login';
import { LEAVE_FOR, TELEGRAM_NONCE_KEY } from '../core/telegram-sign-in';
import { DeleteAccountDialog } from '../ui/delete-account-dialog';
import { SignInWaysDialog } from '../ui/sign-in-ways-dialog';
import { DeleteCampaignDialog } from '../ui/delete-campaign-dialog';
import { DeleteForGoodDialog } from '../ui/delete-for-good-dialog';
import { AcceptCampaignDialog } from '../ui/accept-campaign-dialog';
import { LeaveCampaignDialog } from '../ui/leave-campaign-dialog';
import { RenameCampaignDialog } from '../ui/rename-campaign-dialog';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { PRELOAD_BOARD_PAGE } from './board-page.loader';
import { AccountMenu } from './home/account-menu';
import { ChangeNameDialog } from './home/change-name-dialog';
import { CreateFromFile } from './home/create-from-file';
import { HomeFooter } from './home/home-footer';
import { NewSignIns } from './home/new-sign-ins';
import { SignInForUsers } from './home/sign-in-for-users';
import { SignInForWays, SignInOption } from './home/sign-in-for-ways';
import { YourGames } from './home/your-games';
import { NoticeService } from '../ui/notices';
import { FeedbackLink } from '../ui/feedback-link';
import { TeaLink } from '../ui/tea-link';
import { SiteNotices } from '../core/site-notices';
import { SiteNoticeCard } from '../site-notices/site-notice-card';
import { LimitsService } from '../core/limits';

/**
 * Kept in the tab's storage when its account has just been deleted, across the page's loading anew, so the home page
 * says so once.
 */
export const ACCOUNT_DELETED_KEY = 'rrpg.accountDeleted';

/**
 * Kept in the tab's storage while its user signs in to add a way to sign in ("add:DISCORD") or once more with one of
 * theirs ("again"), or to see them from a link to them ("show"): the home page then opens the ways to sign in. With
 * "users" the user came for the Users page, which it then opens.
 */
export const SIGNING_IN_KEY = 'rrpg.signingIn';

/** Kept in the tab's storage when its user has just removed the way it was signed in with: what the page then says. */
export const SIGN_IN_REMOVED_KEY = 'rrpg.signInRemoved';

/** What is said when one more was to be added to an account that has as many as it may; the list then says how many. */
const FULL = 'Nothing was added: your account has all the ways to sign in it can have.';

/**
 * What is said, until the page is left, when a sign-in nobody asked to add has the email of an account that has as many
 * as it may: it opens no account, and cannot make one of its own.
 */
const EMAIL_FULL =
  'You already have a RemoteRPG account with this email, but it has all the ways to sign in it can have ' +
  `(${MOST_SIGN_IN_WAYS}). Sign in with one you have used before. ` +
  "Can't? Ask an admin of this server to make room; then this one works.";

/** What is said when a sign-in was not the one asked for: the browser stays signed in as it was. */
const NOT_AS_ASKED: Readonly<Record<string, string>> = {
  taken: "That account already has its own RemoteRPG account, so it can't be added here.",
  different: 'That was a different account. Nothing was changed.',
  often:
    'Many ways to sign in were added to this account today. Try again tomorrow. Not you? Sign in with your oldest one, and remove what is not yours.',
};

/** Kept in this browser: whether the Game Master tools were left open, to open them so again. */
export const GM_TOOLS_OPEN_KEY = 'rrpg.gmToolsOpen';

/** Whether this is a development build (ng serve), where the development-only sign-in is offered. */
export const DEV_BUILD = new InjectionToken<boolean>('DEV_BUILD', { factory: () => isDevMode() });

@Component({
  selector: 'app-home-page',
  imports: [
    SiteNoticeCard,
    NewCampaignTools,
    NgTemplateOutlet,
    RouterLink,
    ChangeNameDialog,
    DeleteAccountDialog,
    SignInWaysDialog,
    NewSignIns,
    SignInForUsers,
    SignInForWays,
    DeleteCampaignDialog,
    DeleteForGoodDialog,
    AcceptCampaignDialog,
    LeaveCampaignDialog,
    RenameCampaignDialog,
    Icon,
    AccountMenu,
    YourGames,
    HomeFooter,
    FeedbackLink,
    TeaLink,
    CreateFromFile,
    CalendarAddressDialog,
  ],
  template: `
    <main class="home">
      <header class="top">
        <div class="brand">
          <h1 #heading tabindex="-1">
            <img class="logo" src="logo.svg" alt="" width="72" height="72" />RemoteRPG
          </h1>
          <p class="tagline">
            Your shared tabletop for online paper RPGs. <br />
            Open source, completely free, and ready to play.
          </p>
        </div>
        <nav class="corner" aria-label="Help, account and support">
          <app-feedback-link />
          <app-tea-link />
          <a class="help-link" routerLink="/help"><app-icon name="help" [size]="20" />Help</a>
          @if (!signedInName()) {
            <!-- Signed in, Settings is in the account menu; without an account it is beside Help. -->
            <a class="help-link" routerLink="/settings" [queryParams]="settingsParams"
              ><app-icon name="settings" [size]="20" />Settings</a
            >
          }
          @if (signedInName(); as name) {
            <app-account-menu [label]="name" [menu]="true">
              <ng-container *ngTemplateOutlet="accountItems" />
              @if (versionLine(); as version) {
                <p class="version" role="none" [title]="version.title">{{ version.text }}</p>
              }
            </app-account-menu>
          } @else if (auth.status()?.loginRequired) {
            <app-account-menu label="Sign in">
              <p class="hint">
                Sign in to see your campaigns on every device. Running games of your own needs an
                admin's approval. Signing in means you accept the
                <a routerLink="/terms">terms of use</a>.
              </p>
              <div class="sign-in">
                @for (option of signInOptions(); track option.provider) {
                  <a class="button primary" [href]="option.href" (click)="signIn($event, option)"
                    >Sign in with {{ option.label }}</a
                  >
                }
              </div>
              <ng-container *ngTemplateOutlet="devSignIn" />
            </app-account-menu>
          }
        </nav>
      </header>

      <!-- Always there, so that a notice that comes while the page is open is read out, politely. -->
      <div
        class="site-notices"
        [class.none]="!siteNotices.notices().length"
        role="status"
        aria-atomic="false"
      >
        <!-- The cards load with the first notice, off the app's first download (the Markdown is most of it). -->
        @defer (when siteNotices.notices().length) {
          @for (notice of siteNotices.notices(); track notice.id) {
            <app-site-notice-card [level]="notice.level" [text]="notice.text" />
          }
        }
      </div>
      @if (error()) {
        <p class="banner error" role="alert">{{ error() }}</p>
      }
      @if (accountDeleted()) {
        <p class="banner success" role="status">Your account has been deleted.</p>
      }
      @if (signedOutBecause(); as why) {
        <p class="banner warning" role="status">{{ why }}</p>
      }
      @if (ways() && statusKnown() && !signedInName() && signInOptions().length) {
        <app-sign-in-for-ways
          class="card"
          role="region"
          aria-label="Ways to sign in"
          [options]="signInOptions()"
          (chosen)="signInToSeeWays($event.event, $event.option)"
        />
      }

      @if (users()) {
        <app-sign-in-for-users
          class="card"
          role="region"
          aria-label="Users"
          [options]="signInOptions()"
          [known]="statusKnown()"
          [unreachable]="auth.unreachable()"
          [name]="signedInName()"
          (chosen)="signIn($event.event, $event.option)"
          (retry)="tryAgain()"
        />
      }

      <form class="join" [class.invited]="invited()" (submit)="$event.preventDefault(); join()">
        <h2>
          {{
            invited() ? (inviteName() ? 'Join ' + inviteName() : 'Join the game') : 'Join a game'
          }}
        </h2>
        @if (inviteGone()) {
          <p class="problem" role="alert">
            This invite link does not work any more: the GM may have made a new invitation code. Ask
            them for a new link.
          </p>
        } @else if (invited() && !returning()) {
          <p class="lead">
            You have been invited to
            @if (inviteName(); as name) {
              <strong>{{ name }}</strong>.
            } @else {
              a game.
            }
            {{ invitationNext() }}
          </p>
        } @else if (!invited()) {
          <p class="lead">
            Have you received an invitation from your Game Master? Enter your invitation code below.
          </p>
        }
        <label class="field">
          <span>Invitation code</span>
          <input
            name="joinCode"
            maxlength="16"
            required
            autocapitalize="characters"
            autocomplete="off"
            placeholder="Enter your invitation code"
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
            You join as <strong>{{ name }}</strong>.
          </p>
        } @else {
          <label class="field">
            <span>Your name</span>
            <input
              #playerNameField
              name="playerName"
              [attr.maxlength]="limits().displayNameLength"
              required
              placeholder="The name the others see"
              [value]="playerName()"
              (input)="playerName.set(valueOf($event))"
            />
          </label>
        }
        <button
          #joinButton
          type="submit"
          class="join-button"
          [disabled]="busy() || !joinCode().trim() || (!signedInName() && !playerName().trim())"
        >
          <app-icon name="play" [size]="20" />
          {{ returning()?.role === 'GM' ? 'Rejoin as Game Master' : 'Join game' }}
        </button>
        @if (!invited()) {
          <p class="hint">Don't have a code? Ask your Game Master to send you an invitation.</p>
        }
        <p class="hint terms">
          Joining means you accept the <a routerLink="/terms">terms of use</a>.
        </p>
      </form>

      <app-new-sign-ins
        [ways]="waysToTell()"
        [offered]="offeredProviders()"
        (show)="openSignInWays()"
        (signIn)="signInAgain($event)"
        (answered)="heading.focus()"
      />

      @if (showsCampaigns()) {
        <section class="card games" aria-labelledby="your-games-heading">
          <app-your-games
            [logins]="logins()"
            [failed]="loginsFailed()"
            (retry)="tryAgain()"
            [schedules]="schedules()"
            (enter)="open($event.login, $event.asPlayer)"
            (scheduleChanged)="scheduleChanged($event.participantId, $event.schedule)"
            (rename)="renaming.set({ login: $event, error: null })"
            (delete)="openCampaignDeletion($event)"
            (archive)="archiveCampaign($event.login, $event.archived)"
            (leave)="leaving.set({ login: $event, error: null })"
            [awaitingApproval]="awaitingApproval()"
            (accept)="accepting.set({ login: $event, error: null })"
            (decline)="declineCampaign($event)"
            [trash]="trash()"
            (restore)="restoreCampaign($event)"
            (deleteForGood)="deletingForGood.set({ campaign: $event, error: null })"
          />
        </section>
      }

      @if (firstCampaign()?.button === null) {
        <!-- Nothing to open yet: only what the visitor waits for, or why there is no way on. -->
        <section class="card gm-tools">
          <div class="head"><ng-container *ngTemplateOutlet="gmIntro" /></div>
          <div class="tools-body"><ng-container *ngTemplateOutlet="guides" /></div>
        </section>
      } @else if (invited() && needsSignIn() && !awaitingApproval()) {
        <!-- Someone invited came to join; running a game of their own is just a line under it. -->
        <p class="hint run-own">
          Run a game of your own? An admin approves new accounts:
          @for (option of signInOptions(); track option.provider) {
            <a [href]="option.href" (click)="signIn($event, option)"
              >sign in with {{ option.label }}</a
            >{{ $last ? '.' : ' or' }}
          }
        </p>
      } @else {
        <details class="card gm-tools" [open]="toolsOpen()" (toggle)="toolsToggled($event)">
          <summary class="head" (click)="toolsPressed()">
            <ng-container *ngTemplateOutlet="gmIntro" />
            @if (firstCampaign(); as first) {
              <!-- Read out while it says what a press starts; open, the card says that itself. -->
              <span
                class="toggle"
                [class.primary]="!toolsOpen()"
                [attr.aria-hidden]="toolsOpen() || null"
              >
                {{ toolsOpen() ? 'Close' : first.button }}
                <app-icon [name]="toolsOpen() ? 'chevron-up' : 'chevron-down'" [size]="16" />
              </span>
            } @else {
              <span class="toggle" aria-hidden="true">
                {{ toolsOpen() ? 'Close tools' : 'Open tools' }}
                <app-icon [name]="toolsOpen() ? 'chevron-up' : 'chevron-down'" [size]="16" />
              </span>
            }
          </summary>
          <div class="tools-body">
            @if (!statusKnown()) {
              <!-- Nothing offered until the server says what this visitor may do; a slow answer gets a line. -->
              @if (auth.unreachable()) {
                <p class="hint unreachable" role="alert">
                  Can't reach the server right now. It keeps trying.
                  <button type="button" class="link" (click)="tryAgain()">Try again</button>
                </p>
              } @else {
                <p class="hint checking" role="status">Checking whether you can run a game here…</p>
              }
            } @else if (awaitingApproval()) {
              <p class="hint">
                Your account is waiting for an admin to approve it. Until then you can join games as
                a player.
              </p>
            } @else if (needsSignIn()) {
              @if (canSignIn()) {
                <p class="hint">
                  The first time you sign in, your account is created. Once an admin has approved
                  it, you can create campaigns. Until then you can join games as a player.
                </p>
                <p class="hint">Already have an account? Sign in the same way as before.</p>
                <div class="sign-in">
                  @for (option of signInOptions(); track option.provider) {
                    <a class="button primary" [href]="option.href" (click)="signIn($event, option)"
                      >Sign in with {{ option.label }}</a
                    >
                  }
                </div>
                <p class="hint terms">
                  Signing in means you accept the <a routerLink="/terms">terms of use</a>.
                </p>
              } @else {
                <p class="hint">{{ noWayToSignIn }}</p>
              }
              <ng-container *ngTemplateOutlet="devSignIn" />
            } @else {
              <form class="create" (submit)="$event.preventDefault(); create()">
                <h3>Create a new campaign</h3>
                <label class="field">
                  <span>Campaign name</span>
                  <input
                    #campaignName
                    name="sessionName"
                    [attr.maxlength]="limits().campaignNameLength"
                    required
                    [value]="sessionName()"
                    (input)="sessionName.set(valueOf($event))"
                  />
                </label>
                @if (!signedInName()) {
                  <label class="field">
                    <span>Your name</span>
                    <input
                      name="gmName"
                      [attr.maxlength]="limits().displayNameLength"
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
                  Create campaign as Game Master
                </button>
                <app-new-campaign-tools [compact]="true" />
              </form>
              <app-create-from-file [disabled]="busy()" />
              @if (!firstCampaign()) {
                <p class="hint">
                  Manage a campaign of yours from its Campaign page: enter it above, then press
                  Campaign in its top bar.
                </p>
              }
            }
            <ng-container *ngTemplateOutlet="guides" />
          </div>
        </details>
      }

      <app-home-footer />
    </main>

    @if (editingName()) {
      <app-change-name-dialog
        [value]="signedInName() ?? ''"
        [busy]="busy()"
        [error]="nameError()"
        (save)="saveName($event)"
        (canceled)="editName(false)"
      />
    }

    @if (calendarOpen()) {
      <app-calendar-address-dialog (closed)="calendarOpen.set(false)" />
    }

    @if (signInWays(); as open) {
      <app-sign-in-ways-dialog
        [ways]="open.ways"
        [offered]="offeredProviders()"
        [busy]="busy()"
        [message]="open.message"
        [error]="open.error"
        (add)="addSignIn($event)"
        (signInAgain)="signInAgain($event)"
        (remove)="removeSignInWay($event)"
        (retry)="openSignInWays()"
        (closed)="signInWays.set(null)"
      />
    }

    @if (accountDeletion(); as deletion) {
      <app-delete-account-dialog
        [preview]="deletion.preview"
        [busy]="busy()"
        [error]="deletion.error"
        (confirmed)="deleteAccount($event)"
        (canceled)="accountDeletion.set(null)"
      />
    }

    @if (campaignDeletion(); as deletion) {
      <app-delete-campaign-dialog
        [name]="deletion.login.sessionName"
        [preview]="deletion.preview"
        [canHandOver]="!!deletion.login.owner"
        [busy]="busy()"
        [error]="deletion.error"
        (confirmed)="deleteCampaign()"
        (canceled)="campaignDeletion.set(null)"
      />
    }

    @if (deletingForGood(); as asked) {
      <app-delete-for-good-dialog
        [name]="asked.campaign.name"
        [others]="asked.campaign.others"
        [downloadUrl]="trashedUrl(asked.campaign.participantId)"
        [busy]="busy()"
        [error]="asked.error"
        (confirmed)="deleteCampaignForGood()"
        (canceled)="deletingForGood.set(null)"
      />
    }

    @if (renaming(); as asked) {
      <app-rename-campaign-dialog
        [name]="asked.login.sessionName"
        [busy]="busy()"
        [error]="asked.error"
        (save)="renameCampaign($event)"
        (canceled)="renaming.set(null)"
      />
    }

    @if (accepting(); as asked) {
      <app-accept-campaign-dialog
        [campaign]="asked.login.sessionName"
        [owner]="asked.login.gmName ?? 'The owner'"
        [busy]="busy()"
        [error]="asked.error"
        (confirmed)="acceptCampaign()"
        (canceled)="accepting.set(null)"
      />
    }

    @if (leaving(); as asked) {
      <app-leave-campaign-dialog
        [name]="asked.login.sessionName"
        [gameMaster]="asked.login.role === 'GM' || !!asked.login.asPlayer"
        [guest]="!signedInName()"
        [busy]="busy()"
        [error]="asked.error"
        (confirmed)="leaveCampaign()"
        (canceled)="leaving.set(null)"
      />
    }

    <!-- Who is signed in, by the name they are shown by, which they can change. Its form is never inside another. -->
    <!-- The signed-in account's menu: its items, then the version under them (see AccountMenu). -->
    <ng-template #accountItems>
      <button
        type="button"
        role="menuitem"
        title="Settings: your own preferences (shortcuts, palettes, the tools your new campaigns start with)"
        (click)="openSettings()"
      >
        <app-icon name="settings" [size]="16" /> Settings
      </button>
      <button type="button" role="menuitem" (click)="editName(true)">
        <app-icon name="edit" [size]="16" /> Change your name...
      </button>
      <button
        type="button"
        role="menuitem"
        class="calendar-address"
        title="Puts all your campaigns' sessions in your calendar, kept up to date"
        (click)="calendarOpen.set(true)"
      >
        <app-icon name="clock" [size]="16" /> Your calendar address...
      </button>
      @if (signInOptions().length) {
        <button
          type="button"
          role="menuitem"
          class="sign-in-ways"
          [title]="'See, add or remove how you sign in: ' + offeredNames()"
          (click)="openSignInWays()"
        >
          <app-icon name="lock" [size]="16" /> Ways to sign in...
        </button>
      }
      @if (offerDevSignIn()) {
        <a role="menuitem" [href]="devSignInUrl" title="Switch made-up user"
          ><app-icon name="guest" [size]="16" /> Development sign-in</a
        >
      }
      @if (isAdmin()) {
        <!-- The server's own pages, apart from what is the user's. Limits is reached from both of them. -->
        <div role="separator"></div>
        <a
          role="menuitem"
          routerLink="/admin"
          title="All campaigns: every campaign on this server, for its admins"
          ><app-icon name="admin" [size]="16" /> {{ allCampaigns() }}</a
        >
        <a
          role="menuitem"
          routerLink="/admin/users"
          title="Approve, block and manage the users of this server"
          ><app-icon name="people" [size]="16" /> Manage users</a
        >
      }
      <div role="separator"></div>
      <button
        type="button"
        role="menuitem"
        class="sign-out"
        title="Sign out on this browser, and of its campaigns"
        [disabled]="busy()"
        (click)="signOut()"
      >
        <app-icon name="leave" [size]="16" /> Sign out
      </button>
      @if (superadmin()) {
        <!-- Kept, so that they see what everybody else has; not disabled, so that the keys reach the reason. -->
        <button type="button" role="menuitem" class="delete-account refused" aria-disabled="true">
          <span class="name"><app-icon name="trash" [size]="16" /> Delete account...</span>
          <span class="why">Not while you are a superadmin in the server's configuration</span>
        </button>
      } @else {
        <button
          type="button"
          role="menuitem"
          class="delete-account"
          [disabled]="busy()"
          (click)="openAccountDeletion()"
        >
          <app-icon name="trash" [size]="16" /> Delete account...
        </button>
      }
    </ng-template>
    <!-- What the Game Master card is for: a first campaign, for somebody without any. -->
    <ng-template #gmIntro>
      <app-icon class="badge" name="shield" [size]="44" />
      <span class="intro">
        <span class="eyebrow">Are you a Game Master?</span>
        <h2>
          {{ firstCampaign() ? 'Run your own game' : 'Game Master tools' }}
        </h2>
        <span class="lead">{{
          firstCampaign()?.lead ?? 'Create a new campaign, manage your existing ones, and more.'
        }}</span>
      </span>
    </ng-template>
    <!-- Whatever the account's state: a GM can read up while waiting to be approved too. -->
    <ng-template #guides>
      <p class="hint guides">
        New to running a game? The <a routerLink="/guide">step-by-step guides</a> take it one topic
        at a time.
      </p>
    </ng-template>
    <!-- Development builds only: the made-up users of the dev-sign-in profile (see docs/develop.md). -->
    <ng-template #devSignIn>
      @if (offerDevSignIn()) {
        <p class="hint"><a [href]="devSignInUrl">Development sign-in</a>: switch made-up user</p>
      }
    </ng-template>
  `,
  styles: `
    .home {
      max-width: 1080px;
      margin: 0 auto;
      padding: var(--space-2xl) var(--space-lg) var(--space-xl);
      display: flex;
      flex-direction: column;
      gap: var(--space-xl);
    }
    .top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: var(--space-lg);
    }
    h1 {
      display: flex;
      align-items: center;
      gap: var(--space-md);
      margin: 0;
      font-size: 2.6rem;
    }
    .logo {
      filter: drop-shadow(0 0 14px color-mix(in srgb, var(--accent) 33%, transparent));
    }
    .tagline {
      color: var(--muted);
      margin: var(--space-xs) 0 0;
      font-size: var(--text-lg);
    }
    .corner {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    /* Looks like the menu's button beside it. */
    .help-link {
      display: inline-flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm) var(--space-md);
      border-radius: var(--radius-lg);
      border: 1px solid var(--border-strong);
      color: inherit;
      text-decoration: none;
    }
    .help-link:is(:hover, :focus-visible) {
      border-color: var(--accent);
    }
    .banner,
    .run-own,
    .tools-body > p,
    .create h3 {
      margin: 0;
    }
    /* The admins' notices, closer to each other than to what follows; without any, no room is left for them. */
    .site-notices {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .site-notices.none,
    app-new-sign-ins.none {
      margin-top: calc(-1 * var(--space-xl));
    }
    /* The reason under the name wraps, rather than stretching the menu, and is not gray with it: it is to be read. */
    [role='menuitem'].delete-account.refused {
      flex-direction: column;
      align-items: stretch;
      gap: 0;
    }
    .refused .name {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      opacity: 0.5;
    }
    .refused .why {
      box-sizing: border-box;
      width: 0;
      min-width: 100%;
      padding-left: calc(16px + var(--space-sm)); /* under the name, past the icon */
      color: var(--muted);
      font-size: var(--text-xs);
      white-space: normal;
    }
    /* Last in the menu, under a rule: looked for when reporting a problem, so out of the way the rest of the time. */
    .version {
      margin: var(--space-xs) 0 0;
      padding: var(--space-sm) var(--space-md) var(--space-xs);
      border-top: 1px solid var(--border);
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      font-weight: 600;
    }

    /* Joining comes first and largest: the picture of the adventurers on the right, the form on the left. */
    .join {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: var(--space-md);
      padding: var(--space-2xl) clamp(var(--space-xl), 4vw, 3rem);
      min-height: 22rem;
      border-radius: 18px;
      border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
      background:
        linear-gradient(
          90deg,
          #1c2858 0%,
          rgb(28 40 88 / 92%) 34%,
          rgb(28 40 88 / 45%) 58%,
          rgb(28 40 88 / 0%) 78%
        ),
        url('/join-hero.jpg') right center / cover no-repeat,
        linear-gradient(135deg, #24357a, #1a1f3a);
      box-shadow: 0 10px 30px rgb(0 0 0 / 35%);
    }
    .join > * {
      max-width: 34rem;
      margin: 0;
    }
    .join h2 {
      font-size: 2.6rem;
      line-height: 1.1;
    }
    .join .lead {
      font-size: var(--text-lg);
      color: #dfe5ff;
    }
    .join .hint {
      color: #c3ccf0;
    }
    .join input {
      font-size: var(--text-lg);
      padding: var(--space-md) var(--space-lg);
      border-radius: 10px;
      background: rgb(10 14 32 / 55%);
      border-color: rgb(255 255 255 / 35%);
    }
    .join-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-sm);
      padding: var(--space-md) var(--space-lg);
      font-size: var(--text-lg);
      font-weight: 600;
      border-radius: 10px;
      background: linear-gradient(180deg, #6a86ff, var(--accent-fill));
    }
    /* Still the blue call to join while there is nothing to join with yet, only fainter. */
    .join-button:disabled {
      background: linear-gradient(180deg, #6a86ff, var(--accent-fill));
      color: #fff;
      opacity: 0.55;
    }
    .join .field {
      font-size: var(--text-md);
    }

    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: var(--space-xl);
    }

    /* Secondary: a quieter, purple card that opens for those who run games. */
    .gm-tools {
      padding: 0;
      background: linear-gradient(135deg, #2a2545, #231f36);
      border-color: color-mix(in srgb, #8b7cf6 35%, transparent);
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--space-lg);
      padding: var(--space-lg) var(--space-xl);
      list-style: none;
      border-radius: 18px;
    }
    summary {
      cursor: pointer;
    }
    summary::-webkit-details-marker {
      display: none;
    }
    .badge {
      color: #a99bff;
      flex: none;
    }
    .intro {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      flex: 1;
      min-width: 0;
    }
    .eyebrow {
      font-size: var(--text-xs);
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #a99bff;
    }
    .gm-tools h2 {
      margin: 0;
      font-size: 1.5rem;
    }
    .gm-tools .lead {
      color: var(--muted);
    }
    .toggle {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      flex: none;
      padding: var(--space-sm) var(--space-lg);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-lg);
    }
    .toggle.primary {
      background: var(--accent-fill);
      border-color: transparent;
    }
    .tools-body {
      display: flex;
      flex-direction: column;
      gap: var(--space-lg);
      padding: 0 var(--space-xl) var(--space-xl);
    }
    /* Shown only when the answer is slow: a fast one replaces it before it appears, so nothing flashes. */
    .checking {
      animation: appear 0s 1s both;
    }
    @keyframes appear {
      from {
        visibility: hidden;
      }
    }
    .create {
      display: flex;
      flex-direction: column;
      gap: var(--space-md);
      max-width: 30rem;
    }
    .sign-in {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      max-width: 20rem;
    }
    a.button {
      text-align: center;
    }
    .run-own {
      text-align: center;
    }

    /* A narrow window: the form takes the width over a darker picture, and the menu goes under the name. */
    @media (max-width: 720px) {
      .top {
        flex-direction: column;
      }
      .join {
        background:
          linear-gradient(rgb(28 40 88 / 88%), rgb(28 40 88 / 88%)),
          url('/join-hero.jpg') 70% center / cover no-repeat,
          #1c2858;
      }
      .join h2 {
        font-size: 2rem;
      }
      .head {
        flex-wrap: wrap;
      }
    }
  `,
})
export class HomePage implements OnInit {
  protected readonly limits = inject(LimitsService).limits;
  private readonly authApi = inject(AuthApiService);
  private readonly adminApi = inject(AdminApiService);
  private readonly store = inject(BoardStore);
  private readonly router = inject(Router);
  private readonly preloadBoardPage = inject(PRELOAD_BOARD_PAGE);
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
  /** Why the server refused a Google or Discord sign-in to be added, or made once more: see {@link NOT_AS_ASKED}. */
  readonly refused = input<string>();
  /** Whether the visitor came by the link to the ways to sign in (`#/ways`), which messages about a new one hold. */
  readonly ways = input<boolean>();
  /** Whether the visitor came for the Users page (`#/users`) without being known to be an admin. */
  readonly users = input<boolean>();

  protected readonly sessionName = signal('');
  protected readonly gmName = signal('');
  protected readonly joinCode = signal('');
  protected readonly playerName = signal('');
  protected readonly busy = signal(false);
  /** Why joining or creating a game failed, or that the account is blocked: said at the top of the page. */
  protected readonly error = signal<string | null>(null);
  /** Why signing in or out, or opening a game of the list, failed: told in a notice. */
  private readonly notices = inject(NoticeService);
  /** What the admins tell everybody, at the top of the page; kept up to date while it is open. */
  protected readonly siteNotices = inject(SiteNotices);
  /** Who this browser was in the game with the entered join code, if it has been there before. */
  protected readonly returning = signal<RememberedParticipant | null>(null);
  /** Whether hosting needs a sign-in, whether this visitor may, and who is signed in. */
  protected readonly auth = inject(AuthService);
  /** The tools a campaign created here starts with (the user's own; Draw until they choose), a guest's sent with it. */
  private readonly toolDefaults = inject(ToolDefaults);
  /** Whether the Game Master tools are open: as they were left in this browser, closed at first. */
  protected readonly toolsOpen = signal(readString(GM_TOOLS_OPEN_KEY) === '1');

  /** The Game Master tools were opened or closed: remembered for the next visit. */
  protected toolsToggled(event: Event): void {
    const card = event.target as HTMLDetailsElement;
    const open = card.open;
    this.toolsOpen.set(open);
    write(GM_TOOLS_OPEN_KEY, open ? '1' : '0');
    if (open && this.startsFirst) {
      // Signed out there is no name to type: the focus stays, before the words that come ahead of the ways to sign in
      this.campaignName()?.nativeElement.focus({ preventScroll: true });
      card.scrollIntoView({ block: 'nearest' }); // it opens downwards, maybe out of the window
    }
    this.startsFirst = false;
  }

  private readonly campaignName = viewChild<ElementRef<HTMLInputElement>>('campaignName');
  /**
   * Whether the card was just pressed to get a first campaign, so that it is brought into view once it is open, with the
   * cursor in the name. Not told by the opening alone, which a page that finds the card left open has too.
   */
  private startsFirst = false;

  /** The Game Master card's summary was pressed, which opens or closes the card after this. */
  protected toolsPressed(): void {
    this.startsFirst = !!this.firstCampaign() && !this.toolsOpen();
  }

  /** The games this browser is logged in to, offered to a tab that is in none yet. */
  protected readonly logins = signal<SessionInfo[]>([]);
  /** Whether the games could not be read the last time they were asked for. */
  protected readonly loginsFailed = signal(false);
  /** Whether the trash was read the last time it was asked for; null until it has been. */
  private readonly trashRead = signal<boolean | null>(null);
  /** Whether the list has held a campaign since the page opened: then it stays, also when the last one is gone. */
  private readonly hadCampaigns = signal(false);

  /**
   * Whether the list of campaigns is shown: once there is something to say in it. Someone invited sees it only with
   * campaigns in it, and someone without any gets {@link firstCampaign} instead.
   */
  protected readonly showsCampaigns = computed(
    () =>
      this.logins().length > 0 ||
      this.trash().length > 0 ||
      (!this.invited() &&
        (this.loginsFailed() || this.trashRead() === false || this.hadCampaigns())),
  );

  /**
   * What the Game Master card says to somebody without any campaign, not even an archived or deleted one: how to get a
   * first one, with what its button says (null when there is nothing to open). Null for everybody else, and until the
   * server has said both that there are none and who the visitor is, so that it is never shown to be taken back.
   */
  protected readonly firstCampaign = computed(
    (): { lead: string; button: string | null } | null => {
      const none = this.trashRead() === true && !this.loginsFailed() && !this.hadCampaigns();
      if (!none || !this.statusKnown() || this.invited()) {
        return null;
      }
      if (this.awaitingApproval()) {
        return {
          lead: 'Your account is waiting for an admin to approve it. Until then you can join games as a player.',
          button: null,
        };
      }
      if (!this.needsSignIn()) {
        return {
          lead: 'A campaign holds your maps, characters and players. Give it a name to start.',
          button: 'Create your first campaign',
        };
      }
      return this.canSignIn()
        ? {
            lead: 'Create an account to create a campaign. An admin approves each new account first.',
            button: 'Sign in or create an account',
          }
        : { lead: this.noWayToSignIn, button: null };
    },
  );

  /** The planned sessions of the games listed, by the login they are of; a game without its own is left out. */
  protected readonly schedules = signal<ReadonlyMap<string, Schedule>>(new Map());
  /** Whether the signed-in user's calendar address is shown. */
  protected readonly calendarOpen = signal(false);
  private readonly scheduleApi = inject(ScheduleApiService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  /** The ways to sign in this server offers, as links to start each. */
  protected readonly signInOptions = computed((): SignInOption[] => {
    const auth = this.auth.status();
    return (auth?.providers ?? []).flatMap((provider): SignInOption[] => {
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
  protected readonly offeredProviders = computed(() => this.signInOptions().map((o) => o.provider));
  protected readonly offeredNames = computed(() =>
    this.signInOptions()
      .map((o) => o.label)
      .join(', '),
  );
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
    this.signedInName()
      ? 'Press Join game to take your seat.'
      : 'Enter your name and press Join game.',
  );
  private readonly playerNameField = viewChild<ElementRef<HTMLInputElement>>('playerNameField');
  private readonly joinButton = viewChild<ElementRef<HTMLButtonElement>>('joinButton');

  /**
   * Follows a sign-in link. A sign-in the server has not seen is an account of its own. Telegram's is started by the
   * app ({@link startSignIn}); Google's and Discord's are plain links (the server starts those sign-ins itself).
   */
  protected async signIn(event: MouseEvent, option: SignInOption): Promise<void> {
    if (option.provider === 'TELEGRAM') {
      event.preventDefault();
      await this.startSignIn(option);
    }
  }

  /**
   * Sends the browser to sign in. When it is {@code asked} for from the ways to sign in, to add one ("add:DISCORD") or
   * to sign in once more with one ("again", of the id {@code again}), the server is told so first. Telegram's is
   * started on the server first too, and its nonce kept in this tab for the page Telegram sends the user back to.
   */
  private async startSignIn(option: SignInOption, asked?: string, again?: string): Promise<void> {
    try {
      if (asked) {
        await firstValueFrom(this.authApi.addNextSignIn(again));
        write(SIGNING_IN_KEY, asked, 'session');
      }
      if (option.provider === 'TELEGRAM') {
        const { nonce } = await firstValueFrom(this.authApi.startTelegramSignIn());
        write(TELEGRAM_NONCE_KEY, nonce, 'session');
        if (readString(TELEGRAM_NONCE_KEY, 'session') !== nonce) {
          this.notices.error('Signing in with Telegram needs site data allowed in this browser.');
          return;
        }
      }
      this.leaveFor(option.href);
    } catch {
      this.notices.error(`Could not start signing in with ${option.label}. Try again.`);
    }
  }

  /** Follows a sign-in link of the page the link to the ways to sign in opens, which shows them after it. */
  protected async signInToSeeWays(event: MouseEvent, option: SignInOption): Promise<void> {
    write(SIGNING_IN_KEY, 'show', 'session');
    await this.signIn(event, option);
  }

  /** The ways to sign in, while they are shown: the list (null while it loads), and what came of what was done. */
  protected readonly signInWays = signal<{
    ways: SignInWay[] | null;
    message: string | null;
    error: string | null;
  } | null>(null);
  private readonly waysDialog = viewChild(SignInWaysDialog);
  /** The user's ways to sign in, of which those added lately are told; none in the tab that has just added one. */
  protected readonly waysToTell = signal<readonly SignInWay[]>([]);
  private justAdded = false;
  private readonly location = inject(Location);

  /** Reads the ways to sign in for the notice of new ones, when there is more than the one. */
  private async loadWaysToTell(): Promise<void> {
    if ((this.auth.status()?.signInMethods?.length ?? 0) < 2 || this.justAdded) {
      return;
    }
    try {
      this.waysToTell.set(await firstValueFrom(this.authApi.signInWays()));
    } catch {
      // Told of at the next visit
    }
  }

  /** Opens the ways to sign in, saying what was just done, or why it was not, if anything. */
  protected async openSignInWays(
    message: string | null = null,
    refused: string | null = null,
  ): Promise<void> {
    this.signInWays.set({ ways: null, message, error: null });
    await this.loadSignInWays(refused);
  }

  /** Reads the ways to sign in again, with why something failed, if it did. */
  private async loadSignInWays(error: string | null): Promise<void> {
    try {
      const ways = await firstValueFrom(this.authApi.signInWays());
      this.signInWays.update((open) => open && { ...open, ways, error });
      if (this.waysToTell().length) {
        this.waysToTell.set(ways); // one removed is told of no more
      }
    } catch (e) {
      const failed = errorText(e, 'Could not load your ways to sign in.');
      this.signInWays.update((open) => open && { ...open, ways: null, error: failed });
    }
  }

  protected async addSignIn(provider: SignInProvider): Promise<void> {
    const option = this.signInOptions().find((o) => o.provider === provider);
    if (option) {
      await this.startSignIn(option, `add:${provider}`);
    }
  }

  /** Signs in once more with one of the user's ways to sign in, after which it can be removed. */
  protected async signInAgain(way: SignInWay): Promise<void> {
    const option = this.signInOptions().find((o) => o.provider === way.provider);
    if (option) {
      await this.startSignIn(option, 'again', way.id);
    }
  }

  /**
   * Removes one of the user's ways to sign in. When this browser is signed in with it, it is signed out now: the page
   * starts afresh as after signing out, and says which to sign in with instead.
   */
  protected async removeSignInWay(way: SignInWay): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(this.authApi.removeSignInWay(way.id));
      const left = (this.signInWays()?.ways ?? []).filter((w) => w !== way);
      if (way.current) {
        setTabParticipant(null);
        write(
          SIGN_IN_REMOVED_KEY,
          `${SIGN_IN_LABELS[way.provider]} was removed from your account, and you are signed out here. ` +
            `To get back to your campaigns, sign in with ${left.map(signInWayName).join(' or ')}.`,
          'session',
        );
        this.leaveFor('/');
        return;
      }
      const room =
        left.length === MOST_SIGN_IN_WAYS - 1 &&
        missingProviders(this.offeredProviders(), left).length > 0;
      const message =
        `${signInWayName(way)} removed. Devices signed in with it are signed out.` +
        (room ? ' You can add another now.' : '');
      this.signInWays.update((open) => open && { ...open, message, error: null });
      await this.loadSignInWays(null);
      this.waysDialog()?.removed();
      void this.auth.refresh();
    } catch (e) {
      this.signInWays.update((open) => open && { ...open, message: null });
      const failed = `Could not remove ${SIGN_IN_LABELS[way.provider]}. Try again.`;
      const removed = `${SIGN_IN_LABELS[way.provider]} was removed`;
      await this.loadSignInWays(changeErrorText(e, failed, removed));
    }
    this.busy.set(false);
  }

  /** What the user of this tab was told as they removed the way it was signed in with: said once. */
  private readonly removedHere = signal<string | null>(null);
  /** Why this browser is signed out, when the way it was signed in with was removed from the account. */
  protected readonly signedOutBecause = computed(() => {
    if (this.signedInName()) {
      return null;
    }
    const removed = this.auth.status()?.removedSignIn;
    if (this.removedHere() || !removed) {
      return this.removedHere();
    }
    const label = SIGN_IN_LABELS[removed.provider];
    return (
      'You were signed out here because ' +
      (removed.byAdmin
        ? `an admin removed ${label} from your account. `
        : `${label} was removed from your account. `) +
      'To get back to your campaigns, sign in with another way you use. ' +
      "If this wasn't you, tell an admin or your Game Master."
    );
  });

  /**
   * Back from signing in to add one, or once more with one: the ways to sign in open again, unless it was refused. They
   * open too for whoever came by the link to them.
   */
  private backFromSigningIn(refused: boolean): void {
    const asked = readString(SIGNING_IN_KEY, 'session');
    remove(SIGNING_IN_KEY, 'session');
    if (!this.signedInName() || refused) {
      if (this.users()) {
        write(SIGNING_IN_KEY, 'users', 'session'); // whichever way they sign in from here, they come back to it
      }
      return;
    }
    if (asked === 'users' && !this.users()) {
      // An admin gets in; anybody else is told there why they do not
      void this.router.navigate(['/admin/users'], { replaceUrl: true });
      return;
    }
    if (this.ways()) {
      this.location.replaceState('/'); // so that they do not open again on a reload
    }
    if (asked === 'again' || asked === 'show' || (!asked && this.ways())) {
      void this.openSignInWays();
      return;
    }
    const added = asked?.slice('add:'.length) as SignInProvider | undefined;
    if (added && this.auth.status()?.signInMethods?.includes(added)) {
      this.justAdded = true;
      void this.openWithAdded(added);
    }
  }

  /** One more was refused, as the account has as many as it may: said with the list, where one can be removed. */
  private tellFull(): void {
    if (this.signedInName()) {
      void this.openSignInWays(null, FULL);
    } else {
      this.notices.error(FULL);
    }
  }

  /** Whether the visitor is back from signing in for the Users page, which then opens. */
  private signedInForUsers(refused: boolean): boolean {
    return !refused && !!this.signedInName() && readString(SIGNING_IN_KEY, 'session') === 'users';
  }

  /** Opens the ways to sign in, saying which was added, and when the first may be removed if that has to wait. */
  private async openWithAdded(added: SignInProvider): Promise<void> {
    const text = `${SIGN_IN_LABELS[added]} added. You are now signed in with it on this browser; the others still work too.`;
    await this.openSignInWays(text);
    const first = this.signInWays()?.ways?.find((way) => way.removal === 'WAIT');
    if (first?.removableAt) {
      const day = formatDate(first.removableAt, 'yyyy-MM-dd', 'en-US');
      const message = `${text} Want to remove ${SIGN_IN_LABELS[first.provider]}? You can after ${day}.`;
      this.signInWays.update((open) => open && { ...open, message });
    }
  }

  /** The dialog that confirms deleting the account: what goes with it (null while it loads), and why it failed. */
  protected readonly accountDeletion = signal<{
    preview: AccountDeletionPreview | null;
    error: string | null;
  } | null>(null);
  /** How many campaigns of the server have no owner, which its admins look after; 0 for anybody else. */
  private readonly ownerless = signal(0);
  protected readonly allCampaigns = computed(() =>
    this.ownerless() ? `All campaigns (${this.ownerless()} without an owner)` : 'All campaigns',
  );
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
   * it and its campaigns), which then says the account is gone. `shared` is what becomes of the campaigns others are
   * in. When somebody joined one meanwhile, so that it was not asked, the dialog asks it now.
   */
  protected async deleteAccount(shared: SharedCampaigns | null): Promise<void> {
    const open = this.accountDeletion();
    this.busy.set(true);
    try {
      await firstValueFrom(this.authApi.deleteAccount(shared));
      setTabParticipant(null);
      write(ACCOUNT_DELETED_KEY, '1', 'session');
      this.leaveFor('/');
    } catch (e) {
      const before = open?.preview ?? null;
      const preview =
        apiError(e)?.status === 409
          ? await firstValueFrom(this.authApi.accountDeletion()).catch(() => before)
          : before;
      this.accountDeletion.set(
        open && {
          preview,
          error: changeErrorText(
            e,
            'Could not delete the account. Try again.',
            'your account was deleted',
          ),
        },
      );
      this.busy.set(false);
    }
  }

  /**
   * Signs this browser out of the account and every campaign it is in, then starts the app afresh: on a shared
   * computer, the next person finds nobody signed in.
   */
  protected async signOut(): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(this.authApi.signOut());
      setTabParticipant(null);
      this.leaveFor('/');
    } catch (e) {
      this.notices.error(errorText(e, 'Could not sign out. Try again.'));
      this.busy.set(false);
    }
  }

  constructor() {
    this.siteNotices.watch();
    // Games that could not be read are asked for again once the server answers who the visitor is (it may not have
    // been reachable at first): once for each answer, so a server that keeps refusing is not asked over and over.
    effect(() => {
      if (this.auth.status() !== null && this.loginsFailed()) {
        untracked(() => void this.loadLogins());
      }
    });
    // Whoever came for the Users page gets there once the server says they are an admin, now or when it can be reached.
    effect(() => {
      if (this.users() && this.askedAfresh() && this.auth.isAdmin()) {
        remove(SIGNING_IN_KEY, 'session');
        untracked(() => void this.router.navigate(['/admin/users'], { replaceUrl: true }));
      }
    });
  }

  /** Whether the server has been asked who the visitor is since the page opened: what was known before may be old. */
  private readonly askedAfresh = signal(false);

  /** Asks again what could not be read: who the visitor is, and their games. */
  protected tryAgain(): void {
    void this.auth.refresh();
    if (this.loginsFailed()) {
      void this.loadLogins();
    }
  }

  /** Reads the games this browser is logged in to, and their planned sessions. */
  private async loadLogins(): Promise<void> {
    try {
      this.logins.set(await firstValueFrom(this.authApi.logins()));
      this.loginsFailed.set(false);
      this.noteCampaigns();
    } catch {
      this.logins.set([]);
      this.loginsFailed.set(true);
      return;
    }
    await Promise.all([this.logins().length ? this.loadSchedules() : null, this.loadTrash()]);
  }

  /** The user's deleted campaigns, which can still be restored. */
  protected readonly trash = signal<readonly TrashedCampaign[]>([]);

  /** Reads the trash; one that cannot be read is left as it was, the campaigns themselves being there. */
  private async loadTrash(): Promise<void> {
    try {
      this.trash.set(await firstValueFrom(this.authApi.trash()));
      this.noteCampaigns();
      this.trashRead.set(true);
    } catch {
      // Seldom looked for: the next visit reads it again
      this.trashRead.set(false);
    }
  }

  /** Remembers, for as long as the page is open, that there are campaigns, when there are. */
  private noteCampaigns(): void {
    if (this.logins().length || this.trash().length) {
      this.hadCampaigns.set(true);
    }
  }

  /** Counts the campaigns without an owner, for an admin's link to them; without an answer it says no number. */
  private async countOwnerless(): Promise<void> {
    try {
      this.ownerless.set((await firstValueFrom(this.adminApi.ownerlessCampaigns())).count);
    } catch {
      this.ownerless.set(0);
    }
  }

  async ngOnInit(): Promise<void> {
    if (readString(ACCOUNT_DELETED_KEY, 'session')) {
      remove(ACCOUNT_DELETED_KEY, 'session');
      this.accountDeleted.set(true);
    }
    const removedHere = readString(SIGN_IN_REMOVED_KEY, 'session');
    if (removedHere) {
      remove(SIGN_IN_REMOVED_KEY, 'session');
      this.removedHere.set(removedHere);
    }
    const refused = this.refused();
    if (refused === 'email-full') {
      this.error.set(EMAIL_FULL);
    } else if (refused !== undefined && refused !== 'full') {
      this.notices.error(NOT_AS_ASKED[refused] ?? 'That sign-in did not work. Try again.');
    }
    if (this.denied() !== undefined || refused !== undefined) {
      if (this.denied() !== undefined) {
        this.error.set('That account is blocked.');
      }
      // Said once: not again on a reload, nor from the browser's history.
      void this.router.navigate([], {
        queryParams: { denied: null, refused: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
    // Asked afresh, not from the cache: an account an admin approved meanwhile can host without a reload. If the
    // server cannot be asked, hosting is assumed open; the server still enforces the real rule.
    await this.auth.refresh();
    this.askedAfresh.set(true);
    const forUsers = this.users() || this.signedInForUsers(refused !== undefined);
    this.backFromSigningIn(refused !== undefined);
    if (refused === 'full') {
      this.tellFull();
    }
    void this.loadWaysToTell();
    if (this.isAdmin()) {
      void this.countOwnerless();
    }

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
    if (forUsers) {
      await this.loadLogins(); // the tab does not go back to its game: they came for the Users page
      return;
    }
    // A tab that is in a game goes back to it (e.g. on reload); a new tab may pick one, or join or create another.
    if (tabParticipant()) {
      this.preloadBoardPage(); // while the server is asked
    }
    if (tabParticipant() && (await this.store.restore())) {
      await this.router.navigate(['/board']);
      return;
    }
    if (this.invited()) {
      this.focusJoin();
      void this.lookUpInvite();
    }
    await this.loadLogins();
  }

  /** The planned sessions of the games listed; without them, the rows just leave them out. */
  private async loadSchedules(): Promise<void> {
    try {
      const all = await firstValueFrom(this.scheduleApi.schedules());
      this.schedules.set(new Map(all.map((row) => [row.participantId, row.schedule])));
    } catch {
      this.schedules.set(new Map());
    }
  }

  /** A game's planned sessions after a change made on its row. */
  protected scheduleChanged(participantId: string, schedule: Schedule): void {
    this.schedules.update((all) => new Map(all).set(participantId, schedule));
  }

  /**
   * Opens a game of the list in this tab, logging this browser in to it if it is the user's from another device; a
   * GM may enter as a player, with only a player's rights.
   */
  protected async open(login: SessionInfo, asPlayer = false): Promise<void> {
    this.preloadBoardPage(); // while the server is asked
    try {
      this.store.enter(
        await firstValueFrom(this.authApi.enterLogin(login.participantId, asPlayer)),
      );
    } catch (e) {
      const later = apiError(e)?.status === 503;
      this.notices.error(
        later
          ? `Can't open ${login.sessionName} right now: the server has a problem. Try again in a few minutes.`
          : `Could not open ${login.sessionName}.`,
      );
      return;
    }
    await this.router.navigate(['/board']);
  }

  /** The campaign of the list asked to be deleted, in its dialog; null while none is. */
  protected readonly campaignDeletion = signal<{
    login: SessionInfo;
    preview: CampaignDeletionPreview | null;
    error: string | null;
  } | null>(null);
  private readonly yourGames = viewChild(YourGames);

  /** Asks to confirm deleting a campaign of the list, saying what goes with it. */
  protected async openCampaignDeletion(login: SessionInfo): Promise<void> {
    this.campaignDeletion.set({ login, preview: null, error: null });
    // An answer that comes once the dialog was closed, or opened for another campaign, is not for it
    const answered = (preview: CampaignDeletionPreview | null, error: string | null) =>
      this.campaignDeletion.update((open) =>
        open?.login === login ? { login, preview, error } : open,
      );
    try {
      answered(await firstValueFrom(this.authApi.campaignDeletion(login.participantId)), null);
    } catch (e) {
      answered(null, errorText(e, 'Could not ask the server.'));
    }
  }

  /**
   * Moves the campaign asked about to the trash; its row goes, and the focus, whose button went with it, to the list.
   * What this browser remembers of it stays, for when it is restored.
   */
  protected async deleteCampaign(): Promise<void> {
    const open = this.campaignDeletion();
    if (!open || this.busy()) {
      return;
    }
    const { sessionId, sessionName, participantId } = open.login;
    this.busy.set(true);
    try {
      await firstValueFrom(this.authApi.deleteCampaign(participantId));
    } catch (e) {
      this.campaignDeletion.update(
        (now) =>
          now && {
            ...now,
            error: changeErrorText(
              e,
              'Could not delete the campaign. Try again.',
              `${sessionName} was moved to the trash`,
            ),
          },
      );
      return;
    } finally {
      this.busy.set(false);
    }
    this.campaignDeletion.set(null);
    this.logins.update((all) => all.filter((login) => login.sessionId !== sessionId));
    this.notices.info(`Moved ${sessionName} to the trash.`, {
      label: 'Undo',
      run: () => void this.restoreCampaign({ participantId, name: sessionName }),
    });
    this.focusList();
    await this.loadTrash();
  }

  /**
   * Puts the focus on the list, once what had it is gone and any dialog has given it back; not when the user has gone
   * to another page, where a notice's Undo still works.
   */
  private focusList(): void {
    if (this.destroyRef.destroyed) {
      return;
    }
    afterNextRender(() => this.yourGames()?.focusList(), { injector: this.injector });
  }

  /** Restores a campaign from the trash; it is among the user's campaigns again. */
  protected async restoreCampaign(
    campaign: Pick<TrashedCampaign, 'participantId' | 'name'>,
  ): Promise<void> {
    try {
      await firstValueFrom(this.authApi.restoreCampaign(campaign.participantId));
    } catch (e) {
      this.notices.error(
        changeErrorText(
          e,
          `Could not restore ${campaign.name}. Try again.`,
          `${campaign.name} was restored`,
        ),
      );
      return;
    }
    this.notices.success(`Restored ${campaign.name}.`);
    await this.loadLogins();
    this.focusList();
  }

  /** The campaign in the trash asked to be deleted for good, in its dialog; null while none is. */
  protected readonly deletingForGood = signal<{
    campaign: TrashedCampaign;
    error: string | null;
  } | null>(null);
  protected readonly trashedUrl = trashedCampaignUrl;

  protected async deleteCampaignForGood(): Promise<void> {
    const campaign = this.deletingForGood()?.campaign;
    if (!campaign || this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(this.authApi.deleteCampaignForGood(campaign.participantId));
    } catch (e) {
      const error = changeErrorText(
        e,
        'Could not delete the campaign. Try again.',
        `${campaign.name} was deleted`,
      );
      this.deletingForGood.set({ campaign, error });
      return;
    } finally {
      this.busy.set(false);
    }
    this.deletingForGood.set(null);
    this.trash.update((all) => all.filter((c) => c.participantId !== campaign.participantId));
    this.notices.success(`Deleted ${campaign.name} for good.`);
    this.focusList();
  }

  /** Moves a campaign out of the way on the user's home page, or back: a click that a click takes back. */
  protected async archiveCampaign(login: SessionInfo, archived: boolean): Promise<void> {
    try {
      await firstValueFrom(this.authApi.archiveCampaign(login.participantId, archived));
    } catch (e) {
      this.notices.error(
        changeErrorText(
          e,
          `Could not ${archived ? 'archive' : 'move'} ${login.sessionName}. Try again.`,
          `${login.sessionName} was ${archived ? 'archived' : 'moved back'}`,
        ),
      );
      return;
    }
    this.logins.update((all) =>
      all.map((l) => (l.participantId === login.participantId ? { ...l, archived } : l)),
    );
    if (archived) {
      this.notices.info(`Archived ${login.sessionName}, on your list only.`, {
        label: 'Undo',
        run: () => void this.archiveCampaign(login, false),
      });
    } else {
      this.notices.success(`Moved ${login.sessionName} back to your campaigns.`);
    }
    this.focusList();
  }

  /** The campaign being renamed, in its dialog; null while none is. */
  protected readonly renaming = signal<{ login: SessionInfo; error: string | null } | null>(null);

  protected async renameCampaign(name: string): Promise<void> {
    const login = this.renaming()?.login;
    if (!login || this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      const saved = await firstValueFrom(this.authApi.renameCampaign(login.participantId, name));
      // Every place in it: the browser may be in the campaign as somebody else too
      this.logins.update((all) =>
        all.map((l) => (l.sessionId === login.sessionId ? { ...l, sessionName: saved.name } : l)),
      );
      this.renaming.set(null);
    } catch (e) {
      const error = changeErrorText(
        e,
        'Could not rename the campaign. Try again.',
        `${login.sessionName} was renamed`,
      );
      this.renaming.update((open) => open && { ...open, error });
    } finally {
      this.busy.set(false);
    }
  }

  /** The campaign offered to the user that they are asked to become the owner of; null while none is. */
  protected readonly accepting = signal<{ login: SessionInfo; error: string | null } | null>(null);

  protected async acceptCampaign(): Promise<void> {
    const login = this.accepting()?.login;
    if (!login || this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(this.authApi.acceptCampaign(login.participantId));
    } catch (e) {
      const error = changeErrorText(
        e,
        'Could not accept the campaign. Try again.',
        `${login.sessionName} is yours now`,
      );
      this.accepting.update((open) => open && { ...open, error });
      return;
    } finally {
      this.busy.set(false);
    }
    this.accepting.set(null);
    this.notices.success(`${login.sessionName} is yours now.`);
    await this.loadLogins(); // what they may do with it has changed
    this.focusList();
  }

  protected async declineCampaign(login: SessionInfo): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(this.authApi.declineCampaign(login.participantId));
    } catch (e) {
      this.notices.error(
        changeErrorText(e, 'Could not send your answer. Try again.', 'your answer arrived'),
      );
      return;
    } finally {
      this.busy.set(false);
    }
    this.logins.update((all) =>
      all.map((l) => (l.participantId === login.participantId ? { ...l, offered: false } : l)),
    );
    this.notices.info(`You said no to ${login.sessionName}. You are still a Game Master of it.`);
    this.focusList();
  }

  /** The campaign asked to be left, in its dialog; null while none is. */
  protected readonly leaving = signal<{ login: SessionInfo; error: string | null } | null>(null);

  protected async leaveCampaign(): Promise<void> {
    const login = this.leaving()?.login;
    if (!login || this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(this.authApi.leaveCampaign(login.participantId));
    } catch (e) {
      this.leaving.set({
        login,
        error: changeErrorText(
          e,
          'Could not leave the campaign. Try again.',
          `you left ${login.sessionName}`,
        ),
      });
      return;
    } finally {
      this.busy.set(false);
    }
    this.leaving.set(null);
    this.rejoinKeys.forgetSession(login.sessionId);
    this.logins.update((all) => all.filter((l) => l.participantId !== login.participantId));
    this.notices.success(`You left ${login.sessionName}.`);
    this.focusList();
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
  /** Settings opened from here: as for no campaign, whatever this tab was last in (see the settings route). */
  protected readonly settingsParams = { from: 'home' };

  /** Opens Settings, from the account menu. */
  protected openSettings(): void {
    void this.router.navigate(['/settings'], { queryParams: this.settingsParams });
  }

  /** Whether the signed-in user is changing their name, in its dialog. */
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
  /** Whether the server's configuration names the signed-in user a superadmin, whom nobody can delete. */
  protected readonly superadmin = computed(() => this.auth.status()?.role === 'SUPERADMIN');

  /** The build the server runs, last in the account menu; the server tells it only to approved users. */
  protected readonly versionLine = computed(() => {
    const version = this.auth.status()?.version;
    return version ? versionLine(version) : null;
  });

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

  /**
   * Whether the server has said who this visitor is. Until then the Game Master tools offer nothing: neither the create
   * form, which a guest the server asks to sign in could not use, nor the sign-in, which a signed-in user does not need.
   */
  protected readonly statusKnown = computed(() => this.auth.status() !== null);

  /** Whether there is a way to sign in: one the server offers, or a development build's made-up users. */
  protected readonly canSignIn = computed(
    () => this.signInOptions().length > 0 || this.offerDevSignIn(),
  );
  /** Said where hosting needs a sign-in and the server offers none. */
  protected readonly noWayToSignIn =
    'Creating campaigns needs an account, and this server has no way to sign in set up.';

  /** Hosting is blocked until the visitor signs in with an approved account. */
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
          this.signedInName() ? undefined : this.toolDefaults.forNewGuestCampaign(),
        ),
      (info) => info.joinCode,
      'make a campaign',
    );
  }

  protected join(): Promise<void> {
    const code = this.joinCode().trim();
    const key = this.linkKey ?? this.rejoinKeys.get(code)?.rejoinKey ?? null;
    return this.enter(
      () =>
        this.authApi.joinSession(code, this.signedInName() ? null : this.playerName().trim(), key),
      () => code,
      'join',
    );
  }

  private async enter(
    request: () => ReturnType<AuthApiService['me']>,
    joinCodeOf: (info: SessionInfo) => string | null,
    what: string,
  ): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.preloadBoardPage(); // while the server is asked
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
      this.error.set(this.describe(e, what));
    } finally {
      this.busy.set(false);
    }
  }

  /** Why {@code what} ("join") did not work. */
  private describe(e: unknown, what: string): string {
    const failed = apiError(e);
    if (failed?.status === 404) {
      return 'No game found with that invitation code.';
    }
    if (failed?.status === 429) {
      return 'Too many wrong invitation codes. Wait a few minutes, then try again.';
    }
    if (failed?.status === 503) {
      return `You can't ${what} right now: the server has a problem. Try again in a few minutes.`;
    }
    if (failed?.unreachable) {
      return 'Cannot reach the server.';
    }
    return 'Something went wrong. Please try again.';
  }
}
