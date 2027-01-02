// Shape changes: how far each point of a patch has moved off the surface it had in an earlier
// state of the same drawing (today's, on a slider page), in the colours of the difference
// shading: grey = the surface is where it was, red = further out, blue = further in.
//
// Each grid point is compared with the same grid point before, along the old surface's normal,
// so a point that only slid along the surface has not changed. The difference shading's search
// grid is not used: a drawing's patches are open sheets, on which its inside test is right only
// half of the time. Which side is out is asked of each changed patch instead (outward_sign_of_grid).
// Everything here is pure: the sketchpad decides when it is drawn.

import { Layer, PatchId, TabletDocument, patch_layer } from "./document";
import { GridPointDifferenceColors, surface_difference_color } from "./difference_shading";
import { V3, v3, v3_add, v3_cross, v3_dot, v3_length, v3_normalize, v3_scale, v3_sub } from "./math";
import { ray_crossings } from "./mesh_outward_winding";
import { MeshSearchGrid, build_nearest_point_search_grid_of_corners, nearest_point_on_mesh_search_grid } from "./mesh_search_grid";
import { SurfaceGrid, cached_patch_geometry, document_patch_geometry_cache, mirrored_surface_grid } from "./patch";
import { WORLD_PER_MM } from "./reference_skull_view";

// Nearer than this to where it was, a point has not moved (rounding, pins settling).
const UNMOVED_LIMIT_MM = 0.001;
// Grid points nearer together than this are one point: a three-sided patch ends in one.
const NO_WIDTH_MM = 0.001;
// Rays that ask which side is out start this far off the surface, so they do not meet the patch itself.
const RAY_START_MM = 0.5;

export type SurfaceBefore = {
  grid_by_patch: ReadonlyMap<PatchId, SurfaceGrid>;
  corners_by_layer: ReadonlyMap<Layer, Float64Array>; // both sides of the drawing, 9 numbers per triangle
  outward_sign_by_patch: Map<PatchId, number>; // filled in when a patch is first found changed
  // By the patch grid measured: the sketchpad compares the arrays to see whether a patch changed.
  colors_by_grid: WeakMap<SurfaceGrid, GridPointDifferenceColors>;
  full_color_mm: number; // a move this far, or further, has the full colour
};

export function surface_before_of_document(document_before: TabletDocument, full_color_mm: number): SurfaceBefore {
  const grid_by_patch = new Map<PatchId, SurfaceGrid>();
  const corner_numbers_by_layer = new Map<Layer, number[]>();
  for (const patch of document_before.patches) {
    const geometry = cached_patch_geometry(document_patch_geometry_cache(document_before), patch, document_before);
    if (geometry === null) continue;
    const grid = geometry.drawn_grid;
    grid_by_patch.set(patch.id, grid);
    const layer = patch_layer(patch, document_before);
    const corner_numbers = corner_numbers_by_layer.get(layer) ?? [];
    corner_numbers_by_layer.set(layer, corner_numbers);
    push_grid_corners(grid, corner_numbers);
    if (document_before.is_mirrored_across_midline === true) push_grid_corners(mirrored_surface_grid(grid), corner_numbers);
  }
  const corners_by_layer = new Map<Layer, Float64Array>();
  for (const [layer, corner_numbers] of corner_numbers_by_layer) corners_by_layer.set(layer, new Float64Array(corner_numbers));
  return { grid_by_patch, corners_by_layer, outward_sign_by_patch: new Map(), colors_by_grid: new WeakMap(), full_color_mm };
}

// The surface of each layer's patches, both sides of a mirrored drawing. Only for nearest points.
export function surface_search_grid_by_layer(tablet_document: TabletDocument): Map<Layer, MeshSearchGrid> {
  const { corners_by_layer } = surface_before_of_document(tablet_document, 1);
  return new Map([...corners_by_layer].map(([layer, corners]) => [layer, build_nearest_point_search_grid_of_corners(corners)]));
}

// The same for a drawing that had other patches before. `laid_on_before` has the patches of now,
// laid on the earlier surface as well as they can; each of their points is moved the rest of the way,
// so the changes are measured from `document_before` itself.
export function surface_before_of_other_layout(document_before: TabletDocument, laid_on_before: TabletDocument, full_color_mm: number): SurfaceBefore {
  const grid_by_patch_before = surface_before_of_document(document_before, full_color_mm).grid_by_patch;
  const search_grid_by_layer = surface_search_grid_by_layer(document_before);
  const surface_laid = surface_before_of_document(laid_on_before, full_color_mm);
  const grid_by_patch = new Map<PatchId, SurfaceGrid>();
  for (const patch of laid_on_before.patches) {
    const grid = surface_laid.grid_by_patch.get(patch.id);
    if (grid === undefined) continue;
    const search_grid = search_grid_by_layer.get(patch_layer(patch, laid_on_before));
    const is_as_before = JSON.stringify(grid_by_patch_before.get(patch.id)?.positions) === JSON.stringify(grid.positions);
    if (is_as_before || search_grid === undefined) {
      grid_by_patch.set(patch.id, grid);
      continue;
    }
    const positions = grid.positions.map((column) => column.map((position) => nearest_point_on_mesh_search_grid(search_grid, position).point));
    grid_by_patch.set(patch.id, { ...grid, positions });
  }
  return { ...surface_laid, grid_by_patch };
}

function push_grid_corners(grid: SurfaceGrid, corner_numbers: number[]): void {
  for (let i = 0; i < grid.columns; i++) {
    for (let j = 0; j < grid.rows; j++) {
      const point_00 = grid.positions[i][j];
      const point_10 = grid.positions[i + 1][j];
      const point_11 = grid.positions[i + 1][j + 1];
      const point_01 = grid.positions[i][j + 1];
      for (const point of [point_00, point_10, point_11, point_00, point_11, point_01]) corner_numbers.push(point.x, point.y, point.z);
    }
  }
}

// The grid's normal at a point, of length 1, on the side the grid is wound to; null where two
// sides of the patch meet in a point and the grid has no width.
function grid_normal_at(grid: SurfaceGrid, i: number, j: number): V3 | null {
  const along_i = v3_sub(grid.positions[Math.min(i + 1, grid.columns)][j], grid.positions[Math.max(i - 1, 0)][j]);
  const along_j = v3_sub(grid.positions[i][Math.min(j + 1, grid.rows)], grid.positions[i][Math.max(j - 1, 0)]);
  const cross = v3_cross(along_i, along_j);
  const has_width = Math.min(v3_length(along_i), v3_length(along_j)) > NO_WIDTH_MM * WORLD_PER_MM && v3_length(cross) > 0;
  if (!has_width) return null;
  return v3_normalize(cross);
}

// grid_normal_at, and where that is null the normal one step nearer the middle of the patch.
function grid_normal_at_or_inside(grid: SurfaceGrid, i: number, j: number): V3 {
  const one_step_in = (index: number, count: number): number => index + Math.sign(count / 2 - index);
  return grid_normal_at(grid, i, j)
    ?? grid_normal_at(grid, one_step_in(i, grid.columns), one_step_in(j, grid.rows))
    ?? v3(0, 0, 0);
}

// 1 when the grid's normals point out of the body, -1 when into it. Out is the side from which
// more rays get away without meeting the layer's surface again. Rays straight along the normal
// are not enough: under the chin one goes down through the whole body.
function outward_sign_of_grid(grid: SurfaceGrid, corners: Float64Array): number {
  let free_rays_ahead = 0;
  let free_rays_behind = 0;
  for (const share of [0.3, 0.5, 0.7]) {
    const i = Math.round(share * grid.columns);
    const j = Math.round(share * grid.rows);
    const normal = grid_normal_at(grid, i, j);
    if (normal === null) continue;
    const along_i = v3_sub(grid.positions[Math.min(i + 1, grid.columns)][j], grid.positions[Math.max(i - 1, 0)][j]);
    const sideways = v3_normalize(along_i);
    const other_sideways = v3_cross(normal, sideways);
    for (const tilt of [sideways, v3_scale(sideways, -1), other_sideways, v3_scale(other_sideways, -1)]) {
      const is_free_ray = (side: V3): boolean => {
        const start = v3_add(grid.positions[i][j], v3_scale(side, RAY_START_MM * WORLD_PER_MM));
        const direction = v3_normalize(v3_add(side, tilt)); // 45 degrees off the normal
        return ray_crossings(corners, corners.length / 9, start.x, start.y, start.z, direction.x, direction.y, direction.z) === 0;
      };
      if (is_free_ray(normal)) free_rays_ahead++;
      if (is_free_ray(v3_scale(normal, -1))) free_rays_behind++;
    }
  }
  return free_rays_ahead >= free_rays_behind ? 1 : -1;
}

// The colour of each point of a patch's stored-side grid, [i][j] as its positions; its mirror
// picture has the same ones. Kept with the grid, which is a new one whenever the patch changes.
export function shape_change_colors(before: SurfaceBefore, patch: PatchId, layer: Layer, grid: SurfaceGrid): GridPointDifferenceColors {
  const cached = before.colors_by_grid.get(grid);
  if (cached !== undefined) return cached;
  const colors = shape_changes_mm(before, patch, layer, grid).map((column) => column.map((change_mm) => surface_difference_color(change_mm, before.full_color_mm)));
  before.colors_by_grid.set(grid, colors);
  return colors;
}

// How far each point of the grid is off the old surface, in mm: positive = further out.
export function shape_changes_mm(before: SurfaceBefore, patch: PatchId, layer: Layer, grid: SurfaceGrid): number[][] {
  const grid_before = before.grid_by_patch.get(patch);
  if (grid_before === undefined) throw new Error(`shape changes: the earlier drawing has no patch ${patch}`);
  if (grid_before.columns !== grid.columns || grid_before.rows !== grid.rows) throw new Error(`shape changes: patch ${patch} has another grid than in the earlier drawing`);
  const moves = grid.positions.map((column, i) => column.map((position, j) => v3_sub(position, grid_before.positions[i][j])));
  const is_unmoved = moves.every((column) => column.every((move) => v3_length(move) < UNMOVED_LIMIT_MM * WORLD_PER_MM));
  if (is_unmoved) return moves.map((column) => column.map(() => 0));
  let outward_sign = before.outward_sign_by_patch.get(patch);
  if (outward_sign === undefined) {
    outward_sign = outward_sign_of_grid(grid_before, before.corners_by_layer.get(layer)!);
    before.outward_sign_by_patch.set(patch, outward_sign);
  }
  return moves.map((column, i) => column.map((move, j) => {
    const normal = grid_normal_at_or_inside(grid_before, i, j);
    return outward_sign * v3_dot(move, normal) / WORLD_PER_MM;
  }));
}
