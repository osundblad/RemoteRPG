import { GM_PING_COLOR, pingColor } from './ping-color';

describe('pingColor', () => {
  it('gives the GM gold', () => {
    expect(pingColor('anyone', 'GM')).toBe(GM_PING_COLOR);
  });

  it('gives a player the same colour every time, never the GM gold', () => {
    const id = '3f2b8c1e-5a7d-4e2f-9b61-0c4d8e7a1f23';
    expect(pingColor(id, 'PLAYER')).toBe(pingColor(id, 'PLAYER'));
    expect(pingColor(id, 'PLAYER')).not.toBe(GM_PING_COLOR);
    expect(pingColor(id, 'PLAYER')).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('spreads players over the colours', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `participant-${i}`);
    expect(new Set(ids.map((id) => pingColor(id, 'PLAYER'))).size).toBeGreaterThan(4);
  });
});
