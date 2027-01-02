// The "topology" button's look of the edit view: a patch with other than four border lines is filled
// in a color of its own, and every end of a drawn line is a dot, red when it is pinned to another line.
import { OrbitCamera, camera_basis, camera_eye, camera_world_units_per_pixel_at_position } from "./camera";
import { Stroke, TabletDocument, VertexId, mirrored_across_midline, pin_by_vertex, vertex_by_id, vertex_world_position_of_side } from "./document";
import { V3, v3_add, v3_length, v3_lerp, v3_scale, v3_sub } from "./math";
import { PatchFill } from "./patch";
import { Rgb, VertexSink, push_vertex, push_vertex_components } from "./vertex_sink";

const THREE_LINE_PATCH_COLOR = { r: 1.0, g: 0.64, b: 0.25 };
const OTHER_PATCH_COLOR = { r: 0.68, g: 0.45, b: 1.0 };
// A dot has the same size on the screen near and far, up to a largest size on the body: from far
// away the dots would otherwise cover it.
type DotLook = { color: Rgb; radius_pixels: number; largest_radius_meters: number };
const PINNED_VERTEX_DOT: DotLook = { color: { r: 0.9, g: 0.0, b: 0.12 }, radius_pixels: 5, largest_radius_meters: 0.002 };
const VERTEX_DOT: DotLook = { color: { r: 0.06, g: 0.1, b: 0.2 }, radius_pixels: 3.5, largest_radius_meters: 0.0014 };
const DOT_SEGMENT_COUNT = 12;
// How far a dot is drawn in front of its vertex, so that neither the lines that meet there nor the
// surface around it cover it. Little enough for a finger to hide the dots on its far side.
const DOT_LIFT_METERS = 0.0015;

// Null for a patch with four border lines: it keeps the layer's color.
// The lines are counted, not the fill's sides: a side may be two lines with a corner between them,
// which creases the patch. A vertex pinned onto a border line makes no corner.
export function topology_patch_color(fill: PatchFill): Rgb | null {
  let sides = [];
  if (fill.kind === "coons") sides = fill.sides;
  else sides = [fill.side_a, fill.side_b];
  const border_line_count = sides.flat().length;
  if (border_line_count === 4) return null;
  if (border_line_count === 3) return THREE_LINE_PATCH_COLOR;
  return OTHER_PATCH_COLOR;
}

// Appends the dots to the lines' mesh, which the surfaces hide.
export function append_topology_dots(
  tablet_document: TabletDocument, drawn_strokes: Iterable<Stroke>, mirrored_picture_is_drawn: (stroke: Stroke) => boolean,
  camera: OrbitCamera, canvas_height: number, out: VertexSink,
): void {
  const eye = camera_eye(camera);
  const { right, up } = camera_basis(camera);
  const rim_directions: V3[] = [];
  for (let segment = 0; segment <= DOT_SEGMENT_COUNT; segment++) {
    const angle = (segment / DOT_SEGMENT_COUNT) * Math.PI * 2;
    rim_directions.push(v3_add(v3_scale(right, Math.cos(angle)), v3_scale(up, Math.sin(angle))));
  }
  const append_dot = (position: V3, is_pinned: boolean): void => {
    const { color, radius_pixels, largest_radius_meters } = is_pinned ? PINNED_VERTEX_DOT : VERTEX_DOT;
    const center = v3_lerp(position, eye, DOT_LIFT_METERS / v3_length(v3_sub(eye, position)));
    const radius = Math.min(largest_radius_meters, radius_pixels * camera_world_units_per_pixel_at_position(camera, center, canvas_height));
    const push_rim_point = (direction: V3): void => {
      push_vertex_components(out, center.x + direction.x * radius, center.y + direction.y * radius, center.z + direction.z * radius, color);
    };
    for (let segment = 0; segment < DOT_SEGMENT_COUNT; segment++) {
      push_vertex(out, center, color);
      push_rim_point(rim_directions[segment]);
      push_rim_point(rim_directions[segment + 1]);
    }
  };
  const dotted_on_stored_side = new Set<VertexId>();
  const dotted_on_mirrored_side = new Set<VertexId>();
  for (const stroke of drawn_strokes) {
    const has_mirrored_picture = mirrored_picture_is_drawn(stroke);
    for (const vertex_id of [stroke.p0_vertex, stroke.p3_vertex]) {
      const vertex = vertex_by_id(tablet_document, vertex_id);
      const is_pinned = pin_by_vertex(tablet_document, vertex_id) !== null;
      if (!dotted_on_stored_side.has(vertex_id)) {
        dotted_on_stored_side.add(vertex_id);
        append_dot(vertex_world_position_of_side(tablet_document, vertex, /* is_mirrored_side */ false), is_pinned);
      }
      if (has_mirrored_picture && !dotted_on_mirrored_side.has(vertex_id)) {
        dotted_on_mirrored_side.add(vertex_id);
        append_dot(mirrored_across_midline(vertex_world_position_of_side(tablet_document, vertex, /* is_mirrored_side */ true)), is_pinned);
      }
    }
  }
}
