// Gets the versions of a drawing ready for a slider page: build_slider_page.py runs this.
//   node <bundle> <job.json>
// Reads the document files named in the job and prints them as one JSON object, by name, with
// - everything below `show_above_meters` left out (a smaller page, more shapes per second),
// - no bones' meshes and no animations: she stands still at rest,
// - the numbers that may be absent written out, so that every version has the same numbers.
// When the target has another layout of lines, "today" is the target's layout laid on today's surface,
// and the real drawing comes along as "today_in_its_own_layout".
import { readFileSync, writeFileSync } from "node:fs";
import { default_camera } from "../src/camera";
import { DEFAULT_JUNCTION_WIDTH, TabletDocument, delete_stroke, empty_document, vertex_by_id } from "../src/document";
import { apply_document_state } from "../src/persistence";
import { have_same_layout, new_layout_on_today } from "./new_layout_on_today";

type PrepareJob = { documents: Record<string, string>; show_above_meters: number | null; output: string };

function document_from_file(path: string): TabletDocument {
  const loaded = empty_document();
  if (!apply_document_state(readFileSync(path, "utf8"), loaded, default_camera())) throw new Error(`cannot read the document ${path}`);
  return loaded;
}

function delete_lines_below(tablet_document: TabletDocument, lowest_y: number): void {
  const is_below = (vertex: number) => vertex_by_id(tablet_document, vertex).position.y < lowest_y;
  const strokes_below = tablet_document.strokes.filter((stroke) => is_below(stroke.p0_vertex) && is_below(stroke.p3_vertex));
  for (const id of strokes_below.map((stroke) => stroke.id)) delete_stroke(tablet_document, id);
}

// Each of these values means the same as leaving the number out.
function write_out_absent_numbers(tablet_document: TabletDocument): void {
  for (const vertex of tablet_document.vertices) {
    vertex.width ??= DEFAULT_JUNCTION_WIDTH;
    vertex.fade ??= 0;
  }
  for (const stroke of tablet_document.strokes) {
    if (stroke.is_inhibited !== true) stroke.width_middle_offsets ??= [0, 0];
    stroke.fade_middle_offsets ??= [0, 0];
  }
}

const job: PrepareJob = JSON.parse(readFileSync(process.argv[2], "utf8"));
const drawings = new Map<string, TabletDocument>();
for (const [name, path] of Object.entries(job.documents)) {
  const tablet_document = document_from_file(path);
  if (job.show_above_meters !== null) delete_lines_below(tablet_document, job.show_above_meters);
  tablet_document.imported_meshes = [];
  tablet_document.animations = [];
  write_out_absent_numbers(tablet_document);
  drawings.set(name, tablet_document);
  console.log(`${name}: ${tablet_document.strokes.length} lines`);
}

const today = drawings.get("today")!;
const target = drawings.get("target")!;
let most_off_today_mm: number | null = null; // null = the layout stays
if (!have_same_layout(today, target)) {
  if (drawings.size > 2) throw new Error("the target has another layout of lines than today: the page can then have only the big slider, without parts");
  const laid_on_today = new_layout_on_today(today, target);
  drawings.set("today", laid_on_today.start);
  drawings.set("today_in_its_own_layout", today);
  most_off_today_mm = laid_on_today.most_off_today_mm;
  console.log(`new layout of lines; laid on today's surface it is at most ${most_off_today_mm.toFixed(2)} mm off`);
}

const version = JSON.parse(readFileSync(job.documents.today, "utf8")).version;
const files = Object.fromEntries([...drawings].map(([name, drawing]) => [name, { version, camera: default_camera(), document: drawing }]));
writeFileSync(job.output, JSON.stringify({ files, most_off_today_mm }));
