import { describe, expect, it } from 'vitest';
import armPlateForward from '../../../public/statue-parts/arm-plate-forward.svg' with {
  loader: 'text',
};
import armPlateIn from '../../../public/statue-parts/arm-plate-in.svg' with { loader: 'text' };
import armSleeveForward from '../../../public/statue-parts/arm-sleeve-forward.svg' with {
  loader: 'text',
};
import armSleeveIn from '../../../public/statue-parts/arm-sleeve-in.svg' with { loader: 'text' };
import axe from '../../../public/statue-parts/axe.svg' with { loader: 'text' };
import batWing from '../../../public/statue-parts/bat-wing.svg' with { loader: 'text' };
import bodyArmour from '../../../public/statue-parts/body-armour.svg' with { loader: 'text' };
import bodyRobe from '../../../public/statue-parts/body-robe.svg' with { loader: 'text' };
import bodyRoyal from '../../../public/statue-parts/body-royal.svg' with { loader: 'text' };
import book from '../../../public/statue-parts/book.svg' with { loader: 'text' };
import bustArmour from '../../../public/statue-parts/bust-armour.svg' with { loader: 'text' };
import bustBearded from '../../../public/statue-parts/bust-bearded.svg' with { loader: 'text' };
import bustCurls from '../../../public/statue-parts/bust-curls.svg' with { loader: 'text' };
import bustToga from '../../../public/statue-parts/bust-toga.svg' with { loader: 'text' };
import dragonBody from '../../../public/statue-parts/dragon-body.svg' with { loader: 'text' };
import dragonHead from '../../../public/statue-parts/dragon-head.svg' with { loader: 'text' };
import dragonTail from '../../../public/statue-parts/dragon-tail.svg' with { loader: 'text' };
import faceCrown from '../../../public/statue-parts/face-crown.svg' with { loader: 'text' };
import gargoyleBody from '../../../public/statue-parts/gargoyle-body.svg' with { loader: 'text' };
import gargoyleHead from '../../../public/statue-parts/gargoyle-head.svg' with { loader: 'text' };
import giantFaceHooded from '../../../public/statue-parts/giant-face-hooded.svg' with {
  loader: 'text',
};
import giantFace from '../../../public/statue-parts/giant-face.svg' with { loader: 'text' };
import greatsword from '../../../public/statue-parts/greatsword.svg' with { loader: 'text' };
import headCrown from '../../../public/statue-parts/head-crown.svg' with { loader: 'text' };
import headLongHair from '../../../public/statue-parts/head-long-hair.svg' with { loader: 'text' };
import headTonsure from '../../../public/statue-parts/head-tonsure.svg' with { loader: 'text' };
import helmGreat from '../../../public/statue-parts/helm-great.svg' with { loader: 'text' };
import helmVisor from '../../../public/statue-parts/helm-visor.svg' with { loader: 'text' };
import hood from '../../../public/statue-parts/hood.svg' with { loader: 'text' };
import lionBody from '../../../public/statue-parts/lion-body.svg' with { loader: 'text' };
import lionHead from '../../../public/statue-parts/lion-head.svg' with { loader: 'text' };
import lionTail from '../../../public/statue-parts/lion-tail.svg' with { loader: 'text' };
import mace from '../../../public/statue-parts/mace.svg' with { loader: 'text' };
import neckStump from '../../../public/statue-parts/neck-stump.svg' with { loader: 'text' };
import pauldrons from '../../../public/statue-parts/pauldrons.svg' with { loader: 'text' };
import pieceChunk from '../../../public/statue-parts/piece-chunk.svg' with { loader: 'text' };
import pieceFoot from '../../../public/statue-parts/piece-foot.svg' with { loader: 'text' };
import pieceForearm from '../../../public/statue-parts/piece-forearm.svg' with { loader: 'text' };
import pieceHand from '../../../public/statue-parts/piece-hand.svg' with { loader: 'text' };
import sceptre from '../../../public/statue-parts/sceptre.svg' with { loader: 'text' };
import serpentCoil from '../../../public/statue-parts/serpent-coil.svg' with { loader: 'text' };
import serpentHead from '../../../public/statue-parts/serpent-head.svg' with { loader: 'text' };
import shieldKite from '../../../public/statue-parts/shield-kite.svg' with { loader: 'text' };
import shieldRound from '../../../public/statue-parts/shield-round.svg' with { loader: 'text' };
import spear from '../../../public/statue-parts/spear.svg' with { loader: 'text' };
import staff from '../../../public/statue-parts/staff.svg' with { loader: 'text' };
import sword from '../../../public/statue-parts/sword.svg' with { loader: 'text' };
import wing from '../../../public/statue-parts/wing.svg' with { loader: 'text' };
import { PartPoint, STATUE_PARTS, statuePart } from './statue-parts';
import { STATUE_TEMPLATES } from './statue-templates';

/** The pictures in public/statue-parts; a part added to the catalogue needs its file added here too. */
const FILES: Record<string, string | Uint8Array> = {
  'arm-plate-forward.svg': armPlateForward,
  'arm-plate-in.svg': armPlateIn,
  'arm-sleeve-forward.svg': armSleeveForward,
  'arm-sleeve-in.svg': armSleeveIn,
  'axe.svg': axe,
  'bat-wing.svg': batWing,
  'body-armour.svg': bodyArmour,
  'body-robe.svg': bodyRobe,
  'body-royal.svg': bodyRoyal,
  'book.svg': book,
  'bust-armour.svg': bustArmour,
  'bust-bearded.svg': bustBearded,
  'bust-curls.svg': bustCurls,
  'bust-toga.svg': bustToga,
  'dragon-body.svg': dragonBody,
  'dragon-head.svg': dragonHead,
  'dragon-tail.svg': dragonTail,
  'face-crown.svg': faceCrown,
  'gargoyle-body.svg': gargoyleBody,
  'gargoyle-head.svg': gargoyleHead,
  'giant-face-hooded.svg': giantFaceHooded,
  'giant-face.svg': giantFace,
  'greatsword.svg': greatsword,
  'head-crown.svg': headCrown,
  'head-long-hair.svg': headLongHair,
  'head-tonsure.svg': headTonsure,
  'helm-great.svg': helmGreat,
  'helm-visor.svg': helmVisor,
  'hood.svg': hood,
  'lion-body.svg': lionBody,
  'lion-head.svg': lionHead,
  'lion-tail.svg': lionTail,
  'mace.svg': mace,
  'neck-stump.svg': neckStump,
  'pauldrons.svg': pauldrons,
  'piece-chunk.svg': pieceChunk,
  'piece-foot.svg': pieceFoot,
  'piece-forearm.svg': pieceForearm,
  'piece-hand.svg': pieceHand,
  'sceptre.svg': sceptre,
  'serpent-coil.svg': serpentCoil,
  'serpent-head.svg': serpentHead,
  'shield-kite.svg': shieldKite,
  'shield-round.svg': shieldRound,
  'spear.svg': spear,
  'staff.svg': staff,
  'sword.svg': sword,
  'wing.svg': wing,
};

const inside = (p: PartPoint, width: number, height: number) =>
  p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;

describe('the statue parts', () => {
  it('have unique ids, and every part has its picture and every picture a part', () => {
    const ids = STATUE_PARTS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(STATUE_PARTS.map((p) => p.file).sort()).toEqual(Object.keys(FILES).sort());
  });

  it.each(STATUE_PARTS.map((p) => [p.id, p] as const))(
    '%s has its picture (an SVG of its size in units), its pivot, joints and snap inside it',
    (_, part) => {
      const picture = FILES[part.file];
      expect(picture).toBeDefined();
      if (part.file.endsWith('.svg')) {
        expect(picture).toContain(`viewBox="0 0 ${part.width} ${part.height}"`);
      }
      expect(inside(part.pivot, part.width, part.height)).toBe(true);
      for (const socket of Object.values(part.sockets ?? {})) {
        expect(inside(socket, part.width, part.height)).toBe(true);
      }
      if (part.snap) {
        expect(part.snap[0]).toBeLessThan(part.snap[1]);
        expect(part.snap[0]).toBeGreaterThan(part.pivot.y);
        expect(part.snap[1]).toBeLessThan(part.height);
      }
    },
  );

  it('throws for an unknown part', () => {
    expect(() => statuePart('nonsense')).toThrow('nonsense');
  });
});

describe('the statue templates', () => {
  it.each(STATUE_TEMPLATES.map((t) => [t.id, t] as const))(
    '%s names only parts that exist, and joints that every part its slots attach to has',
    (_, template) => {
      const names = template.slots.map((s) => s.name);
      expect(new Set(names).size).toBe(names.length);
      for (const slot of template.slots) {
        for (const id of [...slot.parts, ...Object.values(slot.choice?.parts ?? {})]) {
          expect(() => statuePart(id)).not.toThrow();
        }
      }
      if (template.scatter) {
        // Scattered pieces lie on their own, attached to nothing.
        expect(template.slots.every((s) => s.socket === undefined)).toBe(true);
        expect(names).toContain(template.scatter.rubble);
        return;
      }
      const [root, ...others] = template.slots;
      expect(root.socket).toBeUndefined();
      for (const slot of others) {
        const holder = template.slots.find((s) => s.name === (slot.parent ?? root.name));
        expect(holder, `${slot.name}'s holder`).toBeDefined();
        // The holder comes first, so it is placed before the slots that hang from it.
        expect(names.indexOf(holder!.name)).toBeLessThan(names.indexOf(slot.name));
        for (const id of holder!.parts) {
          expect(statuePart(id).sockets?.[slot.socket!], `${id} has ${slot.socket}`).toBeDefined();
        }
      }
    },
  );
});
