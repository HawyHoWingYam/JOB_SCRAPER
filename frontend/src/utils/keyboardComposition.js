// React keyboard events expose composition state on their native event.
// IME boundary keydowns can report isComposing=false but still use keyCode229.
export function isComposingKeyEvent(event) {
  const nativeEvent = event.nativeEvent || event;
  return nativeEvent.isComposing || nativeEvent.keyCode === 229;
}
