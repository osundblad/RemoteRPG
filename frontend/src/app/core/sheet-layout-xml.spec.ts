import { describe, expect, it } from 'vitest';
import { SheetLayout, SheetLayoutNode } from './models';
import { column, divider, part, row, spacer, text } from './sheet-layout';
import { ANDROID_NS, sheetLayoutFromXml, sheetLayoutToXml } from './sheet-layout-xml';

const names = { groups: ['Combat', 'Lore'], stats: ['STR', 'CON'] };

/** A layout file of the components given, as Android Studio would have it. */
function android(
  body: string,
  root = 'rrpg.sheet.Box',
  attributes = 'android:orientation="vertical"',
): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<${root} xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:app="http://schemas.android.com/apk/res-auto"
    xmlns:tools="http://schemas.android.com/tools"
    android:layout_width="match_parent" android:layout_height="wrap_content" ${attributes}>
${body}
</${root}>`;
}

function read(xml: string): { layout: SheetLayout | null; view: string | null; ignored: string[] } {
  const ignored: string[] = [];
  const result = sheetLayoutFromXml(xml, names, ignored);
  if (!result.ok) {
    throw new Error(result.problem);
  }
  return { layout: result.layout, view: result.view, ignored };
}

/** The layout without its ids, which Android may not keep as they were. */
function shape(node: SheetLayoutNode | null): unknown {
  if (!node) {
    return null;
  }
  const { id: _id, ...rest } = node as SheetLayoutNode & { children?: SheetLayoutNode[] };
  return node.kind === 'box' ? { ...rest, children: node.children.map(shape) } : rest;
}

describe('sheet layouts as Android layout files', () => {
  const layout = column(
    [
      row(
        [
          part('stats', { id: 's', columns: 2, weight: 2, minWidth: 180, order: ['CON', 'STR'] }),
          part('skills:Combat', { id: 'c', width: { mode: 'fixed', value: 240 } }),
          part('hp', { id: 'h', width: { mode: 'content' }, height: { mode: 'fill' } }),
        ],
        {
          id: 'r',
          title: 'Body & "soul" <1>',
          frame: 'line',
          gap: 'small',
          align: 'stretch',
          wrap: false,
        },
      ),
      text('Arms\nand armour', 'heading', { id: 't' }),
      part('weapons', { id: 'w', height: { mode: 'fixed', value: 200 }, hideTitle: true }),
      divider({ id: 'd' }),
      spacer({ id: 'p' }),
      row([part('stat:STR', { id: 'one' }), spacer({ id: 'p2' }), divider({ id: 'd2' })], {
        id: 'r2',
        frame: 'filled',
        gap: 'none',
        align: 'center',
      }),
      text('Mind the rules', 'note', { id: 'n' }),
      text('Small print', 'label', { id: 'l' }),
    ],
    { id: 'sheet', gap: 'large' },
  );

  it('write every component and attribute, and read them back as they were, ids and all', () => {
    const xml = sheetLayoutToXml(layout, 'panel');

    const back = read(xml);
    expect(back.ignored).toEqual([]);
    expect(back.view).toBe('panel');
    expect(back.layout).toEqual(layout);
  });

  it('write well-formed Android layout XML with the documented tags and attributes', () => {
    const xml = sheetLayoutToXml(layout, 'full');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(xml.startsWith('<?xml version="1.0" encoding="utf-8"?>\n<rrpg.sheet.Box')).toBe(true);
    expect(xml).toContain('app:sheetVersion="1"');
    expect(xml).toContain('app:sheetView="full"');

    const stats = doc.querySelector('[*|part="stats"]')!;
    expect(stats.tagName).toBe('rrpg.sheet.Part');
    const a = (element: Element, name: string) => element.getAttributeNS(ANDROID_NS, name);
    expect(a(stats, 'layout_width')).toBe('0dp');
    expect(a(stats, 'layout_weight')).toBe('2');
    expect(a(stats, 'minWidth')).toBe('180dp');
    expect(a(doc.querySelector('[*|part="skills:Combat"]')!, 'layout_width')).toBe('240dp');
    expect(a(doc.querySelector('[*|part="hp"]')!, 'layout_height')).toBe('match_parent');
    expect(a(doc.querySelector('[*|part="weapons"]')!, 'layout_width')).toBe('match_parent');
    expect(xml).toContain('android:text="Arms&#10;and armour"');
    expect(xml).toContain('app:title="Body &amp; &quot;soul&quot; &lt;1&gt;"');
    expect(xml).toContain('android:textAppearance="@style/Sheet.Heading"');
    // A divider is a line across its box, a spacer has some height in a column.
    const views = [...doc.getElementsByTagName('View')];
    expect(views.map((v) => [a(v, 'layout_width'), a(v, 'layout_height')])).toEqual([
      ['match_parent', '1dp'],
      ['1dp', 'match_parent'],
    ]);
    expect(views[0].getAttribute('style')).toBe('@style/Sheet.Divider');
    expect(a(doc.getElementsByTagName('Space')[0], 'minHeight')).toBe('16dp');
  });

  it('make ids Android takes, and give a component without a usable one a new id', () => {
    const odd = column([part('stats', { id: '1-a' }), part('hp', { id: 'x' })], { id: 'sheet' });
    const xml = sheetLayoutToXml(odd, 'full');
    expect(xml).toContain('android:id="@+id/n1_a"');

    const twice = read(
      android(`<rrpg.sheet.Part android:id="@+id/same" app:part="stats" />
               <rrpg.sheet.Part android:id="@+id/same" app:part="hp" />
               <rrpg.sheet.Part app:part="gear" />`),
    );
    const ids = twice.layout!.children.map((n) => n.id);
    expect(ids[0]).toBe('same');
    expect(new Set(ids).size).toBe(3);
  });

  it("read Android Studio's own: LinearLayout, gravity, match_parent in a row, px and plain Views", () => {
    const { layout: read1, ignored } = read(
      android(
        `<LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:gravity="center_vertical">
           <rrpg.sheet.Part app:part="STATS" android:layout_width="match_parent" android:layout_height="120px" />
           <rrpg.sheet.Part app:part="combat" android:layout_width="0dp" android:layout_weight="3" />
           <View android:layout_width="2dp" android:layout_height="match_parent" />
         </LinearLayout>
         <TextView android:text="Hello" android:textAppearance="?attr/textAppearanceHeadline6" />
         <TextView android:text="Body text" android:textAppearance="@style/TextAppearance.Material3.BodyMedium" />
         <TextView android:text="Plain" />`,
        'LinearLayout',
      ),
    );
    expect(ignored).toEqual([]);
    expect(shape(read1)).toEqual(
      shape(
        column([
          row(
            [
              part('stats', { height: { mode: 'fixed', value: 120 } }),
              part('skills:Combat', { weight: 3 }),
              divider(),
            ],
            {
              align: 'center',
            },
          ),
          text('Hello', 'heading'),
          text('Body text', 'note'),
          text('Plain', 'label'),
        ]),
      ),
    );
  });

  it('leave out what the sheet cannot show, and say what it was', () => {
    const { layout: kept, ignored } = read(
      android(`<androidx.constraintlayout.widget.ConstraintLayout android:layout_width="match_parent">
                 <rrpg.sheet.Part app:part="gear" />
               </androidx.constraintlayout.widget.ConstraintLayout>
               <include layout="@layout/other" />
               <ImageView android:src="@drawable/x" />
               <rrpg.sheet.Part app:part="stats" android:layout_margin="8dp" android:padding="4dp"
                   tools:background="#f00" app:colour="red" />
               <rrpg.sheet.Part app:part="stats" />
               <rrpg.sheet.Part app:part="skills:Magic" />
               <rrpg.sheet.Part app:part="stat:LCK" />
               <rrpg.sheet.Part />
               <rrpg.sheet.Part app:part="hp" app:columns="3" android:layout_width="10dp" />
               <TextView android:text="" />
               <rrpg.sheet.Box android:orientation="horizontal" app:frame="glow" app:gap="huge">
                 <rrpg.sheet.Part app:part="weapons" />
               </rrpg.sheet.Box>`),
    );

    expect(shape(kept)).toEqual(shape(column([part('stats'), part('hp'), row([part('weapons')])])));
    expect(ignored).toEqual([
      'sheet layout androidx.constraintlayout.widget.ConstraintLayout',
      'sheet layout include',
      'sheet layout ImageView',
      'Stats layout_margin',
      'Stats padding',
      'Stats colour',
      'sheet layout stats',
      'sheet layout skills:Magic',
      'sheet layout stat:LCK',
      'sheet layout rrpg.sheet.Part without app:part',
      'Hit points columns 3',
      'Hit points width 10dp',
      'sheet layout label',
      'row frame glow',
      'row gap huge',
    ]);
  });

  it('keep to the limits: boxes nested too deep, and fixed sizes out of bounds', () => {
    let deep = '<rrpg.sheet.Part app:part="stats" />';
    for (let i = 0; i < 7; i++) {
      deep = `<rrpg.sheet.Box android:orientation="vertical">${deep}</rrpg.sheet.Box>`;
    }
    const { layout: kept, ignored } = read(
      android(
        `${deep}<rrpg.sheet.Part app:part="hp" android:layout_height="9999dp" android:minWidth="-5dp" />`,
      ),
    );
    expect(placedOf(kept)).toEqual(['hp']);
    expect(ignored).toEqual([
      'sheet layout column',
      'Hit points min width -5dp',
      'Hit points height 9999dp',
    ]);
  });

  it('refuse what is no sheet layout: no XML, a root that is no box, a newer version', () => {
    const problem = (xml: string) => {
      const result = sheetLayoutFromXml(xml, names, []);
      return result.ok ? null : result.problem;
    };
    expect(problem('stats:\n  - a')).toContain('not an XML file');
    expect(problem('<a><b></a>')).toContain('not an XML file');
    expect(problem(android('', 'androidx.constraintlayout.widget.ConstraintLayout'))).toContain(
      'not a androidx.constraintlayout.widget.ConstraintLayout',
    );
    expect(problem(android('', 'rrpg.sheet.Box', 'app:sheetVersion="2"'))).toContain(
      'newer version',
    );
    expect(read(android('')).layout).toBeNull();
  });
});

function placedOf(layout: SheetLayout | null): string[] {
  const parts: string[] = [];
  const walk = (node: SheetLayoutNode) => {
    if (node.kind === 'part') {
      parts.push(node.part);
    } else if (node.kind === 'box') {
      node.children.forEach(walk);
    }
  };
  if (layout) {
    walk(layout);
  }
  return parts;
}
