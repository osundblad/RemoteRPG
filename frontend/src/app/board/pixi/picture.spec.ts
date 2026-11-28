import { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { hideUi, markUi } from './picture';

describe('hideUi', () => {
  it('hides what is labelled UI, deep down too, and shows it again; the rest stays as it was', () => {
    const root = new Container();
    const layer = new Container();
    const token = new Container();
    // A part with a label of its own, as an object's selection has.
    const ring = markUi(new Graphics({ label: 'selection' }));
    const face = new Graphics();
    token.addChild(ring, face);
    layer.addChild(token);
    const preview = markUi(new Graphics());
    const offBefore = markUi(new Graphics());
    offBefore.visible = false;
    root.addChild(layer, preview, offBefore);

    const show = hideUi(root);

    expect([ring.visible, preview.visible, offBefore.visible]).toEqual([false, false, false]);
    expect([layer.visible, token.visible, face.visible]).toEqual([true, true, true]);
    expect(ring.label).toBe('selection');

    show();

    expect([ring.visible, preview.visible]).toEqual([true, true]);
    // Hidden before the picture: still hidden after it.
    expect(offBefore.visible).toBe(false);
  });
});
