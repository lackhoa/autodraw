// Which smooth joints a save breaks: the document server refuses such a save from a script
// (vite.config.ts). A joint marked smooth whose lines are not in line stays as it is until
// something near it moves; then enforce_smooth_knot straightens it, and a line nobody touched
// jumps. A script that writes handles itself can leave one behind: on 2026-12-31 a fit of her jaw
// line left the line up her temple 1.6 mm off.

import { SmoothKnot, StrokeId, TabletDocument, VertexId, stroke_by_id, stroke_control_points, vertex_position } from "./document";
import { V3, v3_length, v3_normalize, v3_scale, v3_sub } from "./math";

const MM_PER_METER = 1000;
// A joint counts as broken from here on...
const BROKEN_GAP_MM = 0.1;
// ...when the save made it this much worse: joints that were already off do not stop a save.
const WORSENED_BY_MM = 0.05;

function outward_handle(tablet_document: TabletDocument, stroke_id: StrokeId, vertex: VertexId): V3 {
  const stroke = stroke_by_id(tablet_document, stroke_id);
  if (stroke.p0_vertex !== vertex && stroke.p3_vertex !== vertex) throw new Error(`line ${stroke_id} of the smooth joint at point ${vertex} does not end there`);
  const points = stroke_control_points(stroke, tablet_document);
  const handle_point = stroke.p0_vertex === vertex ? points.p1 : points.p2;
  return v3_sub(handle_point, vertex_position(tablet_document, vertex));
}

// How far stroke_b's handle goes when the app straightens the joint (stroke_a leads).
function smooth_joint_gap_mm(tablet_document: TabletDocument, knot: SmoothKnot): number {
  const handle_a = outward_handle(tablet_document, knot.stroke_a, knot.vertex);
  const handle_b = outward_handle(tablet_document, knot.stroke_b, knot.vertex);
  if (v3_length(handle_a) === 0) return 0; // no direction to follow: the app leaves it too
  const straightened_b = v3_scale(v3_normalize(handle_a), -v3_length(handle_b));
  return v3_length(v3_sub(straightened_b, handle_b)) * MM_PER_METER;
}

type JointGap = { knot: SmoothKnot; gap_mm: number };

// The gap the joint had before. A cut or a merge gives one of its lines another id, so a joint
// at the same point with one of the lines counts as the same one (the largest gap of those).
function gap_before_mm(gaps_before: JointGap[], knot: SmoothKnot): number {
  const at_point = gaps_before.filter((before) => before.knot.vertex === knot.vertex);
  const lines_kept = (before: JointGap): number =>
    [before.knot.stroke_a, before.knot.stroke_b].filter((id) => id === knot.stroke_a || id === knot.stroke_b).length;
  const same_lines = at_point.find((before) => lines_kept(before) === 2);
  if (same_lines !== undefined) return same_lines.gap_mm;
  return Math.max(0, ...at_point.filter((before) => lines_kept(before) === 1).map((before) => before.gap_mm));
}

// One text per joint that `after` leaves broken and that was better, or not there, in `before`
// (null = a new document). Throws when a joint names a line that is missing or ends elsewhere.
export function smooth_joints_broken_by_save(before: TabletDocument | null, after: TabletDocument): string[] {
  const gaps_before = before === null ? [] : (before.smooth_knots ?? []).map((knot) => ({ knot, gap_mm: smooth_joint_gap_mm(before, knot) }));
  const broken: string[] = [];
  for (const knot of after.smooth_knots ?? []) {
    const gap_mm = smooth_joint_gap_mm(after, knot);
    const before_mm = gap_before_mm(gaps_before, knot);
    if (gap_mm < BROKEN_GAP_MM || gap_mm < before_mm + WORSENED_BY_MM) continue;
    broken.push(`point ${knot.vertex}, lines ${knot.stroke_a} and ${knot.stroke_b}: ${gap_mm.toFixed(2)} mm off straight (was ${before_mm.toFixed(2)})`);
  }
  return broken;
}
