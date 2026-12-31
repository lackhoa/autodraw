// Text onto the clipboard, from a click or a key press. Returns whether it got there.
export async function copy_text_to_clipboard(text: string): Promise<boolean> {
  // navigator.clipboard only exists on https and localhost: absent on the tablet over plain http.
  if (navigator.clipboard === undefined) return copy_text_with_copy_command(text);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    console.error("copy to clipboard: the browser refused, trying the copy command", error);
    return copy_text_with_copy_command(text);
  }
}

// The browser's old copy command: deprecated, but it works over plain http. It copies what is
// selected, so the text goes into a field that is there only during the copy.
function copy_text_with_copy_command(text: string): boolean {
  const focused_before = document.activeElement;
  const copy_field = document.createElement("textarea");
  copy_field.readOnly = true; // no on-screen keyboard on the tablet
  copy_field.value = text;
  copy_field.style.position = "fixed"; // focusing it must not scroll the page
  copy_field.style.top = "0";
  copy_field.style.opacity = "0";
  document.body.append(copy_field);
  copy_field.focus();
  copy_field.setSelectionRange(0, text.length);
  const is_copied = document.execCommand("copy");
  copy_field.remove();
  if (focused_before instanceof HTMLElement) focused_before.focus();
  if (!is_copied) console.error("copy to clipboard: the copy command failed");
  return is_copied;
}
