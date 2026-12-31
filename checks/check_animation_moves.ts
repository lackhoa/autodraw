// Node check of the moves between keys (src/animation_moves.ts), of the pose edits (src/animation_edit.ts)
// and of files from before the rows (src/animation_older_files.ts).
// Run from the repo root:
//   node_modules/.bin/esbuild checks/check_animation_moves.ts --bundle --platform=node --format=esm --outfile=tmp/check_animation_moves.mjs && node tmp/check_animation_moves.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { AnimationPoseValues, DocumentAnimation, POSE_ROWS, PoseRow, PoseValueName, ROW_OF_POSE_VALUE, held_pose_values_at_frame, pose_value_of, row_of_pose_value, is_pose_track, pose_boxes_of_row, shown_pose_values_at_frame } from "../src/animation";
import { all_rows_can_lose_frame, animation_with_in_between, animation_with_length_of_all_rows, animation_with_pose_end_moved, animation_with_pose_move, animation_with_pose_started, animation_with_pose_value, animation_with_pose_value_let_go, animation_with_row_replaced, animation_with_shown_value_at_frame, animation_without_difference_at_frame, animation_without_differences, animation_without_pose, loop_part_after_edit, pose_can_get_in_between, pose_can_start_at_frame, pose_end_can_move, poses_of_row } from "../src/animation_edit";
import { HOLD_THEN_JUMP, MoveKind, PART_WEIGHTS_WHEN_NOT_SET, PartWeights, PoseMoveSettings, frames_before_pose, placed_differences } from "../src/animation_moves";
import { animation_with_rows } from "../src/animation_older_files";

const WEIGHTS = PART_WEIGHTS_WHEN_NOT_SET;
const move_of = (change: Partial<PoseMoveSettings>): PoseMoveSettings => ({ ...HOLD_THEN_JUMP, ...change });
function shown(animation: DocumentAnimation, weights: PartWeights = WEIGHTS): AnimationPoseValues[] {
  return Array.from({ length: animation.frame_count }, (_, frame) => shown_pose_values_at_frame(animation, weights, frame));
}
function held(animation: DocumentAnimation): AnimationPoseValues[] {
  return Array.from({ length: animation.frame_count }, (_, frame) => held_pose_values_at_frame(animation, frame));
}
function pose_count(animation: DocumentAnimation, row: PoseRow): number {
  return poses_of_row(animation, row).length;
}
function with_end_moved(animation: DocumentAnimation, row: PoseRow, pose_index: number, added_frame_count: number): DocumentAnimation {
  let moved = animation;
  for (let i = 0; i < Math.abs(added_frame_count); i++) moved = animation_with_pose_end_moved(moved, row, pose_index, added_frame_count > 0 ? 1 : -1);
  return moved;
}
function yaw(animation: DocumentAnimation, weights: PartWeights = WEIGHTS): number[] {
  return shown(animation, weights).map((values) => values.head_yaw_turns);
}
function assert_keys_are_exact(animation: DocumentAnimation): void {
  const frames = shown(animation);
  for (const track of animation.tracks) {
    if (!is_pose_track(track)) continue;
    for (const key of track.keys) assert.equal(frames[key.frame][track.pose_value], key.value, `${track.pose_value} at ${key.frame}`);
  }
}

// The loops of the drawings play as their keys say, and writing a row back unchanged keeps them.
const animations_of_drawings: DocumentAnimation[] = [];
for (const document_name of ["character-1", "character-1-head-only"]) {
  const animations = JSON.parse(fs.readFileSync(`documents/${document_name}.json`, "utf8")).document.animations.map(animation_with_rows);
  for (const animation of animations as DocumentAnimation[]) {
    if (animation.pose_moves === undefined) assert.deepEqual(shown(animation), held(animation));
    if (animation.name === "hair_flutter") continue; // it has no poses
    animations_of_drawings.push(animation);
    for (const row of POSE_ROWS) {
      const written_back = animation_with_row_replaced(animation, row, poses_of_row(animation, row));
      assert.deepEqual(shown(written_back), shown(animation));
      for (const other_row of POSE_ROWS) assert.deepEqual(pose_boxes_of_row(written_back, other_row), pose_boxes_of_row(animation, other_row));
    }
    console.log(`ok   ${document_name} ${animation.name}: plays as its keys`);
  }
}
const look_left_right = animations_of_drawings.find((animation) => animation.name === "look_left_right")!;

// Held at 0, then 0.1 from frame 20 on, chin at frame 40.
const two_turns: DocumentAnimation = {
  name: "turns", frames_per_second: 24, frame_count: 60,
  tracks: [
    { pose_value: "head_yaw_turns", keys: [{ frame: 0, value: 0 }, { frame: 20, value: 0.1 }] },
    { pose_value: "head_nod_turns", keys: [{ frame: 0, value: 0 }, { frame: 40, value: 0.05 }] },
    { pose_value: "blink_weight", keys: [{ frame: 0, value: 0 }, { frame: 20, value: 1 }] },
  ],
};
const full_move = move_of({ kind: "slow_start", move_frame_count: 3, wind_up_fraction: 0.15, wind_up_frame_count: 4, overshoot_fraction: 0.1 });
const moving = animation_with_pose_move(animation_with_pose_move(two_turns, "head", 1, full_move), "blink", 1, full_move);
const turn = yaw(moving);
assert.deepEqual(turn.slice(0, 13), Array(13).fill(0)); // held until the wind-up
assert(turn[13] < 0 && turn[16] < turn[13] && Math.abs(turn[16] + 0.015) < 1e-9); // 15% back
assert(turn[17] > turn[16] && turn[18] > turn[17] && turn[19] > turn[18] && turn[19] < 0.1);
assert.equal(turn[20], 0.1);
assert(Math.max(...turn) > 0.108 && Math.max(...turn) <= 0.11); // about 10% too far
assert.equal(turn[59], 0.1);
assert(shown(moving).every((values) => values.blink_weight >= 0 && values.blink_weight <= 1)); // the lids stop at shut
assert.deepEqual(frames_before_pose(moving, "head", 20), { wind_up_frame_count: 4, move_frame_count: 3, room: 19 });
const frames_off = (weights: PartWeights): number => yaw(moving, weights).slice(20, 45).filter((value) => Math.abs(value - 0.1) > 0.001).length;
assert(frames_off({ ...WEIGHTS, head: "light" }) < frames_off(WEIGHTS) && frames_off(WEIGHTS) < frames_off({ ...WEIGHTS, head: "heavy" }));
console.log("ok   wind-up, move, exact key, overshoot, weights");

// Any mix of settings: exact at every key, and never a number that is not one.
let mix_count = 0;
const kinds: MoveKind[] = ["hold_then_jump", "even", "slow_start", "slow_start_and_end"];
for (const kind of kinds) for (const move_frame_count of [1, 3, 24]) for (const wind_up_frame_count of [1, 3, 12]) for (const fraction of [0, 0.4]) {
  const move = move_of({ kind, move_frame_count, wind_up_frame_count, wind_up_fraction: fraction, overshoot_fraction: fraction });
  for (const start of [two_turns, look_left_right]) {
    let animation: DocumentAnimation = start;
    for (const row of POSE_ROWS) for (let i = 0; i < pose_count(start, row); i++) animation = animation_with_pose_move(animation, row, i, move);
    assert_keys_are_exact(animation);
    assert(shown(animation).every((values) => Object.values(values).every(Number.isFinite)));
    assert.deepEqual(held(animation), held(start));
    mix_count++;
  }
}
console.log(`ok   exact at every key in ${mix_count} mixes`);

// Set and run through: a changed turn runs on into the poses that do not set it.
const name: PoseValueName = "head_yaw_turns";
const changed = animation_with_pose_value(two_turns, 1, name, 0.07);
assert.equal(poses_of_row(changed, "head")[2].pose_values[name], 0.07);
const set_again = animation_with_pose_value(changed, 2, name, 0.07);
assert.equal(poses_of_row(animation_with_pose_value(set_again, 1, name, 0.02), "head")[2].pose_values[name], 0.07);
const let_go = animation_with_pose_value_let_go(set_again, 2, name);
assert.deepEqual(shown(let_go), shown(changed));
// A pose that sets nothing is still a pose, and an overshoot runs on through it.
const started_in_overshoot = animation_with_pose_started(moving, "head", 22);
assert.deepEqual(yaw(started_in_overshoot), turn);
assert.deepEqual(poses_of_row(started_in_overshoot, "head")[2].set_values, []);
const poses_with_one_more = poses_of_row(started_in_overshoot, "head");
assert.deepEqual(poses_of_row(animation_with_row_replaced(started_in_overshoot, "head", poses_with_one_more), "head"), poses_with_one_more);
console.log("ok   set, runs through, let go, a pose that sets nothing");

// The differences that the user adds by hand to single frames, on a turn with a wind-up, a move and an
// overshoot: frame 13 to 19 lead to frame 20, and the chin comes at frame 40.
const chin: PoseValueName = "head_nod_turns";
const at_frame = (animation: DocumentAnimation, frame: number, pose_value: PoseValueName, value: number): DocumentAnimation =>
  animation_with_shown_value_at_frame(animation, WEIGHTS, frame, pose_value, value);
const added = (animation: DocumentAnimation, without: DocumentAnimation, pose_value: PoseValueName): number[] =>
  shown(animation).map((values, frame) => Number((values[pose_value] - shown(without)[frame][pose_value]).toFixed(6)));
function assert_added(animation: DocumentAnimation, without: DocumentAnimation, pose_value: PoseValueName, expected: Record<number, number>): void {
  assert.deepEqual(added(animation, without, pose_value), Array.from({ length: animation.frame_count }, (_, frame) => expected[frame] ?? 0));
}
function assert_plays_the_same(one: DocumentAnimation, other: DocumentAnimation): void {
  const other_frames = shown(other);
  for (const [frame, values] of shown(one).entries()) {
    for (const pose_value of Object.keys(ROW_OF_POSE_VALUE) as PoseValueName[]) assert(Math.abs(values[pose_value] - other_frames[frame][pose_value]) < 1e-12, `${pose_value} at ${frame}`);
  }
}

for (let frame = 0; frame < moving.frame_count; frame++) {
  const with_one = at_frame(moving, frame, name, 0.03);
  assert(Math.abs(yaw(with_one)[frame] - 0.03) < 1e-6);
  assert_added(with_one, moving, name, { [frame]: Number((0.03 - turn[frame]).toFixed(6)) });
  assert_plays_the_same(at_frame(with_one, frame, name, turn[frame]), moving); // back at the old value: nothing is left
  assert.equal(at_frame(with_one, frame, name, turn[frame]).pose_differences, undefined);
  assert_plays_the_same(animation_without_difference_at_frame(with_one, frame, name), moving);
  const other_value = at_frame(moving, frame, "arm_wrist_turns", 0.02); // it has no track before
  assert_added(other_value, moving, "arm_wrist_turns", { [frame]: 0.02 });
}
console.log("ok   a difference shows in its own frame only, in every frame");

// Two frames of the overshoot, one of the wind-up, one of the move, and the first frame of a pose.
let by_hand = moving;
const added_by_hand: Record<number, number> = { 14: 0.01, 18: 0.02, 20: -0.01, 22: -0.03, 23: 0.04 };
for (const [frame, value] of Object.entries(added_by_hand)) by_hand = at_frame(by_hand, Number(frame), name, turn[Number(frame)] + value);
by_hand = at_frame(by_hand, 22, chin, -0.02);
assert_added(by_hand, moving, name, added_by_hand);
const same_edits: ((animation: DocumentAnimation) => DocumentAnimation)[] = [
  (animation) => animation_with_pose_move(animation, "head", 1, { ...full_move, move_frame_count: 1, wind_up_frame_count: 1 }),
  (animation) => animation_with_pose_move(animation, "head", 1, { ...full_move, overshoot_fraction: 0.4 }),
  (animation) => animation_with_pose_move(animation, "head", 1, HOLD_THEN_JUMP),
  (animation) => animation_with_pose_value(animation, 1, name, -0.05),
];
for (const edit of same_edits) assert_added(edit(by_hand), edit(moving), name, added_by_hand);
const longer_before = (animation: DocumentAnimation): DocumentAnimation => with_end_moved(animation, "head", 0, 5);
const moved_along = Object.fromEntries(Object.entries(added_by_hand).map(([frame, value]) => [Number(frame) + 5, value]));
assert_added(longer_before(by_hand), longer_before(moving), name, moved_along);
console.log("ok   differences ride along with the move, the overshoot, the value and an earlier hold");

const written_back = animation_with_row_replaced(by_hand, "head", poses_of_row(by_hand, "head"));
assert.deepEqual(shown(written_back), shown(by_hand));
assert.deepEqual(written_back.pose_differences, by_hand.pose_differences);
assert.deepEqual(shown(JSON.parse(JSON.stringify(by_hand))), shown(by_hand));

// A new pose started in every frame, with a difference in every frame, some of them in the move into the first pose.
let all_by_hand = animation_with_pose_move(animation_with_pose_value(moving, 2, name, 0.02), "head", 0, full_move);
for (let frame = 0; frame < moving.frame_count; frame++) all_by_hand = at_frame(all_by_hand, frame, name, 0.001 * (frame % 7));
// Left before the shorter move that it was made in: a new pose must keep these too.
const with_shorter_move = animation_with_pose_move(all_by_hand, "head", 1, { ...full_move, move_frame_count: 1, wind_up_frame_count: 1 });
let started_count = 0;
for (const animation of [by_hand, all_by_hand, with_shorter_move]) {
  for (let frame = 0; frame < animation.frame_count; frame++) {
    if (!pose_can_start_at_frame(pose_boxes_of_row(animation, "head"), frame)) continue;
    const started = animation_with_pose_started(animation, "head", frame);
    assert_plays_the_same(started, animation);
    assert.equal(pose_count(started, "head"), pose_count(animation, "head") + 1);
    started_count++;
  }
}
console.log(`ok   plays the same after a new pose is started, in ${started_count} places`);

// Gone with their pose; and quiet while the hold is too short for them, not gone.
const without_turn = animation_without_pose(by_hand, "head", 1);
assert.equal(without_turn.pose_differences, undefined);
assert_plays_the_same(without_turn, animation_without_pose(moving, "head", 1));
const shorter = (animation: DocumentAnimation): DocumentAnimation => with_end_moved(animation, "head", 1, -17);
assert_added(shorter(by_hand), shorter(moving), name, { 14: 0.01, 18: 0.02, 20: -0.01, 22: -0.03 });
assert_plays_the_same(with_end_moved(shorter(by_hand), "head", 1, 17), by_hand);
const short_before = (animation: DocumentAnimation): DocumentAnimation => with_end_moved(animation, "head", 0, -16);
assert_added(short_before(by_hand), short_before(moving), name, { 2: 0.02, 4: -0.01, 6: -0.03, 7: 0.04 }); // the wind-up is out of room
assert_plays_the_same(animation_without_differences(by_hand), moving);
console.log("ok   a deleted pose takes its differences along, a short hold only quiets them");

// Two that land in the same frame add up, and setting the value there replaces both. The one of the
// pose at frame 20 reaches back to where a longer hold of the pose before put its own.
const two_in_one_frame: DocumentAnimation = { ...two_turns, pose_differences: [
  { row: "head", pose_frame: 0, frame_offset: 15, pose_value: name, added_value: 0.01 },
  { row: "head", pose_frame: 20, frame_offset: -5, pose_value: name, added_value: 0.02 },
] };
assert_added(two_in_one_frame, two_turns, name, { 15: 0.03 });
assert_added(at_frame(two_in_one_frame, 15, name, 0.05), two_turns, name, { 15: 0.05 });
assert_plays_the_same(animation_without_difference_at_frame(two_in_one_frame, 15, name), two_turns);

// The hard ends hold, also where the overshoot went past them: the value set is the value shown.
const lids = animation_with_pose_move(two_turns, "blink", 1, move_of({ kind: "even", overshoot_fraction: 0.4 }));
for (const frame of [5, 20, 21, 22]) {
  assert.equal(shown(at_frame(lids, frame, "blink_weight", 5))[frame].blink_weight, 1);
  assert.equal(shown(at_frame(lids, frame, "blink_weight", -5))[frame].blink_weight, 0);
  assert(Math.abs(shown(at_frame(lids, frame, "blink_weight", 0.8))[frame].blink_weight - 0.8) < 1e-6);
}
console.log("ok   differences add up in one frame, the hard ends hold");

// Every edit, in every pose and frame of every row: the other rows play as before, the length stays,
// and only "delete" loses a pose.
// "jaw open" has no track in any of the animations: an edit gives it one.
const EDITED_POSE_VALUES = [...Object.keys(ROW_OF_POSE_VALUE), "shape_mix:smile", "shape_mix:jaw open"] as PoseValueName[];
function values_of_row(frames: readonly AnimationPoseValues[], row: PoseRow): number[][] {
  const names = EDITED_POSE_VALUES.filter((pose_value) => row_of_pose_value(pose_value) === row);
  return frames.map((values) => names.map((name) => pose_value_of(values, name)));
}
let edit_count = 0;
function assert_edit_stays_in_row(before: DocumentAnimation, after: DocumentAnimation, edited_row: PoseRow, added_pose_count: number): void {
  assert.equal(after.frame_count, before.frame_count);
  for (const row of POSE_ROWS) {
    assert.equal(pose_count(after, row), pose_count(before, row) + (row === edited_row ? added_pose_count : 0));
    if (row === edited_row) continue;
    assert.deepEqual(poses_of_row(after, row).map((pose) => ({ ...pose, pose_values: null })), poses_of_row(before, row).map((pose) => ({ ...pose, pose_values: null })));
    assert.deepEqual(values_of_row(shown(after), row), values_of_row(shown(before), row));
  }
  edit_count++;
}
// Without the moves: the values that hold in every frame but these.
function assert_holds_as_before(before: DocumentAnimation, after: DocumentAnimation, row: PoseRow, is_changed_frame: (frame: number) => boolean): void {
  const values_before = values_of_row(held(before), row);
  for (const [frame, values] of values_of_row(held(after), row).entries()) if (!is_changed_frame(frame)) assert.deepEqual(values, values_before[frame], `${row} frame ${frame}`);
}

// Moves at frames that all rows share, and differences in each row.
let in_all_rows: DocumentAnimation = {
  name: "all_rows", frames_per_second: 24, frame_count: 30,
  tracks: [
    { pose_value: "head_yaw_turns", keys: [{ frame: 0, value: 0 }, { frame: 10, value: 0.1 }, { frame: 20, value: 0 }] },
    { pose_value: "eye_yaw_turns", keys: [{ frame: 0, value: 0 }, { frame: 10, value: 0.05 }, { frame: 11, value: -0.02 }] },
    { pose_value: "blink_weight", keys: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }, { frame: 13, value: 0 }] },
    { pose_value: "arm_elbow_turns", keys: [{ frame: 0, value: 0 }, { frame: 10, value: 0.2 }] },
    { pose_value: "shape_mix:smile", keys: [{ frame: 0, value: 0.1 }, { frame: 10, value: 0.9 }] },
    { pose_value: "ball_height_above_floor", keys: [{ frame: 4, value: 0.3 }] },
  ],
};
for (const row of POSE_ROWS) in_all_rows = animation_with_pose_move(in_all_rows, row, 1, full_move);
for (const frame of [2, 8, 10, 12, 25]) for (const pose_value of ["head_yaw_turns", "eye_yaw_turns", "blink_weight", "arm_wrist_turns"] as const) in_all_rows = at_frame(in_all_rows, frame, pose_value, 0.07);
assert.equal(placed_differences(in_all_rows).length, 20);

const edited_animations = [...animations_of_drawings, in_all_rows];
for (const animation of edited_animations) for (const row of POSE_ROWS) {
  const boxes = pose_boxes_of_row(animation, row);
  assert.equal(boxes[0].first_frame, 0);
  assert.equal(boxes.at(-1)!.last_frame, animation.frame_count - 1);
  for (const [i, box] of boxes.entries()) {
    for (const added_frames of [1, -1] as const) {
      if (!pose_end_can_move(boxes, i, added_frames)) continue;
      const moved = animation_with_pose_end_moved(animation, row, i, added_frames);
      assert_edit_stays_in_row(animation, moved, row, 0);
      const frame_that_changed_hands = added_frames === 1 ? box.last_frame + 1 : box.last_frame;
      assert_holds_as_before(animation, moved, row, (frame) => frame === frame_that_changed_hands);
      assert.deepEqual(pose_boxes_of_row(moved, row).map((moved_box, k) => moved_box.first_frame - boxes[k].first_frame), boxes.map((_, k) => (k === i + 1 ? added_frames : 0)));
    }
    if (pose_can_get_in_between(boxes, i)) {
      const with_in_between = animation_with_in_between(animation, row, i);
      assert_edit_stays_in_row(animation, with_in_between, row, 1);
      assert_holds_as_before(animation, with_in_between, row, (frame) => frame === box.last_frame);
    }
    if (boxes.length > 1) {
      const without_pose = animation_without_pose(animation, row, i);
      assert_edit_stays_in_row(animation, without_pose, row, -1);
      assert_holds_as_before(animation, without_pose, row, (frame) => frame >= box.first_frame && frame <= box.last_frame);
    }
    assert_edit_stays_in_row(animation, animation_with_pose_move(animation, row, i, full_move), row, 0);
    for (const pose_value of EDITED_POSE_VALUES) {
      if (row_of_pose_value(pose_value) === row) assert_edit_stays_in_row(animation, animation_with_pose_value(animation, i, pose_value, 0.03), row, 0);
    }
  }
  for (let frame = 0; frame < animation.frame_count; frame++) {
    if (!pose_can_start_at_frame(boxes, frame)) continue;
    const started = animation_with_pose_started(animation, row, frame);
    assert_edit_stays_in_row(animation, started, row, 1);
    assert_plays_the_same(started, animation);
  }
}
console.log(`ok   ${edit_count} edits of one row: the other rows, the length and the other poses stay`);

// "All rows": a frame more or less in each of them at the same place, so they stay in step.
let all_rows_count = 0;
for (const animation of edited_animations) for (let frame = 0; frame < animation.frame_count; frame++) {
  const longer = animation_with_length_of_all_rows(animation, frame, 1);
  assert.equal(longer.frame_count, animation.frame_count + 1);
  const held_longer = held(longer);
  held_longer.splice(frame + 1, 1);
  assert.deepEqual(held_longer, held(animation));
  assert.equal(placed_differences(longer).length >= placed_differences(animation).length, true);
  for (const row of POSE_ROWS) assert.equal(pose_count(longer, row), pose_count(animation, row));
  assert(all_rows_can_lose_frame(longer, frame));
  assert_plays_the_same(animation_with_length_of_all_rows(longer, frame, -1), animation);

  const has_pose_of_one_frame = POSE_ROWS.some((row) => pose_boxes_of_row(animation, row).some((box) => box.first_frame === frame && box.last_frame === frame));
  assert.equal(all_rows_can_lose_frame(animation, frame), !has_pose_of_one_frame);
  all_rows_count++;
}
console.log(`ok   all rows longer and shorter at ${all_rows_count} frames`);

// The part that loops follows "all rows", and an edit of one row leaves it.
const part = { animation_name: "all_rows", first_frame: 10, last_frame: 19 };
const part_after = (after: DocumentAnimation): [number, number] | null => {
  const followed = loop_part_after_edit(part, in_all_rows, after);
  return followed === null ? null : [followed.first_frame, followed.last_frame];
};
assert.deepEqual(part_after(animation_with_length_of_all_rows(in_all_rows, 5, 1)), [11, 20]);
assert.deepEqual(part_after(animation_with_length_of_all_rows(in_all_rows, 15, 1)), [10, 20]);
assert.deepEqual(part_after(animation_with_length_of_all_rows(in_all_rows, 25, 1)), [10, 19]);
assert.deepEqual(part_after(animation_with_length_of_all_rows(in_all_rows, 5, -1)), [9, 18]);
assert.deepEqual(part_after(animation_with_pose_end_moved(in_all_rows, "head", 0, 1)), [10, 19]);
console.log("ok   the part that loops follows");

// A file from before the rows: a move goes to each row with a key at its frame, a difference stays in its frame.
const older_file = {
  ...two_turns,
  pose_moves: [{ frame: 20, ...full_move }, { frame: 50, ...full_move }],
  pose_differences: [{ pose_frame: 40, frame_offset: 5, pose_value: "blink_weight" as const, added_value: -0.3 }, { pose_frame: 0, frame_offset: 30, pose_value: name, added_value: 0.2 }],
};
const converted = animation_with_rows(older_file);
assert.deepEqual(converted.pose_moves!.map(({ row, frame }) => [row, frame]), [["head", 20], ["blink", 20], ["head", 50]]);
assert.deepEqual(converted.pose_differences, [{ row: "blink", pose_frame: 20, frame_offset: 25, pose_value: "blink_weight", added_value: -0.3 }]);
assert_added(converted, animation_without_differences(converted), "blink_weight", { 45: -0.3 });
assert.equal(animation_with_rows(converted), converted);
console.log("ok   a file from before the rows");
