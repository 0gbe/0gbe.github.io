# Puzzles by Ogbe

**Created by Ogbe**

Turn any photo or artwork into a playable jigsaw puzzle, then export print-ready files to have it made in real life.

Play online: https://0gbe.github.io/puzzles-by-ogbe/

A static web app: plain HTML, CSS and JavaScript. No build step, no server, no external libraries, fonts, images or audio files.

## Features

- **Your art** — drag and drop or click to upload PNG, JPG, WebP or GIF. Three built-in gallery pieces (Eegun Mask, Emi Spirit, Cosmic Breath) are drawn procedurally so visitors can play right away.
- **Puzzle size** — width × height in pixels (default 2000 × 2000), presets 2000 × 2000, 3000 × 2000, 4000 × 3000, 4000 × 4000, "Match image", an aspect-ratio lock, and Crop to fill / Fit whole image modes.
- **Piece count** — presets 16, 25, 36, 64, 100, 144, 250, 500 plus any custom count (4–1000). The app picks the grid (columns × rows) closest to that count that matches the puzzle's aspect ratio, and shows the exact resulting grid.
- **Jigsaw engine** — real interlocking curved tabs and blanks generated from a deterministic seed, pointer and touch drag, snapping to correct neighbours (forming clusters that move together) and to the board frame, pinch/scroll zoom, pan.
- **Controls** — Shuffle, Ghost preview with opacity slider, Edge pieces only, Zoom in/out, Reset view, Solve (preview), timer, move counter, progress bar, synthesized snap and completion sounds with mute.
- **Themes** — *Eegun by Ogbe* (ancestral masquerade: ritual gold, obsidian, crimson, woven texture) and *Emi by Ogbe* (spirit and breath: acid lime, indigo, teal aura). The choice is remembered in the browser.

## Export for IRL

**Export for IRL** produces files at the exact chosen pixel size:

1. Full-resolution artwork PNG (cropped or fitted to the puzzle dimensions)
2. Full-resolution puzzle PNG with precision cut-line overlay
3. Vector SVG die-cut template with the exact piece count and dimensions (sized in millimetres at 300 DPI) for laser cutting or puzzle manufacturing
4. All three together as a .zip

Downloads unlock after a payment of **$5 USD worth of ETH** on Ethereum Mainnet to:

`0x1cFf3DE104404e8533BaAdE4dCE6Fd7b87110B61`

- The ETH amount needed right now is computed from a live ETH/USD price (Coinbase spot, then CoinGecko, then the last known price or an estimate if offline).
- One-click **Copy wallet address** and a QR code generated locally in the browser.
- Paste the transaction hash and press **Verify Payment**. The app queries public Ethereum JSON-RPC nodes (`ethereum-rpc.publicnode.com`, `eth.llamarpc.com`, `1rpc.io/eth`, with automatic failover) and checks that the transaction exists, is confirmed and succeeded, was sent to the wallet above, and is worth at least $5 (5% tolerance for price movement).

Note: because this is a static site with no backend, the unlock happens in the visitor's browser. It is a convenience gate, not cryptographic enforcement.

## Files

```
index.html
styles.css
app.js
qr.js        (small self-contained QR code generator)
README.md
```

`window.PuzzlesByOgbe` exposes a small hook used for automated testing (`state`, `verifyPayment`, `artworkCanvas`, `dieCutSVG`, …).

## Deploy

GitHub Pages: serve the repository root from the `main` branch. All paths are relative, so it works under `/puzzles-by-ogbe/`.
