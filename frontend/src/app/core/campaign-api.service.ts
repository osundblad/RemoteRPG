import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import {
  AddedThing,
  BoardSnapshot,
  CampaignSkill,
  CampaignStat,
  CampaignState,
  CampaignTableProject,
  Creature,
  CreatureChanges,
  CreatureRoll,
  DerivedValue,
  DiscordOptions,
  DiscordPostResult,
  DiscordSettings,
  Distances,
  Gear,
  ResourcesRequest,
  AddedHitLocationTables,
  HitLocationTable,
  HitPoints,
  ImageInfo,
  ImageType,
  InitiativeRules,
  TableForm,
  TestRules,
  MapState,
  Roll,
  SheetField,
  SheetLayouts,
  SheetLayoutSource,
  StatModifierStyle,
  VttDocument,
  VttImported,
  VttImportOptions,
} from './models';
import { tabQuery } from './api-urls';

/**
 * REST API of a campaign: its members and join code, its board and images, maps' pictures and files (Universal VTT,
 * our own, a zip of objects), and the GM's settings (states, hit points, initiative, stats, skills, gear, sheet layouts).
 */
@Injectable({ providedIn: 'root' })
export class CampaignApiService {
  private readonly http = inject(HttpClient);

  /** GM: adds a user who has signed in, by email, as a player. */
  addMember(sessionId: string, email: string): Observable<void> {
    return this.http.post<void>(`/api/sessions/${sessionId}/members`, { email });
  }

  /** GM: a new join code; the old one no longer lets anyone join. */
  newJoinCode(sessionId: string): Observable<{ joinCode: string }> {
    return this.http.post<{ joinCode: string }>(`/api/sessions/${sessionId}/join-code`, {});
  }

  /** The campaign's images of one type, for choosing an existing background for a map or a picture for a token. */
  sessionImages(sessionId: string, type: ImageType): Observable<ImageInfo[]> {
    return this.http.get<ImageInfo[]>(`/api/sessions/${sessionId}/images?type=${type}`);
  }

  /**
   * GM only: a map as the players would get it with one more PC at (x, y), for the player view's preview PC.
   * Nothing is saved.
   */
  previewMap(sessionId: string, mapId: string, x: number, y: number): Observable<MapState> {
    return this.http.get<MapState>(`/api/sessions/${sessionId}/maps/${mapId}/preview`, {
      params: { x: String(Math.round(x)), y: String(Math.round(y)) },
    });
  }

  /**
   * The board; with {@code asPlayers} the GM gets exactly what the players get, and the map {@code besides} as they
   * would get it if it is hidden from them.
   */
  board(
    sessionId: string,
    asPlayers = false,
    besides: string | null = null,
  ): Observable<BoardSnapshot> {
    return this.http.get<BoardSnapshot>(`/api/sessions/${sessionId}/board`, {
      params: asPlayers ? { view: 'players', ...(besides ? { map: besides } : {}) } : {},
    });
  }

  /**
   * The board's dice log as the viewer gets it (the GM as the players with {@code asPlayers}), oldest first: asked for
   * again when a log is deleted or put back.
   */
  rolls(sessionId: string, asPlayers: boolean): Observable<Roll[]> {
    return this.http.get<Roll[]>(`/api/sessions/${encodeURIComponent(sessionId)}/rolls`, {
      params: asPlayers ? { view: 'players' } : {},
    });
  }

  uploadImage(
    sessionId: string,
    file: File,
    type: ImageType = 'TOKEN',
  ): Observable<{ imageId: string }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ imageId: string }>(
      `/api/sessions/${sessionId}/images?type=${type}`,
      body,
    );
  }

  /** GM: the campaign's picture of a floor texture of the app's own ({@code builtin}): the one it has, or else this. */
  uploadFloorTexture(
    sessionId: string,
    file: File,
    builtin: string,
  ): Observable<{ imageId: string }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ imageId: string }>(
      `/api/sessions/${sessionId}/images/floor-texture`,
      body,
      { params: { builtin } },
    );
  }

  /** GM only: deletes one of the campaign's own floor textures; refused while a floor has it. */
  deleteFloorTexture(sessionId: string, imageId: string): Observable<void> {
    return this.http.delete<void>(`/api/sessions/${sessionId}/floor-textures/${imageId}`);
  }

  /**
   * GM: imports an objects zip from the object generator page onto the map, the objects placed hidden around
   * ({@code x}, {@code y}) in board pixels, or from there as their top left corner ({@code fromCorner}). Returns how
   * many were added, and each one's id and place; they arrive over the board's connection.
   */
  importObjects(
    sessionId: string,
    mapId: string,
    file: File,
    x: number,
    y: number,
    fromCorner = false,
  ): Observable<{ added: number; objects: AddedThing[] }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ added: number; objects: AddedThing[] }>(
      `/api/sessions/${sessionId}/maps/${mapId}/objects/import`,
      body,
      {
        params: {
          x: String(Math.round(x)),
          y: String(Math.round(y)),
          ...(fromCorner ? { fromCorner: 'true' } : {}),
        },
      },
    );
  }

  /**
   * GM: a new map, hidden from the players and named after the file, made of a Universal VTT file (dd2vtt, or a zip
   * with one): its picture, size, walls and doors; all or nothing. They arrive over the board's connection; the answer
   * has the new map's id and says how much there was.
   */
  importVttAsNewMap(
    sessionId: string,
    file: File,
    options: VttImportOptions,
  ): Observable<{ mapId: string; imported: VttImported }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ mapId: string; imported: VttImported }>(
      `/api/sessions/${sessionId}/maps/vtt/import`,
      body,
      { params: { ...options } },
    );
  }

  /** GM: the map as a file of our own, with the NPCs and PCs on it (without their sheets) as asked for. */
  exportMap(sessionId: string, mapId: string, npcs: boolean, pcs: boolean): Observable<Blob> {
    return this.http.get(`/api/sessions/${sessionId}/maps/${mapId}/export`, {
      params: { npcs, pcs },
      responseType: 'blob',
    });
  }

  /** GM: the map for a Universal VTT file, with what belongs to hidden objects as asked for. */
  exportVtt(sessionId: string, mapId: string, hidden: boolean): Observable<VttDocument> {
    return this.http.get<VttDocument>(`/api/sessions/${sessionId}/maps/${mapId}/vtt/export`, {
      params: { hidden },
    });
  }

  /** GM: adds the map of a file of our own to the campaign, hidden from the players. */
  importMap(sessionId: string, file: File): Observable<{ mapId: string }> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ mapId: string }>(`/api/sessions/${sessionId}/maps/import`, body);
  }

  /** A map's background design as the server keeps it (GM only); null when it has none. */
  backgroundDesign(
    sessionId: string,
    mapId: string,
  ): Observable<{ imageId: string | null; design: unknown } | null> {
    return this.http.get<{ imageId: string | null; design: unknown } | null>(
      `/api/sessions/${sessionId}/maps/${mapId}/background-design`,
    );
  }

  /** Keeps a background design as the map's, with the picture made from it (GM only). */
  saveBackgroundDesign(
    sessionId: string,
    mapId: string,
    imageId: string | null,
    design: unknown,
  ): Observable<void> {
    return this.http.put<void>(`/api/sessions/${sessionId}/maps/${mapId}/background-design`, {
      imageId,
      design,
    });
  }

  /** Makes the picture the map's; with an undo id, the GM can put back the picture before and the board. */
  setMapImage(
    sessionId: string,
    mapId: string,
    imageId: string,
    width: number,
    height: number,
    undoId?: string,
  ): Observable<void> {
    return this.http.put<void>(`/api/sessions/${sessionId}/maps/${mapId}/image`, {
      imageId,
      width,
      height,
      ...(undoId ? { undoId } : {}),
    });
  }

  /** Removes the map's picture; with an undo id, the GM can put it back. */
  clearMapImage(sessionId: string, mapId: string, undoId?: string): Observable<void> {
    return this.http.delete<void>(`/api/sessions/${sessionId}/maps/${mapId}/image`, {
      params: undoId ? { undoId } : {},
    });
  }

  /** An image's bytes, or with {@code size} a small copy for lists (its shorter side about that many pixels). */
  imageUrl(sessionId: string, imageId: string, size?: number): string {
    return `/api/sessions/${sessionId}/images/${imageId}${tabQuery(size)}`;
  }

  /** GM: renames the campaign and returns the name as stored. */
  renameSession(sessionId: string, name: string): Observable<{ name: string }> {
    return this.http.put<{ name: string }>(`/api/sessions/${sessionId}/name`, { name });
  }

  /** GM: saves the campaign's whole list of PC/NPC states, in order, and returns it as stored. */
  saveCampaignStates(sessionId: string, states: CampaignState[]): Observable<CampaignState[]> {
    return this.http.put<CampaignState[]>(`/api/sessions/${sessionId}/states`, { states });
  }

  saveHitPoints(sessionId: string, hitPoints: HitPoints): Observable<HitPoints> {
    return this.http.put<HitPoints>(`/api/sessions/${sessionId}/hit-points`, hitPoints);
  }

  /**
   * GM: adds hit location tables to the campaign after its others, each unless it has one of the name already (ignoring
   * case), and while it has room; everybody gets its settings again when one was added.
   */
  addHitLocationTables(
    sessionId: string,
    tables: HitLocationTable[],
  ): Observable<AddedHitLocationTables> {
    return this.http.post<AddedHitLocationTables>(`/api/sessions/${sessionId}/hit-points/tables`, {
      tables,
    });
  }

  /**
   * GM: saves how long the campaign's squares are and how diagonals count, and returns them as stored, the defaults
   * filled in.
   */
  saveDistances(sessionId: string, distances: Distances): Observable<Distances> {
    return this.http
      .put<{ distances: Distances }>(`/api/sessions/${sessionId}/distances`, { distances })
      .pipe(map((saved) => saved.distances));
  }

  /** GM: saves how the campaign's tests are rolled and judged, and returns them as stored, the defaults filled in. */
  saveTests(sessionId: string, tests: TestRules): Observable<TestRules> {
    return this.http
      .put<{ tests: TestRules }>(`/api/sessions/${sessionId}/tests`, { tests })
      .pipe(map((saved) => saved.tests));
  }

  /**
   * GM: saves how the campaign's fights decide who acts when, or (null) that it does not use initiative, and returns
   * the rules as stored, with the defaults filled in.
   */
  saveInitiative(
    sessionId: string,
    initiative: InitiativeRules | null,
  ): Observable<InitiativeRules | null> {
    return this.http
      .put<{
        initiative: InitiativeRules | null;
      }>(`/api/sessions/${sessionId}/initiative`, { initiative })
      .pipe(map((saved) => saved.initiative ?? null));
  }

  /**
   * GM: makes one of the campaign's images its picture, shown on the home page of everybody in it, or (null) takes it
   * away; returns it as stored.
   */
  saveCampaignPicture(sessionId: string, imageId: string | null): Observable<string | null> {
    return this.http
      .put<{ imageId: string | null }>(`/api/sessions/${sessionId}/picture`, { imageId })
      .pipe(map((saved) => saved.imageId ?? null));
  }

  /** GM: the campaign's stats, with how many sheets have a value for each, by stat id. */
  campaignStats(
    sessionId: string,
  ): Observable<{ stats: CampaignStat[]; sheetCounts: Record<string, number> }> {
    return this.http.get<{ stats: CampaignStat[]; sheetCounts: Record<string, number> }>(
      `/api/sessions/${sessionId}/stats`,
    );
  }

  /**
   * GM: saves the campaign's whole list of stats, in order, and returns it as stored. {@code statModifierStyle}
   * undefined leaves it as it is, {@code derivedValues} undefined them and the tables projects they roll on
   * ({@code tablesProjectIds}, in order, saved with them), and {@code fields} undefined the attributes.
   */
  saveCampaignStats(
    sessionId: string,
    stats: CampaignStat[],
    statModifierStyle?: StatModifierStyle,
    derivedValues?: DerivedValue[],
    tablesProjectIds?: string[],
    fields?: SheetField[],
  ): Observable<CampaignStat[]> {
    return this.http.put<CampaignStat[]>(`/api/sessions/${sessionId}/stats`, {
      stats,
      statModifierStyle,
      derivedValues,
      tablesProjectIds,
      fields,
    });
  }

  /** {@code trackExperience} undefined leaves it as it is. */
  saveCampaignSkills(
    sessionId: string,
    skills: CampaignSkill[],
    trackExperience?: boolean,
  ): Observable<CampaignSkill[]> {
    return this.http.put<CampaignSkill[]>(`/api/sessions/${sessionId}/skills`, {
      skills,
      trackExperience,
    });
  }

  /** GM: the layouts of the signed-in GM's other campaigns, to copy one from. */
  otherSheetLayouts(sessionId: string): Observable<SheetLayoutSource[]> {
    return this.http.get<SheetLayoutSource[]>(`/api/sessions/${sessionId}/sheet-layout/others`);
  }

  /** GM: saves how the campaign's sheets are laid out, the full sheet and the panel; answers with them as stored. */
  saveSheetLayouts(sessionId: string, layouts: SheetLayouts): Observable<SheetLayouts> {
    return this.http
      .put<SheetLayouts>(`/api/sessions/${sessionId}/sheet-layout`, layouts)
      .pipe(
        map((saved) => ({ layout: saved.layout ?? null, panelLayout: saved.panelLayout ?? null })),
      );
  }

  /** GM: saves the campaign's resources and rests, in order; the board event brings them back as stored. */
  saveResources(sessionId: string, request: ResourcesRequest): Observable<void> {
    return this.http.put<void>(`/api/sessions/${sessionId}/resources`, request);
  }

  /** GM: saves the campaign's whole library of gear, in order, and returns it as stored. */
  saveCampaignGear(sessionId: string, gear: Gear[]): Observable<Gear[]> {
    return this.http.put<Gear[]>(`/api/sessions/${sessionId}/gear`, { gear });
  }

  /**
   * GM: the campaign's creature library, by name, as the server sends it (see {@code creatureFrom}, which the
   * library maps them with, outside the code every page loads).
   */
  creatures(sessionId: string): Observable<Creature[]> {
    return this.http.get<Creature[]>(`/api/sessions/${sessionId}/creatures`);
  }

  /** GM: adds, changes and removes creatures of the library, and returns the library as stored. */
  saveCreatures(sessionId: string, changes: CreatureChanges): Observable<Creature[]> {
    return this.http.put<Creature[]>(`/api/sessions/${sessionId}/creatures`, changes);
  }

  /** GM: the table projects linked to the campaign, in order, with their tables' names and their forms. */
  tableProjects(sessionId: string): Observable<CampaignTableProject[]> {
    return this.http.get<CampaignTableProject[]>(`/api/sessions/${sessionId}/table-projects`);
  }

  /** GM: rolls a form of a table project linked to the campaign, {@code times} times: the texts it made. */
  rollTableForm(sessionId: string, form: TableForm, times: number): Observable<string[]> {
    return this.http.post<string[]>(
      `/api/sessions/${sessionId}/table-projects/${form.projectId}/forms/${encodeURIComponent(form.name)}/roll`,
      { times },
    );
  }

  /**
   * GM: rolls creatures' forms {@code times} times each, on the tables of the campaign's table projects: for each
   * form, in order, the texts it made or why it could not be rolled.
   */
  rollCreatures(sessionId: string, forms: string[], times: number): Observable<CreatureRoll[]> {
    return this.http.post<CreatureRoll[]>(`/api/sessions/${sessionId}/creatures/roll`, {
      forms,
      times,
    });
  }

  /** GM: the campaign's Discord channel, without its link, which only the server knows. */
  discord(sessionId: string): Observable<DiscordSettings> {
    return this.http.get<DiscordSettings>(`/api/sessions/${sessionId}/discord`);
  }

  /**
   * GM: connects the channel of a Discord webhook's link, which the server asks Discord about first; refused with the
   * reason when it is no such link or Discord does not know it.
   */
  connectDiscord(sessionId: string, link: string): Observable<DiscordSettings> {
    return this.http.put<DiscordSettings>(`/api/sessions/${sessionId}/discord`, { link });
  }

  /** GM: disconnects the campaign's Discord channel; the server forgets its link. */
  disconnectDiscord(sessionId: string): Observable<DiscordSettings> {
    return this.http.delete<DiscordSettings>(`/api/sessions/${sessionId}/discord`);
  }

  /** GM: saves what is posted in the campaign's Discord channel. */
  saveDiscordOptions(sessionId: string, options: DiscordOptions): Observable<DiscordSettings> {
    return this.http.put<DiscordSettings>(`/api/sessions/${sessionId}/discord/options`, options);
  }

  /**
   * GM: posts in the campaign's Discord channel: a test message saying what will be posted, or that the session is
   * starting. Whether Discord took it, and why not, is in the answer.
   */
  postToDiscord(sessionId: string, what: 'test' | 'announce'): Observable<DiscordPostResult> {
    return this.http.post<DiscordPostResult>(`/api/sessions/${sessionId}/discord/${what}`, {});
  }
}
