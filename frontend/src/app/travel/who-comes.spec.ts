import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { travelParty } from '../../testing/travel-map';
import type { Token } from '../core/models';
import { BoardJourney } from '../pages/board/board-journey';
import { AddFromPartiesDialog } from './add-from-parties-dialog';
import type { GoingAlong } from './going-along';
import { WhoComes } from './who-comes';

const people = (type: 'PC' | 'NPC', ...names: string[]) =>
  names.map((label) => ({ id: label, label, type }) as Token);
const party = travelParty({ hex: 0 });
const patrol = travelParty({ id: 'patrol', kind: 'NPC', name: 'Orc patrol', hex: 0 });
const company: GoingAlong = { party, people: people('PC', 'Ari', 'Bo', 'Tor'), of: 3, lights: 0 };
const orcs: GoingAlong = {
  party: patrol,
  people: people('NPC', 'Orc 1', 'Orc 2'),
  of: 3,
  lights: 0,
};

@Component({
  imports: [WhoComes],
  template: '<app-who-comes [mapId]="mapId()" departure="MET" />',
})
class Host {
  readonly mapId = signal('m2');
  readonly who = viewChild.required(WhoComes);
}

function setup(start: GoingAlong[]) {
  const along = signal(start);
  const journey = { goingAlong: vi.fn(() => along()), addHere: vi.fn() };
  TestBed.configureTestingModule({ providers: [{ provide: BoardJourney, useValue: journey }] });
  return { along, journey };
}

function shown(start: GoingAlong[]) {
  const all = setup(start);
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const labels = () => [...host.querySelectorAll('label')];
  return {
    ...{ ...all, fixture, labels },
    texts: () => labels().map((label) => label.textContent!.trim()),
    boxes: () => [...host.querySelectorAll('input')],
    ids: () => fixture.componentInstance.who().tokenIds(),
  };
}

describe('WhoComes', () => {
  it('has the party ticked and the patrol not, and says who is left out', () => {
    const { texts, boxes, ids, labels, journey } = shown([company, orcs]);
    expect(journey.goingAlong).toHaveBeenCalledWith('m2', 'MET', null);
    expect(texts()).toEqual(['Add Ari, Bo and Tor to the map', 'Add Orc patrol (2 of 3), hidden']);
    expect(boxes().map(({ checked }) => checked)).toEqual([true, false]);
    expect(ids()).toEqual(['Ari', 'Bo', 'Tor']);
    expect(labels()[0].title).toBe('');
    expect(labels()[1].title).toContain('hidden from the players');
    expect(labels()[1].title).toContain('0 hit points');
  });

  it('keeps what was ticked as somebody falls, but not for another map', () => {
    const { boxes, ids, along, fixture } = shown([company, orcs]);
    boxes().forEach((box) => box.click());
    expect(ids()).toEqual(['Orc 1', 'Orc 2']);
    along.set([company, { ...orcs, people: orcs.people.slice(1) }]);
    fixture.detectChanges();
    expect(ids()).toEqual(['Orc 2']);
    fixture.componentInstance.mapId.set('m3');
    fixture.detectChanges();
    expect(ids()).toEqual(['Ari', 'Bo', 'Tor']);
  });

  it('names every PC of a large party, as the players see them arrive, and counts its NPCs', () => {
    const pcs = people('PC', 'A', 'B', 'C', 'D', 'E', 'F');
    const all = [...pcs, ...people('NPC', 'Guide', 'Guard')];
    expect(shown([{ party, people: all, of: 8, lights: 0 }]).texts()).toEqual([
      'Add A, B, C, D, E, F and 2 NPCs to the map',
    ]);
  });

  it('says when somebody hidden brings a light that the players may see', () => {
    expect(shown([{ ...orcs, lights: 1 }]).texts()).toEqual([
      'Add Orc patrol (2 of 3), hidden, but 1 with a light the players may see',
    ]);
  });
});

describe('AddFromPartiesDialog', () => {
  it('adds those ticked to the map shown, and closes', () => {
    const { journey } = setup([company, orcs]);
    const fixture = TestBed.createComponent(AddFromPartiesDialog);
    fixture.componentRef.setInput('mapId', 'm2');
    fixture.detectChanges();
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    const host = fixture.nativeElement as HTMLElement;
    const add = host.querySelector<HTMLButtonElement>('button.primary')!;
    expect(journey.goingAlong).toHaveBeenCalledWith('m2', 'LATER', null);
    expect(add.textContent!.trim()).toBe('Add 3');
    const [box] = host.querySelectorAll('input');
    box.click();
    fixture.detectChanges();
    expect(add.disabled).toBe(true);
    box.click();
    fixture.detectChanges();
    add.click();
    expect(journey.addHere).toHaveBeenCalledExactlyOnceWith(['Ari', 'Bo', 'Tor']);
    expect(closed).toHaveBeenCalledOnce();
  });
});
