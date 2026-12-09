import { describe, expect, it } from 'vitest';
import { firstDifference, recordingContext, RecordingContext } from './recording-context';

/** One call of each kind a recording holds. */
function drawing(change: Partial<{ x: number; color: string; stop: number; pixel: number }> = {}) {
  const { ctx, calls } = recordingContext(10, 10);
  const gradient = ctx.createLinearGradient(0, 0, 1, 1);
  gradient.addColorStop(change.stop ?? 0.5, '#ffffff');
  ctx.fillStyle = gradient;
  ctx.setLineDash([2, 3]);
  ctx.moveTo(change.x ?? 1, 2);
  ctx.fillStyle = change.color ?? '#000000';
  const image = ctx.createImageData(1, 1);
  image.data[0] = change.pixel ?? 0;
  ctx.putImageData(image, 0, 0);
  return calls;
}

describe('the recording context', () => {
  it('records each call with its name, the same method each time it is asked for', () => {
    const { ctx, calls } = recordingContext(10, 10);

    expect(ctx.lineTo).toBe(ctx.lineTo);
    ctx.lineTo(1, 2);
    ctx.lineTo(3, 4);
    ctx.lineWidth = 2;

    expect(calls).toEqual([
      { name: 'lineTo', args: [1, 2] },
      { name: 'lineTo', args: [3, 4] },
      { name: 'set lineWidth', args: [2] },
    ]);
  });
});

describe('firstDifference', () => {
  it('finds none in the same drawing made twice', () => {
    expect(firstDifference(drawing(), drawing())).toBe(-1);
    expect(firstDifference([], [])).toBe(-1);
  });

  it('finds the first call that differs, in a number, a color, a gradient stop or a pixel', () => {
    // The calls: createLinearGradient, set fillStyle (the gradient), setLineDash, moveTo, set fillStyle, createImageData,
    // putImageData.
    expect(firstDifference(drawing(), drawing({ stop: 0.6 }))).toBe(1);
    expect(firstDifference(drawing(), drawing({ x: 1.0000001 }))).toBe(3);
    expect(firstDifference(drawing(), drawing({ color: '#000001' }))).toBe(4);
    expect(firstDifference(drawing(), drawing({ pixel: 1 }))).toBe(6);
  });

  it('finds where one drawing goes on past the other', () => {
    const calls = drawing();

    expect(firstDifference(calls, calls.slice(0, 5))).toBe(5);
    expect(firstDifference(calls.slice(0, 5), calls)).toBe(5);
  });

  it('tells calls apart as toEqual does: by name, by NaN and -0, by kind and by keys', () => {
    const call = (name: string, ...args: unknown[]): RecordingContext['calls'] => [{ name, args }];

    expect(firstDifference(call('lineTo', 1), call('moveTo', 1))).toBe(0);
    expect(firstDifference(call('lineTo', NaN), call('lineTo', NaN))).toBe(-1);
    expect(firstDifference(call('lineTo', 0), call('lineTo', -0))).toBe(0);
    expect(firstDifference(call('lineTo', 1), call('lineTo', 1, 2))).toBe(0);
    expect(firstDifference(call('lineTo', 1), call('lineTo', '1'))).toBe(0);
    expect(firstDifference(call('fill', null), call('fill', {}))).toBe(0);
    expect(firstDifference(call('fill', [1]), call('fill', { 0: 1, length: 1 }))).toBe(0);
    expect(firstDifference(call('fill', [1]), call('fill', new Uint8ClampedArray([1])))).toBe(0);
    expect(firstDifference(call('fill', { a: 1 }), call('fill', { a: 1, b: 2 }))).toBe(0);
    expect(firstDifference(call('fill', { a: 1, b: 2 }), call('fill', { b: 2, a: 1 }))).toBe(-1);
    expect(firstDifference(call('fill', { a: 1 }), call('fill', { b: 1 }))).toBe(0);
  });
});
