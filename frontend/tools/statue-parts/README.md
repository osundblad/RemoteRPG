# Statue parts

The object generator's statues are put together from parts: bodies, arms, shoulders, wings, heads and the things
they hold. Each part is a picture in `frontend/public/statue-parts/`; where it attaches is in
`frontend/src/app/objects/statue-parts.ts`, and which parts make which statue in `statue-templates.ts`.

## Drawing a part

- Seen from straight above, the figure facing down (south), lit from the top left.
- A transparent background, with the ink outline in the picture itself.
- In greys when the part takes the statue's material: white for lit stone, middle grey (about 80%) for the
  material's own colour, darker greys for shadow, black for ink. The generator multiplies the material's colour
  over it. A part painted in its own colours (gold inlay, painted cloth) is marked `tint: false`.
- No shadow on the ground: the generator draws one under the whole statue.
- SVG, PNG or WebP. The picture is stretched to the part's size in units, whatever its pixel size, so draw it large
  enough to stay sharp (a 200-unit figure part is drawn up to about 600 pixels across).

## Units

Figure parts (bodies, arms, shoulders, wings, tails, busts, giant faces) share one 200 by 200 space with the
statue's centre at (100, 100), so they fit together as drawn: on a standing figure the neck is at about (100, 86),
the shoulders at about (55, 90) and (145, 90). The heads of figures have a 60 by 60 box of their own, centred; the
larger heads of busts, lions and dragons, and the broken pieces, 100 by 100; held things a box of their own, pointing
down, with the grip near the top. Only the right arm and right wing are drawn (on the left of the picture); the left
ones are mirrored. A slot can scale a part (`size`), so one head can serve a figure and a pile of broken pieces.

## Adding or changing a part

1. Draw it, or add its shapes to `parts.mjs` and run `node tools/statue-parts/build.mjs` from `frontend/` to write
   the SVGs in the shared style (`style.mjs`: ink, grain, shading and carved grooves).
2. Add it to `STATUE_PARTS` in `statue-parts.ts`: its file, its size in units, the point it attaches by (`pivot`),
   the joints others attach to (`sockets`) and, for something held that can break, where it may snap (`snap`).
3. Name it in a slot of a template in `statue-templates.ts`.
4. Add its file to the imports and `FILES` in `statue-parts.spec.ts`; the tests check every part has its picture,
   its points lie inside it, and every slot's joint exists.

## Kinds of statue

A template is a list of slots. The first is the root (a body, a bust, a face); the others attach to a joint of the
part in their `parent` slot (the root by default), may be optional (`chance`), mirrored (`mirror`, or at random with
`mirrorChance` for a tail that curls either way), turned (`angle`, plus up to `rotate` either way) and scaled
(`size`, plus up to `scale`). A broken statue loses a slot marked `breaks: 'off'` (a stump is left on a neck) or has
one marked `breaks: 'snap'` broken across where its part's `snap` allows. A template with `scatter` is not a statue
but pieces lying about: a few of its slots' parts and some rubble, spread over the picture.
