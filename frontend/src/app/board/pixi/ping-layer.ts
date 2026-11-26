import { Container, Graphics, Point, Text } from 'pixi.js';
import { parseColor } from '../geometry';
import { PING_DURATION_MS, pingLook, prefersReducedMotion } from '../ping-look';
import { RenderScheduler } from '../render-scheduler';
import { edgeArrow } from './view-maths';
import { Viewport } from './viewport';

/** Distance (screen pixels) from the window edge for the arrow that points at a ping outside the view. */
const PING_EDGE_MARGIN = 26;
const MAX_PINGS = 12;

interface ActivePing {
  mapId: string;
  x: number;
  y: number;
  color: number;
  started: number;
  rings: Graphics;
  label: Text;
  /** Drawn still, for a viewer who asked for less motion: it is drawn with the board, and a timer takes it away. */
  still: boolean;
  /** The timer that takes a still ping away at the end of its life; null for a moving one, which the frames end. */
  removal: ReturnType<typeof setTimeout> | null;
}

/**
 * The pings shown: pulses at map points, in the pinger's color with their name. They are drawn in screen space,
 * above the board, so they keep their size at any zoom; frame after frame while they move, and with the board only
 * when they stand still (see {@link pingLook}).
 */
export class PingLayer {
  readonly layer = new Container();
  private pings: ActivePing[] = [];

  /**
   * @param scheduler draws the board, frame after frame while pings move
   * @param mapId the map shown, whose pings are drawn
   */
  constructor(
    private readonly view: Viewport,
    private readonly scheduler: RenderScheduler,
    private readonly mapId: () => string | null,
  ) {
    this.layer.eventMode = 'none';
  }

  /**
   * Shows a pulse at a map point, in the pinger's color with their name. A ping for a map that is not shown yet (a pull
   * that switches maps) waits for it. Outside the view an arrow at the window edge points the way. For a viewer who
   * asked for less motion it is a still ring for the same time instead (see {@link pingLook}).
   */
  show(mapId: string, x: number, y: number, color: string, name: string): void {
    const rings = new Graphics();
    const label = new Text({
      text: name,
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: 13,
        fontWeight: '600',
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 4 },
      },
    });
    label.anchor.set(0.5, 0);
    this.layer.addChild(rings, label);
    const ping: ActivePing = {
      mapId,
      x,
      y,
      color: parseColor(color).color,
      started: performance.now(),
      rings,
      label,
      still: prefersReducedMotion(),
      removal: null,
    };
    this.pings.push(ping);
    while (this.pings.length > MAX_PINGS) {
      this.drop(this.pings[0]);
    }
    if (ping.still) {
      // Nothing moves, so no frame after frame: it is drawn with the board, and taken away when its time is up.
      ping.removal = setTimeout(() => {
        this.drop(ping);
        this.scheduler.request();
      }, PING_DURATION_MS);
      this.scheduler.request();
    } else {
      this.scheduler.animate(this.animate);
    }
  }

  /** Takes every ping away, as no map is shown. */
  dropAll(): void {
    this.pings.forEach((ping) => this.drop(ping));
  }

  /** Takes away the pings for other maps than {@code mapId}, which is shown now. */
  dropOtherMaps(mapId: string): void {
    this.pings.filter((ping) => ping.mapId !== mapId).forEach((ping) => this.drop(ping));
  }

  /**
   * Before each drawing of the board: lays the pings over it as they look now (see {@link pingLook}), each on its map
   * point, or as an arrow at the window edge pointing at it.
   */
  draw(): void {
    if (this.pings.length === 0) {
      return;
    }
    const now = performance.now();
    // The panels lie over the canvas's sides: a ping under one is out of sight too.
    const area = this.view.visibleArea();
    const mapId = this.mapId();
    for (const ping of this.pings) {
      const age = now - ping.started;
      const { rings, label, color } = ping;
      const shown = ping.mapId === mapId;
      rings.visible = shown;
      label.visible = shown;
      if (!shown) {
        continue;
      }
      const look = pingLook(age, ping.still);
      const fade = look.fade;
      const s = this.view.toScreen(new Point(ping.x, ping.y));
      rings.clear();
      if (
        s.x >= area.x &&
        s.x <= area.x + area.width &&
        s.y >= area.y &&
        s.y <= area.y + area.height
      ) {
        for (const ring of look.rings) {
          rings.circle(s.x, s.y, ring.radius).stroke({ width: 3, color, alpha: ring.alpha });
        }
        rings
          .circle(s.x, s.y, 5)
          .fill({ color, alpha: fade })
          .stroke({ width: 1.5, color: 0x000000, alpha: 0.6 * fade });
        label.anchor.set(0.5, 0);
        label.position.set(s.x, s.y + 12);
      } else {
        const { x: ax, y: ay, angle } = edgeArrow(s, area, PING_EDGE_MARGIN);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        rings
          .poly([
            ax + cos * 14,
            ay + sin * 14,
            ax - cos * 8 - sin * 10,
            ay - sin * 8 + cos * 10,
            ax - cos * 8 + sin * 10,
            ay - sin * 8 - cos * 10,
          ])
          .fill({ color, alpha: fade * look.pulse })
          .stroke({ width: 2, color: 0x000000, alpha: 0.5 * fade });
        label.anchor.set(0.5, 0.5);
        label.position.set(ax - cos * 30, ay - sin * 30);
      }
      label.alpha = fade;
    }
  }

  /** Stops the timers of the still pings, as the board is destroyed: they would come back to a board that is gone. */
  destroy(): void {
    for (const ping of this.pings) {
      if (ping.removal !== null) {
        clearTimeout(ping.removal);
      }
    }
  }

  private drop(ping: ActivePing): void {
    if (ping.removal !== null) {
      clearTimeout(ping.removal);
    }
    this.pings = this.pings.filter((p) => p !== ping);
    ping.rings.destroy();
    ping.label.destroy();
  }

  /**
   * Each frame while a moving ping is shown: takes away the moving pings whose time is up, and returns whether any are
   * left, so the board is drawn frame after frame only while there are. A still ping needs no frames (see show).
   */
  private readonly animate = (): boolean => {
    const now = performance.now();
    this.pings
      .filter((ping) => !ping.still && now - ping.started >= PING_DURATION_MS)
      .forEach((ping) => this.drop(ping));
    return this.pings.some((ping) => !ping.still);
  };
}
