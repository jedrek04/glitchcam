# Glitchcam

A weird camera web app for iPhone Safari.

**Try it: https://glitchcam.jedrek.dev**

To install: open the link in Safari, tap **Share**, then **Add to Home Screen**.

## Features

- Works offline and starts instantly, even on a weak connection
- A plain camera mode, plus 12 live filters:
  - **Classic looks:** Mono, ASCII (the picture built from colored characters)
  - **Warps:** Liquid Melt, Kaleidoscope, Bubble Head
  - **Retro and color:** VHS 1999, Thermal, Acid Trip, Neon Edges
  - **Time:** Echo Trails, Time Slit, Tiny Clones
- Photo, video with sound (up to 30 s), GIF, boomerang and 4-shot collage
- Front and back camera, 3 s / 10 s timer, selfie flash, mirror toggle
- Hold the phone sideways (rotation lock on) and the icons and captures turn with it
- Preview every capture, then **Discard** or **Save** (through the iOS share sheet)

## Controls

| Gesture | Action |
| --- | --- |
| Swipe left or right | Change filter |
| Drag on the picture | Bend the effect |
| Pinch | Zoom in and out |
| Slider | Effect strength |
| Dice | Random filter and settings |
| Tap the shutter | Photo |
| Hold the shutter | Video |

## Tech

Plain HTML, CSS, JavaScript and WebGL. No build step and no libraries.
Everything runs on the device, and nothing is uploaded.

To run it locally, serve the folder (for example `python3 -m http.server`) and open
`http://localhost:8000`. The camera needs HTTPS or localhost.

## Deploy

GitHub Pages, "Deploy from a branch", `main` / `(root)`. The custom domain is set in `CNAME`.

After changing any app file, bump `VERSION` in `sw.js`, or installed apps keep the old copy.
