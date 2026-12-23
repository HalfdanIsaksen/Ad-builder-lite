import { create } from 'zustand';
import { createJSONStorage, persist, type PersistStorage } from 'zustand/middleware';
import { shallow } from 'zustand/shallow';
import type { AnyEl, CanvasPreset, ElementType, TimelineState, Keyframe, AnimationProperty, AnimationTrack, Tool, LayerGroup, LayerGroupId } from '../Types';
import type { ImportedTemplateData } from '../utils/exporters';
import { getAnimatedElement, getAnimatedValue } from '../utils/animation';
import { fileToDataURL } from '../utils/files';

function uid() { return Math.random().toString(36).slice(2, 9); }

function createDefaultTimeline(): TimelineState {
    return {
        currentTime: 0,
        duration: 10,
        isPlaying: false,
        playbackSpeed: 1.0,
        loop: false,
        tracks: []
    };
}

const SAME_TIME = 0.01; // seconds; keyframes closer than this are the same keyframe
// The canvas returns untouched values with rounding noise, which must not create keyframes
const differs = (a: number, b: number) => Math.abs(a - b) > 0.001;

// Add a keyframe, or replace the value of the one already at that time. Locked tracks stay as they are.
function withKeyframe(track: AnimationTrack, property: AnimationProperty, time: number, value: Keyframe['value']): AnimationTrack {
    if (track.locked) return track;
    const existing = track.keyframes.find(kf => kf.property === property && Math.abs(kf.time - time) < SAME_TIME);
    const keyframes = existing
        ? track.keyframes.map(kf => kf === existing ? { ...kf, value } : kf)
        : [...track.keyframes, { id: uid(), time, elementId: track.elementId, property, value, easing: 'ease-out' as const }]
            .sort((a, b) => a.time - b.time);
    return { ...track, keyframes };
}

// Apply an edit made at the playhead: animated properties become keyframes, the rest changes the element
function editElement(element: AnyEl, patch: Partial<AnyEl>, timeline: TimelineState): { element: AnyEl; track?: AnimationTrack } {
    const { currentTime, tracks } = timeline;
    const base = { ...patch };
    let track = tracks.find(t => t.elementId === element.id);
    if (!track) return { element: { ...element, ...base } as AnyEl };

    const shown = getAnimatedElement(element, currentTime, tracks);
    const isAnimated = (property: AnimationProperty) => track!.keyframes.some(kf => kf.property === property);

    if (isAnimated('position') && (patch.x !== undefined || patch.y !== undefined)) {
        const { x = shown.x, y = shown.y } = patch;
        if (differs(x, shown.x) || differs(y, shown.y)) track = withKeyframe(track, 'position', currentTime, { x, y });
        delete base.x;
        delete base.y;
    }

    // The edited size is the size on screen, which includes scale
    const scale = getAnimatedValue(1, 'scale', element.id, currentTime, tracks) || 1;
    for (const property of ['width', 'height', 'rotation', 'opacity'] as const) {
        const edited = patch[property];
        if (edited === undefined) continue;
        const value = property === 'width' || property === 'height' ? edited / scale : edited;
        if (isAnimated(property)) {
            if (differs(edited, shown[property] ?? 0)) track = withKeyframe(track, property, currentTime, value);
            delete base[property];
        } else {
            base[property] = value;
        }
    }

    return { element: { ...element, ...base } as AnyEl, track };
}

type State = {
    elements: AnyEl[];
    selectedId: string | null;
    preset: CanvasPreset;
    timeline: TimelineState;
    currentTool?: Tool;
    layerGroups: LayerGroup[];
    zoom: {
        scale: number;
        x: number;
        y: number;
    };
};

type Actions = {
    setPreset: (p: CanvasPreset) => void;
    addElement: (type: ElementType, init?: Partial<AnyEl>) => void;
    addImageFromFile: (file: File) => Promise<void>;
    replaceImageFromFile: (id: string, file: File) => Promise<void>;
    replaceButtonBgFromFile: (id: string, file: File) => Promise<void>;
    updateElement: (id: string, patch: Partial<AnyEl>) => void;
    removeElement: (id: string) => void;
    select: (id: string | null) => void;
    clear: () => void;
    importJSON: (data: AnyEl[] | ImportedTemplateData) => void;
    exportAnimationData: () => {
        elements: AnyEl[];
        timeline: TimelineState;
        preset: CanvasPreset;
    };

    //Tool actions
    setTool: (tool: Tool) => void;
    setZoom: (scale: number, x?: number, y?: number) => void;
    resetZoom: () => void;
    zoomToFit: () => void;

    // Timeline actions
    playTimeline: () => void;
    pauseTimeline: () => void;
    setTimelineTime: (time: number) => void;
    advanceTimeline: (seconds: number) => void;
    setTimelineDuration: (duration: number) => void;
    setPlaybackSpeed: (speed: number) => void;
    toggleLoop: () => void;
    addKeyframe: (elementId: string, property: AnimationProperty, time: number, value: number | { x: number; y: number }) => void;
    updateKeyframe: (keyframeId: string, updates: Partial<Keyframe>) => void;
    removeKeyframe: (keyframeId: string) => void;
    createAnimationTrack: (elementId: string) => void;
    toggleTrackVisibility: (trackId: string) => void;
    toggleTrackLock: (trackId: string) => void;
    toggleTrackExpansion: (trackId: string) => void;

    //group actions
    createGroup: (name: string, options?: { elementType?: AnyEl['type'] }) => LayerGroupId;
    renameGroup: (id: LayerGroupId, name: string) => void;
    toggleGroupCollapsed: (id: LayerGroupId) => void;
    assignElementToGroup: (elementId: string, groupId: LayerGroupId | null) => void;
    deleteGroup: (id: LayerGroupId, options?: { ungroupElements?: boolean }) => void;
    reorderLayer: (args: { id: string; kind: 'group' | 'element'; newOrder: number }) => void;
};

// The playhead is session state: never saved, and reset for projects saved with it
const atRest = (timeline: TimelineState): TimelineState => ({ ...timeline, currentTime: 0, isPlaying: false });

// Skips the write when nothing saved has changed, so playback does not serialize the project every frame
function createProjectStorage(): PersistStorage<State> | undefined {
    const storage = createJSONStorage<State>(() => localStorage);
    if (!storage) return undefined;

    let saved: State | undefined;
    return {
        ...storage,
        setItem: (name, value) => {
            const next = value.state;
            if (saved && shallow(saved.timeline, next.timeline) && shallow({ ...saved, timeline: null }, { ...next, timeline: null })) return;
            storage.setItem(name, value);
            saved = next;
        },
    };
}

export const useEditorStore = create<State & Actions>()(
    persist(
        (set, get) => ({
            elements: [],
            selectedId: null,
            preset: 'desktop',
            timeline: createDefaultTimeline(),
            currentTool: 'select' as Tool,
            layerGroups: [],

            zoom: {
                scale: 1,
                x: 0,
                y: 0
            },
            // Tool actions
            setTool: (tool: Tool) => set({ currentTool: tool }),

            setZoom: (scale: number, x: number = 0, y: number = 0) => {
                set(() => ({
                    zoom: {
                        scale: Math.max(0.1, Math.min(5, scale)), // Limit zoom between 10% and 500%
                        x,
                        y
                    }
                }));
            },
            resetZoom: () => {
                set({
                    zoom: {
                        scale: 1,
                        x: 0,
                        y: 0
                    }
                });
            },

            zoomToFit: () => {
                set({
                    zoom: {
                        scale: 1,
                        x: 0,
                        y: 0
                    }
                });
            },

            setPreset: (p) => set({ preset: p }),

            // Element actions

            addElement: (type, init) =>
                set((s) => {
                    // Base fields, including grouping metadata
                    const common = {
                        id: uid(),
                        x: 40,
                        y: 40,
                        width: 200,
                        height: 60,
                        rotation: 0,
                        opacity: 1,
                        visible: true,
                        layerGroupId: null as LayerGroupId | null,
                        layerOrder: s.elements.length, // put new element at bottom
                    };

                    let el: AnyEl;

                    if (type === 'text') {
                        el = {
                            ...common,
                            type: 'text',
                            text: 'New text',
                            fontSize: 28,
                            fill: '#111',
                        } as AnyEl;
                    } else if (type === 'image') {
                        el = {
                            ...common,
                            type: 'image',
                            src: 'https://picsum.photos/400/240',
                        } as AnyEl;
                    } else if (type === 'rect') {
                        el = {
                            ...common,
                            type: 'rect',
                            width: 180,
                            height: 120,
                            hasFill: true,
                            fill: '#2563eb',
                            strokeColor: '#1e40af',
                            strokeWidth: 2,
                        } as AnyEl;
                    } else if (type === 'circle') {
                        el = {
                            ...common,
                            type: 'circle',
                            width: 120,
                            height: 120,
                            hasFill: true,
                            fill: '#22c55e',
                            strokeColor: '#166534',
                            strokeWidth: 2,
                        } as AnyEl;
                    } else {
                        // button
                        el = {
                            ...common,
                            type: 'button',
                            label: 'Click me',
                            fill: '#2563eb',
                            textColor: '#fff',
                            width: 160,
                            height: 48,
                            bgType: 'solid',
                            imageFit: 'cover',
                        } as AnyEl;
                    }

                    const newElement = {
                        ...el,
                        ...(init as Partial<AnyEl>),
                    } as AnyEl;

                    return {
                        elements: [...s.elements, newElement] as AnyEl[],
                        selectedId: el.id,
                    } as Partial<State & Actions>;
                }),


            addImageFromFile: async (file) => {
                const dataUrl = await fileToDataURL(file);
                const img = new Image();
                const id = uid();
                img.onload = () => {
                    const naturalW = img.naturalWidth;
                    const naturalH = img.naturalHeight;

                    const maxW = 400;
                    const w = Math.min(naturalW, maxW);
                    const h = Math.round((naturalH / naturalW) * w);

                    set((s) => ({
                        elements: [
                            ...s.elements,
                            {
                                id,
                                type: 'image',
                                x: 40,
                                y: 40,
                                width: w,
                                height: h,
                                src: dataUrl,
                                opacity: 1,
                                visible: true,
                                imageFit: 'cover', // default like CSS background
                                naturalW,
                                naturalH,
                            } as any,
                        ],
                        selectedId: id,
                    }));
                };
                img.src = dataUrl;
            },


            replaceImageFromFile: async (id, file) => {
                const dataUrl = await fileToDataURL(file);
                const img = new Image();
                img.onload = () => {
                    const naturalW = img.naturalWidth;
                    const naturalH = img.naturalHeight;
                    set((s) => ({
                        elements: s.elements.map((e) =>
                            e.id === id
                                ? { ...e, src: dataUrl, naturalW, naturalH }
                                : e
                        ),
                    }));
                };
                img.src = dataUrl;
            },
            replaceButtonBgFromFile: async (id, file) => {
                const dataUrl = await fileToDataURL(file);
                set((s) => ({
                    elements: s.elements.map((e) =>
                        e.id === id && (e as any).type === 'button'
                            ? { ...(e as any), bgType: 'image', bgImageSrc: dataUrl }
                            : e
                    ),
                }));
            },

            updateElement: (id, patch) => set((s) => {
                const current = s.elements.find((e) => e.id === id);
                if (!current) return s;
                const { element, track } = editElement(current, patch, s.timeline);
                return {
                    elements: s.elements.map((e) => (e.id === id ? element : e)),
                    ...(track && {
                        timeline: { ...s.timeline, tracks: s.timeline.tracks.map((t) => (t.id === track.id ? track : t)) },
                    }),
                };
            }),

            removeElement: (id) => set((s) => ({
                elements: s.elements.filter((e) => e.id !== id),
                selectedId: s.selectedId === id ? null : s.selectedId,
                timeline: { ...s.timeline, tracks: s.timeline.tracks.filter((t) => t.elementId !== id) },
            })),

            select: (id) => set({ selectedId: id }),

            clear: () => set({
                elements: [],
                selectedId: null,
                timeline: createDefaultTimeline(),
                layerGroups: []
            }),

            importJSON: (data) => set((state) => {
                if (Array.isArray(data)) {
                    return {
                        elements: data,
                        selectedId: null,
                        timeline: createDefaultTimeline(),
                        layerGroups: []
                    };
                }

                return {
                    elements: data.elements,
                    selectedId: null,
                    preset: data.preset ?? state.preset,
                    timeline: atRest({ ...createDefaultTimeline(), ...data.timeline }),
                    layerGroups: []
                };
            }),

            exportAnimationData: () => {
                const state = get();
                return {
                    elements: state.elements,
                    timeline: state.timeline,
                    preset: state.preset
                };
            },

            // Group actions
            createGroup: (name, options) => {
                const id = uid();
                set(state => ({
                    layerGroups: [
                        ...state.layerGroups,
                        {
                            id,
                            name,
                            filterType: options?.elementType ? 'auto-type' : 'manual',
                            elementType: options?.elementType,
                            collapsed: false,
                            order: state.layerGroups.length,
                        },
                    ],
                }));
                return id;
            },

            renameGroup: (id, name) => set(state => ({
                layerGroups: state.layerGroups.map(g => g.id === id ? { ...g, name } : g),
            })),

            toggleGroupCollapsed: (id) => set(state => ({
                layerGroups: state.layerGroups.map(g => g.id === id ? { ...g, collapsed: !g.collapsed } : g),
            })),

            assignElementToGroup: (elementId, groupId) =>
                set(state => ({
                    elements: state.elements.map(el =>
                        el.id === elementId ? { ...el, layerGroupId: groupId } : el
                    ),
            })),


            deleteGroup: (id, options) =>
                set(state => {
                    const ungroupElements = options?.ungroupElements ?? true;

                    return {
                        layerGroups: state.layerGroups.filter(g => g.id !== id),
                        elements: state.elements.map(el =>
                            el.layerGroupId === id
                                ? { ...el, layerGroupId: ungroupElements ? null : el.layerGroupId }
                                : el
                        ),
                    };
                }),

            reorderLayer: ({ id, kind, newOrder }) =>
                set(state => {
                    if (kind === 'group') {
                        return {
                            layerGroups: state.layerGroups.map(g =>
                                g.id === id ? { ...g, order: newOrder } : g
                            ),
                        };
                    }
                    return {
                        elements: state.elements.map(el =>
                            el.id === id ? { ...el, layerOrder: newOrder } : el
                        ),
                    };
                }),
            // Timeline actions
            playTimeline: () => set((s) => ({
                timeline: {
                    ...s.timeline,
                    isPlaying: true,
                    // If we're at (or near) the end and not looping, restart from the beginning
                    currentTime: (!s.timeline.loop && s.timeline.currentTime >= s.timeline.duration - 0.05)
                        ? 0
                        : s.timeline.currentTime,
                }
            })),

            pauseTimeline: () => set((s) => ({
                timeline: { ...s.timeline, isPlaying: false }
            })),

            setTimelineTime: (time) => set((s) => ({
                timeline: { ...s.timeline, currentTime: Math.max(0, Math.min(time, s.timeline.duration)) }
            })),

            // Move the playhead by elapsed real time while playing
            advanceTimeline: (seconds) => set((s) => {
                const { currentTime, duration, playbackSpeed, loop } = s.timeline;
                const time = currentTime + seconds * playbackSpeed;
                if (time < duration) return { timeline: { ...s.timeline, currentTime: time } };
                if (loop) return { timeline: { ...s.timeline, currentTime: time % duration } };
                return { timeline: { ...s.timeline, currentTime: duration, isPlaying: false } };
            }),

            setTimelineDuration: (value) => set((s) => {
                const duration = Math.max(1, value || 1);
                return { timeline: { ...s.timeline, duration, currentTime: Math.min(s.timeline.currentTime, duration) } };
            }),

            setPlaybackSpeed: (speed) => set((s) => ({
                timeline: { ...s.timeline, playbackSpeed: speed }
            })),

            toggleLoop: () => set((s) => ({
                timeline: { ...s.timeline, loop: !s.timeline.loop }
            })),

            addKeyframe: (elementId, property, time, value) => set((s) => {
                const existing = s.timeline.tracks.find(t => t.elementId === elementId);
                const track = withKeyframe(
                    existing ?? { id: uid(), elementId, keyframes: [], visible: true, locked: false, expanded: true },
                    property, time, value
                );
                return {
                    timeline: {
                        ...s.timeline,
                        tracks: existing
                            ? s.timeline.tracks.map(t => t === existing ? track : t)
                            : [...s.timeline.tracks, track],
                    },
                };
            }),

            updateKeyframe: (keyframeId, updates) => set((s) => ({
                timeline: {
                    ...s.timeline,
                    tracks: s.timeline.tracks.map(track => track.locked ? track : {
                        ...track,
                        keyframes: track.keyframes.map(kf =>
                            kf.id === keyframeId ? { ...kf, ...updates } : kf
                        )
                    })
                }
            })),

            removeKeyframe: (keyframeId) => set((s) => ({
                timeline: {
                    ...s.timeline,
                    tracks: s.timeline.tracks.flatMap(track => {
                        if (track.locked || !track.keyframes.some(kf => kf.id === keyframeId)) return [track];
                        const keyframes = track.keyframes.filter(kf => kf.id !== keyframeId);
                        return keyframes.length > 0 ? [{ ...track, keyframes }] : [];
                    })
                }
            })),

            createAnimationTrack: (elementId) => set((s) => {
                const existingTrack = s.timeline.tracks.find(t => t.elementId === elementId);
                if (existingTrack) return s;

                return {
                    timeline: {
                        ...s.timeline,
                        tracks: [...s.timeline.tracks, {
                            id: uid(),
                            elementId,
                            keyframes: [],
                            visible: true,
                            locked: false,
                            expanded: true
                        }]
                    }
                };
            }),

            toggleTrackVisibility: (trackId) => set((s) => ({
                timeline: {
                    ...s.timeline,
                    tracks: s.timeline.tracks.map(track =>
                        track.id === trackId ? { ...track, visible: !track.visible } : track
                    )
                }
            })),

            toggleTrackLock: (trackId) => set((s) => ({
                timeline: {
                    ...s.timeline,
                    tracks: s.timeline.tracks.map(track =>
                        track.id === trackId ? { ...track, locked: !track.locked } : track
                    )
                }
            })),

            toggleTrackExpansion: (trackId) => set((s) => ({
                timeline: {
                    ...s.timeline,
                    tracks: s.timeline.tracks.map(track =>
                        track.id === trackId ? { ...track, expanded: !track.expanded } : track
                    )
                }
            })),
        }),
        {
            name: 'adbuilder-lite',
            storage: createProjectStorage(),
            partialize: ({ elements, selectedId, preset, timeline, currentTool, layerGroups, zoom }): State => ({
                elements, selectedId, preset, timeline: atRest(timeline), currentTool, layerGroups, zoom,
            }),
            merge: (persisted, current) => {
                const state = { ...current, ...(persisted as Partial<State> | undefined) };
                return { ...state, timeline: atRest(state.timeline) };
            },
        }
    )
);