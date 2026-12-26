# Noctune

![Noctune logo](assets/noctune-icon.png)


An OLED-black aesthetic lock-screen lyric visualizer and music-reactive display edge lighting app for Windows + Spotify.

## Features
- **Constellation Kinetic Typography**: Phrase-level 2D constellation layout with glowing 4-pointed sparkle stars (`✦`), connecting lines, active halo reticle (`⊕`), and smooth GPU-composited word highlights.
- **Automatic Spotify Integration**: Reads your active Spotify playback, timeline, and metadata directly from Windows Media Session (SMTC) with zero API keys required, and fetches synced lyrics via LRCLIB + HD cover art.
- **Music-Reactive Display Edge Lighting**: Traveling luminous bezel beams or ambient perimeter glow reacting to real-time Windows system audio loopback.
- **Custom Color Wheel & Backgrounds**: Pick any RGB tint for edges, stars, and glows, and switch between Pure Black, Album Cover, or Smoky Floating Cover (with liquid water-ripple distortion and poster intro transitions).
- **Tray, Hotkeys & Auto-Idle**: Toggle anytime with `Ctrl+Alt+L` / `Ctrl+Shift+L` / `Alt+Shift+L`, press `S` for settings, or auto-launch on Windows idle/boot.

## Download and install on Windows

1. Open the [Noctune Releases page](https://github.com/ShashaankSoni/noctune/releases).
2. Open the release marked **Latest** and download **Noctune-Setup** ending in `.exe`. You do not need the source-code files or `.blockmap` file.
3. Open the downloaded installer and follow the prompts. You can choose the install folder; the installer creates Start Menu and desktop shortcuts.
4. Launch Noctune. Start music in a player supported by Windows media controls, such as Spotify, and Noctune will pick up the track when Windows exposes its playback session.
5. Press `S` to open settings. Use **Lyric Sync** to move the on-screen words earlier or later until they match the song. Your setting is saved.

No Node.js or Command Prompt setup is needed for the installer. Noctune checks for updates and offers to restart when an update is ready. If you choose **Later**, the update installs when you next quit the app.

### Windows security prompt

Noctune is not code-signed yet, so Windows may show a **Windows protected your PC** SmartScreen warning the first time. Only continue if you downloaded the installer from the official [Noctune Releases page](https://github.com/ShashaankSoni/noctune/releases) and are comfortable running it: choose **More info**, then **Run anyway**.

## Build from source

For development only:

```bash
npm install
npm start
```

Pushing a change to `main` builds a new Windows installer and publishes an update through GitHub Releases. GitHub Actions assigns each build a higher app version so existing installations can detect it.
