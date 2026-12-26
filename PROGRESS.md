# ColorPals progress (25 Dec 2026)

## Steps
1. Canvas and brush: done
2. Zoom and pan: done
3. Fill and inside lines: done
4. Crayon, marker, pencil, grain, pressure: done
5. Colors, undo, tool drawer, eraser: done
6. Easy/Artist, library, autosave: built, device test pending
7. Photo upload and export: next
8. Rooms and live sync
9. Polish and demo
10. P3 features

## Open
- P1 size, opacity (Artist), eyedropper (Artist): built, device test pending.
- P1 smoothing control (Artist): built, device test pending.
- Speed targets not measured on real devices.

## Code map
- src/canvas: engine (input, render, undo, autosave), PaintCanvas (screen)
- src/drawing: stroke types, brush, grain, fill regions (worker)
- src/pages: line art and page list
- src/storage: IndexedDB artwork
- src/ui: start, library, tool drawer, colors

## Notes
- Page is 1000 x 1400; paint bitmap is 2x.
- Undo: 30 actions. Redo history is not saved across refresh.
- Eraser preview paints white: revisit for photo backgrounds (step 7).
