// A number that is dragged sideways to change it, in whole steps. How far a drag goes does not
// depend on how wide the field is, and the drag may leave the field. The bar behind the number
// goes from 0 to the number, to the left when it is negative; the field's two ends are the smallest
// and largest value. While its hotkey is held, a drag snaps to round numbers.

const PIXELS_PER_STEP = 4;
const SNAP_STEP = 5;

export type NumberFieldSettings = {
  name: string;
  title: string;
  min: number; // 0 or less
  max: number; // more than 0
  on_pressed: () => void;
  // Each time the drag changes the number.
  on_dragged: (value: number) => void;
  on_released: () => void;
};

export type NumberField = {
  element: HTMLElement;
  // `text`: how the value reads, with its unit. The value may lie between two steps.
  show_value: (value: number, text: string) => void;
  set_is_enabled: (is_enabled: boolean) => void;
};

type NumberFieldDrag = { start_x: number; start_value: number; current_value: number };

export function create_number_field({ name, title, min, max, on_pressed, on_dragged, on_released }: NumberFieldSettings): NumberField {
  const element = document.createElement("div");
  element.className = "number_field";
  element.title = `${title}; drag sideways to change, with Ctrl in steps of ${SNAP_STEP}`;
  const bar = document.createElement("div");
  bar.className = "number_field_bar";
  const zero_line = document.createElement("div");
  zero_line.className = "number_field_zero_line";
  zero_line.style.left = `${percent_from_left(0)}%`;
  zero_line.hidden = min === 0; // at the field's left end
  const name_text = document.createElement("span");
  name_text.textContent = name;
  const value_text = document.createElement("output");
  element.append(bar, zero_line, name_text, value_text);

  let shown_value = min;
  let is_enabled = true;
  let drag: NumberFieldDrag | null = null;

  function percent_from_left(value: number): number {
    return ((value - min) / (max - min)) * 100;
  }
  function dragged_value({ start_x, start_value }: NumberFieldDrag, client_x: number, snaps: boolean): number {
    const step_count = Math.trunc((client_x - start_x) / PIXELS_PER_STEP);
    if (step_count === 0) return start_value;
    let value = Math.round(start_value + step_count);
    if (snaps) value = Math.round(value / SNAP_STEP) * SNAP_STEP;
    return Math.min(Math.max(value, min), max);
  }

  element.addEventListener("pointerdown", (event) => {
    if (!is_enabled || !event.isPrimary || event.button !== 0) return;
    element.setPointerCapture(event.pointerId);
    on_pressed(); // may show another value: a playing loop stops
    drag = { start_x: event.clientX, start_value: shown_value, current_value: shown_value };
  });
  element.addEventListener("pointermove", (event) => {
    if (drag === null) return;
    const value = dragged_value(drag, event.clientX, event.ctrlKey);
    if (value === drag.current_value) return;
    drag.current_value = value;
    on_dragged(value);
  });
  // Comes after every end of a drag, a cancelled one included.
  element.addEventListener("lostpointercapture", () => {
    if (drag === null) return;
    drag = null;
    on_released();
  });

  return {
    element,
    show_value: (value, text) => {
      shown_value = value;
      bar.style.left = `${percent_from_left(Math.min(value, 0))}%`;
      bar.style.right = `${100 - percent_from_left(Math.max(value, 0))}%`;
      value_text.textContent = text;
    },
    set_is_enabled: (next_is_enabled) => {
      is_enabled = next_is_enabled;
      element.classList.toggle("is_disabled", !is_enabled);
    },
  };
}
