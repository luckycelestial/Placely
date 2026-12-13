"use client";

import { useEffect } from "react";

export function ThemeSync() {
  useEffect(() => {
    try {
      const html = document.documentElement;
      html.classList.remove(
        "design-geometric",
        "design-hp",
        "design-sece",
        "design-executive",
        "theme-modern",
        "theme-technical",
        "theme-rubik",
        "theme-cambria"
      );
      html.classList.add("theme-default");
      const savedTheme = localStorage.getItem("placely_theme");
      html.dataset.theme = savedTheme === "red" ? "red" : "facebook";
      const savedMode = localStorage.getItem("placely_mode");
      const isDark =
        savedMode === "dark" ||
        (savedMode !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      html.dataset.mode = isDark ? "dark" : "light";
      html.classList.toggle("dark", isDark);
      localStorage.removeItem("careerbridge-design");
      localStorage.removeItem("careerbridge-theme");
    } catch {
      // Ignore localStorage unavailable errors
    }
  }, []);

  return null;
}
