import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../store/useEditorStore';
import Timeline from './Timeline';

const store = () => useEditorStore.getState();
const track = () => store().timeline.tracks[0];

beforeEach(() => {
  store().clear();
  store().addElement('rect', { opacity: 1 });
  store().createAnimationTrack(store().elements[0].id);
});
afterEach(cleanup);

describe('Timeline', () => {
  it('captures the value shown at the playhead', () => {
    const id = store().elements[0].id;
    store().addKeyframe(id, 'opacity', 0, 0);
    store().addKeyframe(id, 'opacity', 4, 0.5);
    store().setTimelineTime(6);
    render(<Timeline />);
    fireEvent.click(screen.getByTitle('Add opacity keyframe'));
    expect(track().keyframes[2]).toMatchObject({ time: 6, value: 0.5 });
  });

  it('toggles playback', () => {
    render(<Timeline />);
    const play = screen.getAllByRole('button')[0];
    fireEvent.click(play);
    expect(store().timeline.isPlaying).toBe(true);
    fireEvent.click(play);
    expect(store().timeline.isPlaying).toBe(false);
  });

  it('leaves the playhead alone when using the track buttons', () => {
    store().setTimelineTime(3);
    render(<Timeline />);
    fireEvent.click(screen.getByTitle('Hide element'));
    fireEvent.click(screen.getByTitle('Lock track'));
    expect(track()).toMatchObject({ visible: false, locked: true });
    expect(store().timeline.currentTime).toBe(3);
  });
});
