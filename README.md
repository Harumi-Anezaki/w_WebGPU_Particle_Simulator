[English](README.md) | [日本語](README.ja.md) | [简体中文](README.zh-CN.md)

# WebGPU Particle Simulator

A simulator that computes the motion of up to 500,000 particles on the GPU and draws them in real time, entirely in the browser.

<!-- readme-demo:demo:start -->

![Demo: drag to attract particles, then switch presets in the WebGPU particle simulator](docs/images/demo.gif)

<!-- readme-demo:demo:end -->

## Features

- **Particles computed on the GPU**: every frame, WebGPU compute shaders (WGSL) update the position and velocity of every particle. No 3D or physics library is used; all the math and shaders are written from scratch.
- **Three presets**
  - **Colliding galaxies** (銀河の衝突): two spirals pull on each other, and their arms stretch every time they pass.
  - **Curl noise** (カールノイズ): sheets of particles drift through a flow that rolls like smoke and waves.
  - **Crowd** (群衆): particles align with their neighbors while gathering and spreading in turn.
- **Attract and repel by dragging**: pull particles toward the cursor or push them away.
- **Control panel**: change the particle count, speed, attraction strength, and color theme on the fly. The panel can be collapsed.
- **Always-on status**: shows the FPS, the particle count, the active backend (WebGPU / WebGL2), and the GPU name.
- **Automatic switch to WebGL2**: in browsers that cannot use WebGPU, the app shows the reason and runs on WebGL2 (GLSL). If neither works, it lists what it checked and what you can do.
- **Load protection**: the particle count has an upper limit. The app warns you when it gets slow and lowers the count automatically if it stays slow.

## Requirements

- **Browser**: the latest version of Chrome or Edge is recommended. If WebGPU is unavailable, the app runs on WebGL2. See [WebGPU Implementation Status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status) for support by browser and OS.
- **GPU**: turn on hardware acceleration in your browser settings.
- **Node.js**: 22.12 or later (used to start and build the app).

## Installation & Usage

1. Install the required packages.

   ```bash
   npm install
   ```

2. Start the app and open the URL it prints (usually `http://localhost:5173/`) in your browser.

   ```bash
   npm run dev
   ```

### Building for release

```bash
npm run build
npm run preview
```

`npm run build` creates the files to publish in `dist/`. `npm run preview` lets you check them locally first. You can put the contents of `dist/` on any static host such as GitHub Pages as they are (subfolders work too).

### Controls

| Action | Effect |
|---|---|
| Left-drag, touch | Attracts particles (can be reversed with ドラッグの働き in the panel) |
| Right-drag, Shift + drag | The opposite of left-drag |
| 設定 (Settings) at the top right (at the bottom on narrow screens) | Opens and closes the panel |
| 初期配置に戻す (Reset) in the panel | Restarts the current preset from the beginning |

## Configuration

| Setting | Range | Default | What it changes |
|---|---|---|---|
| プリセット (Preset) | Colliding galaxies, Curl noise, Crowd | Colliding galaxies | How the particles move |
| 粒子数 (Particle count) | 10,000 to 500,000 (up to 300,000 on WebGL2) | 100,000 | The number of particles. Above 60% of the limit, the panel shows 高負荷 (heavy load) |
| 速度 (Speed) | 0 to 3x | 1x | How fast things move. At 0 the particles stop |
| 引力強度 (Attraction) | 0 to 3x | 1x | Gravity in the galaxies, the pull that gathers the crowd, and the drag force |
| 色テーマ (Color theme) | Nebula, Ice, Ember, Aurora, Mono | Nebula | The colors of the particles and the screen |
| ドラッグの働き (Drag effect) | Attract, Repel | Attract | What left-drag and touch do |

Add `?backend=webgpu` or `?backend=webgl2` to the end of the URL to choose the backend. The app uses no environment variables or API keys.

## Notes & Limitations

- **When it gets slow**: the app shows a warning after 2 seconds below 45 FPS. After 2 seconds below 20 FPS, it halves the particle count.
- **Connection required for WebGPU**: WebGPU works only over `https://` or `http://localhost`. If you open the app over `http://` from another device on your network, it runs on WebGL2.
- **Opening the file directly**: double-clicking `index.html` does not work.
- **The crowd is an approximation**: instead of checking nearby particles one by one, it divides space into a grid and derives forces from the averages. Collisions between particles are not computed.
- **Saving settings**: settings are not saved. Reloading the page restores the defaults.
- **Display language**: the on-screen text is in Japanese only.
- **Tested environments**: Chrome and Edge on Windows 11 (Intel Arc 140T, a laptop integrated GPU). The default of 100,000 particles held a steady 60 FPS, and the maximum of 500,000 ran at about 60 FPS most of the time. Safari, Firefox, and smartphones have not been tested.

Developer documents (in Japanese): [conventions and structure](AGENTS.md), [specification](docs/SPEC.md), [design decisions](docs/DECISIONS.md), [verification steps](docs/VERIFY.md)
