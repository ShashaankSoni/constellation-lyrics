# Noctune

![Noctune logo](assets/noctune-icon.png)


An OLED-black aesthetic lock-screen lyric visualizer and music-reactive display edge lighting app for Windows + Spotify.

## Features
- **Constellation Kinetic Typography**: Phrase-level 2D constellation layout with glowing 4-pointed sparkle stars (`✦`), connecting lines, active halo reticle (`⊕`), and smooth GPU-composited word highlights.
- **Automatic Spotify Integration**: Reads your active Spotify playback, timeline, and metadata directly from Windows Media Session (SMTC) with zero API keys required, and fetches synced lyrics via LRCLIB + HD cover art.
- **Music-Reactive Display Edge Lighting**: Traveling luminous bezel beams or ambient perimeter glow reacting to real-time Windows system audio loopback.
- **Custom Color Wheel & Backgrounds**: Pick any RGB tint for edges, stars, and glows, and switch between Pure Black, Album Cover, or Smoky Floating Cover (with liquid water-ripple distortion and poster intro transitions).
- **Tray, Hotkeys & Auto-Idle**: Toggle anytime with `Ctrl+Alt+L` / `Ctrl+Shift+L` / `Alt+Shift+L`, press `S` for settings, or auto-launch on Windows idle/boot.

## Install on Windows

Download the latest **Noctune Setup** installer from the [GitHub Releases](https://github.com/ShashaankSoni/noctune/releases) page and run it. The installer adds Start Menu and desktop shortcuts; no Node.js or Command Prompt setup is required. The app checks for updates automatically and offers to restart when an update is ready. Updates install on the next app quit if you choose Later.

## Build from source

For development only:

```bash
npm install
npm start
```

Pushing a change to `main` builds a new Windows installer and publishes an update through GitHub Releases. GitHub Actions assigns each build a higher app version so existing installations can detect it.
