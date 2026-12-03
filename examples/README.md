# Example notebooks

The gallery is generated through the Xournal++ MCP protocol. The source scripts describe each page as native text, shapes, strokes and layers. The gallery runner calls `create_notebook`, then `read_page` renders each saved page with the official Xournal++ editor.

| Notebook | Pages | Subject |
| --- | --- | --- |
| [energy.xopp](energy.xopp) | [1](../docs/images/energy.png) | A reconstruction from a photographed study sheet, with 1,230 editable strokes and five layers. |
| [lagrange-multipliers.xopp](lagrange-multipliers.xopp) | 2 | Contour plots, constrained extrema and a check by parameterizing the unit circle. |
| [leaf-anatomy.xopp](leaf-anatomy.xopp) | 2 | A labeled leaf cross-section, a close-up of a stoma and a vascular bundle. The illustrations are schematic. |
| [circuits.xopp](circuits.xopp) | 2 | A small fixture for testing search and handwritten-page rendering. |

The calculus and botany notebooks are in Russian. The diagrams and wording in those two notebooks are original. For background, see [Lagrange multipliers](https://openstax.org/books/calculus-volume-3/pages/4-8-lagrange-multipliers) and [leaf structure](https://openstax.org/books/biology-2e/pages/30-4-leaves).

## Try your own prompt

- Create a two-page Russian notebook named `my-constrained-extrema.xopp`. Use the unit-circle problem for f(x, y) = x² + 2y². Draw the circle and tangent level curves, mark the extrema, then verify them with a one-variable plot.
- Create `my-leaf-anatomy.xopp` with two pages in Russian. On the first page draw and label a typical leaf cross-section. On the second page add separate enlarged sketches of a stoma and a vascular bundle. Use named layers so I can edit or hide the labels.

## Reproduce the checked examples

```powershell
npm ci
npm run build
node scripts/gallery.mjs --xournal 'C:\Program Files\Xournal++\bin\xournalpp-wrapper.exe'
```

The script regenerates the calculus and botany notebooks, checks their native rendering, and exports the Energy preview. Edit the [page specifications](source) to change the generated notebooks.
