/**
 * Lightweight native-feel haptics for mobile PWAs.
 * - On iOS 17.4+/18+ Safari & standalone PWAs, synchronously toggling a hidden
 *   `<input type="checkbox" switch>` via its `<label>` fires a crisp Taptic Engine tap.
 * - On Android / browsers with Vibration API, falls back to a short 10ms pulse.
 * - No-op on fine-pointer desktop devices.
 */

let switchLabel: HTMLLabelElement | null = null;
let coarseQuery: MediaQueryList | null = null;

function isCoarsePointer(): boolean {
  if (typeof window === "undefined") return false;
  if (!coarseQuery && typeof window.matchMedia === "function") {
    coarseQuery = window.matchMedia("(pointer: coarse)");
  }
  return Boolean(coarseQuery?.matches);
}

function ensureIosSwitch(): HTMLLabelElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  if (switchLabel && switchLabel.isConnected) return switchLabel;

  const id = "bodo-haptic-switch";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.id = id;
  input.setAttribute("switch", "");
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");
  input.style.cssText =
    "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";

  const label = document.createElement("label");
  label.htmlFor = id;
  label.setAttribute("aria-hidden", "true");
  label.style.cssText =
    "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";

  document.body.appendChild(input);
  document.body.appendChild(label);
  switchLabel = label;
  return label;
}

export function haptic(kind: "light" | "medium" = "light"): void {
  if (!isCoarsePointer()) return;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(kind === "medium" ? 16 : 10);
      return;
    }
    const label = ensureIosSwitch();
    label?.click();
  } catch {
    // Non-fatal
  }
}
