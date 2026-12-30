// Files saved before the rows of the timeline (PoseRow): a move and a difference carry no `row` there,
// a move counts for every value with a key at its frame, and a difference is counted from a pose of
// her whole body.
import { AnimationPoseBox, DocumentAnimation, POSE_ROWS, PoseRow, tracks_of_row } from "./animation";
import { difference_at_frame } from "./animation_edit";
import { PoseDifference, PoseMove, frames_before_pose } from "./animation_moves";

type MoveInOlderFile = Omit<PoseMove, "row">;
type DifferenceInOlderFile = Omit<PoseDifference, "row">;
type AnimationInOlderFile = Omit<DocumentAnimation, "pose_moves" | "pose_differences"> & {
  pose_moves?: MoveInOlderFile[];
  pose_differences?: DifferenceInOlderFile[];
};

// The row that gets a move at a frame where no value has a key.
const ROW_OF_MOVE_WITHOUT_KEY: PoseRow = "head";

function has_rows(animation: DocumentAnimation | AnimationInOlderFile): animation is DocumentAnimation {
  return [...(animation.pose_moves ?? []), ...(animation.pose_differences ?? [])].every((entry) => "row" in entry);
}

// It plays as before. An animation that has rows already comes back as it is.
export function animation_with_rows(animation: DocumentAnimation | AnimationInOlderFile): DocumentAnimation {
  if (has_rows(animation)) return animation;
  const { pose_moves: older_moves, pose_differences: older_differences, ...animation_without_moves } = animation;
  const converted: DocumentAnimation = animation_without_moves;
  if (older_moves !== undefined) converted.pose_moves = older_moves.flatMap((move) => rows_of_older_move(converted, move).map((row) => ({ row, ...move })));

  // One without a frame shows nowhere: its pose was too short for it. It is left out, because from the
  // start of another pose it could show again.
  const pose_differences: PoseDifference[] = [];
  const older_boxes = older_boxes_of_whole_body(converted, older_moves ?? []);
  for (const difference of older_differences ?? []) {
    const frame = frame_of_older_difference(converted, older_boxes, difference);
    if (frame !== null) pose_differences.push(difference_at_frame(converted, frame, difference.pose_value, difference.added_value));
  }
  if (pose_differences.length > 0) converted.pose_differences = pose_differences;
  return converted;
}

function rows_of_older_move(animation: DocumentAnimation, move: MoveInOlderFile): PoseRow[] {
  const rows_with_key = POSE_ROWS.filter((row) => tracks_of_row(animation, row).some((track) => track.keys.some((key) => key.frame === move.frame)));
  if (rows_with_key.length === 0) return [ROW_OF_MOVE_WITHOUT_KEY];
  return rows_with_key;
}

// A pose began where any value had a key, and at each move.
function older_boxes_of_whole_body(animation: DocumentAnimation, older_moves: readonly MoveInOlderFile[]): AnimationPoseBox[] {
  const key_frames = POSE_ROWS.flatMap((row) => tracks_of_row(animation, row)).flatMap((track) => track.keys.map((key) => key.frame));
  const first_frames = new Set([0, ...key_frames.filter((frame) => frame < animation.frame_count), ...older_moves.map((move) => move.frame)]);
  const sorted_first_frames = [...first_frames].sort((a, b) => a - b);
  return sorted_first_frames.map((first_frame, i) => ({ first_frame, last_frame: (sorted_first_frames[i + 1] ?? animation.frame_count) - 1 }));
}

// Null: it shows nowhere. The same rule as for the poses of one row (animation_moves.ts frame_of_difference).
function frame_of_older_difference(converted: DocumentAnimation, boxes: readonly AnimationPoseBox[], difference: DifferenceInOlderFile): number | null {
  const pose_index = boxes.findIndex((box) => box.first_frame === difference.pose_frame);
  if (pose_index === -1) return null;
  const frame = difference.pose_frame + difference.frame_offset;
  if (difference.frame_offset >= 0) return frame <= boxes[pose_index].last_frame ? frame : null;

  const box_before = boxes.at(pose_index - 1)!;
  const frames_back = -difference.frame_offset;
  const is_in_box_before = frames_back <= box_before.last_frame - box_before.first_frame;
  if (!is_in_box_before && frames_back > older_frame_count_before_pose(converted, difference.pose_frame)) return null;
  return (frame + converted.frame_count) % converted.frame_count;
}

// Of the value with the most room, in whichever row it is.
function older_frame_count_before_pose(converted: DocumentAnimation, pose_frame: number): number {
  let most_room = -1;
  let frame_count = 0;
  for (const row of POSE_ROWS) {
    const frames = frames_before_pose(converted, row, pose_frame);
    if (frames === null || frames.room <= most_room) continue;
    most_room = frames.room;
    frame_count = frames.wind_up_frame_count + frames.move_frame_count;
  }
  return frame_count;
}
