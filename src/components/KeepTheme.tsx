"use client";

import { useLayoutEffect } from "react";

/**
 * On a "not found" page React rebuilds <html> in the browser and drops the theme the script in <head> had set.
 * This puts it back before the page is painted.
 */
export function KeepTheme() {
  useLayoutEffect(() => {
    try {
      const theme = localStorage.getItem("gapr-theme");
      if (theme === "obsidian" || theme === "alpenglow") document.documentElement.dataset.theme = theme;
    } catch {}
  }, []);
  return null;
}
