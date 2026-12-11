import { describe, expect, it } from 'vitest';
import { BASE_MIN_WIDTH, BASE_SCALE, DEFAULT_ZOOM, ZOOM_LEVELS, baseScale, migrateLegacyZoom, readZoom, scaleOf, stepZoom } from '../../src/app/zoomStore';

describe('zoom of the interface (30/11/2026; base of 11/12/2026)', () => {
  it('reads only a level offered; anything else is 100%', () => {
    expect(DEFAULT_ZOOM).toBe(100);
    for (const z of ZOOM_LEVELS) expect(readZoom(z)).toBe(z);
    for (const bad of [undefined, null, '80', 0.8, 85, 200, -1, {}]) expect(readZoom(bad), String(bad)).toBe(100);
  });

  it('steps one level up or down and stays at the ends', () => {
    expect(stepZoom(100, -1)).toBe(90);
    expect(stepZoom(90, -1)).toBe(80);
    expect(stepZoom(100, 1)).toBe(110);
    expect(stepZoom(125, 1)).toBe(150);
    expect(stepZoom(ZOOM_LEVELS[0], -1)).toBe(ZOOM_LEVELS[0]);
    expect(stepZoom(150, 1)).toBe(150);
  });

  it('makes 100% the former 80% on a computer screen; a phone keeps the size of the style sheets', () => {
    expect(BASE_SCALE).toBe(0.8);
    expect(baseScale(BASE_MIN_WIDTH)).toBe(0.8);
    expect(baseScale(1366)).toBe(0.8);
    expect(baseScale(BASE_MIN_WIDTH - 1)).toBe(1);
    expect(scaleOf(100, 0.8)).toBeCloseTo(0.8, 10);
    expect(scaleOf(125, 0.8)).toBeCloseTo(1, 10);
    expect(scaleOf(80, 1)).toBeCloseTo(0.8, 10);
  });

  it('carries a level saved before the new base to the same size on the screen', () => {
    // 80% chosen before = the new 100%; 100% before = 125%; the nearest level otherwise.
    expect(migrateLegacyZoom(80)).toBe(100);
    expect(migrateLegacyZoom(100)).toBe(125);
    expect(migrateLegacyZoom(125)).toBe(150);
    expect(migrateLegacyZoom(70)).toBe(90);
    expect(migrateLegacyZoom(90)).toBe(110);
    for (const bad of [undefined, '80', 85, null]) expect(migrateLegacyZoom(bad), String(bad)).toBeNull();
  });
});
