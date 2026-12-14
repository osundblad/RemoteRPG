import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ClockPie } from './clock-pie';

function render(
  segments: number,
  filled: number,
  pickable = false,
  kind: 'DANGER' | 'PROGRESS' = 'DANGER',
) {
  const fixture = TestBed.createComponent(ClockPie);
  fixture.componentRef.setInput('segments', segments);
  fixture.componentRef.setInput('filled', filled);
  fixture.componentRef.setInput('pickable', pickable);
  fixture.componentRef.setInput('kind', kind);
  fixture.detectChanges();
  const picked: number[] = [];
  fixture.componentInstance.picked.subscribe((n) => picked.push(n));
  const root = fixture.nativeElement as HTMLElement;
  return { fixture, root, picked, wedges: () => [...root.querySelectorAll('path')] };
}

describe('ClockPie', () => {
  it('cuts the circle into its segments, filling as many as are filled', () => {
    const { wedges } = render(6, 2);

    expect(wedges()).toHaveLength(6);
    expect(wedges().map((w) => w.classList.contains('filled'))).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it('is red for a danger and blue for progress', () => {
    expect(render(4, 0).root.classList.contains('progress')).toBe(false);
    expect(render(4, 0, false, 'PROGRESS').root.classList.contains('progress')).toBe(true);
  });

  it('fills up to a segment clicked, and a click on the last filled one empties it again', () => {
    const { wedges, picked } = render(4, 2, true);

    wedges()[3].dispatchEvent(new MouseEvent('click'));
    wedges()[1].dispatchEvent(new MouseEvent('click'));
    wedges()[0].dispatchEvent(new MouseEvent('click'));

    expect(picked).toEqual([4, 1, 1]);
  });

  it('takes no clicks unless it is pickable', () => {
    const { wedges, picked } = render(4, 2);

    wedges()[3].dispatchEvent(new MouseEvent('click'));

    expect(picked).toEqual([]);
    expect(wedges()[3].classList.contains('pickable')).toBe(false);
  });
});
