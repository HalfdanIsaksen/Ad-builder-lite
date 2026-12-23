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
