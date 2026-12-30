// The edits of the animation editor (the pose panel, src/pose_panel.ts) on a document's
// `animations`, as plain data: nothing here touches the page, the drawing or the history. Every
// function returns new animations and leaves the given ones as they are.
//
// An animation is edited as a list of poses and written back as tracks and pose moves (animation.ts).
// In each pose a value is either set, exact in the pose's first frame, or it runs through from the
// pose before. All values are set in the first pose.
// The moved shape is not part of a pose: its tracks stay as they are.
import { AnimationKey, AnimationLoopPart, AnimationPoseValues, AnimationTrack, DocumentAnimation, POSE_VALUES_AT_REST, animation_has_poses, held_pose_values_at_frame, pose_boxes_of_animation } from "./animation";
import { HOLD_THEN_JUMP, PartWeights, PlacedDifference, PoseDifference, PoseMove, PoseMoveSettings, moving_track_value_at_frame, placed_differences, pose_index_of_difference_at_frame, track_value_before_differences } from "./animation_moves";

export type PoseValueName = keyof AnimationPoseValues;

export type AnimationPose = {
  held_frame_count: number;
  pose_values: AnimationPoseValues; // all of them, also the ones that run through
  set_values: PoseValueName[];
  move: PoseMoveSettings; // how she gets into this pose
  differences: Omit<PoseDifference, "pose_frame">[];
};

const ALL_POSE_VALUES = (Object.keys(POSE_VALUES_AT_REST) as PoseValueName[]).filter((name) => name !== "moved_shape_mix");

const NEW_ANIMATION_FRAME_COUNT = 12;
const NEW_ANIMATION_FRAMES_PER_SECOND = 12;
// A value of a slider is stored with this many decimals: 10 / 360 has no end.
const STORED_DECIMALS = 6;
// The length of a pose added while none is marked.
export const NEW_POSE_FRAME_COUNT = 3;

export function poses_of_animation(animation: DocumentAnimation): AnimationPose[] {
  return pose_boxes_of_animation(animation).map((box, i) => ({
    held_frame_count: box.last_frame - box.first_frame + 1,
    pose_values: held_pose_values_at_frame(animation, box.first_frame),
    set_values: i === 0 ? [...ALL_POSE_VALUES] : pose_values_with_key_at(animation, box.first_frame),
    move: move_into_pose_at(animation, box.first_frame),
    differences: differences_of_pose_at(animation, box.first_frame),
  }));
}

export function value_with_stored_decimals(value: number): number {
  return Number(value.toFixed(STORED_DECIMALS)) + 0; // + 0: -0 becomes 0
}

function differences_of_pose_at(animation: DocumentAnimation, pose_frame: number): AnimationPose["differences"] {
  const differences = (animation.pose_differences ?? []).filter((difference) => difference.pose_frame === pose_frame);
  return differences.map(({ pose_frame: _pose_frame, ...difference }) => difference);
}

function pose_values_with_key_at(animation: DocumentAnimation, frame: number): PoseValueName[] {
  return ALL_POSE_VALUES.filter((name) => {
    const track = animation.tracks.find((candidate) => candidate.pose_value === name);
    return track !== undefined && track.keys.some((key) => key.frame === frame);
  });
}

function move_into_pose_at(animation: DocumentAnimation, frame: number): PoseMoveSettings {
  const pose_move = animation.pose_moves?.find((move) => move.frame === frame);
  if (pose_move === undefined) return { ...HOLD_THEN_JUMP };
  const { frame: _frame, ...settings } = pose_move;
  return settings;
}

function is_hold_then_jump(move: PoseMoveSettings): boolean {
  return (Object.keys(HOLD_THEN_JUMP) as (keyof PoseMoveSettings)[]).every((name) => move[name] === HOLD_THEN_JUMP[name]);
}

// The animation with these poses in place of its own. Only the values set in a pose are written.
// The animation keeps the tracks it has and gets one for each other value that is not 0 in the first
// pose, is set in a later one or has a difference, and always one for the turn of the head: an animation with poses has it.
export function animation_with_poses_replaced(animation: DocumentAnimation, poses: readonly AnimationPose[]): DocumentAnimation {
  const first_frames: number[] = [];
  let frame_count = 0;
  for (const pose of poses) {
    first_frames.push(frame_count);
    frame_count += pose.held_frame_count;
  }

  const pose_values_with_track = animation.tracks.map((track) => track.pose_value);
  for (const name of ALL_POSE_VALUES) {
    if (pose_values_with_track.includes(name)) continue;
    const is_set_later = poses.some((pose, i) => i > 0 && pose.set_values.includes(name));
    const has_difference = poses.some((pose) => pose.differences.some((difference) => difference.pose_value === name));
    if (name === "head_yaw_turns" || poses[0].pose_values[name] !== 0 || is_set_later || has_difference) pose_values_with_track.push(name);
  }

  const tracks: AnimationTrack[] = pose_values_with_track.map((name) => {
    if (name === "moved_shape_mix") return animation.tracks.find((track) => track.pose_value === name)!;
    const keys: AnimationKey[] = [];
    for (const [i, pose] of poses.entries()) {
      if (i === 0 || pose.set_values.includes(name)) keys.push({ frame: first_frames[i], value: pose.pose_values[name] });
    }
    return { pose_value: name, keys };
  });

  const pose_moves: PoseMove[] = [];
  for (const [i, pose] of poses.entries()) {
    const has_key = i === 0 || pose.set_values.length > 0;
    if (!has_key || !is_hold_then_jump(pose.move)) pose_moves.push({ frame: first_frames[i], ...pose.move });
  }
  const pose_differences = poses.flatMap((pose, i) => pose.differences.map((difference) => ({ pose_frame: first_frames[i], ...difference })));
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
  const removed = placed_differences(animation).filter((placed) => placed.frame === frame && placed.difference.pose_value === name);
  return animation_without_these_differences(animation, removed);
}

// A difference for this frame, of the pose that the frame belongs to.
function difference_at_frame(animation: DocumentAnimation, frame: number, pose_value: PoseValueName, added_value: number): PoseDifference {
  const boxes = pose_boxes_of_animation(animation);
  const box = boxes[pose_index_of_difference_at_frame(animation, boxes, frame)];
  let frame_offset = frame - box.first_frame;
  // The wind-up and the move into the first pose are the last frames of the loop.
  if (frame > box.last_frame) frame_offset -= animation.frame_count;
  return { pose_frame: box.first_frame, frame_offset, pose_value, added_value };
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
  return animation_with_poses_replaced(animation_with_it, poses_of_animation(animation_with_it)); // a value without a track gets one
}

// Sets the value in this pose. It runs through into the poses after it, up to the next one that sets it.
export function animation_with_pose_value(animation: DocumentAnimation, pose_index: number, name: PoseValueName, value: number): DocumentAnimation {
  const poses = poses_of_animation(animation);
  set_value_in_pose(poses[pose_index], name, value);
  return animation_with_poses_replaced(animation, poses);
}

function set_value_in_pose(pose: AnimationPose, name: PoseValueName, value: number): void {
  pose.pose_values[name] = value;
  if (!pose.set_values.includes(name)) pose.set_values.push(name);
}

// The value is no longer set in this pose: it runs through from the pose before. Not for the first pose.
export function animation_with_pose_value_let_go(animation: DocumentAnimation, pose_index: number, name: PoseValueName): DocumentAnimation {
  const poses = poses_of_animation(animation);
  poses[pose_index].set_values = poses[pose_index].set_values.filter((set_name) => set_name !== name);
  return animation_with_poses_replaced(animation, poses);
}

export function animation_with_pose_move(animation: DocumentAnimation, pose_index: number, move: PoseMoveSettings): DocumentAnimation {
  const poses = poses_of_animation(animation);
  poses[pose_index].move = move;
  return animation_with_poses_replaced(animation, poses);
}

// A pose with these values, to put after `previous_pose`: only the ones that differ there are set.
export function pose_with_values_after(previous_pose: AnimationPose, held_frame_count: number, pose_values: AnimationPoseValues): AnimationPose {
  const set_values = ALL_POSE_VALUES.filter((name) => pose_values[name] !== previous_pose.pose_values[name]);
  return { held_frame_count, pose_values, set_values, move: { ...HOLD_THEN_JUMP }, differences: [] };
}

// The new pose gets the place `pose_index`; the ones from there on come after it.
export function animation_with_pose_inserted(animation: DocumentAnimation, pose_index: number, pose: AnimationPose): DocumentAnimation {
  const poses = poses_of_animation(animation);
  poses.splice(pose_index, 0, pose);
  return animation_with_poses_replaced(animation, poses);
}

// A new pose of one frame after the pose `pose_index`, every value halfway to the pose that follows.
// After the last pose the loop goes on with the first. The ball is held or not as in the pose before,
// and its height is halfway only between two poses in the air: a held ball has no height of its own.
export function animation_with_in_between_inserted(animation: DocumentAnimation, pose_index: number): DocumentAnimation {
  const poses = poses_of_animation(animation);
  const before = poses[pose_index].pose_values;
  const after = poses[(pose_index + 1) % poses.length].pose_values;
  const pose_values = { ...before };
  for (const name of Object.keys(pose_values) as PoseValueName[]) pose_values[name] = (before[name] + after[name]) / 2;
  pose_values.ball_is_held = before.ball_is_held;
  const ball_stays_in_the_air = before.ball_is_held === 0 && after.ball_is_held === 0;
  if (!ball_stays_in_the_air) pose_values.ball_height_above_floor = before.ball_height_above_floor;
  return animation_with_pose_inserted(animation, pose_index + 1, pose_with_values_after(poses[pose_index], 1, pose_values));
}

// The pose in two: the first is held for `first_frame_count` frames, the second for the rest, and
// every value runs through into it. The animation plays as before until one of them is changed: the
// differences in the frames of the pose stay there, and go to the pose they belong to after the cut.
export function animation_with_pose_cut(animation: DocumentAnimation, pose_index: number, first_frame_count: number): DocumentAnimation {
  const box = pose_boxes_of_animation(animation)[pose_index];
  const placed_in_pose = placed_differences(animation).filter(({ frame }) => frame >= box.first_frame && frame <= box.last_frame);
  const poses = poses_of_animation(animation_without_these_differences(animation, placed_in_pose));
  const pose = poses[pose_index];
  const second_pose = pose_with_values_after(pose, pose.held_frame_count - first_frame_count, { ...pose.pose_values });
  poses.splice(pose_index, 1, { ...pose, held_frame_count: first_frame_count }, second_pose);
  const cut_animation = animation_with_poses_replaced(animation, poses);
  const placed_again = placed_in_pose.map(({ difference, frame }) => difference_at_frame(cut_animation, frame, difference.pose_value, difference.added_value));
  return animation_with_differences(cut_animation, [...(cut_animation.pose_differences ?? []), ...placed_again]);
}

// The poses after it look as before: a value that ran through from it is now set in the next one.
export function animation_without_pose(animation: DocumentAnimation, pose_index: number): DocumentAnimation {
  const poses = poses_of_animation(animation);
  if (pose_index > 0 && pose_index < poses.length - 1) {
    const deleted_pose = poses[pose_index];
    const pose_before = poses[pose_index - 1];
    const next_pose = poses[pose_index + 1];
    for (const name of deleted_pose.set_values) {
      const ran_through = !next_pose.set_values.includes(name);
      const value = deleted_pose.pose_values[name];
      if (ran_through && value !== pose_before.pose_values[name]) set_value_in_pose(next_pose, name, value);
    }
  }
  poses.splice(pose_index, 1);
  return animation_with_poses_replaced(animation, poses);
}

export function animation_with_pose_length(animation: DocumentAnimation, pose_index: number, held_frame_count: number): DocumentAnimation {
  const poses = poses_of_animation(animation);
  poses[pose_index].held_frame_count = held_frame_count;
  return animation_with_poses_replaced(animation, poses);
}

// The part of the loop that plays, after an edit (or its undo) made `before` into `after`: it keeps
// its poses when frames are added or removed before it, and grows or shrinks when they are inside
// it. Null, the whole loop, when nothing of it is left or `after` is another animation.
export function loop_part_after_edit(loop_part: AnimationLoopPart, before: DocumentAnimation, after: DocumentAnimation): AnimationLoopPart | null {
  if (after.name !== loop_part.animation_name) return null;
  const added_frame_count = after.frame_count - before.frame_count;
  if (added_frame_count === 0) return loop_part;

  // The start of the first pose that differs, the same frame in both.
  const poses_after = poses_of_animation(after);
  let changed_frame = 0;
  for (const [i, pose] of poses_of_animation(before).entries()) {
    if (JSON.stringify(pose) !== JSON.stringify(poses_after[i])) break;
    changed_frame += pose.held_frame_count;
  }

  let { first_frame, last_frame } = loop_part;
  if (changed_frame < first_frame) first_frame = Math.max(0, first_frame + added_frame_count);
  if (changed_frame <= last_frame) last_frame += added_frame_count;
  last_frame = Math.min(last_frame, after.frame_count - 1);
  if (last_frame < first_frame) return null;
  return { ...loop_part, first_frame, last_frame };
}

// `wanted_name`, or with the first number from 2 on that makes it unlike the others.
export function unused_animation_name(animations: readonly DocumentAnimation[], wanted_name: string): string {
  const is_used = (name: string): boolean => animations.some((animation) => animation.name === name);
  let name = wanted_name;
  for (let number = 2; is_used(name); number++) name = `${wanted_name}_${number}`;
  return name;
}

// One pose at rest.
export function new_animation(name: string): DocumentAnimation {
  const empty_animation: DocumentAnimation = { name, frames_per_second: NEW_ANIMATION_FRAMES_PER_SECOND, frame_count: 0, tracks: [] };
  return animation_with_poses_replaced(empty_animation, [{ held_frame_count: NEW_ANIMATION_FRAME_COUNT, pose_values: { ...POSE_VALUES_AT_REST }, set_values: [...ALL_POSE_VALUES], move: { ...HOLD_THEN_JUMP }, differences: [] }]);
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
