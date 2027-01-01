import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SteadyDoubleClick } from './steady-double-click';

@Component({
  imports: [SteadyDoubleClick],
  template: `
    <button class="row" (appSteadyDoubleClick)="centered = centered + 1"><span>Ari</span></button>
    <button class="trash" (click)="trashed = trashed + 1">Delete</button>
  `,
})
class List {
  centered = 0;
  trashed = 0;
}

describe('SteadyDoubleClick', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<List>>;
  let list: List;
  let row: HTMLElement;
  let trash: HTMLElement;

  beforeEach(() => {
    fixture = TestBed.createComponent(List);
    fixture.detectChanges();
    list = fixture.componentInstance;
    document.body.append(fixture.nativeElement);
    row = fixture.nativeElement.querySelector('.row');
    trash = fixture.nativeElement.querySelector('.trash');
  });

  afterEach(() => fixture.nativeElement.remove());

  function send(on: HTMLElement, type: string, detail: number, button = 0): MouseEvent {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, detail, button });
    on.dispatchEvent(event);
    return event;
  }

  /** A press and its click as the browser sends them; {@code count} is which click in a row it is. */
  function click(on: HTMLElement, count: number): MouseEvent {
    const press = send(on, 'mousedown', count);
    send(on, 'click', count);
    if (count === 2) {
      send(on, 'dblclick', count);
    }
    return press;
  }

  it('counts a double-click on the button once', () => {
    click(row, 1);
    click(row.querySelector('span')!, 2);
    expect(list.centered).toBe(1);
  });

  it('takes the second click from what came under the pointer', () => {
    click(row, 1);
    const press = click(trash, 2);
    expect(list).toMatchObject({ centered: 1, trashed: 0 });
    expect(press.defaultPrevented).toBe(true); // no focus there either
  });

  it('leaves the clicks after it alone', () => {
    click(row, 1);
    click(trash, 2);
    click(trash, 1);
    expect(list).toMatchObject({ centered: 1, trashed: 1 });
  });

  it('leaves a click of its own elsewhere alone, and a double-click begun there', () => {
    click(row, 1);
    click(trash, 1);
    click(trash, 2);
    expect(list).toMatchObject({ centered: 0, trashed: 2 });
  });

  it('leaves a press of another mouse button alone', () => {
    click(row, 1);
    expect(send(trash, 'mousedown', 2, 2).defaultPrevented).toBe(false);
    expect(list.centered).toBe(0);
  });

  it('leaves a press with Ctrl alone, which opens a menu on a Mac and ends without a click', () => {
    click(row, 1);
    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      detail: 2,
      ctrlKey: true,
    });
    trash.dispatchEvent(press);
    send(trash, 'click', 0);
    expect(press.defaultPrevented).toBe(false);
    expect(list).toMatchObject({ centered: 0, trashed: 1 });
  });

  it('waits for nothing after a click by the keyboard', () => {
    send(row, 'click', 0);
    click(trash, 2);
    expect(list).toMatchObject({ centered: 0, trashed: 1 });
  });

  it('forgets a second press that ended without a click', () => {
    click(row, 1);
    send(trash, 'mousedown', 2);
    click(trash, 1);
    expect(list).toMatchObject({ centered: 0, trashed: 1 });
  });

  it('leaves a click by the keyboard alone after a second press that ended without a click', () => {
    click(row, 1);
    send(trash, 'mousedown', 2);
    send(trash, 'click', 0);
    expect(list).toMatchObject({ centered: 0, trashed: 1 });
  });

  it('stops listening once the button is gone', () => {
    click(row, 1);
    fixture.destroy();
    document.body.append(trash);
    expect(send(trash, 'mousedown', 2).defaultPrevented).toBe(false);
    trash.remove();
  });
});
