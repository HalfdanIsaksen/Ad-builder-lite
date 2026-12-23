# 🎨 Ad Builder Lite

A lightweight creative ad design tool for building responsive display ads—no code required.  
Built with React, TypeScript, and a canvas engine, **Ad Builder Lite** enables users to visually assemble, preview, and export high-performance digital ads in seconds.

Perfect for marketers, designers, or anyone looking to automate and scale creative production.

## LIVE DEMO

https://ad-builder-lite.vercel.app

---

## 🛠️ Features

- ✏️ Drag-and-drop editor for ad components (text, images, buttons, rectangles, circles)
- 📐 Responsive ad preview (desktop/tablet/mobile)
- 🎞️ Keyframe timeline for position, width, height, rotation and opacity
- 💾 Projects saved in the browser (localStorage), and JSON template import
- 📤 Export as static HTML5 banner, animated HTML banner, or JSON
- 🧱 Clean, reusable component architecture

---

## 🧰 Tech Stack

- **Frontend:** React + TypeScript
- **Canvas Layer:** Konva
- **State Management:** Zustand
- **Styling:** Tailwind CSS
- **Testing:** Vitest + Testing Library

---

## 🚀 Getting started

Requires Node.js 20.19 or newer. The app lives in the `ad-builder-lite` folder:

```bash
cd ad-builder-lite
npm install
npm run dev
```

The editor works on its own. Login and sign-up need the backend; the dev server forwards `/api` to `http://localhost:4000`.

| Script | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run lint` | Check the code with ESLint |
| `npm test` | Run all tests once |
| `npm run test:watch` | Re-run tests as you edit |
| `npm run build` | Type-check and build for production |
| `npm run preview` | Serve the production build locally |

---

## 🎞️ How the timeline works

1. Press **+** next to an element under **Layers** to give it a track.
2. Move the playhead by clicking the timeline or dragging the red line.
3. Press **+** next to a property to add a keyframe with the value shown on the canvas. Adding one at the same time replaces the old one.
4. **Shift+click** a keyframe to remove it.

- **Editing at the playhead:** if a property already has keyframes, moving, resizing or rotating the element, or changing it in the settings panel, adds or updates a keyframe at the playhead. Otherwise the edit changes the element itself.
- **Visibility dot (blue):** hides the element on the canvas and in the animated export.
- **Lock dot (red when on):** protects the track's keyframes and stops the element from being moved.
- **Speed** only affects the preview. **Loop** and **Duration** are also used in the animated export.
- Keyframes past the end of the timeline are kept if you shorten the duration.

Scrubbing, playback and the animated export all take their values from [`src/utils/animation.ts`](ad-builder-lite/src/utils/animation.ts), so change animation behaviour there. The export uses the CSS `linear()` easing function; browsers without it (before 2023) play the same keyframes with their default easing.

---

## ✅ Testing a feature

Tests sit next to the code they cover, named `*.test.ts` or `*.test.tsx`:

| To test | Look at |
|---|---|
| Animation values and easing | `src/utils/animation.test.ts` |
| Editor actions (store) | `src/store/useEditorStore.test.ts` |
| Timeline controls | `src/components/Timeline.test.tsx` |
| Exported HTML | `src/utils/exporters.test.ts` |

Run one file while working on it:

```bash
npm test -- src/store/useEditorStore.test.ts
```

Prefer putting logic in the store or in `utils`, where it can be tested without rendering. Canvas drawing is not covered by the tests, because the test environment has no real canvas; check it in the browser.

Before you push, `npm run lint`, `npm test` and `npm run build` should all pass.

---

## 📁 Project structure

```text
ad-builder-lite/src
├── auth/         Login state
├── components/   Canvas, timeline, settings panel, import/export dialogs
│   └── ui/       Shared shadcn components
├── lib/          Backend API client and helpers
├── store/        Editor state and actions (Zustand)
├── utils/        Animation, exporters, file helpers
└── Types.ts      Shared types
```
