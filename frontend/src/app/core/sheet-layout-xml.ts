import { SheetLayout, SheetLayoutBox, SheetLayoutNode } from './models';
import { MAX_LAYOUT_DEPTH, MAX_WEIGHT, partLabel } from './sheet-layout';
import {
  ALIGNS,
  fixedSize,
  FRAMES,
  GAPS,
  LayoutChecks,
  LayoutFileNames,
  LayoutRead,
} from './sheet-layout-read';

/** The XML namespaces of Android layouts: Android's own attributes, and an app's (where ours are). */
export const ANDROID_NS = 'http://schemas.android.com/apk/res/android';
export const APP_NS = 'http://schemas.android.com/apk/res-auto';
export const TOOLS_NS = 'http://schemas.android.com/tools';

/** The version of the sheet layout files this app writes and reads; a newer one is refused. */
export const SHEET_LAYOUT_VERSION = 1;

/** The tags of a box and a part of the sheet, the classes of the Android Studio starter project. */
export const BOX_TAG = 'rrpg.sheet.Box';
export const PART_TAG = 'rrpg.sheet.Part';
/** The styles the starter project defines for the texts and the divider. */
export const TEXT_STYLES = { heading: 'Sheet.Heading', label: 'Sheet.Label', note: 'Sheet.Note' };
export const DIVIDER_STYLE = 'Sheet.Divider';

/** Which of the campaign's two layouts a file holds: the full sheet's or the Sheet panel's. */
export type LayoutView = 'full' | 'panel';

/** The Android layout attributes the reader uses; any other is left out (and named). */
const LAYOUT_ATTRIBUTES = ['id', 'layout_width', 'layout_height', 'layout_weight', 'minWidth'];

/**
 * A sheet layout as an Android layout file, for Android Studio's layout editor (see the starter project of
 * {@code android-starter.ts}) and back, e.g.
 *
 * <pre>
 * &lt;rrpg.sheet.Box xmlns:android=… xmlns:app=… app:sheetVersion="1" app:sheetView="full"
 *     android:orientation="vertical" android:layout_width="match_parent" android:layout_height="wrap_content"&gt;
 *   &lt;rrpg.sheet.Box android:orientation="horizontal" app:title="Body" app:frame="line" …&gt;
 *     &lt;rrpg.sheet.Part app:part="stats" app:columns="2" android:layout_width="0dp" android:layout_weight="2" …/&gt;
 *     &lt;rrpg.sheet.Part app:part="skills:Combat" android:layout_width="240dp" …/&gt;
 *   &lt;/rrpg.sheet.Box&gt;
 *   &lt;TextView android:text="Arms" android:textAppearance="@style/Sheet.Heading" …/&gt;
 * &lt;/rrpg.sheet.Box&gt;
 * </pre>
 *
 * A box is a LinearLayout ({@code android:orientation}) with a {@code app:title}, {@code app:frame}, {@code app:gap},
 * {@code app:align} and {@code app:wrap}; a part names what it shows in {@code app:part} (as the YAML files do), with
 * {@code app:columns}, {@code app:order} (abbreviations, by commas) and {@code app:hideTitle}; a text is a TextView in
 * one of the {@link TEXT_STYLES}, a spacer a Space, a divider a View. Sizes are Android's: {@code match_parent}, or
 * {@code 0dp} with a {@code layout_weight} in a row, for filling; {@code wrap_content} for the content; {@code dp} for
 * fixed pixels, one dp being one pixel of the sheet.
 */
export function sheetLayoutToXml(layout: SheetLayout, view: LayoutView): string {
  const root = [
    `xmlns:android="${ANDROID_NS}"`,
    `xmlns:app="${APP_NS}"`,
    `app:sheetVersion="${SHEET_LAYOUT_VERSION}"`,
    `app:sheetView="${view}"`,
  ];
  return `<?xml version="1.0" encoding="utf-8"?>\n${element(layout, null, 0, root)}\n`;
}

function element(
  node: SheetLayoutNode,
  parent: SheetLayoutBox['orientation'] | null,
  depth: number,
  extra: string[] = [],
): string {
  const indent = '    '.repeat(depth);
  const attributes = [...extra, `android:id="@+id/${androidId(node.id)}"`];
  if (node.kind === 'box') {
    attributes.push(
      `android:orientation="${node.orientation === 'row' ? 'horizontal' : 'vertical'}"`,
    );
  }
  attributes.push(...sizeAttributes(node, parent));
  switch (node.kind) {
    case 'box':
      if (node.title) {
        attributes.push(`app:title="${escape(node.title)}"`);
      }
      if (node.frame && node.frame !== 'none') {
        attributes.push(`app:frame="${node.frame}"`);
      }
      if (node.gap && node.gap !== 'normal') {
        attributes.push(`app:gap="${node.gap}"`);
      }
      if (node.align && node.align !== 'start') {
        attributes.push(`app:align="${node.align}"`);
      }
      if (node.wrap === false) {
        attributes.push('app:wrap="false"');
      }
      break;
    case 'part':
      attributes.push(`app:part="${escape(node.part)}"`);
      if (node.columns) {
        attributes.push(`app:columns="${node.columns}"`);
      }
      if (node.order?.length) {
        attributes.push(`app:order="${escape(node.order.join(','))}"`);
      }
      if (node.hideTitle) {
        attributes.push('app:hideTitle="true"');
      }
      break;
    case 'text':
      attributes.push(`android:text="${escape(node.text)}"`);
      attributes.push(`android:textAppearance="@style/${TEXT_STYLES[node.style ?? 'label']}"`);
      break;
    case 'divider':
      attributes.push(`style="@style/${DIVIDER_STYLE}"`);
      break;
  }
  const tag =
    node.kind === 'box'
      ? BOX_TAG
      : node.kind === 'part'
        ? PART_TAG
        : node.kind === 'text'
          ? 'TextView'
          : node.kind === 'spacer'
            ? 'Space'
            : 'View';
  const opening = `${indent}<${tag}\n${attributes.map((a) => `${indent}    ${a}`).join('\n')}`;
  if (node.kind !== 'box' || !node.children.length) {
    return `${opening} />`;
  }
  const children = node.children.map((c) => element(c, node.orientation, depth + 1)).join('\n\n');
  return `${opening}>\n\n${children}\n\n${indent}</${tag}>`;
}

/**
 * Width, height, weight and minimum width, as Android has them in the box the component is in. A divider without a
 * size of its own is a line one dp thick across the box, and a spacer at least 16dp tall in a column, since Android
 * draws a View or Space as big as its content, which is nothing.
 */
function sizeAttributes(
  node: SheetLayoutNode,
  parent: SheetLayoutBox['orientation'] | null,
): string[] {
  if (node.kind === 'divider' && !node.width && !node.height) {
    return parent === 'row'
      ? ['android:layout_width="1dp"', 'android:layout_height="match_parent"']
      : ['android:layout_width="match_parent"', 'android:layout_height="1dp"'];
  }
  const sizes = layoutSizes(node, parent);
  if (node.kind === 'spacer' && parent !== 'row' && !node.height) {
    sizes.push('android:minHeight="16dp"');
  }
  return sizes;
}

function layoutSizes(
  node: SheetLayoutNode,
  parent: SheetLayoutBox['orientation'] | null,
): string[] {
  const width = node.width?.mode ?? 'fill';
  const attributes: string[] = [];
  if (width === 'fixed') {
    attributes.push(`android:layout_width="${node.width?.value}dp"`);
  } else if (width === 'content') {
    attributes.push('android:layout_width="wrap_content"');
  } else if (parent === 'row') {
    attributes.push('android:layout_width="0dp"');
  } else {
    attributes.push('android:layout_width="match_parent"');
  }
  const height = node.height?.mode ?? 'content';
  attributes.push(
    `android:layout_height="${
      height === 'fixed'
        ? `${node.height?.value}dp`
        : height === 'fill'
          ? 'match_parent'
          : 'wrap_content'
    }"`,
  );
  if (parent === 'row' && width === 'fill') {
    attributes.push(`android:layout_weight="${node.weight ?? 1}"`);
  }
  if (node.minWidth !== undefined && node.minWidth !== null) {
    attributes.push(`android:minWidth="${node.minWidth}dp"`);
  }
  return attributes;
}

/** An id Android takes ({@code @+id/name}: letters, digits and underscores, not starting with a digit). */
function androidId(id: string): string {
  const safe = id.replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z]/.test(safe) ? safe : `n${safe}`;
}

/** Text in an attribute: the XML specials and line breaks as character references, so they come back as they were. */
function escape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '&#10;');
}

/** A layout file read: the layout (null: an empty one, the default) and which of the two it says it is. */
export type XmlLayoutFile =
  | { ok: true; layout: SheetLayout | null; view: LayoutView | null }
  | { ok: false; problem: string };

/**
 * Reads an Android layout file of a sheet layout (see {@link sheetLayoutToXml}), given the campaign's skill groups and
 * stats. It also takes what Android Studio and hand editing make of one: a LinearLayout as a box (its
 * {@code android:gravity} as the alignment), {@code match_parent} as filling a row, {@code px} as well as {@code dp},
 * any View as a divider. What the sheet cannot show is left out and named in {@code ignored}: other tags (such as
 * ConstraintLayout, include or ImageView) with what is in them, Android attributes the sheet has no use for (margins,
 * padding, colours), unknown parts and parts placed twice; {@code tools:} attributes are only for Android Studio's
 * preview and are passed over. A file that is no XML, whose root is no box, or from a newer version, is refused.
 */
export function sheetLayoutFromXml(
  text: string,
  names: LayoutFileNames,
  ignored: string[],
): XmlLayoutFile {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const error = doc.getElementsByTagName('parsererror')[0];
  if (error || !doc.documentElement) {
    return { ok: false, problem: 'It is not an XML file Android Studio would open.' };
  }
  const root = doc.documentElement;
  if (!isBoxTag(root.tagName)) {
    return {
      ok: false,
      problem: `A sheet layout is an ${BOX_TAG} or a LinearLayout of the sheet's components, not a ${root.tagName}.`,
    };
  }
  const version = root.getAttributeNS(APP_NS, 'sheetVersion');
  if (version && !(Number(version) <= SHEET_LAYOUT_VERSION)) {
    return {
      ok: false,
      problem: `It was made by a newer version of RemoteRPG (sheet layout version ${version}).`,
    };
  }
  const shown = root.getAttributeNS(APP_NS, 'sheetView');
  const view = shown === 'full' || shown === 'panel' ? shown : null;
  const layout = new XmlReader(names, ignored).box(root, 1, null) as SheetLayoutBox | null;
  return { ok: true, layout: layout?.children.length ? layout : null, view };
}

function isBoxTag(tag: string): boolean {
  return tag === BOX_TAG || tag === 'LinearLayout';
}

class XmlReader extends LayoutChecks {
  private readonly ids = new Set<string>();

  constructor(names: LayoutFileNames, ignored: string[]) {
    super(names, ignored);
  }

  /** A component of the box going {@code parent}, or null when the sheet has no use for it. */
  private node(
    element: Element,
    depth: number,
    parent: SheetLayoutBox['orientation'],
  ): SheetLayoutNode | null {
    const tag = element.tagName;
    if (isBoxTag(tag)) {
      return this.box(element, depth, parent);
    }
    switch (tag) {
      case PART_TAG:
        return this.part(element, parent);
      case 'TextView':
        return this.text(element, parent);
      case 'Space':
      case 'View': {
        const kind = tag === 'Space' ? 'spacer' : 'divider';
        this.unknownAttributes(element, kind, kind === 'spacer' ? ['minHeight'] : []);
        if (!this.count(kind)) {
          return null;
        }
        // A divider's line, one or two dp thick, is how it is drawn, not a size of its own.
        return {
          id: this.idOf(element),
          kind,
          ...this.layout(element, kind, parent, kind === 'divider'),
        };
      }
      default:
        this.ignored.push(`sheet layout ${tag}`);
        return null;
    }
  }

  box(
    element: Element,
    depth: number,
    parent: SheetLayoutBox['orientation'] | null,
  ): SheetLayoutNode | null {
    // A LinearLayout goes side by side unless told otherwise, as on Android.
    const orientation: SheetLayoutBox['orientation'] =
      element.getAttributeNS(ANDROID_NS, 'orientation') === 'vertical' ? 'column' : 'row';
    this.unknownAttributes(
      element,
      orientation,
      ['orientation', 'gravity'],
      ['title', 'frame', 'gap', 'align', 'wrap', 'sheetVersion', 'sheetView'],
    );
    if (depth > MAX_LAYOUT_DEPTH) {
      this.ignored.push(`sheet layout ${orientation}`);
      return null;
    }
    if (parent !== null && !this.count(orientation)) {
      return null;
    }
    const id = this.idOf(element);
    const children = [...element.children]
      .map((child) => this.node(child, depth + 1, orientation))
      .filter((n): n is SheetLayoutNode => n !== null);
    if (parent !== null && !children.length) {
      return null;
    }
    const title = this.title(app(element, 'title'));
    const frame = this.choice(app(element, 'frame'), FRAMES, `${orientation} frame`);
    const gap = this.choice(app(element, 'gap'), GAPS, `${orientation} gap`);
    const align =
      this.choice(app(element, 'align'), ALIGNS, `${orientation} align`) ??
      alignOf(element.getAttributeNS(ANDROID_NS, 'gravity'));
    const wrap = app(element, 'wrap');
    if (wrap !== null && wrap !== 'true' && wrap !== 'false') {
      this.ignored.push(`${orientation} wrap ${wrap}`);
    }
    return {
      id,
      kind: 'box',
      orientation,
      children,
      ...(title ? { title } : {}),
      ...(frame && frame !== 'none' ? { frame: frame as SheetLayoutBox['frame'] } : {}),
      ...(gap && gap !== 'normal' ? { gap: gap as SheetLayoutBox['gap'] } : {}),
      ...(align && align !== 'start' ? { align: align as SheetLayoutBox['align'] } : {}),
      ...(wrap === 'false' ? { wrap: false } : {}),
      ...(parent !== null ? this.layout(element, orientation, parent) : {}),
    };
  }

  private part(element: Element, parent: SheetLayoutBox['orientation']): SheetLayoutNode | null {
    const name = app(element, 'part');
    if (!name?.trim()) {
      this.ignored.push(`sheet layout ${PART_TAG} without app:part`);
      return null;
    }
    const found = this.takePart(name);
    if (!found) {
      return null;
    }
    const label = partLabel(found);
    this.unknownAttributes(element, label, [], ['part', 'columns', 'order', 'hideTitle']);
    const given = app(element, 'columns');
    const columns = given === null ? null : this.columns(Number(given), found, label, given);
    const listed = app(element, 'order');
    const order = listed === null ? null : this.order(listed.split(','), found, label);
    const hide = app(element, 'hideTitle');
    if (hide !== null && hide !== 'true' && hide !== 'false') {
      this.ignored.push(`${label} hide title ${hide}`);
    }
    return {
      id: this.idOf(element),
      kind: 'part',
      part: found,
      ...(columns ? { columns } : {}),
      ...(order ? { order } : {}),
      ...(hide === 'true' ? { hideTitle: true } : {}),
      ...this.layout(element, label, parent),
    };
  }

  private text(element: Element, parent: SheetLayoutBox['orientation']): SheetLayoutNode | null {
    const style = styleOf(element.getAttributeNS(ANDROID_NS, 'textAppearance') ?? '');
    this.unknownAttributes(element, style, ['text', 'textAppearance']);
    const said = this.words(element.getAttributeNS(ANDROID_NS, 'text'));
    if (!said || !this.count(style)) {
      this.ignored.push(`sheet layout ${style}`);
      return null;
    }
    return {
      id: this.idOf(element),
      kind: 'text',
      text: said,
      style,
      ...this.layout(element, style, parent),
    };
  }

  /** Width, height, weight and minimum width, read as Android has them. */
  private layout(
    element: Element,
    name: string,
    parent: SheetLayoutBox['orientation'],
    line = false,
  ): LayoutRead {
    const read: LayoutRead = {};
    const width = sized(element, 'layout_width', line);
    if (width && !isFilling(width)) {
      if (width === 'wrap_content') {
        read.width = { mode: 'content' };
      } else {
        const px = this.size('width', width, name);
        if (px !== null) {
          read.width = fixedSize(px);
        }
      }
    }
    const weight = element.getAttributeNS(ANDROID_NS, 'layout_weight');
    if (weight && parent === 'row' && !read.width) {
      const w = this.weight(Math.min(MAX_WEIGHT, Math.round(Number(weight))), name, weight);
      if (w) {
        read.weight = w;
      }
    }
    const least = element.getAttributeNS(ANDROID_NS, 'minWidth');
    if (least) {
      const px = this.size('min width', least, name);
      if (px !== null) {
        read.minWidth = px;
      }
    }
    const height = sized(element, 'layout_height', line);
    if (height && height !== 'wrap_content' && !/^0(dp|px)?$/.test(height)) {
      if (height === 'match_parent' || height === 'fill_parent') {
        read.height = { mode: 'fill' };
      } else {
        const px = this.size('height', height, name);
        if (px !== null) {
          read.height = fixedSize(px);
        }
      }
    }
    return read;
  }

  /** The component's id from its {@code android:id}, when it is one the layout can keep, else a new one. */
  private idOf(element: Element): string {
    const given = (element.getAttributeNS(ANDROID_NS, 'id') ?? '').replace(/^@\+?id\//, '');
    const id = /^[A-Za-z0-9_-]{1,12}$/.test(given) && !this.ids.has(given) ? given : this.id();
    this.ids.add(id);
    return id;
  }

  /**
   * Names the attributes the sheet has no use for: Android's but the layout attributes, {@code style} and
   * {@code known}; the app's but {@code appKnown}. Namespace declarations and {@code tools:} are passed over.
   */
  private unknownAttributes(
    element: Element,
    name: string,
    known: readonly string[],
    appKnown: readonly string[] = [],
  ): void {
    for (const attribute of [...element.attributes]) {
      const ns = attribute.namespaceURI;
      if (ns === 'http://www.w3.org/2000/xmlns/' || ns === TOOLS_NS || attribute.name === 'style') {
        continue;
      }
      const local = attribute.localName;
      const usable =
        ns === ANDROID_NS
          ? LAYOUT_ATTRIBUTES.includes(local) || known.includes(local)
          : ns === APP_NS && appKnown.includes(local);
      if (!usable) {
        this.ignored.push(`${name} ${local}`);
      }
    }
  }
}

/** A layout size; for a divider's line ({@code line}) a thin one or filling is none of its own. */
function sized(element: Element, name: string, line: boolean): string | null {
  const size = element.getAttributeNS(ANDROID_NS, name);
  if (line && size && (/^[0-2](dp|px)?$/.test(size) || size === 'match_parent')) {
    return null;
  }
  return size;
}

/** An attribute of ours, or null. */
function app(element: Element, name: string): string | null {
  return element.hasAttributeNS(APP_NS, name) ? element.getAttributeNS(APP_NS, name) : null;
}

/** Filling: {@code match_parent} (or its old name), or {@code 0dp}, which a weight shares out. */
function isFilling(size: string): boolean {
  return size === 'match_parent' || size === 'fill_parent' || /^0(dp|px)?$/.test(size);
}

/** A box's alignment from Android's {@code gravity}: centred, at the end, or at the start. */
function alignOf(gravity: string | null): string | null {
  if (!gravity) {
    return null;
  }
  const parts = gravity.split('|');
  if (parts.some((p) => p.startsWith('center'))) {
    return 'center';
  }
  if (parts.some((p) => p === 'bottom' || p === 'end' || p === 'right')) {
    return 'end';
  }
  if (parts.some((p) => p.startsWith('fill'))) {
    return 'stretch';
  }
  return null;
}

/** A text's style from its {@code textAppearance}: ours by name, else as Material's are called. */
function styleOf(appearance: string): 'heading' | 'label' | 'note' {
  const name = appearance.replace(/^[@?](style\/|attr\/)?/, '');
  if (name === TEXT_STYLES.heading || /Headline|Title|Display/i.test(name)) {
    return 'heading';
  }
  if (name === TEXT_STYLES.note || /Body/i.test(name)) {
    return 'note';
  }
  return 'label';
}
