import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { helpGuide } from '../markdown-guide';
import { GUIDE_STYLES, PICTURE_STYLES } from '../page-styles';
import { SupportNav } from '../support-nav';
import {
  childrenOf,
  GUIDE_GROUPS,
  guideById,
  guideHref,
  guideLink,
  nextOf,
  previousOf,
  stepOf,
} from './guide-list';

/**
 * One step-by-step guide (`#/guide/first-game`): its place in the suggested order, the guide to follow before it, its
 * text (from guides/, as the help shows USAGE.md), what it opens up, and the guides before and after it, or for one
 * outside the order (the players') the way back to all the guides. An unknown name leads back to them too.
 */
@Component({
  selector: 'app-guide-page',
  imports: [SupportNav],
  template: `
    <main #top class="page">
      <app-support-nav />
      <nav class="trail" aria-label="Step-by-step guides">
        <a href="#/guide">All step-by-step guides</a>
        @if (step(); as step) {
          <span>{{ step }}</span>
        }
      </nav>
      @if (entry(); as guide) {
        @if (parent(); as parent) {
          <p class="before">
            Before you start: <a [href]="href(parent.id)">{{ parent.title }}</a>
          </p>
        }
        <article class="guide" [innerHTML]="html()"></article>
        @if (guide.milestone || opens().length) {
          <section class="after" aria-labelledby="after-heading">
            <h2 id="after-heading">What comes next</h2>
            @if (guide.milestone) {
              <p class="milestone">★ {{ guide.milestone }}.</p>
            }
            <p>Once this works, these guides build on it:</p>
            @for (group of opens(); track group.id) {
              @if (opens().length > 1) {
                <h3>{{ group.title }}</h3>
              }
              <ul>
                @for (other of group.guides; track other.id) {
                  <li>
                    <a [href]="href(other.id)">{{ other.title }}</a>
                  </li>
                }
              </ul>
            }
          </section>
        }
        <nav class="pager" aria-label="Previous and next guide">
          @if (previous(); as previous) {
            <a class="previous" [href]="href(previous.id)">← Previous: {{ previous.title }}</a>
          }
          @if (next(); as next) {
            <a class="next" [href]="href(next.id)"
              >Next in the suggested order: {{ next.title }} →</a
            >
          } @else {
            <a class="next" href="#/guide">All step-by-step guides</a>
          }
        </nav>
      } @else {
        <h1>No such guide</h1>
        <p>
          There is no guide by that name. <a href="#/guide">All step-by-step guides</a> lists them.
        </p>
      }
      <app-support-nav end>
        @if (entry()) {
          <p class="unclear">
            Was something unclear or missing?
            <a href="#/feedback" aria-label="Tell me what was unclear or missing">Tell me</a>
          </p>
        }
      </app-support-nav>
    </main>
  `,
  styles: [
    GUIDE_STYLES,
    PICTURE_STYLES,
    `
      main {
        --page-width: 56rem;
        line-height: 1.5;
      }
      .trail {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: var(--space-sm);
        font-size: var(--text-sm);
        color: var(--muted);
      }
      .unclear {
        margin: 0 auto 0 0;
        color: var(--muted);
      }
      .before {
        margin-top: var(--space-lg);
        padding: var(--space-sm) var(--space-md);
        border-left: 3px solid var(--accent);
        background: var(--panel);
      }
      .milestone {
        font-weight: 600;
        color: var(--gold);
      }
      .after h3 {
        margin: var(--space-md) 0 0;
        font-size: 1em;
      }
      .after ul {
        margin-top: var(--space-xs);
      }
      .after h2 {
        margin-top: 2.5rem;
        padding-bottom: var(--space-xs);
        border-bottom: 1px solid var(--border);
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: var(--space-md);
        margin-top: var(--space-xl);
        padding-top: var(--space-md);
        border-top: 1px solid var(--border);
      }
      .next {
        margin-left: auto;
      }
    `,
  ],
})
export class GuidePage {
  /** The guide's name, from the address (`guide/:name`). */
  readonly name = input<string>();

  protected readonly entry = computed(() => guideById(this.name()));
  /** Sanitized by usageHtml; helpGuide only adds addresses, boxes and attributes to it. */
  protected readonly html = computed(() => {
    const markdown = this.entry()?.markdown;
    return markdown
      ? this.sanitizer.bypassSecurityTrustHtml(helpGuide(markdown, guideLink).html)
      : null;
  });
  protected readonly step = computed(() => stepOf(this.entry()?.id ?? ''));
  protected readonly parent = computed(() => guideById(this.entry()?.parent));
  /** The guides that need this one, in their groups. */
  protected readonly opens = computed(() => {
    const id = this.entry()?.id;
    const children = id ? childrenOf(id) : [];
    return GUIDE_GROUPS.map((group) => ({
      ...group,
      guides: children.filter((child) => child.group === group.id),
    })).filter((group) => group.guides.length);
  });
  protected readonly previous = computed(() => previousOf(this.entry()?.id ?? ''));
  protected readonly next = computed(() => nextOf(this.entry()?.id ?? ''));
  protected readonly href = guideHref;

  private readonly sanitizer = inject(DomSanitizer);
  private readonly top = viewChild.required<ElementRef<HTMLElement>>('top');

  constructor() {
    // Each guide is a page of its own (the route makes a new one per name): it opens at its top, not where the last
    // one was left, at its Next.
    afterNextRender(() => {
      const top = this.top().nativeElement;
      if (typeof top.scrollIntoView === 'function') {
        top.scrollIntoView();
      }
    });
  }
}
