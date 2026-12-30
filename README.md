# autodraw

A 3D drawing editor for characters: you draw curves in space, the curves carry surfaces, and the program works out the outline for every camera angle.

![The editor: a character's body as curves in space, over the skeleton it is built on](readme-picture.jpg)

Designed and directed by me, written with [Claude Code](https://claude.com/claude-code).

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```
git clone https://github.com/lackhoa/autodraw
cd autodraw && npm ci
npm run dev
```

Then open <http://localhost:5174>. A good first page is [the skull](http://localhost:5174/draw/?page=z-anatomy-man-skull-draw&pivot=0.03,0.02,0&yaw=0.6&pitch=0.25&dist=0.6): drag to turn it.

## What is interesting inside

- **Its own renderer**, in plain WebGL ([`src/render.ts`](src/render.ts)). There is no 3D engine and no UI framework: the app has no runtime dependencies at all.
- **Outlines are computed, not drawn.** Each frame it finds where a surface turns away from the camera, and makes a curve of it ([`src/contour.ts`](src/contour.ts)).
- **Surfaces are not stored.** A patch is only a list of its border curves, so it follows every edit of them ([`src/patch.ts`](src/patch.ts)).
- **Drawings are data**: JSON files with stable ids, in [`documents/`](documents/). A script can edit them like the app does ([`document_cli.ts`](document_cli.ts)).
- **Drawn over real anatomy.** The app can color a surface by its distance in millimeters to a reference mesh ([`src/difference_shading.ts`](src/difference_shading.ts)).

## License and credits

The code is under the [MIT license](LICENSE). Three drawings are not, because they were made from an anatomy model: `z-anatomy-man`, `skull-zanatomy-with-traced-leg` and `character-1-head-only` in `documents/`. They and the picture above are under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

- The model is [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy). Its meshes are not in this repo, so you see the drawings without the grey bones under them.
- Z-Anatomy is based on BodyParts3D, © The Database Center for Life Science, licensed under [CC Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).

The first version, in C++, is at the tag [`native-2023`](https://github.com/lackhoa/autodraw/tree/native-2023). The work from 2024 to 2026 is in [`4cc`](https://github.com/lackhoa/4cc).
