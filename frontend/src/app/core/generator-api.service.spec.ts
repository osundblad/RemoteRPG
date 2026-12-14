import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { GeneratorApiService } from './generator-api.service';
import { RandomTable } from './generator-models';

function setup() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  return { api: TestBed.inject(GeneratorApiService), http: TestBed.inject(HttpTestingController) };
}

describe('GeneratorApiService', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('puts the names of tables and forms into their addresses encoded, slashes and all', () => {
    const { api, http } = setup();

    api.table('p1', 'Towns/North coast').subscribe();
    api.saveTable('p1', 'Loot & gold', { name: 'Loot & gold' } as RandomTable).subscribe();
    api.deleteTable('p1', 'Old?').subscribe();
    api.form('p1', 'NPC #2').subscribe();
    api.saveForm('p1', 'NPC', 'Villager', 'Name: $[names]').subscribe();
    api.deleteForm('p1', 'a b').subscribe();
    api.rollForm('p1', 'NPC', 3).subscribe();

    const calls = [
      ['GET', '/api/generator/projects/p1/tables/Towns%2FNorth%20coast', null],
      ['PUT', '/api/generator/projects/p1/tables/Loot%20%26%20gold', { name: 'Loot & gold' }],
      ['DELETE', '/api/generator/projects/p1/tables/Old%3F', null],
      ['GET', '/api/generator/projects/p1/forms/NPC%20%232', null],
      [
        'PUT',
        '/api/generator/projects/p1/forms/NPC',
        { name: 'Villager', content: 'Name: $[names]' },
      ],
      ['DELETE', '/api/generator/projects/p1/forms/a%20b', null],
      ['POST', '/api/generator/projects/p1/forms/NPC/roll', { times: 3 }],
    ];
    for (const [method, url, body] of calls) {
      const request = http.expectOne(url as string);
      expect([request.request.method, request.request.body]).toEqual([method, body]);
      request.flush(null);
    }
  });

  it('uploads files with the kind chosen for each, replacing what is there when asked', () => {
    const { api, http } = setup();
    const towns = new File(['{}'], 'towns.json');
    const npc = new File(['Name'], 'npc.txt');
    const notes = new File(['x'], 'notes.md');

    api
      .upload('p1', [towns, npc, notes], true, {
        'npc.txt': 'FORM',
        'notes.md': 'SKIP',
        'towns.json': 'TABLE',
      })
      .subscribe();

    const request = http.expectOne((r) => r.url === '/api/generator/projects/p1/tables/upload');
    const body = request.request.body as FormData;
    expect(request.request.params.get('replace')).toBe('true');
    expect((body.getAll('files') as File[]).map((f) => f.name)).toEqual([
      'towns.json',
      'npc.txt',
      'notes.md',
    ]);
    expect(body.getAll('formFiles')).toEqual(['npc.txt']);
    expect(body.getAll('skipFiles')).toEqual(['notes.md']);
    expect(body.getAll('tableFiles')).toEqual(['towns.json']);
    request.flush({});
  });

  it('searches the public projects, rolls a table with its parameters and variables, and adds samples', () => {
    const { api, http } = setup();

    api.tableVariables('p1', 'å b').subscribe();
    api.searchPublic('elf names').subscribe();
    api.roll('p1', 'Names', 5, ['race:elf'], 'sto=12').subscribe();
    api.addSamples('p1', 'Fantasy').subscribe();

    http.expectOne('/api/generator/projects/p1/tables/%C3%A5%20b/variables').flush([]);
    const search = http.expectOne((r) => r.url === '/api/generator/projects/public');
    expect(search.request.params.get('q')).toBe('elf names');
    search.flush([]);
    expect(http.expectOne('/api/generator/projects/p1/roll').request.body).toEqual({
      table: 'Names',
      times: 5,
      parameters: ['race:elf'],
      variables: 'sto=12',
    });
    expect(http.expectOne('/api/generator/projects/p1/samples').request.body).toEqual({
      name: 'Fantasy',
    });
  });

  it("reads the texts a project's tables and forms are found by", () => {
    const { api, http } = setup();
    let texts: unknown;
    api.texts('p1').subscribe((t) => (texts = t));
    const request = http.expectOne('/api/generator/projects/p1/texts');
    expect(request.request.method).toBe('GET');
    request.flush({ tables: { paths: 'turns left' }, forms: { 'orc.yaml': 'type: NPC' } });
    expect(texts).toEqual({ tables: { paths: 'turns left' }, forms: { 'orc.yaml': 'type: NPC' } });
  });
});
