// The DOM of the pose panel, the page's optional `#pose_panel`: the animation editor. It has two
// parts, so that she stays in view between them: the strip along the bottom (the poses and the
// timeline) and the sidebar on the left (the animation and the numbers). It shows a
// PosePanelState and reports what the user does (PosePanelActions); what an action does to the
// document and to the pose on screen is the sketchpad's.
import { AnimationPoseBox, AnimationPoseValues, POSE_ROWS, PoseRow, PoseValueName, pose_value_of, row_of_pose_value, shape_mix_value_name } from "./animation";
import { pose_can_get_in_between, pose_can_start_at_frame, pose_end_can_move, value_with_stored_decimals } from "./animation_edit";
import { BodyPart, FramesBeforePose, MoveKind, PartWeight, PartWeights, PoseMoveSettings } from "./animation_moves";
import { NumberField, create_number_field } from "./number_field";

export const SLOWEST_FRAMES_PER_SECOND = 1;
export const FASTEST_FRAMES_PER_SECOND = 60;

export type PosePanelState = {
  animation_names: string[];
  chosen_animation: number; // index into animation_names
  frames_per_second: number;
  frame_count: number;
  rows: Record<PoseRow, PoseRowState>;
  face_shape_names: string[]; // the numbers of the row `face`; it is hidden when there are none
  marked_row: PoseRow; // its numbers are shown and the buttons change it
  marked_pose: number | null; // index into the boxes of the marked row
  shown_frame: number; // of the marked pose, or of the wind-up or move into it
  all_rows_can_lose_frame: boolean; // at the shown frame
  loop_part: LoopPartFrames | null; // the frames that play; null = all
  // Of the marked pose. On screen while the loop plays, none is marked or a drag changes only this frame.
  pose_values: AnimationPoseValues;
  // Of the marked pose; null = none is marked.
  marked_pose_values: AnimationPoseValues | null;
  set_values: PoseValueName[] | null; // the others run through from the pose before
  move: PoseMoveSettings | null; // how she gets into it
  frames_before_pose: FramesBeforePose | null; // null also when no value moves into it
  part_weights: PartWeights;
  // Of the poses before and after the marked one; null = none is marked.
  previous_pose_values: AnimationPoseValues | null;
  next_pose_values: AnimationPoseValues | null;
  changes_only_this_frame: boolean; // the switch
  values_with_difference: PoseValueName[]; // in the shown frame
};

export type PoseRowState = {
  boxes: AnimationPoseBox[];
  moves: LoopPartFrames[]; // the frames of the moves into its poses
  frames_with_difference: number[]; // sorted
};

export type NeighborPose = "previous" | "next";

// Both ends included.
export type LoopPartFrames = { first_frame: number; last_frame: number };

export type PosePanelActions = {
  choose_animation: (index: number) => void;
  add_animation: () => void;
  copy_animation: () => void;
  rename_animation: () => void;
  delete_animation: () => void;
  set_frames_per_second: (frames_per_second: number) => void;
  hold_pose: (row: PoseRow, pose_index: number) => void;
  mark_row: (row: PoseRow) => void; // the frame on screen stays
  // Null: the whole animation.
  play_loop_part: (part: LoopPartFrames | null) => void;
  add_pose: () => void;
  add_in_between: () => void;
  delete_pose: () => void;
  move_pose_end: (added_frames: 1 | -1) => void;
  change_length_of_all_rows: (added_frames: 1 | -1) => void;
  stop_loop: () => void; // the pose on screen stays
  // A number field is pressed, dragged (each time its value changes) and let go.
  pose_field_pressed: () => void;
  pose_field_dragged: (name: PoseValueName, value: number) => void;
  pose_field_released: (label: string) => void;
  change_only_this_frame: (only_this_frame: boolean) => void;
  // Of the shown frame.
  remove_difference: (name: PoseValueName, label: string) => void;
  remove_all_differences: () => void;
  copy_value_from_neighbor_pose: (neighbor: NeighborPose, name: PoseValueName, label: string) => void;
  // Sets the value in the marked pose as it is there, or lets it go: then it runs through again.
  change_value_is_set: (name: PoseValueName, is_set: boolean, label: string) => void;
  change_pose_move: (move: PoseMoveSettings, label: string) => void;
  // A number field of the move, between pose_field_pressed and pose_field_released.
  pose_move_field_dragged: (move: PoseMoveSettings) => void;
  change_part_weight: (part: BodyPart, weight: PartWeight) => void;
};

// The number field of one pose value. It shows the pose value times `shown_per_value`, and goes from
// `min` to `max` in steps of 1.
type PoseFieldSettings = { pose_value: PoseValueName; label: string; shown_per_value: number; min: number; max: number; unit: string; title: string };

// How a row reads in the panel, and the parts of her body whose weights count for it. The blink goes
// by the weight of the eyes, which stands with their row.
type PoseRowSettings = { label: string; gets_into: string; weighed_parts: readonly BodyPart[] };
export const POSE_ROW_SETTINGS: Readonly<Record<PoseRow, PoseRowSettings>> = {
  head: { label: "head", gets_into: "the head gets", weighed_parts: ["head"] },
  eyes: { label: "eyes", gets_into: "the eyes get", weighed_parts: ["eyes"] },
  blink: { label: "blink", gets_into: "the blink gets", weighed_parts: [] },
  face: { label: "face", gets_into: "the face gets", weighed_parts: ["head"] },
  arm: { label: "arm", gets_into: "the arm gets", weighed_parts: ["arm", "hand"] },
};

const DEGREES_PER_TURN = 360;
// In whole degrees as far as the toolbar's sliders go, 0.13 turns.
const EYE_FIELD_RANGE = { shown_per_value: DEGREES_PER_TURN, min: -46, max: 46, unit: "\u00b0" };
const POSE_FIELDS: readonly PoseFieldSettings[] = [
  { pose_value: "head_yaw_turns", label: "turn", shown_per_value: DEGREES_PER_TURN, min: -45, max: 45, unit: "\u00b0", title: "head left-right" },
  // A negative nod lifts the chin.
  { pose_value: "head_nod_turns", label: "chin up", shown_per_value: -DEGREES_PER_TURN, min: -25, max: 25, unit: "\u00b0", title: "head up-down" },
  { pose_value: "head_roll_turns", label: "tilt", shown_per_value: DEGREES_PER_TURN, min: -45, max: 45, unit: "\u00b0", title: "head toward a shoulder" },
  { pose_value: "blink_weight", label: "blink", shown_per_value: 100, min: 0, max: 100, unit: "%", title: "0 = open, 100 = shut" },
  { pose_value: "eye_yaw_turns", label: "eyes \u2194", ...EYE_FIELD_RANGE, title: "eyes left-right" },
  { pose_value: "eye_pitch_turns", label: "eyes \u2195", ...EYE_FIELD_RANGE, title: "eyes up-down" },
  { pose_value: "arm_elbow_turns", label: "elbow", shown_per_value: DEGREES_PER_TURN, min: 0, max: 140, unit: "\u00b0", title: "right arm: bends the elbow" },
  // Beyond 155 degrees her forearm looks lumpy, and a real one hardly turns further (plan-forearm-twist.md Q3).
  { pose_value: "arm_forearm_twist_turns", label: "forearm", shown_per_value: DEGREES_PER_TURN, min: -20, max: 155, unit: "\u00b0", title: "right arm: turns the palm from front to back" },
  { pose_value: "arm_wrist_turns", label: "wrist", shown_per_value: DEGREES_PER_TURN, min: -60, max: 60, unit: "\u00b0", title: "right arm: bends the hand, positive = toward the palm" },
];

function face_shape_field(shape_name: string): PoseFieldSettings {
  return { pose_value: shape_mix_value_name(shape_name), label: shape_name, shown_per_value: 100, min: 0, max: 100, unit: "%", title: "0 = at rest, 100 = full strength; on top of the toolbar's slider" };
}

const MOVE_KINDS: readonly { kind: MoveKind; label: string }[] = [
  { kind: "hold_then_jump", label: "hold, then jump" },
  { kind: "even", label: "even" },
  { kind: "slow_start", label: "slow start, sudden stop" },
  { kind: "slow_start_and_end", label: "slow start and end" },
];
const LARGEST_WIND_UP_PERCENT = 40;
const LARGEST_OVERSHOOT_PERCENT = 40;
const MOST_MOVE_FRAMES = 24;
const MOST_WIND_UP_FRAMES = 12;
const BODY_PARTS: readonly BodyPart[] = ["head", "eyes", "arm", "hand"];
const PART_WEIGHT_CHOICES: readonly PartWeight[] = ["light", "normal", "heavy"];

// How near the pointer must be to an end of the loop bar to grab it. Less than half a frame of a
// short animation, so the middle of a one-frame bar still takes a click.
const LOOP_BAR_END_GRAB_PX = 6;

export type PosePanel = { show_state: (state: PosePanelState) => void };

export function create_pose_panel(panel: HTMLElement, actions: PosePanelActions): PosePanel {
  function add_button(row: HTMLElement, text: string, title: string, on_click: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.textContent = text;
    button.title = title;
    button.addEventListener("click", on_click);
    row.append(button);
    return button;
  }
  function add_row(parent: HTMLElement, class_name: string): HTMLElement {
    const row = document.createElement("div");
    row.className = class_name;
    parent.append(row);
    return row;
  }
  const strip = add_row(panel, "pose_strip");
  const sidebar = add_row(panel, "pose_sidebar");

  // The animations of the drawing.
  const animation_row = add_row(sidebar, "pose_panel_row");
  const animation_select = document.createElement("select");
  animation_select.title = "the animation that plays";
  animation_select.addEventListener("change", () => {
    const chosen = animation_select.selectedIndex;
    animation_select.blur(); // else the page's hotkeys choose another animation
    actions.choose_animation(chosen);
  });
  animation_row.append(animation_select);
  const animation_button_row = add_row(sidebar, "pose_panel_row");
  add_button(animation_button_row, "new", "a new animation: one pose at rest", actions.add_animation);
  add_button(animation_button_row, "copy", "a copy of this animation", actions.copy_animation);
  add_button(animation_button_row, "rename", "rename this animation", actions.rename_animation);
  const delete_animation_button = add_button(animation_button_row, "delete", "delete this animation (undo brings it back)", actions.delete_animation);
  const speed_input = document.createElement("input");
  speed_input.type = "number";
  speed_input.min = String(SLOWEST_FRAMES_PER_SECOND);
  speed_input.max = String(FASTEST_FRAMES_PER_SECOND);
  speed_input.step = "1";
  let shown_frames_per_second = 0;
  speed_input.addEventListener("change", () => {
    const frames_per_second = Number(speed_input.value);
    const is_allowed = Number.isInteger(frames_per_second) && frames_per_second >= SLOWEST_FRAMES_PER_SECOND && frames_per_second <= FASTEST_FRAMES_PER_SECOND;
    if (is_allowed) actions.set_frames_per_second(frames_per_second);
    else speed_input.value = String(shown_frames_per_second);
  });
  const speed_label = document.createElement("label");
  speed_label.className = "pose_panel_at_end";
  speed_label.title = `speed, ${SLOWEST_FRAMES_PER_SECOND} to ${FASTEST_FRAMES_PER_SECOND} frames per second`;
  speed_label.append(speed_input, " fps");
  animation_row.append(speed_label);

  // The poses of the chosen animation.
  const pose_row = add_row(strip, "pose_panel_row");
  const pose_label = document.createElement("span");
  pose_label.title = "the left and right arrow keys step one frame, while no point is selected";
  pose_row.append(pose_label);
  const add_pose_button = add_button(pose_row, "+ pose", "starts a new pose of this row at the frame on screen, with the rest of the frames of the old one; nothing moves", actions.add_pose);
  add_pose_button.className = "pose_panel_at_end";
  const in_between_button = add_button(pose_row, "+ in-between", "makes the last frame of the pose a pose of its own, halfway to the next one (after the last: the first)", actions.add_in_between);
  const shorter_button = add_button(pose_row, "\u2212", "the next pose of this row starts one frame earlier; nothing else moves", () => actions.move_pose_end(-1));
  const longer_button = add_button(pose_row, "+", "the next pose of this row starts one frame later; nothing else moves", () => actions.move_pose_end(1));
  const delete_pose_button = add_button(pose_row, "delete", "deletes the pose; the one before it gets its frames (undo brings it back)", actions.delete_pose);
  const all_rows_text = document.createElement("span");
  all_rows_text.className = "pose_all_rows";
  all_rows_text.textContent = "all rows";
  pose_row.append(all_rows_text);
  const all_rows_shorter_button = add_button(pose_row, "\u2212", "takes a frame out of every row at the frame on screen; everything after it comes earlier", () => actions.change_length_of_all_rows(-1));
  const all_rows_longer_button = add_button(pose_row, "+", "puts a frame into every row at the frame on screen; everything after it comes later", () => actions.change_length_of_all_rows(1));

  // The loop strip and the rows, one below the other: names on the left, frames on the right.
  const row_grid = add_row(strip, "pose_row_grid");
  const loop_text = document.createElement("span");
  loop_text.textContent = "loop";
  row_grid.append(loop_text);

  // The strip over the rows. Its bar covers the frames that play: a drag along the strip plays
  // the frames it went over, a drag of one end of the bar moves that end, a click plays the whole
  // animation.
  const loop_strip = add_row(row_grid, "pose_loop_strip");
  loop_strip.title = "drag along here to loop only those frames, drag an end of the bar to move it; click to loop the whole animation again";
  const loop_bar = document.createElement("div");
  loop_strip.append(loop_bar);
  let shown_frame_count = 1; // of the whole animation
  let shown_loop_part: LoopPartFrames | null = null;
  // The part reaches from the start frame to the current one, which follows the pointer. The start
  // frame is the one that was pressed, or for an end of the bar the frame at its other end.
  type LoopStripDrag = {
    moves_end: boolean;
    start_frame: number;
    current_frame: number;
    pointer_offset_px: number; // from the middle of the end's frame to where it was grabbed
  };
  let loop_strip_drag: LoopStripDrag | null = null;

  function loop_strip_frame_at(client_x: number): number {
    const strip_box = loop_strip.getBoundingClientRect();
    const frame = Math.floor(((client_x - strip_box.left) / strip_box.width) * shown_frame_count);
    return Math.min(Math.max(frame, 0), shown_frame_count - 1);
  }
  // The end of the shown part that the pointer is on, the nearer one of two. Null: on neither, or
  // the whole animation plays.
  function loop_bar_end_at(client_x: number): "first" | "last" | null {
    if (shown_loop_part === null) return null;
    const bar_box = loop_bar.getBoundingClientRect();
    const first_distance = Math.abs(client_x - bar_box.left);
    const last_distance = Math.abs(client_x - bar_box.right);
    if (Math.min(first_distance, last_distance) > LOOP_BAR_END_GRAB_PX) return null;
    if (first_distance < last_distance) return "first";
    return "last";
  }
  function start_loop_strip_drag(client_x: number): LoopStripDrag {
    const end = loop_bar_end_at(client_x);
    if (end === null || shown_loop_part === null) {
      const frame = loop_strip_frame_at(client_x);
      return { moves_end: false, start_frame: frame, current_frame: frame, pointer_offset_px: 0 };
    }
    const { first_frame, last_frame } = shown_loop_part;
    const bar_box = loop_bar.getBoundingClientRect();
    const half_frame_px = bar_box.width / (last_frame - first_frame + 1) / 2;
    if (end === "first") {
      return { moves_end: true, start_frame: last_frame, current_frame: first_frame, pointer_offset_px: client_x - (bar_box.left + half_frame_px) };
    }
    return { moves_end: true, start_frame: first_frame, current_frame: last_frame, pointer_offset_px: client_x - (bar_box.right - half_frame_px) };
  }
  // Null while the pointer is still at the frame where it was pressed: a click so far.
  function dragged_loop_part(): LoopPartFrames | null {
    if (loop_strip_drag === null) return null;
    const { moves_end, start_frame, current_frame } = loop_strip_drag;
    if (start_frame === current_frame && !moves_end) return null;
    return { first_frame: Math.min(start_frame, current_frame), last_frame: Math.max(start_frame, current_frame) };
  }
  function show_loop_bar(): void {
    const part = dragged_loop_part() ?? shown_loop_part;
    loop_strip.classList.toggle("loops_part", part !== null);
    const { first_frame, last_frame } = part ?? { first_frame: 0, last_frame: shown_frame_count - 1 };
    loop_bar.style.left = `${(first_frame / shown_frame_count) * 100}%`;
    loop_bar.style.width = `${((last_frame - first_frame + 1) / shown_frame_count) * 100}%`;
  }
  loop_strip.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    loop_strip.setPointerCapture(event.pointerId);
    loop_strip_drag = start_loop_strip_drag(event.clientX);
  });
  loop_strip.addEventListener("pointermove", (event) => {
    if (loop_strip_drag === null) {
      loop_strip.classList.toggle("on_bar_end", loop_bar_end_at(event.clientX) !== null);
      return;
    }
    loop_strip_drag.current_frame = loop_strip_frame_at(event.clientX - loop_strip_drag.pointer_offset_px);
    show_loop_bar();
  });
  loop_strip.addEventListener("pointerup", () => {
    if (loop_strip_drag === null) return;
    const part = dragged_loop_part();
    loop_strip_drag = null;
    actions.play_loop_part(part);
  });
  loop_strip.addEventListener("pointercancel", () => {
    loop_strip_drag = null;
    show_loop_bar();
  });

  // One box per pose, as wide as the frames it is held.
  const row_timelines = POSE_ROWS.map((row) => {
    const { label } = POSE_ROW_SETTINGS[row];
    const name_button = add_button(row_grid, label, `the numbers and buttons change the ${label}; the frame on screen stays`, () => actions.mark_row(row));
    name_button.className = "pose_row_name";
    const timeline = add_row(row_grid, "pose_timeline");
    // The buttons of the boxes, and the PoseRowState that the timeline was made from.
    return { row, name_button, timeline, box_buttons: [] as HTMLButtonElement[], made_from_text: "" };
  });

  // What the number fields change, and the frames changed by hand.
  const difference_row = add_row(sidebar, "pose_panel_row pose_difference_row");
  const change_pose_button = add_button(difference_row, "the pose", "a number changes the marked pose, and every frame that follows from it", () => actions.change_only_this_frame(false));
  const change_frame_button = add_button(difference_row, "only this frame", "a number changes only the frame on screen, on top of the poses and moves", () => actions.change_only_this_frame(true));
  const remove_all_button = add_button(difference_row, "", "takes away everything you changed by hand in single frames of this animation, in all rows (undo brings it back)", actions.remove_all_differences);
  remove_all_button.className = "pose_panel_at_end";

  // The numbers of the marked row. One drag of a number is one undo.
  const pose_value_list = add_row(sidebar, "pose_values");
  let dots_show_differences = false; // else whether the value is set in the marked pose
  const fixed_pose_fields = POSE_FIELDS.map(make_pose_field);
  let shown_face_shape_names: string[] = [];
  let face_shape_fields: ReturnType<typeof make_pose_field>[] = [];
  function show_face_shapes(face_shape_names: string[]): void {
    if (JSON.stringify(face_shape_names) === JSON.stringify(shown_face_shape_names)) return;
    shown_face_shape_names = face_shape_names;
    for (const { row } of face_shape_fields) row.remove();
    face_shape_fields = face_shape_names.map(face_shape_field).map(make_pose_field);
  }
  function make_pose_field(settings: PoseFieldSettings) {
    const { pose_value, label } = settings;
    const row = document.createElement("div");
    row.className = "pose_value_row";
    const field = create_number_field({
      name: label,
      title: settings.title,
      min: settings.min,
      max: settings.max,
      on_pressed: actions.pose_field_pressed,
      on_dragged: (shown_value) => actions.pose_field_dragged(pose_value, value_with_stored_decimals(shown_value / settings.shown_per_value)),
      on_released: () => actions.pose_field_released(label),
    });
    row.append(field.element);
    const copy_previous_title = `${label}: the same as in the previous pose (before the first: the last)`;
    const copy_previous_button = add_button(row, "prev", copy_previous_title, () => actions.copy_value_from_neighbor_pose("previous", pose_value, label));
    const copy_next_title = `${label}: the same as in the next pose (after the last: the first)`;
    const copy_next_button = add_button(row, "next", copy_next_title, () => actions.copy_value_from_neighbor_pose("next", pose_value, label));
    // Drawn before the field (draw/index.html).
    const set_dot = add_button(row, "", "", () => {
      if (dots_show_differences) actions.remove_difference(pose_value, label);
      else actions.change_value_is_set(pose_value, !set_dot.classList.contains("is_set"), label);
    });
    set_dot.className = "pose_set_dot";
    pose_value_list.append(row);
    return { settings, row, field, copy_previous_button, copy_next_button, set_dot };
  }

  // How she gets into the marked pose.
  const move_box = add_row(sidebar, "pose_move_box");
  const move_title = document.createElement("div");
  move_box.append(move_title);
  let shown_move: PoseMoveSettings | null = null;
  function add_move_row(): HTMLElement {
    const row = document.createElement("div");
    row.className = "pose_panel_row";
    move_box.append(row);
    return row;
  }
  function add_text(row: HTMLElement, text: string): HTMLElement {
    const span = document.createElement("span");
    span.textContent = text;
    row.append(span);
    return span;
  }
  function change_move(change: Partial<PoseMoveSettings>, label: string): void {
    if (shown_move !== null) actions.change_pose_move({ ...shown_move, ...change }, label);
  }
  const kind_row = add_move_row();
  const kind_select = document.createElement("select");
  kind_select.title = "how the values go from the pose before into this one";
  kind_select.replaceChildren(...MOVE_KINDS.map(({ label }) => new Option(label)));
  // While the list is open a playing loop would go on to other poses, and the choice would go to one of them.
  kind_select.addEventListener("pointerdown", actions.stop_loop);
  kind_select.addEventListener("change", () => {
    const { kind, label } = MOVE_KINDS[kind_select.selectedIndex];
    kind_select.blur(); // else the page's hotkeys choose another kind
    change_move({ kind }, label);
  });
  kind_row.append(kind_select);
  let shown_move_frame_count = 0;
  const fewer_move_frames_button = add_button(kind_row, "\u2212", "the move takes one frame less", () => change_move({ move_frame_count: shown_move_frame_count - 1 }, "shorter move"));
  const move_frames_text = add_text(kind_row, "");
  const more_move_frames_button = add_button(kind_row, "+", "the move takes one more of the frames before this pose", () => change_move({ move_frame_count: shown_move_frame_count + 1 }, "longer move"));

  function add_move_field(row: HTMLElement, label: string, title: string, largest_percent: number, changed_move: (fraction: number) => Partial<PoseMoveSettings>): NumberField {
    const field = create_number_field({
      name: label,
      title,
      min: 0,
      max: largest_percent,
      on_pressed: actions.pose_field_pressed,
      on_dragged: (percent) => {
        if (shown_move !== null) actions.pose_move_field_dragged({ ...shown_move, ...changed_move(percent / 100) });
      },
      on_released: () => actions.pose_field_released(label),
    });
    row.append(field.element);
    return field;
  }
  const wind_up_row = add_move_row();
  const wind_up_field = add_move_field(wind_up_row, "wind-up", "first a little the other way", LARGEST_WIND_UP_PERCENT, (fraction) => ({ wind_up_fraction: fraction }));
  let shown_wind_up_frame_count = 0;
  const fewer_wind_up_frames_button = add_button(wind_up_row, "\u2212", "the wind-up takes one frame less", () => change_move({ wind_up_frame_count: shown_wind_up_frame_count - 1 }, "shorter wind-up"));
  const wind_up_frames_text = add_text(wind_up_row, "");
  const more_wind_up_frames_button = add_button(wind_up_row, "+", "the wind-up takes one frame more", () => change_move({ wind_up_frame_count: shown_wind_up_frame_count + 1 }, "longer wind-up"));
  const overshoot_field = add_move_field(add_move_row(), "overshoot", "a little too far, then back; the weights below say how fast", LARGEST_OVERSHOOT_PERCENT, (fraction) => ({ overshoot_fraction: fraction }));

  const weight_row = add_row(sidebar, "pose_weights");
  add_text(weight_row, "weight").title = "in every animation of this drawing: a heavy part takes longer to come back from an overshoot";
  const weight_selects = BODY_PARTS.map((part) => {
    const label = document.createElement("label");
    const select = document.createElement("select");
    select.replaceChildren(...PART_WEIGHT_CHOICES.map((weight) => new Option(weight)));
    select.addEventListener("change", () => {
      select.blur(); // else the page's hotkeys choose another weight
      actions.change_part_weight(part, PART_WEIGHT_CHOICES[select.selectedIndex]);
    });
    label.append(part, select);
    weight_row.append(label);
    return { part, label, select };
  });

  // The largest way of a value of the row that is set in the marked pose, in the unit of its field.
  function largest_way_into_pose(state: PosePanelState): { size: number; unit: string } | null {
    if (state.set_values === null || state.marked_pose_values === null || state.previous_pose_values === null) return null;
    let largest: { size: number; unit: string } | null = null;
    for (const { pose_value, shown_per_value, unit } of [...POSE_FIELDS, ...state.face_shape_names.map(face_shape_field)]) {
      if (!state.set_values.includes(pose_value)) continue;
      const way = pose_value_of(state.marked_pose_values, pose_value) - pose_value_of(state.previous_pose_values, pose_value);
      const size = Math.abs(way * shown_per_value);
      if (size > (largest?.size ?? 0)) largest = { size, unit };
    }
    return largest;
  }
  function frames_text(frame_count: number): string {
    return `${frame_count} ${frame_count === 1 ? "frame" : "frames"}`;
  }
  function show_move(state: PosePanelState): void {
    const { move, frames_before_pose } = state;
    shown_move = move;
    move_box.classList.toggle("has_no_pose", move === null);
    const { gets_into, weighed_parts } = POSE_ROW_SETTINGS[state.marked_row];
    move_title.textContent = move === null ? `How ${gets_into} into a pose: choose one` : `How ${gets_into} into pose ${state.marked_pose! + 1}`;
    kind_select.disabled = move === null;
    kind_select.selectedIndex = MOVE_KINDS.findIndex(({ kind }) => kind === move?.kind);
    wind_up_field.set_is_enabled(move !== null);
    overshoot_field.set_is_enabled(move !== null);

    // What fits before this pose, or what is stored while nothing moves into it.
    const has_move_frames = move !== null && move.kind !== "hold_then_jump";
    const has_wind_up = move !== null && move.wind_up_fraction > 0;
    shown_move_frame_count = frames_before_pose !== null && has_move_frames ? frames_before_pose.move_frame_count : move?.move_frame_count ?? 0;
    shown_wind_up_frame_count = frames_before_pose !== null && has_wind_up ? frames_before_pose.wind_up_frame_count : move?.wind_up_frame_count ?? 0;
    let has_free_frame = true;
    if (frames_before_pose !== null) has_free_frame = frames_before_pose.move_frame_count + frames_before_pose.wind_up_frame_count < frames_before_pose.room;
    move_frames_text.textContent = has_move_frames ? frames_text(shown_move_frame_count) : "no frames";
    fewer_move_frames_button.disabled = !has_move_frames || shown_move_frame_count <= 1;
    more_move_frames_button.disabled = !has_move_frames || !has_free_frame || shown_move_frame_count >= MOST_MOVE_FRAMES;
    wind_up_frames_text.textContent = has_wind_up ? frames_text(shown_wind_up_frame_count) : "no frames";
    fewer_wind_up_frames_button.disabled = !has_wind_up || shown_wind_up_frame_count <= 1;
    more_wind_up_frames_button.disabled = !has_wind_up || !has_free_frame || shown_wind_up_frame_count >= MOST_WIND_UP_FRAMES;

    const largest_way = largest_way_into_pose(state);
    function show_fraction(field: NumberField, fraction: number): void {
      const percent = Math.round(fraction * 100);
      let text = `${percent}%`;
      if (largest_way !== null && percent > 0) text += ` = ${Math.round(largest_way.size * fraction)}${largest_way.unit}`;
      field.show_value(percent, text);
    }
    show_fraction(wind_up_field, move?.wind_up_fraction ?? 0);
    show_fraction(overshoot_field, move?.overshoot_fraction ?? 0);
    weight_row.hidden = weighed_parts.length === 0;
    for (const { part, label, select } of weight_selects) {
      label.hidden = !weighed_parts.includes(part);
      select.selectedIndex = PART_WEIGHT_CHOICES.indexOf(state.part_weights[part]);
    }
  }

  function make_timeline(row: PoseRow, timeline: HTMLElement, { boxes, moves, frames_with_difference }: PoseRowState): HTMLButtonElement[] {
    const frame_count = boxes[boxes.length - 1].last_frame + 1;
    timeline.style.gridTemplateColumns = `repeat(${frame_count}, minmax(0, 1fr))`;
    timeline.replaceChildren();
    const box_buttons: HTMLButtonElement[] = [];
    for (const [i, box] of boxes.entries()) {
      const box_button = add_button(timeline, String(i + 1), pose_box_frames_text(box), () => actions.hold_pose(row, i));
      // Grid lines count from 1, and the end line is the one after the last frame.
      box_button.style.gridColumn = `${box.first_frame + 1} / ${box.last_frame + 2}`;
      box_buttons.push(box_button);
    }
    for (const move of moves) {
      const stripes = document.createElement("div");
      stripes.className = "pose_move_stripes";
      stripes.style.gridColumn = `${move.first_frame + 1} / ${move.last_frame + 2}`;
      timeline.append(stripes);
    }
    for (const frame of frames_with_difference) {
      const mark = document.createElement("div");
      mark.className = "pose_difference_mark";
      mark.style.gridColumn = String(frame + 1);
      timeline.append(mark);
    }
    return box_buttons;
  }

  function show_state(state: PosePanelState): void {
    const option_names = Array.from(animation_select.options).map((option) => option.text);
    if (JSON.stringify(option_names) !== JSON.stringify(state.animation_names)) {
      animation_select.replaceChildren(...state.animation_names.map((name) => new Option(name)));
    }
    animation_select.selectedIndex = state.chosen_animation;
    delete_animation_button.disabled = state.animation_names.length === 1;
    if (document.activeElement !== speed_input || shown_frames_per_second !== state.frames_per_second) speed_input.value = String(state.frames_per_second);
    shown_frames_per_second = state.frames_per_second;

    const { marked_row, marked_pose, shown_frame, frame_count } = state;
    for (const row_timeline of row_timelines) {
      const { row, name_button, timeline } = row_timeline;
      const is_hidden = row === "face" && state.face_shape_names.length === 0;
      name_button.style.display = is_hidden ? "none" : "";
      timeline.style.display = is_hidden ? "none" : "";
      const row_text = JSON.stringify([frame_count, state.rows[row]]);
      if (row_text !== row_timeline.made_from_text) {
        row_timeline.made_from_text = row_text;
        row_timeline.box_buttons = make_timeline(row, timeline, state.rows[row]);
      }
      name_button.classList.toggle("current", row === marked_row);
      for (const [i, box_button] of row_timeline.box_buttons.entries()) box_button.classList.toggle("current", row === marked_row && i === marked_pose);
    }
    const { boxes } = state.rows[marked_row];
    // The line at the shown frame, in every row (draw/index.html).
    row_grid.classList.toggle("shows_frame", marked_pose !== null);
    row_grid.style.setProperty("--shown_frame_left", `${(shown_frame / frame_count) * 100}%`);
    row_grid.style.setProperty("--shown_frame_width", `${100 / frame_count}%`);
    shown_frame_count = frame_count;
    shown_loop_part = state.loop_part;
    show_loop_bar();
    const row_label = POSE_ROW_SETTINGS[marked_row].label;
    if (marked_pose === null) {
      pose_label.textContent = `${row_label}: none of the ${boxes.length} poses`;
    } else {
      pose_label.textContent = `${row_label}: pose ${marked_pose + 1} of ${boxes.length}, frame ${shown_frame}`;
    }
    add_pose_button.disabled = marked_pose === null || !pose_can_start_at_frame(boxes, shown_frame);
    in_between_button.disabled = marked_pose === null || !pose_can_get_in_between(boxes, marked_pose);
    shorter_button.disabled = marked_pose === null || !pose_end_can_move(boxes, marked_pose, -1);
    longer_button.disabled = marked_pose === null || !pose_end_can_move(boxes, marked_pose, 1);
    delete_pose_button.disabled = marked_pose === null || boxes.length === 1;
    all_rows_shorter_button.disabled = marked_pose === null || !state.all_rows_can_lose_frame;
    all_rows_longer_button.disabled = marked_pose === null;

    change_pose_button.classList.toggle("current", !state.changes_only_this_frame);
    change_frame_button.classList.toggle("current", state.changes_only_this_frame);
    const frames_changed_by_hand = new Set(POSE_ROWS.flatMap((row) => state.rows[row].frames_with_difference));
    remove_all_button.textContent = `remove all (${frames_changed_by_hand.size})`;
    remove_all_button.disabled = frames_changed_by_hand.size === 0;

    show_move(state);
    // With no pose marked the numbers change what is on screen, whatever the switch says.
    dots_show_differences = state.changes_only_this_frame && marked_pose !== null;
    show_face_shapes(state.face_shape_names);
    for (const { settings, row, field, copy_previous_button, copy_next_button, set_dot } of [...fixed_pose_fields, ...face_shape_fields]) {
      const { pose_value, shown_per_value, unit } = settings;
      row.hidden = row_of_pose_value(pose_value) !== marked_row;
      // The first pose sets every value, also a shape that has no track yet.
      const is_set = state.set_values === null || state.marked_pose === 0 || state.set_values.includes(pose_value);
      const has_difference = dots_show_differences && state.values_with_difference.includes(pose_value);
      row.classList.toggle("runs_through", !is_set && !dots_show_differences);
      row.classList.toggle("has_difference", has_difference);
      set_dot.classList.toggle("is_set", is_set && !dots_show_differences);
      set_dot.disabled = state.set_values === null || state.marked_pose === 0;
      if (dots_show_differences) set_dot.disabled = !has_difference;
      if (has_difference) set_dot.title = "changed by hand in this frame; click: take that away";
      else if (dots_show_differences) set_dot.title = "not changed by hand in this frame";
      else if (state.marked_pose === 0) set_dot.title = "the first pose sets every value";
      else if (is_set) set_dot.title = "set in this pose, exact in its first frame; click: it runs through from the pose before";
      else set_dot.title = "runs through from the pose before; click or drag the number: set in this pose";
      // Off where there is nothing to copy: the two poses have the same value.
      const value = pose_value_of(state.pose_values, pose_value);
      const previous_value = state.previous_pose_values === null ? null : pose_value_of(state.previous_pose_values, pose_value);
      copy_previous_button.disabled = dots_show_differences || previous_value === null || previous_value === value;
      const next_value = state.next_pose_values === null ? null : pose_value_of(state.next_pose_values, pose_value);
      copy_next_button.disabled = dots_show_differences || next_value === null || next_value === value;
      const shown_value = value * shown_per_value;
      field.show_value(shown_value, `${Math.round(shown_value) + 0}${unit}`); // + 0: -0 reads 0
    }
  }
  return { show_state };
}

function pose_box_frames_text(box: AnimationPoseBox): string {
  if (box.first_frame === box.last_frame) return `frame ${box.first_frame}`;
  return `frame ${box.first_frame} to ${box.last_frame}`;
}
