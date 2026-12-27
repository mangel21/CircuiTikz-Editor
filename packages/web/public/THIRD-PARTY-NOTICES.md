# Third-Party Notices

CircuiTikZ Editor itself is licensed under the MIT License (see `LICENSE`).
This repository bundles or uses the following third-party resources under their respective licenses:

## CircuiTikZ Symbol Geometry (LPPL 1.3c)
- **Package:** CircuiTikZ v1.8.2 (`https://ctan.org/pkg/circuitikz`, `https://github.com/circuitikz/circuitikz`)
- **License:** LaTeX Project Public License 1.3c (LPPL-1.3c)
- **Usage:** Component vector geometry and anchor metrics in `packages/core/src/symbols/generated.ts` are compiled from the official CircuiTikZ LaTeX package via `tools/extract-symbols.mjs`.

## Fonts (SIL Open Font License 1.1)
- **Barlow & Barlow Semi Condensed** by Jeremy Tribby — SIL Open Font License 1.1 (`packages/web/public/fonts/LICENSE-Barlow.txt`)
- **JetBrains Mono** by JetBrains s.r.o. — SIL Open Font License 1.1 (`packages/web/public/fonts/LICENSE-JetBrainsMono.txt`)

## Libraries (MIT)
- **React** — MIT License
- **KaTeX** (`https://katex.org`) — MIT License
- **Lucide Icons** (`https://lucide.dev`) — ISC License
- **Model Context Protocol TypeScript SDK** — MIT License
- **resvg-js** — MPL-2.0 License (runtime dependency of `@circuitikz-editor/mcp`, not bundled into the static web editor)
