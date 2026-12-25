# States

Anything in the app that goes through stages is a state machine written out in
[`states.ts`](../apps/desktop/src/states.ts): its states, what each one holds, and the moves between them.
[`machine.ts`](../apps/desktop/src/machine.ts) runs them. It refuses a move that is not in the table and logs it, so work
that ends late cannot put an old state back.

| Machine | States | Where |
| --- | --- | --- |
| Watcher | starting, scanning, adding, waiting | `store/watcher.ts` |
| Match being played | none, live | `store/watcher.ts` |
| Older rounds | idle, running | `store/watcher.ts` |
| Line of sight | idle, running | `store/library.ts` |
| Who picked the focus | none, auto, chosen | `store/autofocus.ts` |
| Library index, people | unread, reading, ready | `store/library.ts`, `store/profiles.ts` |
| Parser | program, wasm | `store/parser.ts` |
| 3D maps: the build | idle, building, joined, failed | `store/maps.ts` |
| 3D maps: what is on disk | reading, read, failed | `store/maps.ts` |
| Import, export, update, start with Windows | see the table | the screens |
| Match to viewer | none, reading, ready, failed | `store/viewer.ts` |
| A round's file | queued, reading, done, failed | `viewer/session.ts` |
| Viewer | empty, opening, shown, switching, failed | `viewer/session.ts` |
| Playback | paused, playing | `viewer/session.ts` |
| 2D framing, pointer | fit, fitted, moved; up, pressed, dragging | `viewer/Map2D.tsx` |
| Recording | none, looking, ready | `viewer/recording/recording.ts` |
| 3D view | empty, preparing, ready, closed | `viewer/three/View3D.ts` |
| 3D level | none, loading, missing, failed, shown | `viewer/three/View3D.ts` |
| Sharpness | watching, trying, settled | `viewer/three/looks.ts` |

Rules:

- Data that exists only in one state lives in that state, not beside it.
- After an `await`, work checks that the state it set is still the one there (`machine.state !== mine`) instead of
  counting calls.
- What the 3D camera does follows from the camera chosen and what the followed player looks through: `rigOf` is the only
  place that decides it.
- Whether the app picks another focus follows from who picked the last one and how it went: `focusMove`.
- Whether a match is over is one rule, `isOver` in `store/life.ts`; what a stored round still needs is another, `needs` in
  `store/indexFile.ts`. Nothing else compares scores, times or parser versions to find out.
- A reason is a state, not a text: a skipped replay is `removed` or `unreadable`, and only the second has an error.
- "Not read yet" and "could not be read" are two states. Showing nothing for both hides the second.
- A choice the user can flip at any time (a layer, a menu, a filter) is a plain value, not a machine.

`npm test` checks that every state can be reached and left.
