// Runs after the app's own code: the slider bar, the keys and the address.
const WRITE_ADDRESS_EVERY_MS = 400;
const big_slider = document.getElementById("big_slider");
const big_slider_percent = document.getElementById("big_slider_percent");
const flip_button = document.getElementById("flip_button");
const align_button = document.getElementById("align_button");
const recommended_button = document.getElementById("recommended_button");
const part_sliders = [...document.querySelectorAll("#slider_bar [data-part]")];
const back_to_mine_button = document.getElementById("back_to_mine_button");
const earlier_picks_menu = document.getElementById("earlier_picks_menu");
const picks_save_status = document.getElementById("picks_save_status");
const SAVE_AGAIN_MS = 3000;
const has_part_sliders = part_sliders.length > 0;
let is_change_waiting_for_frame = false;
let changes_are_shown = false; // the heatmap is on screen
let drawn_percents = null; // the part_percents of the picture on screen, null until the first one
// Where the small sliders stand: Khoa's numbers, or the recommendation as a preview.
const slider_percents = { ...part_percents };
// Khoa's own numbers. Only a small slider or the menu of earlier picks changes them.
let my_percents = { ...part_percents };
// The big slider: how far the model has gone from today (0) to where the small sliders stand (100).
let strength = 100;
let strength_behind_today = null; // where the big slider was, while space shows today

// Changes the numbers in the drawing the app has open, at most once per display frame and always to
// the newest percents. The app keeps the camera and every surface that did not change.
function change_open_drawing_on_next_frame() {
  if (is_change_waiting_for_frame) return;
  is_change_waiting_for_frame = true;
  requestAnimationFrame(() => {
    is_change_waiting_for_frame = false;
    if (is_own_layout_due() !== is_own_layout_open) {
      window.debug_replace_document(blended_document_json());
      if (changes_are_shown) colour_changes(); // the other layout has other patches
    } else if (!is_own_layout_open) {
      set_numbers_at_percents({ document: window.debug_document() });
    }
    window.debug_request_render();
    const percents_in_drawing = { ...part_percents };
    // The app draws on the next frame; this callback comes after its own.
    requestAnimationFrame(() => { drawn_percents = percents_in_drawing; });
  });
}

// Whether the picture on screen is the one of the newest percents (test_slider_page.py waits for it).
function is_newest_drawn() {
  return drawn_percents !== null && is_same_percents(drawn_percents, part_percents);
}

function show_sliders() {
  for (const [name, percent] of Object.entries(slider_percents)) part_percents[name] = percent * strength / 100;
  for (const slider of part_sliders) {
    const percent = slider_percents[slider.dataset.part];
    slider.value = percent;
    slider.closest("label").querySelector("output").textContent = `${percent}%`;
  }
  let big_percent = strength;
  if (!has_part_sliders) big_percent = part_percents.all;
  big_slider.value = big_percent;
  big_slider_percent.textContent = `${big_percent}%`;
  if (strength_behind_today === null) flip_button.textContent = "Show today";
  else flip_button.textContent = "Back";
  back_to_mine_button.hidden = is_same_percents(slider_percents, my_percents);
  change_open_drawing_on_next_frame();
}

function is_same_percents(first, second) {
  return Object.keys(part_percents).every((name) => first[name] === second[name]);
}

function every_part_at(percent) {
  return Object.fromEntries(Object.keys(part_percents).map((name) => [name, percent]));
}

function move_strength(percent) {
  strength_behind_today = null;
  strength = percent;
  show_sliders();
}

// Moves the small sliders and shows them at full strength.
function move_sliders(changed_percents) {
  Object.assign(slider_percents, changed_percents);
  move_strength(100);
}

function flip_to_today_and_back() {
  if (strength_behind_today !== null) {
    move_strength(strength_behind_today);
    return;
  }
  if (strength === 0) return;
  strength_behind_today = strength;
  strength = 0;
  show_sliders();
}

function pick_percents(changed_percents) {
  move_sliders(changed_percents);
  my_percents = { ...slider_percents };
  back_to_mine_button.hidden = true;
}

function show_earlier_picks() {
  earlier_picks_menu.replaceChildren(new Option("My earlier picks", ""));
  for (const pick of [...earlier_picks].reverse()) {
    const numbers = Object.entries(pick.percents).filter(([_name, percent]) => percent !== 0).map(([name, percent]) => {
      const label = slider_page_data.labels[name] ?? name;
      return `${label} ${percent}`;
    });
    const time = pick.time.slice(5, 16).replace("T", " ");
    const option = new Option(`${time}: ${numbers.join(", ") || "as today"}`, pick.time);
    option.percents = pick.percents;
    earlier_picks_menu.add(option);
  }
}

let is_saving = false;
async function save_my_percents() {
  if (saved_picks === null) {
    picks_save_status.textContent = "NOT saved: open this page through the review server";
    picks_save_status.className = "not_saved";
    return;
  }
  if (is_saving) return;
  const newest = earlier_picks.at(-1);
  if (newest !== undefined && is_same_percents({ ...every_part_at(0), ...newest.percents }, my_percents)) {
    picks_save_status.textContent = `Saved ${newest.time.slice(11, 16)}`;
    picks_save_status.className = "";
    return;
  }
  is_saving = true;
  let wait_ms = 0;
  try {
    const { save_path, page, key } = saved_picks;
    const response = await fetch_from_server(save_path, { method: "POST", keepalive: true, headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ page, key, percents: my_percents }) });
    if (!response.ok) throw new Error(`the server answered ${response.status}`);
    earlier_picks.push(await response.json());
    show_earlier_picks();
  } catch (error) {
    picks_save_status.textContent = "NOT saved yet, trying again";
    picks_save_status.className = "not_saved";
    console.warn("the picks were not saved:", error);
    wait_ms = SAVE_AGAIN_MS;
  }
  is_saving = false;
  setTimeout(save_my_percents, wait_ms); // a slider may have moved meanwhile
}

// The app's own snap to the nearest front, side, back, top or bottom view; again goes back to the view before.
function align_view() {
  document.getElementById("view_button").click();
}

function look_from(yaw, pitch) {
  Object.assign(window.debug_camera, structuredClone(slider_page_data.opening_camera), { yaw, pitch });
  window.debug_request_camera_render();
}

big_slider.addEventListener("input", () => {
  const percent = Number(big_slider.value);
  if (has_part_sliders) move_strength(percent);
  else pick_percents({ all: percent });
});
if (!has_part_sliders) big_slider.addEventListener("change", save_my_percents);
for (const slider of part_sliders) {
  slider.addEventListener("input", () => pick_percents({ [slider.dataset.part]: Number(slider.value) }));
  slider.addEventListener("change", save_my_percents);
}
back_to_mine_button.addEventListener("click", () => {
  back_to_mine_button.blur();
  move_sliders(my_percents);
});
earlier_picks_menu.addEventListener("change", () => {
  const { percents } = earlier_picks_menu.selectedOptions[0];
  earlier_picks_menu.selectedIndex = 0;
  earlier_picks_menu.blur();
  if (percents === undefined) return;
  pick_percents({ ...every_part_at(0), ...percents });
  save_my_percents();
});
flip_button.addEventListener("click", () => {
  flip_button.blur();
  flip_to_today_and_back();
});
const fold_button = document.getElementById("fold_button");
const foldable = document.getElementById("foldable");
function fold(is_folded) {
  foldable.hidden = is_folded;
  if (is_folded) fold_button.textContent = "More";
  else fold_button.textContent = "Less";
}
fold(false);
fold_button.addEventListener("click", () => {
  fold_button.blur();
  fold(!foldable.hidden);
});
recommended_button.hidden = Object.keys(slider_page_data.recommended_percents).length === 0;
recommended_button.addEventListener("click", () => {
  recommended_button.blur();
  move_sliders(slider_page_data.recommended_percents);
});
align_button.addEventListener("click", () => {
  align_button.blur();
  align_view();
});

// The page's own address onto the clipboard: it holds the camera and my numbers, and pasted it opens on both.
const copy_camera_button = document.getElementById("copy_camera_button");
const COPY_RESULT_SHOWN_MS = 1500;
async function copy_camera() {
  write_address();
  const is_copied = await window.debug_copy_text_to_clipboard(location.href);
  if (is_copied) copy_camera_button.textContent = "Copied";
  else copy_camera_button.textContent = "NOT copied";
  setTimeout(() => { copy_camera_button.textContent = "Copy camera"; }, COPY_RESULT_SHOWN_MS);
}
copy_camera_button.addEventListener("click", () => {
  copy_camera_button.blur();
  copy_camera();
});

// The app's own switch between the picture view and the edit view, which shows every line and surface.
const mesh_button = document.getElementById("mesh_button");
const picture_button = document.getElementById("picture_button");
function is_picture_view() {
  return picture_button.classList.contains("armed");
}
function show_mesh_button() {
  if (is_picture_view()) mesh_button.textContent = "Show mesh";
  else mesh_button.textContent = "Hide mesh";
}
function toggle_mesh() {
  picture_button.click();
  show_mesh_button();
  draw_changes();
}
show_mesh_button();
mesh_button.addEventListener("click", () => {
  mesh_button.blur();
  toggle_mesh();
});

// Heatmap: how far each place is from today, wherever the sliders are (src/shape_changes.ts). Only in
// the mesh view: the picture view always shows her as she will look (Khoa, 2027-01-01).
const changes_button = document.getElementById("changes_button");
const changes_legend = document.getElementById("changes_legend");
document.getElementById("changes_full_color").textContent = `full colour at ${slider_page_data.changes_full_color_mm} mm`;
let changes_are_on = false; // stays on behind the picture view, and is back with the mesh
// Always from today's own drawing, whichever layout of lines is open.
function colour_changes() {
  const full_color_mm = slider_page_data.changes_full_color_mm;
  const today_json = JSON.stringify(slider_page_data.today);
  if (today_in_its_own_layout === null) window.debug_show_shape_changes_since(today_json, full_color_mm);
  else if (is_own_layout_open) window.debug_show_shape_changes_since(JSON.stringify(today_in_its_own_layout), full_color_mm);
  else window.debug_show_shape_changes_since(JSON.stringify(today_in_its_own_layout), full_color_mm, today_json);
}
function draw_changes() {
  const is_shown = changes_are_on && !is_picture_view();
  if (is_shown === changes_are_shown) return;
  changes_are_shown = is_shown;
  if (is_shown) colour_changes();
  else window.debug_show_shape_changes_since(null, slider_page_data.changes_full_color_mm);
  changes_legend.hidden = !is_shown;
  if (is_shown) changes_button.textContent = "Hide changes";
  else changes_button.textContent = "Show changes";
}
function toggle_changes() {
  changes_are_on = changes_legend.hidden;
  if (changes_are_on && is_picture_view()) toggle_mesh();
  else draw_changes();
}
changes_button.textContent = "Show changes";
changes_button.addEventListener("click", () => {
  changes_button.blur();
  toggle_changes();
});

// Of the app's own keys only A (align), C (copy camera), H (changes) and V (mesh) work here; the arrows still move a slider that has the focus.
for (const type of ["keydown", "keyup"]) {
  window.addEventListener(type, (event) => {
    const is_space = event.code === "Space";
    if (is_space) event.preventDefault();
    const is_first_press = type === "keydown" && !event.repeat;
    const is_plain = !event.ctrlKey && !event.metaKey && !event.altKey;
    const is_align = event.key.toLowerCase() === "a" && is_plain;
    const is_copy_camera = event.key.toLowerCase() === "c" && is_plain;
    const is_mesh = event.key.toLowerCase() === "v" && is_plain;
    const is_changes = event.key.toLowerCase() === "h" && is_plain;
    if (is_space && is_first_press) flip_to_today_and_back();
    if (is_align && is_first_press) align_view();
    if (is_copy_camera && is_first_press) copy_camera();
    if (is_mesh && is_first_press) toggle_mesh();
    if (is_changes && is_first_press) toggle_changes();
    if (is_space || is_mesh || event.target.type !== "range") event.stopImmediatePropagation();
  }, true);
}
for (const type of ["mousedown", "click"]) app_canvas.addEventListener(type, (event) => event.stopImmediatePropagation(), true);
app_canvas.addEventListener("dblclick", (event) => {
  event.stopImmediatePropagation();
  look_from(0, 0);
}, true);

function restore_camera_from_address(address_values) {
  const numbers = (address_values.get("view") ?? "").split(",").map(Number);
  if (numbers.length !== 6 || !numbers.every(Number.isFinite)) return;
  const [yaw, pitch, distance, x, y, z] = numbers;
  Object.assign(window.debug_camera, { yaw, pitch, distance, pivot: { x, y, z } });
  window.debug_request_camera_render();
}

let written_address = location.hash;
function write_address() {
  const { yaw, pitch, distance, pivot } = window.debug_camera;
  const view = [yaw, pitch, distance, pivot.x, pivot.y, pivot.z].map((number) => Number(number.toFixed(4))).join();
  const percents = Object.entries(my_percents).map(([name, percent]) => `${name}=${percent}`);
  const address = `#${[...percents, `view=${view}`].join("&")}`;
  if (address === written_address) return;
  written_address = address;
  location.replace(address);
}

function restore_from_address_once_loaded() {
  // NOTE: the app sets its own opening camera when the drawing arrives, so the saved one goes in after that.
  const is_drawing_loaded = Boolean(window.debug_persistence?.base_revision);
  if (!is_drawing_loaded) {
    setTimeout(restore_from_address_once_loaded, 20);
    return;
  }
  restore_camera_from_address(address_values_at_opening);
  const address_percents = percents_from_address(address_values_at_opening);
  if (has_part_sliders && Object.keys(opening_percents).length === 0) {
    // Nothing picked yet: today, with the whole target at the other end of the big slider.
    pick_percents(every_part_at(100));
    move_strength(0);
  } else {
    pick_percents(opening_percents);
  }
  show_earlier_picks();
  // Numbers from an address may never have been saved: they are picks too. Ones that were saved
  // before stay where they are in the list, so an old tab does not become the newest pick.
  const is_saved_before = earlier_picks.some((pick) => is_same_percents({ ...every_part_at(0), ...pick.percents }, my_percents));
  if (Object.keys(address_percents).length > 0 && !is_saved_before) save_my_percents();
  setInterval(write_address, WRITE_ADDRESS_EVERY_MS);
}
restore_from_address_once_loaded();
