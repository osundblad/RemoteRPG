import { computed, signal } from '@angular/core';
import { Cut } from './token-rendering';
import { Circle, clampedCircle, PictureSides, sameCircle, startCircle } from './token-frame';

/** The longest name a token or a picture gets; the server keeps 100 characters of a picture's name. */
export const MAX_NAME = 80;

/** A picture read from a file: what its tokens are named after, its bytes, size and a small copy for the list. */
export interface PictureFile extends PictureSides {
  readonly name: string;
  readonly blob: Blob;
  readonly thumbnail: string;
  /** Where the circle starts on it; where {@link startCircle} says when left out. */
  readonly start?: Circle;
}

/** A picture tokens are made from. */
export interface TokenPicture extends PictureFile {
  readonly id: number;
  /** The highest number given to a token of it: numbers are not given again, as a token may be downloaded already. */
  readonly numbered: number;
  /** Whether its tokens carry their numbers: once it has had two. */
  readonly several: boolean;
}

/** A token kept with Done. */
export interface KeptToken extends Cut {
  readonly id: number;
  readonly pictureId: number;
  /** Its number among its picture's tokens, from 1. */
  readonly number: number;
  /** The name typed for it; null for its picture's. */
  readonly typed: string | null;
}

/** What is in the frame on a picture. */
interface Placing extends Cut {
  /**
   * What Done does with it: a {@code new} token is kept; one {@code reopened} is changed; one just {@code kept} is
   * done already, and moving the picture then starts another.
   */
  readonly state: 'new' | 'reopened' | 'kept';
  /** The kept token shown; null for a new one. */
  readonly tokenId: number | null;
  /** The name typed for a new token before it is kept; its color is {@link behind} until then too. */
  readonly typed: string | null;
}

/**
 * The tokens being made: the pictures added, the tokens kept of each, and the one in the frame. A picture gives its
 * tokens one at a time: Done keeps what is in the frame, and moving the picture on starts the next.
 */
export class TokenBatch {
  private readonly allPictures = signal<readonly TokenPicture[]>([]);
  private readonly allTokens = signal<readonly KeptToken[]>([]);
  /** What is in the frame on each picture opened so far, so that one left half-way is found as it was. */
  private readonly placings = signal<ReadonlyMap<number, Placing>>(new Map());
  private readonly currentId = signal<number | null>(null);
  /** The tokens kept, changed or renamed since they were last downloaded or added somewhere. */
  private readonly unsaved = signal<ReadonlySet<number>>(new Set());
  /** The color behind the picture used last on a new token, which the next one starts with; null for none. */
  private readonly lastBehind = signal<string | null>(null);
  /** The picture the page started with, to try the tools on; null when there is none. */
  private readonly exampleId = signal<number | null>(null);
  private lastId = 0;

  readonly pictures = this.allPictures.asReadonly();
  /** The kept tokens, by picture in the pictures' order, then as they were made. */
  readonly tokens = computed(() => this.allPictures().flatMap((p) => this.tokensOf(p.id)));
  /** The picture in the frame; null while there is none. */
  readonly picture = computed(
    () => this.allPictures().find((p) => p.id === this.currentId()) ?? null,
  );
  /** Whether the pictures are but the example. */
  readonly onlyExample = computed(
    () =>
      this.allPictures().length > 0 && this.allPictures().every((p) => p.id === this.exampleId()),
  );
  private readonly ownAdded = signal(false);
  /** Whether the user has added pictures, removed ones included, as Undo may bring those back. */
  readonly hasOwn = this.ownAdded.asReadonly();
  /** Its place among the pictures, from 1. */
  readonly position = computed(() => this.allPictures().indexOf(this.picture()!) + 1);
  private readonly placing = computed(() => {
    const picture = this.picture();
    return picture
      ? (this.placings().get(picture.id) ?? newOn(startOf(picture), this.lastBehind()))
      : null;
  });
  /** The circle in the frame. */
  readonly circle = computed(() => this.placing()?.circle ?? null);
  /** The kept token in the frame, just kept or opened again; null for a new one. */
  readonly token = computed(() => {
    const id = this.placing()?.tokenId;
    return this.allTokens().find((t) => t.id === id) ?? null;
  });
  /** The color behind the picture of the token in the frame; null for none. */
  readonly behind = computed(() => (this.token() ?? this.placing())?.behind ?? null);
  /** Whether kept tokens have another color behind the picture than the one in the frame. */
  readonly behindDiffers = computed(() => this.allTokens().some((t) => t.behind !== this.behind()));
  /** The kept tokens of the picture in the frame, but for the one in the frame. */
  readonly others = computed(() => {
    const picture = this.picture();
    return picture ? this.tokensOf(picture.id).filter((t) => t !== this.token()) : [];
  });
  /** The name of the token in the frame: as it is, or as it would be once kept. */
  readonly name = computed(() => {
    const picture = this.picture();
    const token = this.token();
    if (token) {
      return this.nameOf(token);
    }
    if (!picture) {
      return '';
    }
    const number = picture.numbered + 1;
    return this.placing()?.typed ?? (number > 1 ? `${picture.name} ${number}` : picture.name);
  });
  /** Whether Done has something to do: not right after it, until the picture is moved. */
  readonly canKeep = computed(() => !!this.placing() && this.placing()!.state !== 'kept');
  /** The next picture without a token, going round from the last to the first; null when every other one has some. */
  readonly nextPicture = computed(() => {
    const at = this.position();
    const all = this.allPictures();
    return (
      [...all.slice(at), ...all.slice(0, Math.max(0, at - 1))].find(
        (p) => !this.tokensOf(p.id).length,
      ) ?? null
    );
  });
  /** Whether tokens would be lost by leaving: kept, changed or renamed since they were last saved somewhere. */
  readonly dirty = computed(() => this.unsaved().size > 0);

  tokensOf(pictureId: number): readonly KeptToken[] {
    return this.allTokens().filter((t) => t.pictureId === pictureId);
  }

  /** A token's name: the one typed, or its picture's, with its number once the picture has had several. */
  nameOf(token: KeptToken): string {
    const picture = this.allPictures().find((p) => p.id === token.pictureId);
    const name = picture?.name ?? '';
    return token.typed ?? (picture?.several ? `${name} ${token.number}` : name);
  }

  /** Starts with an example to try the tools on, unless pictures were added already; the first added takes its place. */
  startWith(example: PictureFile): void {
    if (!this.lastId) {
      this.put([example]);
      this.exampleId.set(this.lastId);
    }
  }

  /**
   * Adds pictures, opening the first of them unless one is being placed. They take the place of the example and of what
   * was made of it.
   */
  add(files: readonly PictureFile[]): void {
    const example = this.exampleId();
    if (files.length && example !== null) {
      this.removePicture(example);
      this.exampleId.set(null);
    }
    if (files.length) {
      this.ownAdded.set(true);
    }
    this.put(files);
  }

  private put(files: readonly PictureFile[]): void {
    const taken = this.allPictures().map((p) => p.name);
    const added = files.map((file) => {
      const name = uniqueName(file.name.slice(0, MAX_NAME), taken);
      taken.push(name);
      return { ...file, name, id: ++this.lastId, numbered: 0, several: false };
    });
    this.allPictures.update((all) => [...all, ...added]);
    if (added.length && (!this.picture() || !this.canKeep())) {
      this.currentId.set(added[0].id);
    }
  }

  /** Shows a picture in the frame, as it was left. */
  openPicture(id: number): void {
    this.currentId.set(id);
  }

  /** Shows a kept token in the frame again, to change it. */
  openToken(id: number): void {
    const token = this.allTokens().find((t) => t.id === id);
    if (token) {
      this.currentId.set(token.pictureId);
      const { circle, behind } = token;
      this.place({ circle, behind, state: 'reopened', tokenId: id, typed: null });
    }
  }

  /** The picture was moved or zoomed behind the frame. */
  move(circle: Circle): void {
    const picture = this.picture();
    const placing = this.placing();
    if (!picture || !placing) {
      return;
    }
    const next = clampedCircle(circle, picture);
    if (!sameCircle(next, placing.circle)) {
      this.place(
        placing.state === 'kept' ? newOn(next, this.lastBehind()) : { ...placing, circle: next },
      );
    }
  }

  /** Puts the picture back as it started, or a token opened again back as it was kept. */
  reset(): void {
    const picture = this.picture();
    if (picture) {
      this.move((this.placing()?.state === 'reopened' && this.token()?.circle) || startOf(picture));
    }
  }

  /** Names the token in the frame; an empty name gives it its picture's again. */
  rename(name: string): void {
    const typed = name.trim().slice(0, MAX_NAME) || null;
    const token = this.token();
    const placing = this.placing();
    if (token) {
      this.change({ ...token, typed });
    } else if (placing) {
      this.place({ ...placing, typed });
    }
  }

  /**
   * Gives the token in the frame a color behind the picture, or none: a kept one at once, as its name. New tokens
   * start with it too, unless it was given to one opened again.
   */
  setBehind(behind: string | null): void {
    const token = this.token();
    const placing = this.placing();
    if (!placing) {
      return;
    }
    if (token && token.behind !== behind) {
      this.change({ ...token, behind });
    }
    this.place({ ...placing, behind });
    if (placing.state !== 'reopened') {
      this.lastBehind.set(behind);
    }
  }

  /**
   * Gives every kept token the color behind the picture of the one in the frame, and new ones after them; the function
   * given back undoes it, for those not changed since.
   */
  useBehindForAll(): () => void {
    const behind = this.behind();
    const last = this.lastBehind();
    const unsaved = this.unsaved();
    const before = this.allTokens().filter((t) => t.behind !== behind);
    const made = new Map(before.map((t) => [t.id, { ...t, behind }]));
    made.forEach((t) => this.change(t));
    this.lastBehind.set(behind);
    return () => {
      for (const { id, behind: own } of before) {
        const token = this.allTokens().find((t) => t.id === id);
        if (token?.behind === behind) {
          // Back to what was saved, unless it was saved since (with the color for all) or changed in another way too.
          const asSaved = !unsaved.has(id) && this.unsaved().has(id) && token === made.get(id);
          this.change({ ...token, behind: own });
          if (asSaved) {
            this.markSaved([id]);
          }
        }
      }
      if (this.lastBehind() === behind) {
        this.lastBehind.set(last);
      }
    };
  }

  /** Done: keeps the token in the frame; the kept token, or null when there was nothing to keep. */
  keep(): KeptToken | null {
    const picture = this.picture();
    const placing = this.placing();
    if (!picture || !placing || !this.canKeep()) {
      return null;
    }
    const { circle, behind } = placing;
    let token = this.token();
    if (token) {
      if (!sameCircle(token.circle, circle)) {
        token = { ...token, circle };
        this.change(token);
      }
    } else {
      const number = picture.numbered + 1;
      const { typed } = placing;
      token = { id: ++this.lastId, pictureId: picture.id, circle, behind, number, typed };
      this.lastBehind.set(behind);
      this.setNumbers(picture.id, number);
      this.allTokens.update((all) => [...all, token!]);
      this.markUnsaved(token.id);
    }
    this.place({ circle, behind, state: 'kept', tokenId: token.id, typed: null });
    return token;
  }

  /** Done, next image: keeps the token in the frame, if it is not kept yet, and opens the next picture without one. */
  keepAndGoOn(): KeptToken | null {
    const kept = this.keep();
    const next = this.nextPicture();
    if (next) {
      this.currentId.set(next.id);
    }
    return kept;
  }

  /** Takes a kept token away; the function given back undoes it. */
  removeToken(id: number): () => void {
    const token = this.allTokens().find((t) => t.id === id);
    if (!token) {
      return () => undefined;
    }
    const at = this.allTokens().indexOf(token);
    const wasUnsaved = this.unsaved().has(id);
    this.allTokens.update((all) => all.filter((t) => t.id !== id));
    this.markSaved([id]);
    if (!this.tokensOf(token.pictureId).length) {
      this.setNumbers(token.pictureId, 0); // made again, it is the picture's only one, without a number
    }
    const placing = this.placings().get(token.pictureId);
    if (placing?.tokenId === id) {
      this.placeOn(token.pictureId, newOn(placing.circle, token.behind));
    }
    return () => {
      if (this.allPictures().some((p) => p.id === token.pictureId)) {
        this.allTokens.update((all) => inserted(all, at, this.numberedAgain(token)));
        if (wasUnsaved) {
          this.markUnsaved(id);
        }
        this.openToken(id);
      }
    };
  }

  /** Takes a picture away with its tokens, opening the one after it; the function given back undoes it. */
  removePicture(id: number): () => void {
    const before = {
      pictures: this.allPictures(),
      tokens: this.tokensOf(id),
      unsaved: this.unsaved(),
      placing: this.placings().get(id),
    };
    const at = before.pictures.findIndex((p) => p.id === id);
    if (at < 0) {
      return () => undefined;
    }
    const picture = before.pictures[at];
    const left = before.pictures.filter((p) => p.id !== id);
    this.allPictures.set(left);
    this.allTokens.update((all) => all.filter((t) => t.pictureId !== id));
    this.markSaved(before.tokens.map((t) => t.id));
    if (this.currentId() === id) {
      this.currentId.set((left[at] ?? left.at(-1))?.id ?? null);
    }
    return () => {
      this.allPictures.update((all) => inserted(all, at, picture));
      this.allTokens.update((all) => [...all, ...before.tokens]);
      before.tokens.filter((t) => before.unsaved.has(t.id)).forEach((t) => this.markUnsaved(t.id));
      if (before.placing) {
        this.placeOn(id, before.placing);
      }
      this.currentId.set(id);
    };
  }

  /** Tokens were downloaded, or added somewhere: leaving loses nothing of them. */
  markSaved(ids: Iterable<number>): void {
    const saved = new Set(ids);
    this.unsaved.update((all) => new Set([...all].filter((id) => !saved.has(id))));
  }

  /** As {@link markSaved}, for tokens drawn from these: one changed since is not saved as it is now. */
  markSavedAs(tokens: readonly KeptToken[]): void {
    const now = new Set(this.allTokens());
    this.markSaved(tokens.filter((t) => now.has(t)).map((t) => t.id));
  }

  /** The highest number its picture has given; two or more and its tokens carry them. */
  private setNumbers(pictureId: number, numbered: number): void {
    this.allPictures.update((all) =>
      all.map((p) => (p.id === pictureId ? { ...p, numbered, several: numbered > 1 } : p)),
    );
  }

  /** A removed token coming back: with its number, or the next one when another token has got it since. */
  private numberedAgain(token: KeptToken): KeptToken {
    const numbered = this.allPictures().find((p) => p.id === token.pictureId)!.numbered;
    const taken = this.tokensOf(token.pictureId).some((t) => t.number === token.number);
    const number = taken ? numbered + 1 : token.number;
    this.setNumbers(token.pictureId, Math.max(numbered, number));
    return { ...token, number };
  }

  /** A token of the example is nothing to lose. */
  private markUnsaved(id: number): void {
    if (this.allTokens().find((t) => t.id === id)?.pictureId !== this.exampleId()) {
      this.unsaved.update((all) => new Set([...all, id]));
    }
  }

  private change(token: KeptToken): void {
    this.allTokens.update((all) => all.map((t) => (t.id === token.id ? token : t)));
    this.markUnsaved(token.id);
  }

  private place(placing: Placing): void {
    this.placeOn(this.currentId()!, placing);
  }

  private placeOn(pictureId: number, placing: Placing): void {
    this.placings.update((all) => new Map(all).set(pictureId, placing));
  }
}

function inserted<T>(all: readonly T[], at: number, item: T): readonly T[] {
  return [...all.slice(0, at), item, ...all.slice(at)];
}

const startOf = (picture: PictureFile) => picture.start ?? startCircle(picture);

function newOn(circle: Circle, behind: string | null): Placing {
  return { circle, behind, state: 'new', tokenId: null, typed: null };
}

/** {@code name}, or with the first free number after it ("orc-2") when it is taken, in any case. */
export function uniqueName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  let unique = name;
  for (let n = 2; used.has(unique.toLowerCase()); n++) {
    unique = `${name}-${n}`;
  }
  return unique;
}
