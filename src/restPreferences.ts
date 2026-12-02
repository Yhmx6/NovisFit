import { companionStyles, type CompanionStyle } from "./restCompanion.ts";

const styleKey = "novisfit.rest.style";
const changeEvent = "novisfit-rest-change";
let volatileStyle: CompanionStyle | undefined;

export function subscribeRestPreferences(notify: () => void) {
  function changed(event: StorageEvent) {
    if (event.key === null || event.key === styleKey) notify();
  }
  window.addEventListener("storage", changed);
  window.addEventListener(changeEvent, notify);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(changeEvent, notify);
  };
}

export function readCompanionStyle(): CompanionStyle {
  if (volatileStyle) return volatileStyle;
  try {
    const value = window.localStorage.getItem(styleKey);
    if (value && Object.hasOwn(companionStyles, value))
      return value as CompanionStyle;
  } catch {
    /* 隐私模式下仍可使用本页偏好。 */
  }
  return "encouraging";
}

export function setCompanionStyle(style: CompanionStyle) {
  try {
    window.localStorage.setItem(styleKey, style);
    volatileStyle = undefined;
  } catch {
    volatileStyle = style;
  }
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(changeEvent));
}

export function resetRestPreferences() {
  volatileStyle = undefined;
  try {
    if (typeof window !== "undefined") window.localStorage.removeItem(styleKey);
  } catch {
    /* 当前页的内存偏好已恢复默认。 */
  }
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(changeEvent));
}
