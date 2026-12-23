import { describe, expect, it } from 'vitest';
import { buildAnimatedHTML, buildStaticHTML } from './exporters';
import type { AnimationTrack, AnyEl, Keyframe, TimelineState } from '../Types';

const rect: AnyEl = { id: '9abc', type: 'rect', x: 10, y: 20, width: 100, height: 50, fill: '#ff0000' };

function build(elements: AnyEl[], keyframes: Partial<Keyframe>[] = [], options: { timeline?: Partial<TimelineState>; track?: Partial<AnimationTrack> } = {}) {
  const track: AnimationTrack = {
    id: 't', elementId: '9abc', visible: true, locked: false, expanded: true,
    keyframes: keyframes.map((kf, i) => ({ id: `k${i}`, elementId: '9abc', easing: 'linear', ...kf }) as Keyframe),
    ...options.track,
  };
  const timeline: TimelineState = { currentTime: 0, duration: 10, isPlaying: false, playbackSpeed: 1, loop: false, tracks: [track], ...options.timeline };
  const html = buildAnimatedHTML({ elements, timeline, preset: 'desktop' }, { clickUrl: 'https://example.com' });
  return { html, doc: new DOMParser().parseFromString(html, 'text/html') };
}

describe('buildAnimatedHTML', () => {
  it('contains a script browsers can parse', () => {
    const script = build([rect]).doc.querySelector('script')!.textContent!;
    expect(() => new Function(script)).not.toThrow();
  });

  it('exports every element type with a valid selector', () => {
    const { html, doc } = build([
      rect,
      { ...rect, id: '1', type: 'circle' },
      { ...rect, id: '2', type: 'text', text: '<b>', fontSize: 20 },
      { ...rect, id: '3', type: 'image', src: 'assets/a.png' },
      { ...rect, id: '4', type: 'button', label: 'Go' },
    ]);
    expect(doc.querySelectorAll('.element')).toHaveLength(5);
    doc.querySelectorAll('.element').forEach((el) => {
      expect(doc.querySelector(`#${el.id}`)).toBe(el);
      expect(html).toContain(`#${el.id} {`);
    });
    expect(doc.querySelector('#el-2')!.textContent).toBe('<b>');
  });

  it('holds the first keyframe before it starts and the last after it ends', () => {
    const { html } = build([rect], [{ property: 'opacity', time: 2, value: 0 }, { property: 'opacity', time: 4, value: 1 }]);
    expect(html).toMatch(/ 0% { opacity: 0;/);
    expect(html).toMatch(/ 20% { opacity: 0;/);
    expect(html).toMatch(/ 40% { opacity: 1;/);
    expect(html).toMatch(/ 100% { opacity: 1;/);
  });

  it('uses the easing of the keyframe it moves towards', () => {
    const { html } = build([rect], [
      { property: 'width', time: 0, value: 0 },
      { property: 'width', time: 10, value: 100, easing: 'ease-out' },
    ]);
    const samples = html.match(/linear\((.*?)\)/)![1].split(', ').map(Number);
    expect(samples[0]).toBe(0);
    expect(samples[samples.length / 2 - 0.5]).toBeCloseTo(0.75);
    expect(samples.at(-1)).toBe(1);
  });

  it('cuts off a keyframe past the end at its value there', () => {
    const { html } = build([rect], [{ property: 'width', time: 0, value: 0 }, { property: 'width', time: 20, value: 100 }]);
    expect(html).toMatch(/ 100% { width: 50px;/);
    expect(html).not.toContain(' 200%');
  });

  it('leaves out elements hidden in the timeline', () => {
    expect(build([rect], [], { track: { visible: false } }).doc.querySelectorAll('.element')).toHaveLength(0);
  });

  it('keeps an element opacity of 0', () => {
    expect(build([{ ...rect, opacity: 0 }]).html).toContain('opacity: 0;');
  });
});

describe('buildStaticHTML', () => {
  const page = (elements: AnyEl[]) => {
    const html = buildStaticHTML(elements, 'desktop', { clickUrl: 'https://example.com/</script>' });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return { html, doc, layers: [...doc.querySelectorAll<HTMLElement>('.layer')] };
  };

  it('exports every element type', () => {
    const { layers } = page([
      rect,
      { ...rect, id: '1', type: 'circle' },
      { ...rect, id: '2', type: 'text', text: '<b>', fontSize: 20 },
      { ...rect, id: '3', type: 'image', src: 'assets/a.png' },
      { ...rect, id: '4', type: 'button', label: 'Go' },
    ]);
    expect(layers.map((el) => el.textContent)).toEqual(['', '', '<b>', '', 'Go']);
    expect(layers[0].style.backgroundColor).toBe('rgb(255, 0, 0)');
    expect(layers[1].style.borderRadius).toBe('50%');
  });

  it('keeps opacity and rotation, also after the fade-in', () => {
    const { html, layers } = page([{ ...rect, opacity: 0.5, rotation: 30 }]);
    expect(layers[0].style.opacity).toBe('0.5');
    expect(layers[0].style.transform).toBe('rotate(30deg)');
    expect(html).toContain('@keyframes fadeIn{from{opacity:0;scale:0.98}}');
  });

  it('leaves web image addresses alone and points local ones at the zip', () => {
    const image = { ...rect, type: 'image' as const };
    const { layers } = page([{ ...image, src: 'https://example.com/a.png?x=1&y=2' }, { ...image, src: 'assets/a.png' }]);
    expect(layers[0].getAttribute('style')).toContain("url('https://example.com/a.png?x=1&y=2')");
    expect(layers[1].getAttribute('style')).toContain("url('./assets/a.png')");
  });

  it('contains scripts browsers can parse', () => {
    const scripts = [...page([rect]).doc.querySelectorAll('script')];
    expect(scripts).toHaveLength(2);
    scripts.forEach((script) => expect(() => new Function(script.textContent!)).not.toThrow());
  });
});
