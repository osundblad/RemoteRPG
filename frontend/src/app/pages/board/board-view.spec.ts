import { Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { BoardView, lazyBoardView } from './board-view';

describe('lazyBoardView', () => {
  it('looks the view up when it is used, so it may be provided after the service asking for it is made', () => {
    // The page provides itself as the view once it is made, after the services it makes.
    const page: { view?: BoardView } = {};
    const injector = Injector.create({
      providers: [{ provide: BoardView, useFactory: () => page.view }],
      parent: TestBed.inject(Injector),
    });
    const get = runInInjectionContext(injector, () => lazyBoardView());

    page.view = { viewCenter: () => ({ x: 1, y: 2 }) } as BoardView;

    expect(get().viewCenter()).toEqual({ x: 1, y: 2 });
  });
});
