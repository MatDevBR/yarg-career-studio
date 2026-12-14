# Third-party notices

## YARG and YARG.Core (LGPL-3.0)

Some files in this project reproduce logic from [YARG](https://github.com/YARC-Official/YARG) and
[YARG.Core](https://github.com/YARC-Official/YARG.Core), both licensed under the
**GNU Lesser General Public License v3.0**. That logic was needed so the app reads files and builds
names exactly the way the game does.

Those files are licensed under **LGPL-3.0-only**, not MIT. Each one starts with an
`SPDX-License-Identifier: LGPL-3.0-only` line and names the YARG source it follows:

| File | Follows (YARG / YARG.Core) |
|---|---|
| `packages/core/src/scan/richtext.ts` | `Utility/RichTextUtils.cs` |
| `packages/core/src/scan/text.ts` | `YARGTextReader` |
| `packages/core/src/scan/stfs.ts` | `IO/ConHandler/CONFile.cs`, `CONFileStream.cs`, `CONFileListing.cs` |
| `packages/core/src/scan/sng.ts` | `IO/SngHandler/SngFile.cs` |
| `packages/core/src/sources/sngCheck.ts` | `IO/SngHandler/SngFile.cs` |
| `packages/core/src/sources/testing/buildSng.ts` | `IO/SngHandler/SngFile.cs` (test helper) |
| `packages/core/src/preset/ids.ts` | `Assets/Script/Career/CareerSong.cs` |
| `packages/core/src/preset/installName.ts` | `Assets/Script/Settings/Customization/CustomContent.cs` |
| `packages/core/src/library/charts.ts` | `Assets/Script/Song/Exporters/OuvertExport.cs` |

The license texts are in [`LICENSES/LGPL-3.0.txt`](LICENSES/LGPL-3.0.txt) and
[`LICENSES/GPL-3.0.txt`](LICENSES/GPL-3.0.txt). The rest of the project is under the
[MIT license](LICENSE).

Copyright for YARG and YARG.Core belongs to their authors (YARC). This project is not affiliated with
them.

## Other dependencies

The npm dependencies bundled into the app keep their own licenses, listed in each package under
`node_modules/`.
