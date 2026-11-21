import { ZipFile } from '../objects/zip-writer';
import { SheetLayout } from './models';
import { partLabel, partsOf, SheetCatalog } from './sheet-layout';
import { sheetLayoutToXml } from './sheet-layout-xml';

/**
 * The versions the starter project builds with. Android Studio offers to upgrade an older Android Gradle Plugin, and
 * these are to be bumped now and then so a new Android Studio opens the project without asking.
 */
export const ANDROID_VERSIONS = {
  gradle: '8.10.2',
  androidGradlePlugin: '8.7.3',
  compileSdk: 35,
  minSdk: 24,
};

const utf8 = new TextEncoder();

function file(path: string, text: string): ZipFile {
  return { path, data: utf8.encode(text) };
}

/** The folder of the project in the ZIP, after the campaign. */
export function starterFolder(campaign: string): string {
  const safe = campaign
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
  return `${safe || 'Campaign'}-sheet-design`;
}

/**
 * An Android Studio project for designing the campaign's sheets in its layout editor: the full sheet's and the
 * panel's layouts as {@code res/layout/sheet_full.xml} and {@code sheet_panel.xml} (the panel's is the full sheet's
 * while it has none of its own), and the two small view classes and their attributes that let the editor draw the
 * boxes and the sheet's parts as a wireframe and offer their attributes. The README says how to use it and lists the
 * campaign's parts. Uploading the two layout files (or the ZIP) in the sheet designer brings the design back.
 */
export function androidStarterProject(
  campaign: string,
  catalog: SheetCatalog,
  full: SheetLayout,
  panel: SheetLayout | null,
): ZipFile[] {
  const root = starterFolder(campaign);
  const main = `${root}/app/src/main`;
  return [
    file(`${root}/README.md`, readme(campaign, catalog)),
    file(`${root}/settings.gradle.kts`, SETTINGS),
    file(`${root}/build.gradle.kts`, ROOT_BUILD),
    file(`${root}/gradle.properties`, GRADLE_PROPERTIES),
    file(`${root}/gradle/wrapper/gradle-wrapper.properties`, WRAPPER),
    file(`${root}/app/build.gradle.kts`, APP_BUILD),
    file(`${main}/AndroidManifest.xml`, MANIFEST),
    file(`${main}/java/rrpg/sheet/Box.java`, BOX_JAVA),
    file(`${main}/java/rrpg/sheet/Part.java`, PART_JAVA),
    file(`${main}/res/values/attrs.xml`, ATTRS),
    file(`${main}/res/values/styles.xml`, STYLES),
    file(`${main}/res/layout/sheet_full.xml`, sheetLayoutToXml(full, 'full')),
    file(`${main}/res/layout/sheet_panel.xml`, sheetLayoutToXml(panel ?? full, 'panel')),
  ];
}

function readme(campaign: string, catalog: SheetCatalog): string {
  const parts = partsOf(catalog)
    .map((p) => `- \`${p}\`${partLabel(p) !== p ? ` (${partLabel(p)})` : ''}`)
    .join('\n');
  return `# Sheet design: ${campaign}

The character sheet layouts of ${campaign}, to design in Android Studio's layout editor and take back into
RemoteRPG's sheet designer.

- \`app/src/main/res/layout/sheet_full.xml\`: the full sheet, shown in the sheet window, where sheets are edited.
- \`app/src/main/res/layout/sheet_panel.xml\`: the Sheet panel on the left of the board, for play. It shows only what
  it places; what it leaves out stays in the full sheet.

## Designing

1. Open this folder in Android Studio (File > Open) and let it sync. If it offers to upgrade the Android Gradle
   Plugin, that is fine.
2. Build the project once (Build > Make Project): the layout editor then draws the sheet's boxes and parts.
3. Open the layouts and use the Design view: drag components, and set their attributes in the Attributes panel.
4. In RemoteRPG's sheet designer, Upload layout takes the two files, or a ZIP of this folder, and Save keeps them.

The layout editor shows a wireframe of the sheet; RemoteRPG's designer shows the real one. Rows of a sheet wrap when
the panel is too narrow for them, which Android Studio does not show.

## What a sheet is made of

- \`rrpg.sheet.Box\`: a LinearLayout of components side by side (\`android:orientation="horizontal"\`) or one below
  the other (\`vertical\`), with \`app:title\`, \`app:frame\` (none, line, filled), \`app:gap\` (none, small, normal,
  large), \`app:align\` (start, center, end, stretch) and \`app:wrap="false"\` for a row that never wraps.
- \`rrpg.sheet.Part\`: a part of the sheet, named in \`app:part\`, with \`app:columns\` (its items on a line),
  \`app:order\` (the stats' order, abbreviations by commas) and \`app:hideTitle\`.
- \`TextView\` with \`android:text\` and \`android:textAppearance\` \`@style/Sheet.Heading\`, \`Sheet.Label\` or
  \`Sheet.Note\`; \`Space\`; \`View\` with \`style="@style/Sheet.Divider"\` for a line.
- Sizes as on Android: \`match_parent\` (or \`0dp\` with a \`layout_weight\` in a row) to fill, \`wrap_content\` for the
  content, \`dp\` for a fixed size (one dp is one pixel on the sheet), and \`android:minWidth\` for how narrow a part
  gets before its row wraps.

Use LinearLayouts (or Boxes), not ConstraintLayout: the sheet places its components in rows and columns. Anything
else (other views, margins, padding, colours) is left out when the layout is uploaded, and RemoteRPG says what.

## The parts of ${campaign}

${parts}
`;
}

const SETTINGS = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "SheetDesign"
include(":app")
`;

const ROOT_BUILD = `// The Android Gradle Plugin version is pinned here; Android Studio offers to upgrade it.
plugins {
    id("com.android.application") version "${ANDROID_VERSIONS.androidGradlePlugin}" apply false
}
`;

const GRADLE_PROPERTIES = `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.nonTransitiveRClass=true
`;

const WRAPPER = `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-${ANDROID_VERSIONS.gradle}-bin.zip
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`;

const APP_BUILD = `plugins {
    id("com.android.application")
}

// Only for designing the sheet's layouts in the layout editor: no app is made to be installed.
android {
    namespace = "rrpg.sheet"
    compileSdk = ${ANDROID_VERSIONS.compileSdk}

    defaultConfig {
        applicationId = "rrpg.sheet"
        minSdk = ${ANDROID_VERSIONS.minSdk}
        targetSdk = ${ANDROID_VERSIONS.compileSdk}
    }
}
`;

const MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:label="Sheet design" android:theme="@style/SheetTheme" />
</manifest>
`;

/** The attributes of the sheet's boxes and parts, which Android Studio's Attributes panel offers. */
export const ATTRS = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <declare-styleable name="Box">
        <attr name="title" format="string" />
        <attr name="frame">
            <enum name="none" value="0" />
            <enum name="line" value="1" />
            <enum name="filled" value="2" />
        </attr>
        <attr name="gap">
            <enum name="none" value="0" />
            <enum name="small" value="1" />
            <enum name="normal" value="2" />
            <enum name="large" value="3" />
        </attr>
        <attr name="align">
            <enum name="start" value="0" />
            <enum name="center" value="1" />
            <enum name="end" value="2" />
            <enum name="stretch" value="3" />
        </attr>
        <attr name="wrap" format="boolean" />
        <attr name="sheetVersion" format="integer" />
        <attr name="sheetView">
            <enum name="full" value="0" />
            <enum name="panel" value="1" />
        </attr>
    </declare-styleable>
    <declare-styleable name="Part">
        <attr name="part" format="string" />
        <attr name="columns" format="integer" />
        <attr name="order" format="string" />
        <attr name="hideTitle" format="boolean" />
    </declare-styleable>
</resources>
`;

const STYLES = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="SheetTheme" parent="android:Theme.Material.Light.NoActionBar" />
    <style name="Sheet" />
    <style name="Sheet.Heading" parent="android:TextAppearance.Material.Title" />
    <style name="Sheet.Label" parent="android:TextAppearance.Material.Caption">
        <item name="android:textAllCaps">true</item>
    </style>
    <style name="Sheet.Note" parent="android:TextAppearance.Material.Body1">
        <item name="android:textStyle">italic</item>
    </style>
    <style name="Sheet.Divider">
        <item name="android:background">#9AA0AC</item>
    </style>
</resources>
`;

const BOX_JAVA = `package rrpg.sheet;

import android.content.Context;
import android.content.res.TypedArray;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.drawable.GradientDrawable;
import android.util.AttributeSet;
import android.widget.LinearLayout;

/**
 * A box of the sheet, as RemoteRPG's sheet designer has it: a LinearLayout with a title, a frame and a gap between
 * its components. Only for Android Studio's layout editor, to draw the design.
 */
public class Box extends LinearLayout {

    private static final int[] GAPS = {0, 4, 8, 16};

    private final String title;
    private final int frame;
    private final float density;
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);

    public Box(Context context, AttributeSet attrs) {
        super(context, attrs);
        density = getResources().getDisplayMetrics().density;
        TypedArray a = context.obtainStyledAttributes(attrs, R.styleable.Box);
        title = a.getString(R.styleable.Box_title);
        frame = a.getInt(R.styleable.Box_frame, 0);
        int gap = Math.round(GAPS[a.getInt(R.styleable.Box_gap, 2)] * density);
        a.recycle();

        GradientDrawable divider = new GradientDrawable();
        divider.setSize(gap, gap);
        divider.setColor(Color.TRANSPARENT);
        setDividerDrawable(divider);
        setShowDividers(SHOW_DIVIDER_MIDDLE);

        line.setStyle(Paint.Style.STROKE);
        line.setStrokeWidth(density);
        line.setColor(0xFF9AA0AC);
        fill.setColor(0xFFEEF0F4);
        text.setTextSize(14 * density);
        text.setFakeBoldText(true);
        text.setColor(0xFF20232A);
        int pad = Math.round((frame != 0 ? 8 : 0) * density);
        setPadding(pad, pad + Math.round((title != null ? 22 : 0) * density), pad, pad);
        setWillNotDraw(false);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float half = density / 2;
        RectF box = new RectF(half, half, getWidth() - half, getHeight() - half);
        if (frame == 2) {
            canvas.drawRoundRect(box, 4 * density, 4 * density, fill);
        }
        if (frame != 0) {
            canvas.drawRoundRect(box, 4 * density, 4 * density, line);
        }
        if (title != null) {
            canvas.drawText(title, getPaddingLeft(), getPaddingTop() - 6 * density, text);
        }
        super.onDraw(canvas);
    }
}
`;

const PART_JAVA = `package rrpg.sheet;

import android.content.Context;
import android.content.res.TypedArray;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.RectF;
import android.util.AttributeSet;
import android.view.View;

/**
 * A part of the sheet (its stats, skills, hit points, one stat...), drawn in Android Studio's layout editor as a
 * labelled placeholder: RemoteRPG fills it with the character's values. Only for designing.
 */
public class Part extends View {

    private final String label;
    private final boolean hideTitle;
    private final int lines;
    private final float density;
    private final Paint frame = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint bar = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);

    public Part(Context context, AttributeSet attrs) {
        super(context, attrs);
        density = getResources().getDisplayMetrics().density;
        TypedArray a = context.obtainStyledAttributes(attrs, R.styleable.Part);
        String part = a.getString(R.styleable.Part_part);
        int columns = a.getInt(R.styleable.Part_columns, 0);
        hideTitle = a.getBoolean(R.styleable.Part_hideTitle, false);
        a.recycle();
        String name = part == null ? "?" : part;
        label = labelOf(name) + (columns > 0 ? " \\u00b7 " + columns + " columns" : "");
        lines = linesOf(name);

        frame.setStyle(Paint.Style.STROKE);
        frame.setStrokeWidth(density);
        frame.setColor(0xFF9AA0AC);
        frame.setPathEffect(new DashPathEffect(new float[] {4 * density, 3 * density}, 0));
        bar.setColor(0xFFDDE1E8);
        text.setTextSize(12 * density);
        text.setColor(0xFF5B6270);
    }

    private static String labelOf(String part) {
        switch (part) {
            case "description": return "Description";
            case "stats": return "Stats";
            case "skills": return "Skills";
            case "hp": return "Hit points";
            case "gear": return "Gear/Effects";
            case "weapons": return "Weapons";
            case "hp:total": return "Total HP";
            default:
                int colon = part.indexOf(':');
                return colon < 0 ? part : part.substring(colon + 1);
        }
    }

    /** About as many lines as the part has on a sheet, for the placeholder's height. */
    private static int linesOf(String part) {
        if (part.startsWith("stat:") || part.startsWith("value:") || part.startsWith("hp:")) {
            return 1;
        }
        switch (part) {
            case "stats": return 2;
            case "skills": return 5;
            case "hp": return 4;
            case "weapons": return 3;
            default: return 3;
        }
    }

    @Override
    protected void onMeasure(int widthSpec, int heightSpec) {
        int head = hideTitle ? 8 : 26;
        setMeasuredDimension(resolveSize(Math.round(120 * density), widthSpec),
                resolveSize(Math.round((head + lines * 16) * density), heightSpec));
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float half = density / 2;
        canvas.drawRoundRect(new RectF(half, half, getWidth() - half, getHeight() - half), 4 * density,
                4 * density, frame);
        float top = 8 * density;
        if (!hideTitle) {
            canvas.drawText(label, 8 * density, top + 10 * density, text);
            top += 18 * density;
        }
        for (int i = 0; i < lines && top + 10 * density < getHeight(); i++) {
            canvas.drawRoundRect(new RectF(8 * density, top, getWidth() - 8 * density, top + 8 * density), 2 * density,
                    2 * density, bar);
            top += 16 * density;
        }
    }
}
`;
