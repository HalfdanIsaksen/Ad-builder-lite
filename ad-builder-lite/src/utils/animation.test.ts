import { describe, expect, it } from 'vitest';
import { getAnimatedElement, getAnimatedPosition, getAnimatedValue } from './animation';
import type { AnyEl, AnimationProperty, AnimationTrack, EasingType, Keyframe } from '../Types';

function track(property: AnimationProperty, points: [number, Keyframe['value']][], easing: EasingType = 'linear'): AnimationTrack {
  return {
    id: 't1',
    elementId: 'a',
    visible: true,
    locked: false,
    expanded: true,
    keyframes: points.map(([time, value], i) => ({ id: `k${i}`, elementId: 'a', property, time, value, easing })),
  };
}

describe('getAnimatedValue', () => {
  const tracks = [track('width', [[1, 100], [3, 200]])];

  it('interpolates between keyframes', () => {
    expect(getAnimatedValue(50, 'width', 'a', 2, tracks)).toBeCloseTo(150);
  });

  it('holds the first and last value outside the keyframes', () => {
    expect(getAnimatedValue(50, 'width', 'a', 0, tracks)).toBe(100);
    expect(getAnimatedValue(50, 'width', 'a', 9, tracks)).toBe(200);
  });

  it('returns the base value without keyframes', () => {
    expect(getAnimatedValue(50, 'height', 'a', 2, tracks)).toBe(50);
    expect(getAnimatedValue(50, 'width', 'other', 2, tracks)).toBe(50);
  });

  it('applies the easing of the keyframe it moves towards', () => {
    const eased = [track('width', [[0, 0], [1, 100]], 'ease-out')];
    expect(getAnimatedValue(0, 'width', 'a', 0.5, eased)).toBeCloseTo(75);
  });
});

describe('getAnimatedPosition', () => {
  it('interpolates both axes', () => {
    const tracks = [track('position', [[0, { x: 0, y: 10 }], [2, { x: 100, y: 30 }]])];
    expect(getAnimatedPosition('a', 1, tracks)).toEqual({ x: 50, y: 20 });
  });
});

describe('getAnimatedElement', () => {
  const rect: AnyEl = { id: 'a', type: 'rect', x: 40, y: 40, width: 100, height: 50 };

  it('keeps an opacity of 0', () => {
    expect(getAnimatedElement({ ...rect, opacity: 0 }, 0, []).opacity).toBe(0);
  });

  it('moves to a keyframe at the origin', () => {
    const tracks = [track('position', [[0, { x: 0, y: 0 }]])];
    expect(getAnimatedElement(rect, 0, tracks)).toMatchObject({ x: 0, y: 0 });
  });

  it('keeps the base position without position keyframes', () => {
    expect(getAnimatedElement(rect, 0, [track('width', [[0, 10]])])).toMatchObject({ x: 40, y: 40, width: 10 });
  });

  it('applies scale to the size once', () => {
    expect(getAnimatedElement(rect, 0, [track('scale', [[0, 2]])])).toMatchObject({ width: 200, height: 100 });
    expect(getAnimatedElement(rect, 0, [track('scale', [[0, 0]])])).toMatchObject({ width: 0, height: 0 });
  });
});
