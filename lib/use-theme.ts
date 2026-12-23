"use client";
/** Borrowed from media-strategy: localStorage, OS preference fallback, `.dark` on <html>. */
import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "doom:theme";
type Theme = "light" | "dark";

export function useTheme() {
  // null until mounted: layout.tsx's inline script already applied the saved theme before paint.
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light"), []);
  useEffect(() => {
    if (theme) document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);
  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next: Theme = t === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {}
      return next;
    });
  }, []);
  return { theme: theme ?? "light", toggleTheme };
}
