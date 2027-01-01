import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { PictureQuestion, PictureQuestions } from './pictures/picture-question';
import { LIBRARY_TAB } from './core/library-tab';
import { LimitsService } from './core/limits';
import { TOKEN_MAKER_TAB } from './core/token-maker-tab';
import { ConfirmService } from './ui/confirm';
import { NoticeService } from './ui/notices';

@Component({ template: '' })
class Page {}

describe('App', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks the server for its limits as it starts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => Response.json(url === '/api/limits' ? { mapSquares: 120 } : [])),
    );
    TestBed.configureTestingModule({ providers: [provideRouter([])] });

    TestBed.createComponent(App);

    await vi.waitFor(() => expect(TestBed.inject(LimitsService).limits().mapSquares).toBe(120));
  });

  describe('in a tab a page was opened in by its name', () => {
    /** The app in a tab of that name, sent to the address; what the tab is called then. */
    const nameAfter = async (name: string, ...addresses: string[]) => {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([
            { path: '', component: Page },
            { path: 'library', component: Page },
            { path: 'tokens', component: Page },
            // As the library sends whoever is no longer signed in to the home page.
            { path: 'refused', redirectTo: '' },
          ]),
        ],
      });
      window.name = name;
      try {
        const fixture = TestBed.createComponent(App);
        for (const address of addresses) {
          await TestBed.inject(Router).navigateByUrl(address);
        }
        fixture.destroy();
        return window.name;
      } finally {
        window.name = '';
      }
    };

    it.each([
      ['the library', ['/library'], LIBRARY_TAB],
      ['the library with parameters', ['/library?a=b'], LIBRARY_TAB],
      ['the home page, sent there', ['/refused'], ''],
      ['another page after the library', ['/library', '/tokens'], ''],
    ])('showing %s, the tab is called right for links to the library', async (_, to, after) => {
      expect(await nameAfter(LIBRARY_TAB, ...to)).toBe(after);
    });

    it.each([
      ['the token maker', ['/tokens'], `${TOKEN_MAKER_TAB}p1`],
      ['another page after the token maker', ['/tokens', '/library'], ''],
    ])('showing %s, the tab is called right for links to the token maker', async (_, to, after) => {
      expect(await nameAfter(`${TOKEN_MAKER_TAB}p1`, ...to)).toBe(after);
    });

    it('leaves a tab of another name its name', async () => {
      expect(await nameAfter('another', '/tokens')).toBe('another');
    });
  });

  it('shows the questions pages ask through the ConfirmService, over any page', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[role=dialog]')).toBeNull();

    const answer = TestBed.inject(ConfirmService).ask({
      heading: 'Leave without saving the changes?',
      message: 'What is not saved on this page is lost.',
      confirmLabel: 'Leave',
    });
    fixture.detectChanges();
    expect(root.querySelector('[role=dialog] h2')?.textContent).toBe(
      'Leave without saving the changes?',
    );

    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Leave')!.click();
    fixture.detectChanges();
    await expect(answer).resolves.toBe(true);
    expect(root.querySelector('[role=dialog]')).toBeNull();
  });

  it('shows the picture tool for a picture chosen for upload, a new one for each', () => {
    let made = 0;
    @Component({
      selector: 'app-tool-stub',
      template: '{{ question().type }} in tool {{ number }}',
    })
    class ToolStub {
      readonly question = input.required<PictureQuestion>();
      protected readonly number = ++made;
    }
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(App);
    const questions = TestBed.inject(PictureQuestions);
    const shown = () => {
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('app-tool-stub')?.textContent;
    };
    expect(shown()).toBeUndefined();
    void questions.ask(ToolStub, { type: 'TOKEN' } as PictureQuestion);
    expect(shown()).toBe('TOKEN in tool 1');
    questions.answer(null);
    void questions.ask(ToolStub, { type: 'BACKGROUND' } as PictureQuestion);
    expect(shown()).toBe('BACKGROUND in tool 2');
    questions.answer(null);
    expect(shown()).toBeUndefined();
  });

  it('shows the notices pages tell through the NoticeService, over any page', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    TestBed.inject(NoticeService).success('Deleted 5 pictures.');
    fixture.detectChanges();

    expect(root.querySelector('app-notice-host [role=status]')?.textContent?.trim()).toBe(
      'Deleted 5 pictures.',
    );
    TestBed.inject(NoticeService).clear();
  });

  it("keeps the browser's menu shut on the app while it runs, but in text fields", () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const field = document.createElement('input');
    document.body.append(field);
    const rightClick = (target: Element) => {
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      target.dispatchEvent(menu);
      return menu.defaultPrevented;
    };

    expect(rightClick(fixture.nativeElement as HTMLElement)).toBe(true);
    expect(rightClick(field)).toBe(false);
    fixture.destroy();
    expect(rightClick(document.body)).toBe(false);
    field.remove();
  });
});
