// Node check: cutting a line in two does not move it (split_stroke). Run from the repo root:
//   node_modules/.bin/esbuild checks/check_split_keeps_shape.ts --bundle --platform=node --format=esm --outfile=tmp/check_split_keeps_shape.mjs && node tmp/check_split_keeps_shape.mjs
// Cuts, on copies in memory, every line of the drawings below, and compares points
// on the two halves with the same points of the line before. `character-1` has lines that are not
// flat (hair drawn on the head), where this once moved a line by 7.8 mm. It is not in git, so
// without the file only `z-anatomy-man` is checked.

import { existsSync, readFileSync } from "node:fs";
import { default_camera } from "../src/camera";
import { TabletDocument, bezier_point, empty_document, split_stroke, stroke_by_id, stroke_control_points } from "../src/document";
import { apply_document_state } from "../src/persistence";
import { v3_length, v3_sub } from "../src/math";

const CUTS_AT = [0.3, 0.6];
const POINTS_PER_HALF = 20;
const MM_PER_METER = 1000;
const FARTHEST_MM = 0.05;

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
}

function load_document(name: string): TabletDocument {
  const loaded = empty_document();
  if (!apply_document_state(readFileSync(`documents/${name}.json`, "utf8"), loaded, default_camera())) throw new Error(`${name}: load failed`);
  return loaded;
}

// Cut the line in `cut`, a copy of `source`: how far its farthest point is from the line in `source`.
// Null when it cannot be cut there.
function farthest_move_by_cut_mm(source: TabletDocument, cut: TabletDocument, stroke_id: number, cut_at: number): number | null {
  const whole = stroke_control_points(stroke_by_id(source, stroke_id), source);
  const knot_vertex = split_stroke(cut, stroke_id, cut_at, null, cut_at);
  if (knot_vertex === null) return null;
  const second_stroke = cut.strokes.find((stroke) => stroke.p0_vertex === knot_vertex)!;
  const first_half = stroke_control_points(stroke_by_id(cut, stroke_id), cut);
  const second_half = stroke_control_points(second_stroke, cut);
  let farthest = 0;
  for (let i = 0; i <= POINTS_PER_HALF; i++) {
    const t = i / POINTS_PER_HALF;
    const first_move = v3_sub(bezier_point(first_half, t), bezier_point(whole, cut_at * t));
    const second_move = v3_sub(bezier_point(second_half, t), bezier_point(whole, cut_at + (1 - cut_at) * t));
    farthest = Math.max(farthest, v3_length(first_move), v3_length(second_move));
  }
  return farthest * MM_PER_METER;
}

for (const name of ["z-anatomy-man", "character-1"]) {
  if (!existsSync(`documents/${name}.json`)) {
    console.log(`skipped ${name}: documents/${name}.json is not here`);
    continue;
  }
  const source = load_document(name);
  let cut_count = 0;
  let farthest_mm = 0;
  let farthest_stroke_id: number | null = null;
  for (const cut_at of CUTS_AT) {
    // One copy takes the cuts of all lines: a copy per cut took over a minute.
    const cut = structuredClone(source);
    for (const stroke of source.strokes) {
      const move_mm = farthest_move_by_cut_mm(source, cut, stroke.id, cut_at);
      if (move_mm === null) continue;
      cut_count++;
      if (move_mm > farthest_mm) {
        farthest_mm = move_mm;
        farthest_stroke_id = stroke.id;
      }
    }
  }
  check(`${name}: no line moves when it is cut`, cut_count > 0 && farthest_mm < FARTHEST_MM, `${cut_count} cuts, farthest ${farthest_mm.toFixed(3)} mm (line ${farthest_stroke_id})`);
}
if (failures > 0) process.exit(1);
