import { describe, expect, it } from 'vitest';
import { DEFAULT_ZOOM, ZOOM_LEVELS, readZoom, stepZoom } from '../../src/app/zoomStore';

describe('zoom of the interface (30/11/2026)', () => {
  it('reads only a level offered; anything else is 100%', () => {
    expect(DEFAULT_ZOOM).toBe(100);
    for (const z of ZOOM_LEVELS) expect(readZoom(z)).toBe(z);
    for (const bad of [undefined, null, '80', 0.8, 85, 200, -1, {}]) expect(readZoom(bad), String(bad)).toBe(100);
  });

  it('steps one level up or down and stays at the ends', () => {
    expect(stepZoom(100, -1)).toBe(90);
    expect(stepZoom(90, -1)).toBe(80);
    expect(stepZoom(100, 1)).toBe(110);
    expect(stepZoom(ZOOM_LEVELS[0], -1)).toBe(ZOOM_LEVELS[0]);
    expect(stepZoom(125, 1)).toBe(125);
  });
});
