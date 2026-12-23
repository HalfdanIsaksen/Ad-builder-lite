import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from './useEditorStore';

const store = () => useEditorStore.getState();
const timeline = () => store().timeline;

beforeEach(() => {
  store().clear();
});

describe('playback clock', () => {
  it('advances by elapsed time and playback speed', () => {
    store().playTimeline();
    store().advanceTimeline(0.5);
    store().setPlaybackSpeed(2);
    store().advanceTimeline(0.5);
    expect(timeline().currentTime).toBeCloseTo(1.5);
    expect(timeline().isPlaying).toBe(true);
  });

  it('stops exactly at the end without loop', () => {
    store().playTimeline();
    store().advanceTimeline(12);
    expect(timeline()).toMatchObject({ currentTime: 10, isPlaying: false });
  });

  it('carries the overshoot when looping', () => {
    store().toggleLoop();
    store().playTimeline();
    store().advanceTimeline(10.25);
    expect(timeline().currentTime).toBeCloseTo(0.25);
    expect(timeline().isPlaying).toBe(true);
  });

  it('restarts from the beginning when played at the end', () => {
    store().setTimelineTime(10);
    store().playTimeline();
    expect(timeline().currentTime).toBe(0);
  });
});

describe('keyframe editing', () => {
  const addRect = () => {
    store().addElement('rect', { x: 10, y: 20, width: 100, height: 50 });
    return store().elements[0].id;
  };
  const keyframes = () => timeline().tracks[0].keyframes;

  it('replaces the keyframe at the same time instead of adding another', () => {
    const id = addRect();
    store().addKeyframe(id, 'opacity', 1, 0.2);
    store().addKeyframe(id, 'opacity', 1, 0.8);
    store().addKeyframe(id, 'rotation', 1, 45);
    expect(keyframes().map((kf) => [kf.property, kf.value])).toEqual([['opacity', 0.8], ['rotation', 45]]);
  });

  it('edits the element when the property is not animated', () => {
    const id = addRect();
    store().addKeyframe(id, 'opacity', 0, 1);
    store().updateElement(id, { x: 99 });
    expect(store().elements[0].x).toBe(99);
    expect(keyframes()).toHaveLength(1);
  });

  it('writes a keyframe at the playhead when the property is animated', () => {
    const id = addRect();
    store().addKeyframe(id, 'position', 0, { x: 10, y: 20 });
    store().setTimelineTime(2);
    store().updateElement(id, { x: 60 });
    expect(keyframes()[1]).toMatchObject({ time: 2, value: { x: 60, y: 20 } });
    expect(store().elements[0]).toMatchObject({ x: 10, y: 20 });
  });

  it('adds no keyframe for animated values an edit leaves unchanged', () => {
    const id = addRect();
    store().addKeyframe(id, 'rotation', 0, 30);
    store().setTimelineTime(2);
    store().updateElement(id, { x: 5, y: 5, rotation: 30 - 1e-9 });
    expect(keyframes()).toHaveLength(1);
    expect(store().elements[0]).toMatchObject({ x: 5, rotation: 0 });
  });

  it('stores a resized width without the scale', () => {
    const id = addRect();
    store().addKeyframe(id, 'scale', 0, 2);
    store().updateElement(id, { width: 300 });
    expect(store().elements[0].width).toBe(150);
  });
});

describe('tracks', () => {
  const addAnimatedRect = () => {
    store().addElement('rect', { x: 10, y: 20 });
    const id = store().elements[0].id;
    store().addKeyframe(id, 'position', 0, { x: 10, y: 20 });
    return id;
  };

  it('keeps a locked track unchanged', () => {
    const id = addAnimatedRect();
    store().toggleTrackLock(timeline().tracks[0].id);
    const before = timeline().tracks;
    store().addKeyframe(id, 'opacity', 1, 0);
    store().updateElement(id, { x: 500 });
    store().removeKeyframe(before[0].keyframes[0].id);
    expect(timeline().tracks).toEqual(before);
    expect(store().elements[0].x).toBe(10);
  });

  it('deletes the track with its element', () => {
    store().removeElement(addAnimatedRect());
    expect(timeline().tracks).toEqual([]);
  });

  it('keeps other empty tracks when the last keyframe of one is removed', () => {
    addAnimatedRect();
    store().addElement('circle');
    store().createAnimationTrack(store().elements[1].id);
    store().removeKeyframe(timeline().tracks[0].keyframes[0].id);
    expect(timeline().tracks.map((t) => t.elementId)).toEqual([store().elements[1].id]);
  });

  it('keeps the playhead and duration valid when shortening', () => {
    const id = addAnimatedRect();
    store().addKeyframe(id, 'opacity', 9, 0);
    store().setTimelineTime(8);
    store().setTimelineDuration(5);
    expect(timeline()).toMatchObject({ duration: 5, currentTime: 5 });
    store().setTimelineDuration(NaN);
    expect(timeline().duration).toBe(1);
    expect(timeline().tracks[0].keyframes).toHaveLength(2);
  });
});

describe('saved project', () => {
  const KEY = 'adbuilder-lite';

  it('does not write while only the playhead moves', () => {
    store().addElement('rect');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    store().playTimeline();
    store().advanceTimeline(1);
    store().pauseTimeline();
    expect(write).not.toHaveBeenCalled();
    store().addElement('circle');
    expect(write).toHaveBeenCalledTimes(1);
    write.mockRestore();
  });

  it('saves neither the playhead nor the playing state', () => {
    store().playTimeline();
    store().advanceTimeline(1);
    store().addElement('rect');
    const saved = JSON.parse(localStorage.getItem(KEY)!).state;
    expect(saved.elements).toHaveLength(1);
    expect(saved.timeline).toMatchObject({ currentTime: 0, isPlaying: false });
  });

  it('loads a project saved mid-playback, paused at the start', async () => {
    const old = { elements: [{ id: 'a', type: 'rect', x: 1, y: 2, width: 3, height: 4 }], timeline: { ...timeline(), currentTime: 4, isPlaying: true, duration: 20 } };
    localStorage.setItem(KEY, JSON.stringify({ state: old, version: 0 }));
    await useEditorStore.persist.rehydrate();
    expect(store().elements).toHaveLength(1);
    expect(timeline()).toMatchObject({ currentTime: 0, isPlaying: false, duration: 20 });
  });
});
