import Konva from 'konva';
import type { AnimationTrack, Keyframe, AnyEl, EasingType } from '../Types';

// Active Konva animations registry
const activeAnimations = new Map<string, Konva.Tween[]>();

// Map our easing types to Konva's easing functions
function getKonvaEasing(easing: EasingType): (t: number, b: number, c: number, d: number) => number {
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

// Create Konva tweens for element animation starting from current time
export function createKonvaAnimations(
  node: Konva.Node,
  elementId: string,
  tracks: AnimationTrack[],
  currentTime: number = 0,
  playbackSpeed: number = 1
): void {
  // Clear existing animations
  stopElementAnimations(elementId);

  // Safety checks
  if (!node || !elementId || !tracks) return;
  
  const track = tracks.find(t => t.elementId === elementId);
  if (!track || track.keyframes.length === 0) return;

  const animations: Konva.Tween[] = [];
  
  // Group keyframes by property
  const propertiesMap = new Map<string, Keyframe[]>();
  track.keyframes.forEach(kf => {
    if (!propertiesMap.has(kf.property)) {
      propertiesMap.set(kf.property, []);
    }
    propertiesMap.get(kf.property)!.push(kf);
  });

  // Create tweens for each property
  propertiesMap.forEach((keyframes, property) => {
    keyframes.sort((a, b) => a.time - b.time);
    
    // Find keyframes that occur after current time
    const futureKeyframes = keyframes.filter(kf => kf.time > currentTime);
    if (futureKeyframes.length === 0) return;
    // Handle position property specially
    if (property === 'position') {
      // Set initial position based on current time
      const initialPosition = getAnimatedPosition(elementId, currentTime, tracks);
      if (initialPosition) node.setAttrs(initialPosition);
      node.getLayer()?.batchDraw();

      // Create sequential tweens for future position keyframes
      let lastTime = currentTime;
      
      futureKeyframes.forEach((kf) => {
        const duration = (kf.time - lastTime) * 1000 / playbackSpeed;
        const delay = (lastTime - currentTime) * 1000 / playbackSpeed;
        
         const position = typeof kf.value === 'object' && 'x' in kf.value 
          ? kf.value 
          : { x: 0, y: 0 };
        
        const tween = new Konva.Tween({
          node,
          duration,
          easing: getKonvaEasing(kf.easing || 'ease-out'),
          x: position.x,
          y: position.y
        });
        
        if (delay > 0) {
          setTimeout(() => tween.play(), delay);
        } else {
          setTimeout(() => tween.play(), 16);
        }
        
        animations.push(tween);
        lastTime = kf.time;
      });
    } else {
      // Handle other properties (width, height, rotation, opacity, scale)
      const initialValue = getAnimatedValue(node.getAttr(property) || 0, 
      property, 
      elementId, 
      currentTime, 
      tracks
      );
      
      if (property === 'scale') {
        node.scaleX(initialValue);
        node.scaleY(initialValue);
      } else {
        node.setAttr(property, initialValue);
      }
      node.getLayer()?.batchDraw();
      
      let lastTime = currentTime;
      
      futureKeyframes.forEach((kf) => {
        const duration = (kf.time - lastTime) * 1000 / playbackSpeed;
        const delay = (lastTime - currentTime) * 1000 / playbackSpeed;
        
        const tweenConfig: any = {
          node,
          duration,
          easing: getKonvaEasing(kf.easing || 'ease-out')
        };

        const value = typeof kf.value === 'number' ? kf.value : 1;

        if (property === 'scale') {
          tweenConfig.scaleX = value;
          tweenConfig.scaleY = value;
        } else {
          tweenConfig[property] = value;
        }

        const tween = new Konva.Tween(tweenConfig);
        
        if (delay > 0) {
          setTimeout(() => tween.play(), delay);
        } else {
          setTimeout(() => tween.play(), 16);
        }
        
        animations.push(tween);
        lastTime = kf.time;
      });
    }
  });

  activeAnimations.set(elementId, animations);
}

// Stop all animations for an element
export function stopElementAnimations(elementId: string): void {
  const animations = activeAnimations.get(elementId);
  if (animations) {
    animations.forEach(tween => {
      tween.destroy();
    });
    activeAnimations.delete(elementId);
  }
}

// Stop all active animations
export function stopAllAnimations(): void {
  activeAnimations.forEach((animations) => {
    animations.forEach(tween => tween.destroy());
  });
  activeAnimations.clear();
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

// Apply all animations to an element (for timeline scrubbing)
export function getAnimatedElement(
  element: AnyEl,
  currentTime: number,
  tracks: AnimationTrack[]
): AnyEl {
  const animatedElement = { ...element };

  const position = getAnimatedPosition(element.id, currentTime, tracks);
  if (position) Object.assign(animatedElement, position);

  // Handle other properties with proper fallbacks
  const animatedWidth = getAnimatedValue(element.width, 'width', element.id, currentTime, tracks);
  if (animatedWidth !== element.width) animatedElement.width = animatedWidth;

  const animatedHeight = getAnimatedValue(element.height, 'height', element.id, currentTime, tracks);
  if (animatedHeight !== element.height) animatedElement.height = animatedHeight;

  const animatedRotation = getAnimatedValue(element.rotation || 0, 'rotation', element.id, currentTime, tracks);
  animatedElement.rotation = animatedRotation;

  const animatedOpacity = getAnimatedValue(element.opacity ?? 1, 'opacity', element.id, currentTime, tracks);
  animatedElement.opacity = animatedOpacity;

  // Scale is applied as a multiplier to width/height
  const scale = getAnimatedValue(1, 'scale', element.id, currentTime, tracks);
  if (scale !== 1 && scale > 0) {
    animatedElement.width *= scale;
    animatedElement.height *= scale;
  }

  return animatedElement;
}


// Check if an element has any animations
export function hasAnimations(elementId: string, tracks: AnimationTrack[]): boolean {
  return tracks.some(track => track.elementId === elementId && track.keyframes.length > 0);
}

// Get all animated properties for an element
export function getAnimatedProperties(elementId: string, tracks: AnimationTrack[]): string[] {
  const track = tracks.find(t => t.elementId === elementId);
  if (!track) return [];
  
  const properties = new Set(track.keyframes.map(kf => kf.property));
  return Array.from(properties);
}