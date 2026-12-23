// utils/exporters.ts
import type {
  AnyEl,
  TextEl,
  ImageEl,
  ButtonEl,
  CanvasPreset,
  TimelineState,
  AnimationProperty,
  AnimationTrack,
  Keyframe,
} from '../Types';
import { getAnimatedPosition, getAnimatedValue, getKonvaEasing } from './animation';
import { useEditorStore } from '../store/useEditorStore';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';

//Elements used for both JSON and HTML5 exporters and importers
interface ExportData {
  elements: AnyEl[];
  timeline: TimelineState;
  preset: CanvasPreset;
}

export type ImportedTemplateData = {
  elements: AnyEl[];
  timeline?: TimelineState;
  preset?: CanvasPreset;
};

export type ParsedTemplateImport = {
  data: ImportedTemplateData;
  isLegacy: boolean;
  elementCount: number;
  trackCount: number;
};

const DESIGN = { w: 970, h: 250 }; // canonical design space (matches CanvasStage)

const sizes: Record<CanvasPreset, { w: number; h: number; meta: string; label: string }> = {
  desktop: { w: 970, h: 250, meta: 'width=970,height=250', label: 'Desktop 970×250' },
  tablet: { w: 728, h: 90, meta: 'width=728,height=90', label: 'Tablet 728×90' },
  mobile: { w: 320, h: 100, meta: 'width=320,height=100', label: 'Mobile 320×100' },
};

type ExportOptions = {
  clickUrl: string;            // required by ad networks as window.clickTag
  title?: string;              // <title>
  backgroundColor?: string;    // banner background (default white)
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isCanvasPreset(value: unknown): value is CanvasPreset {
  return value === 'desktop' || value === 'tablet' || value === 'mobile';
}

function isAnimationValue(value: unknown): value is Keyframe['value'] {
  if (typeof value === 'number') return Number.isFinite(value);
  if (!isRecord(value)) return false;
  return typeof value.x === 'number' && Number.isFinite(value.x) && typeof value.y === 'number' && Number.isFinite(value.y);
}

function sanitizeKeyframe(value: unknown): Keyframe | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.elementId !== 'string' || typeof value.property !== 'string') {
    return null;
  }
  if (typeof value.time !== 'number' || !Number.isFinite(value.time) || !isAnimationValue(value.value)) {
    return null;
  }

  return {
    id: value.id,
    time: value.time,
    elementId: value.elementId,
    property: value.property as Keyframe['property'],
    value: value.value,
    easing: typeof value.easing === 'string' ? (value.easing as Keyframe['easing']) : undefined,
  };
}

function sanitizeTrack(value: unknown): AnimationTrack | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.elementId !== 'string' || !Array.isArray(value.keyframes)) {
    return null;
  }

  const keyframes = value.keyframes
    .map(sanitizeKeyframe)
    .filter((keyframe): keyframe is Keyframe => keyframe !== null)
    .sort((left, right) => left.time - right.time);

  return {
    id: value.id,
    elementId: value.elementId,
    keyframes,
    visible: typeof value.visible === 'boolean' ? value.visible : true,
    locked: typeof value.locked === 'boolean' ? value.locked : false,
    expanded: typeof value.expanded === 'boolean' ? value.expanded : true,
  };
}

function sanitizeTimeline(value: unknown): TimelineState | undefined {
  if (!isRecord(value) || !Array.isArray(value.tracks)) return undefined;

  return {
    currentTime: typeof value.currentTime === 'number' && Number.isFinite(value.currentTime) ? value.currentTime : 0,
    duration: typeof value.duration === 'number' && Number.isFinite(value.duration) ? Math.max(1, value.duration) : 10,
    isPlaying: typeof value.isPlaying === 'boolean' ? value.isPlaying : false,
    playbackSpeed: typeof value.playbackSpeed === 'number' && Number.isFinite(value.playbackSpeed) ? value.playbackSpeed : 1,
    loop: typeof value.loop === 'boolean' ? value.loop : false,
    tracks: value.tracks
      .map(sanitizeTrack)
      .filter((track): track is AnimationTrack => track !== null),
  };
}

function isElementLike(value: unknown): value is AnyEl {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.type === 'string' &&
    typeof value.x === 'number' &&
    typeof value.y === 'number' &&
    typeof value.width === 'number' &&
    typeof value.height === 'number'
  );
}

function validateElements(value: unknown): AnyEl[] {
  if (!Array.isArray(value) || !value.every(isElementLike)) {
    throw new Error('Template JSON must contain a valid elements array.');
  }

  return value as AnyEl[];
}

export function normalizeImportedTemplate(input: unknown): ParsedTemplateImport {
  if (Array.isArray(input)) {
    const elements = validateElements(input);

    return {
      data: { elements },
      isLegacy: true,
      elementCount: elements.length,
      trackCount: 0,
    };
  }

  if (!isRecord(input)) {
    throw new Error('Template JSON must be an element array or an object with an elements field.');
  }

  const elements = validateElements(input.elements);
  const timeline = sanitizeTimeline(input.timeline);

  if ('timeline' in input && input.timeline != null && !timeline) {
    throw new Error('Template timeline is malformed.');
  }

  if ('preset' in input && input.preset != null && !isCanvasPreset(input.preset)) {
    throw new Error('Template preset is invalid.');
  }

  return {
    data: {
      elements,
      timeline,
      preset: isCanvasPreset(input.preset) ? input.preset : undefined,
    },
    isLegacy: false,
    elementCount: elements.length,
    trackCount: timeline?.tracks.length ?? 0,
  };
}

export function parseImportedTemplateText(text: string): ParsedTemplateImport {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON file.');
  }

  return normalizeImportedTemplate(parsed);
}

// ---------------- JSON exporters ----------------
export function exportJSON(elements: AnyEl[]) {
  const blob = new Blob([JSON.stringify(elements, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'ad.json'; a.click();
  URL.revokeObjectURL(url);
}

export async function importJSONDialog() {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'application/json';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;

    try {
      const parsed = parseImportedTemplateText(await file.text());
      useEditorStore.getState().importJSON(parsed.data);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Invalid JSON file');
    }
  };
  input.click();
}

// ---------------- HTML5 banner exporter ----------------
function isDataURL(s: string) {
  return /^data:image\/(png|jpe?g|gif|webp);base64,/.test(s);
}

function dataURLtoBlob(dataUrl: string) {
  const [head, body] = dataUrl.split(',');
  const mime = head.match(/data:([^;]+);/)?.[1] ?? 'image/png';
  const bin = atob(body);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return { blob: new Blob([u8], { type: mime }), ext: mimeToExt(mime) };
}

function mimeToExt(mime: string) {
  if (mime.includes('png')) return 'png';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  return 'bin';
}

function escapeHtml(s: string) {
  return String(s).replace(/[&<>"']/g, (ch) =>
    ch === '&' ? '&amp;' :
      ch === '<' ? '&lt;' :
        ch === '>' ? '&gt;' :
          ch === '"' ? '&quot;' : '&#39;'
  );
}

function getScale(preset: CanvasPreset) {
  const { w, h } = sizes[preset];
  return {
    sx: w / DESIGN.w,
    sy: h / DESIGN.h,
    w,
    h,
  };
}

type AnimatedZipOptions = {
  title?: string;
  backgroundColor?: string;
  clickUrl?: string;
  filenameBase?: string;
};

export async function exportHTML5Banner(
  elements: AnyEl[],
  preset: CanvasPreset,
  opts: ExportOptions
) {
  const { sx, sy, w, h } = getScale(preset);

  const zip = new JSZip();
  const assets = zip.folder('assets')!;

  // Deduplicate embedded images (data URLs) → add to /assets and map to filenames
  const imageMap = new Map<string, string>(); // dataURL -> "assets/name.ext"
  const addImageFromDataURL = (dataUrl: string, name: string) => {
    const { blob, ext } = dataURLtoBlob(dataUrl);
    const filename = `assets/${name}.${ext}`;
    assets.file(`${name}.${ext}`, blob);
    imageMap.set(dataUrl, filename);
    return filename;
  };

  const layers: string[] = [];

  for (const el of elements) {
    const rot = (el as any).rotation ?? 0;
    const op = (el as any).opacity ?? 1;
    const baseStyle = (
      left: number, top: number, width?: number, height?: number, extra = ''
    ) =>
      `position:absolute;left:${left * sx}px;top:${top * sy}px;` +
      (width != null ? `width:${width * sx}px;` : '') +
      (height != null ? `height:${height * sy}px;` : '') +
      `opacity:${op};transform-origin:0 0;transform:rotate(${rot}deg);${extra}`;

    if (el.type === 'text') {
      const t = el as TextEl;
      const fs = Math.max(1, (t.fontSize ?? 16) * sy);
      layers.push(
        `<div class="layer text" style="${baseStyle(t.x, t.y, t.width, t.height, `color:${t.fill ?? '#111'};font-size:${fs}px;line-height:1.15;font-weight:600;white-space:pre-wrap;`)}">${escapeHtml(t.text ?? '')}</div>`
      );
      continue;
    }

    if (el.type === 'image') {
      const i = el as ImageEl;
      let src = i.src;
      if (isDataURL(src)) src = imageMap.get(src) ?? addImageFromDataURL(src, `img_${i.id}`);
      layers.push(
        `<img class="layer image" src="./${src}" alt="" style="${baseStyle(i.x, i.y, i.width, i.height, 'object-fit:cover;')}">`
      );
      continue;
    }

    if (el.type === 'button') {
      const b = el as ButtonEl;
      let bg = `background:${b.fill ?? '#2563eb'};`;
      if (b.bgType === 'image' && b.bgImageSrc) {
        let bgSrc = b.bgImageSrc;
        if (isDataURL(bgSrc)) bgSrc = imageMap.get(bgSrc) ?? addImageFromDataURL(bgSrc, `btnbg_${b.id}`);
        const fit = b.imageFit ?? 'stretch';
        const sizeRule = fit === 'contain' ? 'contain' : fit === 'cover' ? 'cover' : '100% 100%';
        bg = `background-image:url('./${bgSrc}');background-repeat:no-repeat;background-position:center;background-size:${sizeRule};`;
      }
      layers.push(
        `<div class="layer button" style="${baseStyle(b.x, b.y, b.width, b.height, `border-radius:12px;display:flex;align-items:center;justify-content:center;${bg}`)}"><span style="color:${b.textColor ?? '#fff'};font-weight:600;">${escapeHtml(b.label ?? 'Button')}</span></div>`
      );
      continue;
    }
  }

  const html = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(opts.title ?? 'HTML5 Banner')}</title>
  <style>
    html,body{margin:0;padding:0}
    #banner{width:${w}px;height:${h}px;position:relative;overflow:hidden;background:${opts.backgroundColor ?? '#fff'};cursor:pointer;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif}
    .layer{will-change:transform,opacity}
    .text,.image,.button{animation:fadeIn 300ms ease-out both}
    @keyframes fadeIn{from{opacity:0;transform:scale(0.98)}to{opacity:1;transform:scale(1)}}
    .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
  </style>
  <script>
    window.clickTag = window.clickTag || ${JSON.stringify(opts.clickUrl)};
  </script>
</head>
<body>
  <div id="banner" role="button" aria-label="Open advertiser site">
${layers.join('\n')}
    <span class="sr-only">Open advertiser site</span>
  </div>
  <script>
    document.getElementById('banner').addEventListener('click', function () {
      window.open(window.clickTag, '_blank');
    });
  </script>
</body>
</html>`;

  zip.file('index.html', html);
  const blob = await zip.generateAsync({ type: 'blob' });
  saveAs(blob, `banner_${w}x${h}.zip`);
}


const EASING_SAMPLES = 32;

// CSS easing between two times, sampled from the editor's easing functions.
// `to` can be earlier than the next keyframe, when that lies past the end of the timeline.
function cssEasing(keyframes: Keyframe[], from: number, to: number): string {
  const prev = keyframes.filter((kf) => kf.time <= from).at(-1);
  const next = keyframes.find((kf) => kf.time > from);
  if (!prev || !next) return 'linear'; // the value is constant here

  const easing = getKonvaEasing(next.easing ?? 'ease-out');
  const at = (time: number) => easing((time - prev.time) / (next.time - prev.time), 0, 1, 1);
  const end = at(to) || 1;
  const samples = Array.from({ length: EASING_SAMPLES + 1 }, (_, i) =>
    (at(from + ((to - from) * i) / EASING_SAMPLES) / end).toFixed(4)
  );
  return `linear(${samples.join(', ')})`;
}

// One @keyframes rule per animated property, plus the names to put on the element
function buildKeyframes(element: AnyEl, id: string, timeline: TimelineState, sx: number, sy: number) {
  const { duration, tracks } = timeline;
  const track = tracks.find((t) => t.elementId === element.id);
  const value = (property: string, time: number) => getAnimatedValue(0, property, element.id, time, tracks);

  const declarations: Record<AnimationProperty, (time: number) => string> = {
    position: (time) => {
      const { x, y } = getAnimatedPosition(element.id, time, tracks) ?? element;
      return `left: ${x * sx}px; top: ${y * sy}px;`;
    },
    width: (time) => `width: ${value('width', time) * sx}px;`,
    height: (time) => `height: ${value('height', time) * sy}px;`,
    rotation: (time) => `transform: rotate(${value('rotation', time)}deg);`,
    opacity: (time) => `opacity: ${value('opacity', time)};`,
    scale: (time) => `scale: ${value('scale', time)};`,
  };

  const names: string[] = [];
  let css = '';
  for (const property of Object.keys(declarations) as AnimationProperty[]) {
    const keyframes = (track?.keyframes ?? [])
      .filter((kf) => kf.property === property)
      .sort((a, b) => a.time - b.time);
    if (keyframes.length === 0) continue;

    const inside = keyframes.map((kf) => kf.time).filter((time) => time > 0 && time < duration);
    const times = [...new Set([0, ...inside, duration])];
    const stops = times.map((time, i) => {
      const easing = i < times.length - 1 ? ` animation-timing-function: ${cssEasing(keyframes, time, times[i + 1])};` : '';
      return `  ${+((time / duration) * 100).toFixed(4)}% { ${declarations[property](time)}${easing} }\n`;
    });

    names.push(`${id}-${property}`);
    css += `@keyframes ${id}-${property} {\n${stops.join('')}}\n\n`;
  }
  return { css, names };
}

function buildElementStyle(element: AnyEl, sx: number, sy: number): string {
  const url = (src: string) => `url('${/^(https?|blob):/.test(src) ? src : `./${src}`}')`;
  let css = `  left: ${element.x * sx}px;
  top: ${element.y * sy}px;
  width: ${element.width * sx}px;
  height: ${element.height * sy}px;
  opacity: ${element.opacity ?? 1};
  transform: rotate(${element.rotation ?? 0}deg);
`;

  if (element.type === 'text') {
    css += `  font-size: ${(element.fontSize || 16) * sy}px;
  line-height: 1;
  color: ${element.fill ?? '#111'};
  font-family: ${element.fontFamily || 'Arial, sans-serif'};
  white-space: pre-wrap;
`;
  } else if (element.type === 'image') {
    css += `  background: ${url(element.src)} center / 100% 100% no-repeat;\n`;
  } else if (element.type === 'button') {
    const size = element.imageFit === 'cover' || element.imageFit === 'contain' ? element.imageFit : '100% 100%';
    const background = element.bgType === 'image' && element.bgImageSrc
      ? `${url(element.bgImageSrc)} center / ${size} no-repeat`
      : element.fill ?? '#2563eb';
    css += `  background: ${background};
  color: ${element.textColor ?? '#fff'};
  border: none;
  border-radius: ${12 * Math.min(sx, sy)}px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font: 600 ${12 * sy}px Arial, sans-serif;
`;
  } else {
    // An outline shifted by half its width is centred on the edge, like a canvas stroke
    const stroke = (element.strokeWidth ?? 2) * Math.min(sx, sy);
    const isCircle = element.type === 'circle';
    css += `  background: ${element.hasFill === false ? 'transparent' : element.fill ?? (isCircle ? '#22c55e' : '#2563eb')};
  outline: ${stroke}px solid ${element.strokeColor ?? (isCircle ? '#166534' : '#1e40af')};
  outline-offset: ${-stroke / 2}px;
${isCircle ? '  border-radius: 50%;\n' : ''}`;
  }
  return css;
}

function buildElementHTML(element: AnyEl, id: string): string {
  if (element.type === 'text') return `<div id="${id}" class="element">${escapeHtml(element.text ?? '')}</div>`;
  if (element.type === 'button') {
    const label = escapeHtml(element.label || 'Button');
    return element.href
      ? `<a id="${id}" class="element button-element" href="${escapeHtml(element.href)}" target="_blank" rel="noopener">${label}</a>`
      : `<button id="${id}" class="element button-element" type="button">${label}</button>`;
  }
  return `<div id="${id}" class="element"></div>`;
}

// The animated banner page. Image sources must already point at their exported files.
export function buildAnimatedHTML({ elements, timeline, preset }: ExportData, opts: AnimatedZipOptions = {}): string {
  const { sx, sy, w, h } = getScale(preset);

  const visible = elements.filter((el) => timeline.tracks.find((t) => t.elementId === el.id)?.visible !== false);
  // Element ids can start with a digit, which is not a valid CSS selector
  const layers = visible.map((element, i) => {
    const id = `el-${i}`;
    const { css, names } = buildKeyframes(element, id, timeline, sx, sy);
    const animation = names.length === 0 ? '' : `  animation-name: ${names.join(', ')};
  animation-duration: ${timeline.duration}s;
  animation-fill-mode: both;
  animation-iteration-count: ${timeline.loop ? 'infinite' : 1};
`;
    return {
      css: `${css}#${id} {\n${buildElementStyle(element, sx, sy)}${animation}}\n`,
      html: `    ${buildElementHTML(element, id)}`,
    };
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(opts.title ?? 'Animated Banner')}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    .banner-container {
      position: relative;
      width: ${w}px;
      height: ${h}px;
      background: ${opts.backgroundColor ?? '#fff'};
      box-shadow: 0 0 0 1px #ddd;
      overflow: hidden;
      margin: 0 auto;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif;
      cursor: pointer;
    }
    .element { position: absolute; user-select: none; transform-origin: 0 0; padding: 0; }
    .button-element { text-decoration: none; }
    .button-element:hover { filter: brightness(1.1); }

${layers.map((layer) => layer.css).join('\n')}
  </style>
</head>
<body>
  <div class="banner-container" role="button" aria-label="Open advertiser site">
${layers.map((layer) => layer.html).join('\n')}
    <span class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">Open advertiser site</span>
  </div>
  <script>
    ${opts.clickUrl ? `window.clickTag = ${JSON.stringify(opts.clickUrl).replace(/</g, '\\u003c')};` : ''}
    const banner = document.querySelector('.banner-container');
    banner.addEventListener('click', () => {
      if (window.clickTag) window.open(window.clickTag, '_blank');
      // Restart the animation
      banner.querySelectorAll('.element').forEach((el) => {
        el.style.animation = 'none';
        el.offsetHeight; // force a reflow
        el.style.animation = '';
      });
    });
  </script>
</body>
</html>`;
}

export async function exportAnimatedHTMLZip(
  data: ExportData,
  opts: AnimatedZipOptions = {}
) {
  const { elements, timeline, preset } = data;
  const { w, h } = getScale(preset);

  const zip = new JSZip();
  const assets = zip.folder('assets')!;
  const filenameBase = (opts.filenameBase || 'animated').replace(/\s+/g, '_');

  // Deduplicate any image-like source into /assets and map -> relative path
  const srcMap = new Map<string, string>(); // original src -> "assets/name.ext"

  const addBlob = (blob: Blob, name: string, mime?: string) => {
    const ext = mime ? mimeToExt(mime) : mimeToExt(blob.type || 'image/png');
    const file = `${name}.${ext}`;
    assets.file(file, blob);
    return `assets/${file}`;
  };

  const fetchAsBlob = async (url: string) => {
    const res = await fetch(url); // requires CORS-allowed images; data URLs never hit network
    if (!res.ok) throw new Error(`Failed to fetch asset: ${url}`);
    return await res.blob();
  };

  const resolveImageSrc = async (src: string, name: string) => {
    if (!src) return '';
    if (srcMap.has(src)) return srcMap.get(src)!;

    if (isDataURL(src)) {
      const { blob, ext } = dataURLtoBlob(src);
      const file = `assets/${name}.${ext}`;
      assets.file(`${name}.${ext}`, blob);
      srcMap.set(src, file);
      return file;
    }

    // http(s) or blob:
    try {
      const blob = await fetchAsBlob(src);
      const file = addBlob(blob, name, blob.type);
      srcMap.set(src, file);
      return file;
    } catch (e) {
      console.warn('Could not collect asset', src, e);
      return src; // fallback (may break offline)
    }
  };

  // Pre-collect image sources (element images + button bg images)
  const collectedElements = await Promise.all(
    elements.map(async (el) => {
      if (el.type === 'image') {
        const img = el as ImageEl;
        const mapped = await resolveImageSrc(img.src, `img_${img.id}`);
        return { ...el, src: mapped };
      }
      if (el.type === 'button') {
        const btn = el as ButtonEl;
        if (btn.bgType === 'image' && btn.bgImageSrc) {
          const mapped = await resolveImageSrc(btn.bgImageSrc, `btnbg_${btn.id}`);
          return { ...el, bgImageSrc: mapped };
        }
      }
      return el;
    })
  );

  const html = buildAnimatedHTML({ elements: collectedElements as AnyEl[], timeline, preset }, opts);
  zip.file('index.html', html);
  const out = await zip.generateAsync({ type: 'blob' });
  saveAs(out, `${filenameBase}_${w}x${h}.zip`);
}