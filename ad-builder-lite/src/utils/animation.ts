import Konva from 'konva';
import type { AnimationTrack, Keyframe, AnyEl, EasingType } from '../Types';

// Map our easing types to Konva's easing functions
export function getKonvaEasing(easing: EasingType): (t: number, b: number, c: number, d: number) => number {
  switch (easing) {
    case 'linear': return Konva.Easings.Linear;
    case 'ease': return Konva.Easings.EaseInOut;
    case 'ease-in': return Konva.Easings.EaseIn;
    case 'ease-out': return Konva.Easings.EaseOut;
    case 'ease-in-out': return Konva.Easings.EaseInOut;
    case 'bounce': return Konva.Easings.BounceEaseOut;
    case 'elastic': return (t, b, c, d) => Konva.Easings.ElasticEaseOut(t, b, c, d, 1, 0.3);
    default: return Konva.Easings.EaseOut;
  }
}

type NumericKeyframe = Keyframe & { value: number };

// Value at a given time; holds the first and last keyframe outside their range
function interpolate(keyframes: NumericKeyframe[], time: number): number {
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const nextIndex = sorted.findIndex(kf => kf.time > time);
  if (nextIndex === 0) return sorted[0].value;
  if (nextIndex === -1) return sorted[sorted.length - 1].value;

  const prev = sorted[nextIndex - 1];
  const next = sorted[nextIndex];
  const progress = (time - prev.time) / (next.time - prev.time);
  const eased = getKonvaEasing(next.easing || 'ease-out')(progress, 0, 1, 1);
  return prev.value + (next.value - prev.value) * eased;
}

// Returns null when the element has no position keyframes
export function getAnimatedPosition(
  elementId: string,
  currentTime: number,
  tracks: AnimationTrack[]
): { x: number; y: number } | null {
  const keyframes = tracks
    .find(t => t.elementId === elementId)
    ?.keyframes.filter(kf => kf.property === 'position' && typeof kf.value === 'object') ?? [];
  if (keyframes.length === 0) return null;

  const axis = (key: 'x' | 'y') => interpolate(
    keyframes.map(kf => ({ ...kf, value: (kf.value as { x: number; y: number })[key] })),
    currentTime
  );
  return { x: axis('x'), y: axis('y') };
}

// Get the animated value for a single numeric property at a specific time
export function getAnimatedValue(
  baseValue: number,
  property: string,
  elementId: string,
  currentTime: number,
  tracks: AnimationTrack[]
): number {
  const keyframes = tracks
    .find(t => t.elementId === elementId)
    ?.keyframes.filter((kf): kf is NumericKeyframe => kf.property === property && typeof kf.value === 'number') ?? [];
  return keyframes.length > 0 ? interpolate(keyframes, currentTime) : baseValue;
}

// The element as it looks at a given time, for scrubbing, playback and keyframe capture
export function getAnimatedElement(
  element: AnyEl,
  currentTime: number,
  tracks: AnimationTrack[]
): AnyEl {
  const valueOf = (property: string, base: number) =>
    getAnimatedValue(base, property, element.id, currentTime, tracks);
  // Scale is a multiplier on width and height
  const scale = valueOf('scale', 1);

  return {
    ...element,
    ...getAnimatedPosition(element.id, currentTime, tracks),
    width: valueOf('width', element.width) * scale,
    height: valueOf('height', element.height) * scale,
    rotation: valueOf('rotation', element.rotation ?? 0),
    opacity: valueOf('opacity', element.opacity ?? 1),
  };
}
