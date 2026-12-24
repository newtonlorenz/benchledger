# Third-party notices

BenchLedger is licensed under [Apache-2.0](../LICENSE). It is built on the work
below, which keeps its own licences. Exact versions are in `package-lock.json`,
and every installed package carries its full licence text in `node_modules`.

If you pass on a copy of BenchLedger that includes these packages, such as a
container image, keep their licence files with it.

## Libraries under the LGPL

These two are separate files that BenchLedger loads when it runs. They are not
changed, and you can replace them with your own builds.

### occt-import-js and Open CASCADE Technology

Reads STEP files. `occt-import-js` is by Viktor Kovacs. It contains Open CASCADE
Technology, by OPEN CASCADE SAS, compiled to WebAssembly.

- Licence: GNU Lesser General Public License, version 2.1. Open CASCADE
  Technology adds an [exception](https://dev.opencascade.org/resources/licensing)
  for material from its header files.
- Full texts: `node_modules/occt-import-js/dist/license.occt-import-js.txt` and
  `license.occt.txt` beside it.
- Source: [occt-import-js](https://github.com/kovacsv/occt-import-js), which
  links to the Open CASCADE source it is built from.
- To use your own build, replace `occt-import-js.js` and `occt-import-js.wasm`
  in `node_modules/occt-import-js/dist`.

### libvips

Reads and writes images. It is installed with sharp as a prebuilt library named
`@img/sharp-libvips-*`, chosen for your system.

- Licence: GNU Lesser General Public License, version 3 or later. The prebuilt
  library also contains other libraries, each listed with its licence in the
  `README.md` of that package.
- Source: [libvips](https://github.com/libvips/libvips) and the
  [build scripts](https://github.com/lovell/sharp-libvips).
- To use your own build, follow sharp's guide to a
  [custom libvips](https://sharp.pixelplumbing.com/install#custom-libvips).

## Font

**Atkinson Hyperlegible Next**, packaged by Fontsource. Copyright 2020-2024 The
Atkinson Hyperlegible Next Project Authors
([source](https://github.com/googlefonts/atkinson-hyperlegible-next)). Licensed
under the SIL Open Font License, version 1.1
([text](https://openfontlicense.org)). The font may be used, changed and shared
with software, but not sold on its own.

## Other libraries

| Library | Used for | Licence and copyright |
| --- | --- | --- |
| [sharp](https://github.com/lovell/sharp) | Previews and thumbnails | Apache-2.0. Copyright 2013 Lovell Fuller and others |
| [three.js](https://github.com/mrdoob/three.js) | 3D viewer and geometry | MIT. Copyright 2010-2026 three.js authors |
| [polygon-clipping](https://github.com/mfogel/polygon-clipping) | Cutting copper to board edges and holes | MIT. Copyright 2018 Mike Fogel. Parts copyright 2016 Alexander Milevski |
| [fflate](https://github.com/101arrowz/fflate) | Reading and writing ZIP files | MIT. Copyright 2026 Arjun Barrett |
| [Fastify](https://github.com/fastify/fastify) | Web server | MIT. Copyright 2016-present The Fastify team |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | Connecting assistants | Apache-2.0, with some earlier parts under MIT. Copyright its contributors |
| [Zod](https://github.com/colinhacks/zod) | Checking input | MIT. Copyright 2025 Colin McDonnell |
| [React](https://github.com/facebook/react) | User interface | MIT. Copyright Meta Platforms, Inc. and affiliates |

These libraries are provided "as is", without warranty of any kind. The licence
of each one has the full terms.
