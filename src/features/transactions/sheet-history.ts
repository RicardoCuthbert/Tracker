/** The phone's Back button closes the open entry sheet instead of leaving the page. Each open sheet owns one history entry on the same URL. */
type Sheet = { close: () => boolean };
const sheets: Sheet[] = [];
let leaving = 0;
let ignoring = false;

// Not the patched instance method: the router must not see these entries, the page behind the sheet never changes.
const push = () => History.prototype.pushState.call(window.history, window.history.state, '');

function onBack(event: PopStateEvent) {
  if (!ignoring && !sheets.length) return;
  event.stopImmediatePropagation();
  if (ignoring) { ignoring = false; return; }
  // A sheet that is saving stays open and takes its entry back.
  if (sheets.at(-1)!.close()) sheets.pop(); else push();
}

/** `close` returns false to refuse. Call the result when the sheet closes any other way. */
export function openSheet(close: () => boolean) {
  const sheet = { close };
  if (!sheets.length) window.addEventListener('popstate', onBack, true);
  sheets.push(sheet); push();
  return () => {
    const index = sheets.indexOf(sheet);
    if (index < 0) return;
    sheets.splice(index, 1);
    // Nested sheets can close together; leave their entries in one step.
    if (leaving++ === 0) queueMicrotask(() => { ignoring = true; window.history.go(-leaving); leaving = 0; });
  };
}
