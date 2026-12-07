// Index trigger and grip are the same pointer. A tap on a unit, building, or
// rally flag selects. A tap on open ground is that hand's order (left
// force-move, right attack-move). A sweep lassoes. Either finger does it.

/** Whether either pointer button is held on this XR input source. */
export function questSelectHeld(src) {
  if (!src) return false;
  return !!(
    src.gamepad?.buttons?.[0]?.pressed
    || src.gamepad?.buttons?.[1]?.pressed
    || src.squeezing
  );
}

/** Edge on the trigger or the grip. */
export function questActionDown(d) {
  return !!(d.trigger || d.grip);
}

export function questActionHeld(held) {
  return !!(held.trigger || held.grip);
}

export function questActionUp(u) {
  return !!(u.trigger || u.grip);
}

/** True on the frame the last of the two pointer buttons lets go. */
export function questPointerReleased(up, held) {
  return questActionUp(up) && !questActionHeld(held);
}

/** Both pointer buttons down: the old select-plus-action chord (additive group). */
export function questPointerChord(held) {
  return !!(held?.trigger && held?.grip);
}

export function questSelectDown(d) {
  return questActionDown(d);
}

export function questSelectHeldPad(held) {
  return questActionHeld(held);
}
