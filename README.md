# Anime MV Portfolio

An interactive portfolio styled like a J-Pop music video: a classroom illustration in parallax layers,
a lens flare that follows the cursor and lights the drawn objects, light-leak cuts between sections,
brush lettering that paints itself in, storyboard project cards and kinetic typography.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm test           # flare path, comic camera and theme art tests
```

Needs a browser with WebGL for the full effect (per-sprite light in a shader, particles). Without WebGL
(GPU disabled, some embedded/sandboxed browsers) the scene is drawn with Canvas 2D instead.

## Edit the content

Everything the page says is in `src/content.ts`: name, bio, works (thumbnail, modal image or video), skills,
tools, socials and email. Brush-lettered titles can use A–Z, 0–9, `- — / . ! & '` and the katakana defined in
`src/lib/strokeFont.ts`; add glyphs there if you need more.

## Art pipeline

Experience sits between Profile and Works. Its five roles come from the SQL dump,
ordered by start date in `content.experiences`. `npm run experience-assets` exports
responsive hallway and hallway-bloom WebP images while retaining the source JPGs.
They are shown as a 3D book held in the corridor: scrolling opens it and turns one page per role
(`src/gl/Book.ts` is the book, `src/lib/bookPages.ts` prints its pages, `mark` in the content is the phrase
underlined in pencil). Reduced motion, viewports below 600px tall and browsers without WebGL show a normal
readable list instead.

The Doodle section sits between Skills and Contact: a chalkboard visitors can draw on. The drawing is kept in the
visitor's own browser (localStorage) and is never sent anywhere. Chalk wears down as it draws and runs out (`STICK`
in `src/lib/chalk.ts` is how far a whole stick goes); clicking the crumbs gets a new one. The eraser drags
the dust along in streaks and needs a few passes (`src/lib/felt.ts`). Scrolling on turns the board over like a page (`src/lib/pageTurn.ts`) onto
Contact, which lies pinned under its last 100svh. `npm run doodle-assets` builds the board and the
cut-out in `public/doodle/` from `public/bg/blackboard.jpg` and the green-screen original in `art/source/`.

Source illustrations live in `art/source/`. `npm run sprites` cuts every white-background image into one
transparent PNG per object (`public/sprites/*.png` + `manifest.json`), builds the scene plate with the
character painted out underneath, and writes WebP plates to `public/bg/`. `scripts/sprites.config.json`
controls keying, names, parallax depth and float per sprite; `npm run sprites -- --preview` writes
`scripts/out/preview-*.png` with every blob boxed and numbered (and prints the boxes) for filling it in.

### The rough-sketch theme

The bottom-right corner of the page is turned up; clicking it changes the page into a pencil version of itself (and
back), with every picture on screen drawn in stroke by stroke. In the sketch theme pictures are also drawn whenever they
come on screen: outlines first, each along its own contour, then the hatching. `npm run sketch-assets` draws a pencil twin of every illustration into `public/sketch/`, at the same
path and size. **Run it again whenever art in `public/bg`, `sprites`, `works`, `experience` or `doodle`
changes**, or the sketch theme keeps showing the old picture (`npm run sketch-assets -- character` redoes only
the files with that in their path). It also writes `public/sketch/order/`, one grey map per picture saying when the
pencil reaches each pixel. Project screenshots are not redrawn, only shown in grey.

## Where things are

- `src/components/PageCorner.tsx` — the turned-up corner, and the theme change it starts
- `src/lib/theme.ts` — which theme is on, and the swap from a picture to its pencil twin
- `src/lib/drawing.ts`, `src/components/DrawnImage.tsx` — drawing the page's own images in; the room's layers do the
  same in `Stage.ts` and `spriteMaterial.ts`
- `scripts/stroke-order.mjs` — works out the order a hand would draw a picture in

- `src/gl/Stage.ts` — the illustrated room: layout per frame, WebGL and Canvas 2D backends
- `src/gl/spriteMaterial.ts` — light catch masked by each sprite's alpha
- `src/lib/flare.ts`, `src/lib/flarePose.ts` — the light source; sweep path ported from the kyou-12th intro
- `src/components/FlareOverlay.tsx`, `LightLeak.tsx`, `Intro.tsx` — optics, cuts, opening sequence
- `src/lib/choreography.ts` — the scroll camera script
- `src/lib/strokeFont.ts`, `src/components/StrokeText.tsx` — brush lettering
