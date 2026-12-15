"use client";

import { useCallback, useSyncExternalStore } from "react";
import { MoonIcon, SunIcon } from "./ui/Icons";

export type Theme = "light" | "dark";

const STORAGE_KEY = "bastion-theme";
const CHANGE_EVENT = "bastion-theme-change";

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The DOM attribute is the source of truth — an inline script in layout.tsx sets it before paint. */
function readTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

function serverTheme(): Theme {
  return "light";
}

function applyTheme(next: Theme) {
  const root = document.documentElement;
  root.setAttribute("data-theme", next);
  root.style.colorScheme = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Private mode or blocked storage: the choice still holds for this page.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * Light is the product default; dark is a first-class alternate. The choice is stored
 * under `bastion-theme` and re-applied before first paint, so a reload never flashes.
 */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, readTheme, serverTheme);
  const set = useCallback((next: Theme) => applyTheme(next), []);

  return (
    <div className="theme-toggle" role="group" aria-label="Colour theme">
      <button
        type="button"
        aria-pressed={theme === "light"}
        aria-label="Light theme"
        title="Light theme"
        onClick={() => set("light")}
      >
        <SunIcon />
      </button>
      <button
        type="button"
        aria-pressed={theme === "dark"}
        aria-label="Dark theme"
        title="Dark theme"
        onClick={() => set("dark")}
      >
        <MoonIcon />
      </button>
    </div>
  );
}
