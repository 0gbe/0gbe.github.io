# Puzzles by Ogbe

**Created by Ogbe**

Turn any photo or artwork into a playable jigsaw puzzle, then export print-ready files to have it made in real life.

Play online: https://0gbe.github.io/puzzles-by-ogbe/

A static web app: plain HTML, CSS and JavaScript. No build step, no server, no external libraries, fonts, images or audio files. NFT artwork is loaded live from public hosts.

## Features

- **Your art** — drag and drop or click to upload PNG, JPG, WebP or GIF.
- **Start with a gallery piece** — six real NFTs: *EEGUN BY OGBE #7* and *#22* (Eegun by Ogbe, Bitcoin Ordinals on ord.net), *Emi #7* and *Emi #100* (Emi by Ogbe, OpenSea), and *Eye Floaters #4* and *#20* (Eye Floaters by Ogbe, OpenSea). Each thumbnail is labeled with the piece name and collection and links to its ord.net or OpenSea page. The images are loaded from public hosts that allow cross-origin canvas export (ord.xverse.app for Ordinals, the eu.orbitor.dev IPFS gateway for the OpenSea collections), so no image binaries are stored in the repo.
- **Browse OpenSea & ord.net** — a lookup section under the gallery:
  - Platform switch: **OpenSea** | **ord.net (Ordinals)**.
  - One-click quick picks for **Eegun by Ogbe** (all 111 inscriptions, from an embedded index), **Emi by Ogbe** (222 pieces, Robinhood Chain contract `0x9a08c037e631e901ed205a26e7632148f48e3d9c`) and **Eye Floaters by Ogbe** (33 pieces, Ethereum contract `0xea9ce33c635319c9d0e74eb6d772de80b3817904`).
  - OpenSea lookups accept a known collection slug (`emi-by-ogbe`, `eye-floaters-by-ogbe`), an OpenSea collection URL for those slugs, an Ethereum contract address `0x…` (optionally followed by a token ID), or an OpenSea item URL (`opensea.io/item/<chain>/<contract>/<id>`, Ethereum and Robinhood Chain). Any ERC-721 / ERC-1155 contract is read on-chain through public JSON-RPC (`tokenURI` / `uri`), and `ipfs://` metadata and images are resolved through CORS-friendly IPFS gateways (eu/latam/apac.orbitor.dev, then gateway.pinata.cloud and ipfs.filebase.io). OpenSea's own API needs a private key and blocks browser requests, so other collections are looked up by contract address rather than by slug.
  - ord.net lookups accept `eegun` / `eegun_by_ogbe` or an ord.net collection URL for Eegun by Ogbe, an inscription ID (`<64 hex>i0`), an inscription number, or an ord.net inscription URL. Numbers are resolved with the public Unisat indexer, and images come from `ord.xverse.app/content/<id>`. ord.net's collection listing API does not allow cross-origin browser requests, so other ord.net collections are reached by inscription ID or number.
  - Results appear as a thumbnail grid with piece names, **Load more** (24 at a time) and **Make Puzzle** on every card.
  - If an external image host refuses cross-origin access, the NFT can still be played, and the IRL export explains that the browser blocks exporting that image.
- **Puzzle size** — width × height in pixels (default 2000 × 2000), presets 2000 × 2000, 3000 × 2000, 4000 × 3000, 4000 × 4000, "Match image", an aspect-ratio lock, and Crop to fill / Fit whole image modes.
- **Piece count** — presets 16, 25, 36, 64, 100, 144, 250, 500 plus any custom count (4–1000). The app picks the grid (columns × rows) closest to that count that matches the puzzle's aspect ratio, and shows the exact resulting grid.
- **Jigsaw engine** — Every new puzzle starts as the complete original artwork with visible cut lines. **Break Apart & Play** (or **Shuffle**) scatters the pieces and starts the timer. real interlocking curved tabs and blanks generated from a deterministic seed, pointer and touch drag, snapping to correct neighbours (forming clusters that move together) and to the board frame, pinch/scroll zoom, pan.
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
qr.js           (small self-contained QR code generator)
gallery-data.js (featured real NFTs + the Eegun by Ogbe inscription index)
nft-lookup.js   (gallery rendering + OpenSea / ord.net lookup)
README.md
```

`window.PuzzlesByOgbe` exposes a small hook used for automated testing (`state`, `verifyPayment`, `artworkCanvas`, `dieCutSVG`, …).

## Deploy

GitHub Pages: serve the repository root from the `main` branch. All paths are relative, so it works under `/puzzles-by-ogbe/`.
