// Node check: the save check finds a joint a script breaks, and no joint a cut only renames.
// Also prints the joints that dragging a point breaks, which does not fail the check: straightening
// one end of a line turns its handle at the other end (swing_offset_into_plane), where nothing
// straightens the joint again. Found 2027-01-01, not fixed. Run from the repo root:
//   node_modules/.bin/esbuild checks/check_smooth_joint_gaps.ts --bundle --platform=node --format=esm --outfile=tmp/check_smooth_joint_gaps.mjs && node tmp/check_smooth_joint_gaps.mjs

import { readFileSync } from "node:fs";
import { default_camera } from "../src/camera";
import { TabletDocument, empty_document, move_vertex, split_stroke, stroke_by_id, vertex_position } from "../src/document";
import { v3, v3_add, v3_scale } from "../src/math";
import { update_pinned_vertex_positions } from "../src/patch";
import { apply_document_state } from "../src/persistence";
import { smooth_joints_broken_by_save } from "../src/smooth_joint_gaps";

const DRAG = v3(0.002, 0.003, -0.001); // meters

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
}

for (const name of ["z-anatomy-man", "character-1"]) {
  const source: TabletDocument = empty_document();
  if (!apply_document_state(readFileSync(`documents/${name}.json`, "utf8"), source, default_camera())) throw new Error(`${name}: load failed`);
  check(`${name}: saved as it is`, smooth_joints_broken_by_save(source, source).length === 0, `${source.smooth_knots.length} joints`);

  const without_joints = { ...source, smooth_knots: [] };
  const off_today = smooth_joints_broken_by_save(without_joints, source);
  let missed = 0;
  const by_drags: string[] = [];
  const by_cuts: string[] = [];
  for (const knot of source.smooth_knots) {
    const bent = structuredClone(source);
    const line = stroke_by_id(bent, knot.stroke_b);
    const handle = line.p0_vertex === knot.vertex ? "d0" : "d3";
    line[handle] = v3_add(line[handle], v3(0.004, -0.005, 0.003));
    const is_off_today = off_today.some((text) => text.startsWith(`point ${knot.vertex}, lines ${knot.stroke_a} and ${knot.stroke_b}:`));
    if (!is_off_today && smooth_joints_broken_by_save(source, bent).length === 0) missed++;

    for (const drag of [DRAG, v3_scale(DRAG, -1)]) {
      const dragged = structuredClone(source);
      move_vertex(dragged, knot.vertex, v3_add(vertex_position(dragged, knot.vertex), drag));
      for (let round = 0; round < 8 && update_pinned_vertex_positions(dragged); round++);
      by_drags.push(...smooth_joints_broken_by_save(source, dragged).map((text) => `drag of ${knot.vertex}: ${text}`));
    }
    const cut = structuredClone(source);
    if (split_stroke(cut, knot.stroke_a, 0.6, null, 0.6) !== null) {
      by_cuts.push(...smooth_joints_broken_by_save(source, cut).map((text) => `cut of ${knot.stroke_a}: ${text}`));
    }
  }
  check(`${name}: a handle bent by 7 mm is found at every joint that is smooth today`, missed === 0, `${missed} missed, ${off_today.length} joints are off today`);
  console.log(`note ${name}: ${by_drags.length} times a drag broke a joint${by_drags.map((text) => `\n  ${text}`).join("")}`);
  check(`${name}: cutting lines breaks none`, by_cuts.length === 0, by_cuts.length === 0 ? "none" : `${by_cuts.length}:\n  ${by_cuts.slice(0, 12).join("\n  ")}`);
}
if (failures > 0) process.exit(1);
