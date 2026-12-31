// The edits of the animation editor (the pose panel, src/pose_panel.ts) on a document's
// `animations`, as plain data: nothing here touches the page, the drawing or the history. Every
// function returns new animations and leaves the given ones as they are.
//
// One row of an animation is edited as a list of poses and written back as tracks and pose moves
// (animation.ts). In each pose a value of the row is either set, exact in the pose's first frame, or
// it runs through from the pose before. All values of the row are set in its first pose.
// An edit of a row leaves the other rows and the length of the animation as they are. Only
// animation_with_length_of_all_rows changes the length.
// The hair flutter is not part of a pose: its tracks stay as they are.
import { AnimationKey, AnimationLoopPart, AnimationPoseBox, AnimationPoseValues, AnimationTrack, DocumentAnimation, FixedPoseValueName, POSE_ROWS, PoseRow, PoseValueName, ROW_OF_POSE_VALUE, animation_has_poses, pose_value_of, row_of_pose_value,held_pose_values_at_frame, pose_box_index_at_frame, pose_boxes_of_row, tracks_of_row } from "./animation";
import { HOLD_THEN_JUMP, PartWeights, PlacedDifference, PoseDifference, PoseMove, PoseMoveSettings, moving_track_value_at_frame, placed_differences_of_row, pose_index_of_difference_at_frame, track_value_before_differences } from "./animation_moves";

// A pose of one row.
export type AnimationPose = {
  held_frame_count: number;
  // What holds at its first frame, also what runs through. An edit writes only the values of its row.
  pose_values: AnimationPoseValues;
  set_values: PoseValueName[];
  move: PoseMoveSettings; // how she gets into this pose
  differences: Omit<PoseDifference, "row" | "pose_frame">[];
};

const NEW_ANIMATION_FRAME_COUNT = 12;
const NEW_ANIMATION_FRAMES_PER_SECOND = 12;
// A value of a slider is stored with this many decimals: 10 / 360 has no end.
const STORED_DECIMALS = 6;

// Of the row `face` the shapes that have a track: the document's list of shapes is not known here.
function pose_values_of_row(animation: DocumentAnimation, row: PoseRow): PoseValueName[] {
  if (row === "face") return tracks_of_row(animation, row).map((track) => track.pose_value);
  return (Object.keys(ROW_OF_POSE_VALUE) as FixedPoseValueName[]).filter((name) => ROW_OF_POSE_VALUE[name] === row);
}

export function poses_of_row(animation: DocumentAnimation, row: PoseRow): AnimationPose[] {
  return pose_boxes_of_row(animation, row).map((box, i) => ({
    held_frame_count: frame_count_of_box(box),
    pose_values: held_pose_values_at_frame(animation, box.first_frame),
    set_values: i === 0 ? pose_values_of_row(animation, row) : pose_values_with_key_at(animation, row, box.first_frame),
    move: move_into_pose_at(animation, row, box.first_frame),
    differences: differences_of_pose_at(animation, row, box.first_frame),
  }));
}

function frame_count_of_box(box: AnimationPoseBox): number {
  return box.last_frame - box.first_frame + 1;
}

export function value_with_stored_decimals(value: number): number {
  return Number(value.toFixed(STORED_DECIMALS)) + 0; // + 0: -0 becomes 0
}

function differences_of_pose_at(animation: DocumentAnimation, row: PoseRow, pose_frame: number): AnimationPose["differences"] {
  const differences = (animation.pose_differences ?? []).filter((difference) => difference.row === row && difference.pose_frame === pose_frame);
  return differences.map(({ row: _row, pose_frame: _pose_frame, ...difference }) => difference);
}

function pose_values_with_key_at(animation: DocumentAnimation, row: PoseRow, frame: number): PoseValueName[] {
  const tracks_with_key = tracks_of_row(animation, row).filter((track) => track.keys.some((key) => key.frame === frame));
  return tracks_with_key.map((track) => track.pose_value);
}

function move_into_pose_at(animation: DocumentAnimation, row: PoseRow, frame: number): PoseMoveSettings {
  const pose_move = animation.pose_moves?.find((move) => move.row === row && move.frame === frame);
  if (pose_move === undefined) return { ...HOLD_THEN_JUMP };
  const { row: _row, frame: _frame, ...settings } = pose_move;
  return settings;
}

function is_hold_then_jump(move: PoseMoveSettings): boolean {
  return (Object.keys(HOLD_THEN_JUMP) as (keyof PoseMoveSettings)[]).every((name) => move[name] === HOLD_THEN_JUMP[name]);
}

// The animation with these poses in the row in place of its own. Only the values set in a pose are
// written. The row keeps the tracks it has and gets one for each other value that is not 0 in the
// first pose, is set in a later one or has a difference.
export function animation_with_row_replaced(animation: DocumentAnimation, row: PoseRow, poses: readonly AnimationPose[]): DocumentAnimation {
  const first_frames: number[] = [];
  let frame_count = 0;
  for (const pose of poses) {
    first_frames.push(frame_count);
    frame_count += pose.held_frame_count;
  }

  // A shape of the row `face` that has no track yet is only in the poses.
  const names_in_poses = poses.flatMap((pose) => [...pose.set_values, ...pose.differences.map((difference) => difference.pose_value)]);
  const names_in_row = [...new Set([...pose_values_of_row(animation, row), ...names_in_poses])];
  const pose_values_with_track = animation.tracks.map((track) => track.pose_value);
  for (const name of names_in_row) {
    if (pose_values_with_track.includes(name)) continue;
    const is_set_later = poses.some((pose, i) => i > 0 && pose.set_values.includes(name));
    const has_difference = poses.some((pose) => pose.differences.some((difference) => difference.pose_value === name));
    if (pose_value_of(poses[0].pose_values, name) !== 0 || is_set_later || has_difference) pose_values_with_track.push(name);
  }

  const tracks: AnimationTrack[] = pose_values_with_track.map((track_name) => {
    const name = names_in_row.find((name_in_row) => name_in_row === track_name);
    if (name === undefined) return animation.tracks.find((track) => track.pose_value === track_name)!;
    const keys: AnimationKey[] = [];
    for (const [i, pose] of poses.entries()) {
      if (i === 0 || pose.set_values.includes(name)) keys.push({ frame: first_frames[i], value: pose_value_of(pose.pose_values, name) });
    }
    return { pose_value: name, keys };
  });

  const pose_moves: PoseMove[] = (animation.pose_moves ?? []).filter((move) => move.row !== row);
  for (const [i, pose] of poses.entries()) {
    const has_key = i === 0 || pose.set_values.length > 0;
    if (!has_key || !is_hold_then_jump(pose.move)) pose_moves.push({ row, frame: first_frames[i], ...pose.move });
  }
  pose_moves.sort((a, b) => a.frame - b.frame || POSE_ROWS.indexOf(a.row) - POSE_ROWS.indexOf(b.row));
  const differences_of_other_rows = (animation.pose_differences ?? []).filter((difference) => difference.row !== row);
  const differences_of_row = poses.flatMap((pose, i) => pose.differences.map((difference) => ({ row, pose_frame: first_frames[i], ...difference })));
  const pose_differences = [...differences_of_other_rows, ...differences_of_row];
  const { pose_moves: _pose_moves, ...animation_without_moves } = animation;
  const animation_with_tracks = { ...animation_without_moves, frame_count, tracks };
  if (pose_moves.length === 0) return animation_with_differences(animation_with_tracks, pose_differences);
  return animation_with_differences({ ...animation_with_tracks, pose_moves }, pose_differences);
}

function animation_with_differences(animation: DocumentAnimation, pose_differences: PoseDifference[]): DocumentAnimation {
  const { pose_differences: _pose_differences, ...animation_without_any } = animation;
  if (pose_differences.length === 0) return animation_without_any;
  return { ...animation_without_any, pose_differences };
}

export function animation_without_differences(animation: DocumentAnimation): DocumentAnimation {
  return animation_with_differences(animation, []);
}

function animation_without_these_differences(animation: DocumentAnimation, removed: readonly PlacedDifference[]): DocumentAnimation {
  const kept = (animation.pose_differences ?? []).filter((difference) => !removed.some((placed) => placed.difference === difference));
  return animation_with_differences(animation, kept);
}

// Takes away everything that was added to the value in this frame.
export function animation_without_difference_at_frame(animation: DocumentAnimation, frame: number, name: PoseValueName): DocumentAnimation {
  const removed = placed_differences_of_row(animation, row_of_pose_value(name)).filter((placed) => placed.frame === frame && placed.difference.pose_value === name);
  return animation_without_these_differences(animation, removed);
}

// A difference for this frame, of the pose of its row that the frame belongs to.
export function difference_at_frame(animation: DocumentAnimation, frame: number, pose_value: PoseValueName, added_value: number): PoseDifference {
  const row = row_of_pose_value(pose_value);
  const box = pose_boxes_of_row(animation, row)[pose_index_of_difference_at_frame(animation, row, frame)];
  let frame_offset = frame - box.first_frame;
  // The wind-up and the move into the first pose are the last frames of the loop.
  if (frame > box.last_frame) frame_offset -= animation.frame_count;
  return { row, pose_frame: box.first_frame, frame_offset, pose_value, added_value };
}

// The value shows as `value` in this one frame. The poses and moves stay as they are.
export function animation_with_shown_value_at_frame(animation: DocumentAnimation, part_weights: PartWeights, frame: number, name: PoseValueName, value: number): DocumentAnimation {
  const animation_without_it = animation_without_difference_at_frame(animation, frame, name);
  const track = animation.tracks.find((candidate) => candidate.pose_value === name) ?? { pose_value: name, keys: [] };
  const shown_without_it = moving_track_value_at_frame(animation_without_it, track, part_weights, frame);
  if (value_with_stored_decimals(value - shown_without_it) === 0) return animation_without_it;
  const added_value = value_with_stored_decimals(value - track_value_before_differences(animation_without_it, track, part_weights, frame));
  const difference = difference_at_frame(animation, frame, name, added_value);
  const animation_with_it = animation_with_differences(animation_without_it, [...(animation_without_it.pose_differences ?? []), difference]);
  return animation_with_row_replaced(animation_with_it, difference.row, poses_of_row(animation_with_it, difference.row)); // a value without a track gets one
}

// Sets the value in this pose of its row. It runs through into the poses after it, up to the next one that sets it.
export function animation_with_pose_value(animation: DocumentAnimation, pose_index: number, name: PoseValueName, value: number): DocumentAnimation {
  const row = row_of_pose_value(name);
  const poses = poses_of_row(animation, row);
  set_value_in_pose(poses[pose_index], name, value);
  return animation_with_row_replaced(animation, row, poses);
}

function set_value_in_pose(pose: AnimationPose, name: PoseValueName, value: number): void {
  pose.pose_values[name] = value;
  if (!pose.set_values.includes(name)) pose.set_values.push(name);
}

// The value is no longer set in this pose: it runs through from the pose before. Not for the first pose.
export function animation_with_pose_value_let_go(animation: DocumentAnimation, pose_index: number, name: PoseValueName): DocumentAnimation {
  const row = row_of_pose_value(name);
  const poses = poses_of_row(animation, row);
  poses[pose_index].set_values = poses[pose_index].set_values.filter((set_name) => set_name !== name);
  return animation_with_row_replaced(animation, row, poses);
}

export function animation_with_pose_move(animation: DocumentAnimation, row: PoseRow, pose_index: number, move: PoseMoveSettings): DocumentAnimation {
  const poses = poses_of_row(animation, row);
  poses[pose_index].move = move;
  return animation_with_row_replaced(animation, row, poses);
}

// Whether a new pose can start at this frame: none does yet.
export function pose_can_start_at_frame(boxes: readonly AnimationPoseBox[], frame: number): boolean {
  return !boxes.some((box) => box.first_frame === frame);
}

// A new pose from this frame on, with the rest of the frames of the pose there. Every value runs
// through into it, so the animation plays as before until one of the two is changed. The differences
// in the frames of the old pose stay there, and go to the pose they then belong to.
export function animation_with_pose_started(animation: DocumentAnimation, row: PoseRow, frame: number): DocumentAnimation {
  const boxes = pose_boxes_of_row(animation, row);
  const pose_index = pose_box_index_at_frame(boxes, frame);
  const box = boxes[pose_index];
  const placed_in_pose = placed_differences_of_row(animation, row).filter((placed) => placed.frame >= box.first_frame && placed.frame <= box.last_frame);
  const poses = poses_of_row(animation_without_these_differences(animation, placed_in_pose), row);
  const old_pose = poses[pose_index];
  const new_pose: AnimationPose = { held_frame_count: box.last_frame - frame + 1, pose_values: { ...old_pose.pose_values }, set_values: [], move: { ...HOLD_THEN_JUMP }, differences: [] };
  poses.splice(pose_index, 1, { ...old_pose, held_frame_count: frame - box.first_frame }, new_pose);
  const animation_with_new_pose = animation_with_row_replaced(animation, row, poses);
  const placed_again = placed_in_pose.map(({ difference, frame: placed_frame }) => difference_at_frame(animation_with_new_pose, placed_frame, difference.pose_value, difference.added_value));
  return animation_with_differences(animation_with_new_pose, [...(animation_with_new_pose.pose_differences ?? []), ...placed_again]);
}

// Whether the pose has a frame to give to an in-between, and another pose to be halfway to.
export function pose_can_get_in_between(boxes: readonly AnimationPoseBox[], pose_index: number): boolean {
  return boxes.length > 1 && frame_count_of_box(boxes[pose_index]) > 1;
}

// A new pose in the last frame of the pose `pose_index`, every value of the row halfway to the pose that
// follows. After the last pose the loop goes on with the first. The ball is held or not as in the pose before,
// and its height is halfway only between two poses in the air: a held ball has no height of its own.
export function animation_with_in_between(animation: DocumentAnimation, row: PoseRow, pose_index: number): DocumentAnimation {
  const poses = poses_of_row(animation, row);
  const before = poses[pose_index].pose_values;
  const after = poses[(pose_index + 1) % poses.length].pose_values;
  const pose_values = { ...before };
  for (const name of pose_values_of_row(animation, row)) pose_values[name] = (before[name] + after[name]) / 2;
  pose_values.ball_is_held = before.ball_is_held;
  const ball_stays_in_the_air = before.ball_is_held === 0 && after.ball_is_held === 0;
  if (!ball_stays_in_the_air) pose_values.ball_height_above_floor = before.ball_height_above_floor;
  const set_values = pose_values_of_row(animation, row).filter((name) => pose_values[name] !== before[name]);
  poses[pose_index].held_frame_count--;
  poses.splice(pose_index + 1, 0, { held_frame_count: 1, pose_values, set_values, move: { ...HOLD_THEN_JUMP }, differences: [] });
  return animation_with_row_replaced(animation, row, poses);
}

// Its frames go to the pose before it, those of the first pose to the one after it. The other poses
// look as before: a value that ran through from it is now set in the next one.
export function animation_without_pose(animation: DocumentAnimation, row: PoseRow, pose_index: number): DocumentAnimation {
  const poses = poses_of_row(animation, row);
  const deleted_pose = poses[pose_index];
  if (pose_index > 0 && pose_index < poses.length - 1) {
    const pose_before = poses[pose_index - 1];
    const next_pose = poses[pose_index + 1];
    for (const name of deleted_pose.set_values) {
      const ran_through = !next_pose.set_values.includes(name);
      const value = deleted_pose.pose_values[name];
      if (ran_through && value !== pose_before.pose_values[name]) set_value_in_pose(next_pose, name, value);
    }
  }
  const pose_with_its_frames = pose_index === 0 ? poses[1] : poses[pose_index - 1];
  pose_with_its_frames.held_frame_count += deleted_pose.held_frame_count;
  poses.splice(pose_index, 1);
  return animation_with_row_replaced(animation, row, poses);
}

// Whether the start of the pose after this one can move by a frame: each of the two keeps at least one.
export function pose_end_can_move(boxes: readonly AnimationPoseBox[], pose_index: number, added_frames: 1 | -1): boolean {
  if (pose_index === boxes.length - 1) return false;
  const shortened_box = added_frames === 1 ? boxes[pose_index + 1] : boxes[pose_index];
  return frame_count_of_box(shortened_box) > 1;
}

// The pose gets longer or shorter by a frame, and the next one the other way: only its start moves.
export function animation_with_pose_end_moved(animation: DocumentAnimation, row: PoseRow, pose_index: number, added_frames: 1 | -1): DocumentAnimation {
  const poses = poses_of_row(animation, row);
  poses[pose_index].held_frame_count += added_frames;
  poses[pose_index + 1].held_frame_count -= added_frames;
  return animation_with_row_replaced(animation, row, poses);
}

// Whether all rows can lose a frame here: none of them has a pose of one frame.
export function all_rows_can_lose_frame(animation: DocumentAnimation, frame: number): boolean {
  return POSE_ROWS.every((row) => {
    const boxes = pose_boxes_of_row(animation, row);
    return frame_count_of_box(boxes[pose_box_index_at_frame(boxes, frame)]) > 1;
  });
}

// In every row the pose at this frame gets longer or shorter by a frame, and all later ones move
// along, so the rows stay in step.
export function animation_with_length_of_all_rows(animation: DocumentAnimation, frame: number, added_frames: 1 | -1): DocumentAnimation {
  let changed_animation = animation;
  for (const row of POSE_ROWS) {
    const poses = poses_of_row(animation, row);
    poses[pose_box_index_at_frame(pose_boxes_of_row(animation, row), frame)].held_frame_count += added_frames;
    changed_animation = animation_with_row_replaced(changed_animation, row, poses);
  }
  return changed_animation;
}

// The part of the loop that plays, after an edit (or its undo) made `before` into `after`: it keeps
// its poses when frames are added or removed before it, and grows or shrinks when they are inside
// it. Null, the whole loop, when nothing of it is left or `after` is another animation.
export function loop_part_after_edit(loop_part: AnimationLoopPart, before: DocumentAnimation, after: DocumentAnimation): AnimationLoopPart | null {
  if (after.name !== loop_part.animation_name) return null;
  const added_frame_count = after.frame_count - before.frame_count;
  if (added_frame_count === 0) return loop_part;

  // Every row has a pose that got longer or shorter. The change is in all of them, so not before
  // the one that starts last.
  const changed_frame = Math.max(...POSE_ROWS.map((row) => first_frame_of_changed_pose(before, after, row)));

  let { first_frame, last_frame } = loop_part;
  if (changed_frame < first_frame) first_frame = Math.max(0, first_frame + added_frame_count);
  if (changed_frame <= last_frame) last_frame += added_frame_count;
  last_frame = Math.min(last_frame, after.frame_count - 1);
  if (last_frame < first_frame) return null;
  return { ...loop_part, first_frame, last_frame };
}

// The start of the first pose of the row with another length, the same frame in both.
function first_frame_of_changed_pose(before: DocumentAnimation, after: DocumentAnimation, row: PoseRow): number {
  const boxes_after = pose_boxes_of_row(after, row);
  const changed_box = pose_boxes_of_row(before, row).find((box, i) => box.last_frame !== boxes_after[i]?.last_frame);
  return changed_box?.first_frame ?? 0;
}

// `wanted_name`, or with the first number from 2 on that makes it unlike the others.
export function unused_animation_name(animations: readonly DocumentAnimation[], wanted_name: string): string {
  const is_used = (name: string): boolean => animations.some((animation) => animation.name === name);
  let name = wanted_name;
  for (let number = 2; is_used(name); number++) name = `${wanted_name}_${number}`;
  return name;
}

// One pose at rest. The turn of the head has a track from the start: an animation without any has no poses.
export function new_animation(name: string): DocumentAnimation {
  const tracks: AnimationTrack[] = [{ pose_value: "head_yaw_turns", keys: [{ frame: 0, value: 0 }] }];
  return { name, frames_per_second: NEW_ANIMATION_FRAMES_PER_SECOND, frame_count: NEW_ANIMATION_FRAME_COUNT, tracks };
}

export function animations_with_one_replaced(animations: readonly DocumentAnimation[], index: number, replacement: DocumentAnimation): DocumentAnimation[] {
  return animations.map((animation, i) => (i === index ? replacement : animation));
}

// The chosen animation is on and every other one with poses is off. One that only moves the moved
// shape is not chosen from: it stays on.
export function animations_with_one_chosen(animations: readonly DocumentAnimation[], chosen_index: number): DocumentAnimation[] {
  return animations.map((animation, i) => {
    if (!animation_has_poses(animation)) return animation;
    const { is_off: _is_off, ...animation_that_is_on } = animation;
    if (i === chosen_index) return animation_that_is_on;
    return { ...animation_that_is_on, is_off: true };
  });
}
