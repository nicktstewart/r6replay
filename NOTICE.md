# Notices

r6replay is free software under the GNU Affero General Public License, version 3 or later ([LICENSE](LICENSE)).
Rainbow Six Siege is a trademark of Ubisoft. This project is not affiliated with or endorsed by Ubisoft, and it
ships no game files: 3D levels are built on your own computer from your own installation and never leave it.

It builds on these open-source projects, each under its own licence:

| Project | Used for | Licence |
| --- | --- | --- |
| [r6-dissect](https://github.com/nicktstewart/r6-dissect), a fork of [redraskal/r6-dissect](https://github.com/redraskal/r6-dissect) by Benjamin Ryan and contributors | the replay parser (WebAssembly and its command-line program); the 2D and 3D round viewer in `apps/desktop/src/viewer` is ported from its viewer (Copyright (c) 2026 Nick Stewart, MIT: `apps/desktop/src/viewer/LICENSE`) | MIT |
| [r6-rec-reverse](https://github.com/SorrowXXX/r6-rec-reverse) | replay format findings used by r6-dissect | MIT |
| [r6-maps](https://github.com/nicktstewart/r6-maps) | building 3D levels from the user's own install | see its repository |
| [3DHeat-Ext-R6](https://github.com/Holdi601/3DHeat-Ext-R6) by Holdi601 | the archive and level layouts r6-maps follows | MIT |
| [oozextract](https://github.com/lvlvllvlvllvlvl/oozextract) | decompression in r6-maps | MIT |
| [three.js](https://github.com/mrdoob/three.js) | 3D rendering in the viewer | MIT |
| [Geist and Geist Mono](https://github.com/vercel/geist-font) by Vercel, via Fontsource | the app's and the viewer's typefaces | SIL Open Font License 1.1 |
| [Tauri](https://github.com/tauri-apps/tauri), [React](https://github.com/facebook/react), [Vite](https://github.com/vitejs/vite) | the desktop app | MIT / Apache-2.0 |

The MIT licences' copyright notices are kept in each project's source and in the files copied from it.

The 2D floor plans the viewer loads come from [siegemaps](https://github.com/nicktstewart/siegemaps), drawn from
community blueprints; they are not covered by this repository's licence.
