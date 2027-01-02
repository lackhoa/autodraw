// For a slider page whose target has another layout of lines than today: the target's own points,
// lines and patches, laid on today's surface. A slider can blend from that to the target, because
// both have the same numbers. It is as near to today as the new lines can get, not today itself.
import { Layer, StrokeId, TabletDocument, move_vertex, patch_layer, set_strokes_have_one_handle, stroke_by_id, vertex_position } from "../src/document";
import { StrokeToFit, fit_strokes } from "../src/auto_fit";
import { v3_length, v3_sub } from "../src/math";
import { MeshSearchGrid, nearest_point_on_mesh_search_grid } from "../src/mesh_search_grid";
import { cached_patch_geometry, document_patch_geometry_cache, update_pinned_vertex_positions } from "../src/patch";
import { WORLD_PER_MM } from "../src/reference_skull_view";
import { surface_search_grid_by_layer } from "../src/shape_changes";

// Pinned points may hang on lines that end in pinned points themselves: a few rounds settle them all.
const PIN_SETTLE_ROUNDS = 8;

export type NewLayoutOnToday = { start: TabletDocument; most_off_today_mm: number };

// What a slider cannot blend: which points there are, and which lines and patches join them.
function layout_of(tablet_document: TabletDocument): string {
  return JSON.stringify({
    vertices: tablet_document.vertices.map((vertex) => vertex.id),
    strokes: tablet_document.strokes.map((stroke) => [stroke.id, stroke.p0_vertex, stroke.p3_vertex]),
    patches: tablet_document.patches.map((patch) => [patch.id, patch.strokes]),
    pins: tablet_document.vertex_pins.map((pin) => [pin.vertex, pin.host_stroke]),
  });
}

export function have_same_layout(first: TabletDocument, second: TabletDocument): boolean {
  return layout_of(first) === layout_of(second);
}

// Each line as text, with the places of its ends.
function placed_strokes(tablet_document: TabletDocument): Map<StrokeId, string> {
  return new Map(tablet_document.strokes.map((stroke) => {
    const ends = [vertex_position(tablet_document, stroke.p0_vertex), vertex_position(tablet_document, stroke.p3_vertex)];
    return [stroke.id, JSON.stringify([stroke, ends])];
  }));
}

function settle_pins(tablet_document: TabletDocument): void {
  for (let round = 0; round < PIN_SETTLE_ROUNDS; round++) update_pinned_vertex_positions(tablet_document);
}

function most_off_surface_mm(tablet_document: TabletDocument, surface_by_layer: ReadonlyMap<Layer, MeshSearchGrid>): number {
  let most_off = 0;
  for (const patch of tablet_document.patches) {
    const surface = surface_by_layer.get(patch_layer(patch, tablet_document));
    const geometry = cached_patch_geometry(document_patch_geometry_cache(tablet_document), patch, tablet_document);
    if (surface === undefined || geometry === null) continue;
    for (const position of geometry.drawn_grid.positions.flat()) {
      most_off = Math.max(most_off, nearest_point_on_mesh_search_grid(surface, position).distance);
    }
  }
  return most_off / WORLD_PER_MM;
}

// Changes `target` too, without changing its shape: a fitted line has two handles, so both ends of the blend get them.
export function new_layout_on_today(today: TabletDocument, target: TabletDocument): NewLayoutOnToday {
  const strokes_today = placed_strokes(today);
  const changed_strokes = [...placed_strokes(target)].filter(([id, placed]) => strokes_today.get(id) !== placed).map(([id]) => stroke_by_id(target, id));
  const surface_by_layer = surface_search_grid_by_layer(today);
  const strokes_to_fit: StrokeToFit[] = [];
  for (const stroke of changed_strokes) {
    const surface = surface_by_layer.get(stroke.layer);
    // A line on a layer without patches has no surface to lie on; one that rides a patch follows it by itself.
    if (surface === undefined || stroke.on_surface === true) continue;
    strokes_to_fit.push({ stroke_id: stroke.id, grids: [surface], is_shown_mirrored: false });
  }
  set_strokes_have_one_handle(target, strokes_to_fit.map((stroke_to_fit) => stroke_to_fit.stroke_id), false);
  settle_pins(target);
  const start = structuredClone(target);
  fit_strokes(start, strokes_to_fit);
  // A point that the target leaves where it is today stays there exactly.
  const vertex_ids_today = new Set(today.vertices.map((vertex) => vertex.id));
  for (const { id } of target.vertices) {
    if (!vertex_ids_today.has(id)) continue;
    const position_today = vertex_position(today, id);
    if (v3_length(v3_sub(position_today, vertex_position(target, id))) === 0) move_vertex(start, id, { ...position_today });
  }
  settle_pins(start);
  return { start, most_off_today_mm: most_off_surface_mm(start, surface_by_layer) };
}
