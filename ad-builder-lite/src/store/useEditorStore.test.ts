import { beforeEach, describe, expect, it } from 'vitest';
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
