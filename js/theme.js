// Dark mode for the writing pages and the desk. Follows the device's setting until the button is used, then
// remembers that choice in this browser. Loaded in the <head>, so a dark page never flashes white first.
{
  const system = matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;

  // Some browsers block storage. The button still works then, but the choice isn't remembered.
  const readChoice = () => {
    try {
      return localStorage.getItem("theme");
    } catch {
      return null;
    }
  };
  const saveChoice = (theme) => {
    try {
      localStorage.setItem("theme", theme);
    } catch {}
  };

  const apply = (theme) => {
    root.dataset.theme = theme; // writing.css has the colours for "dark"
    const button = document.getElementById("theme");
    if (!button) return; // the page is still loading
    button.textContent = theme === "dark" ? "Light mode" : "Dark mode";
    button.hidden = false;
  };
  const applyCurrent = () => apply(readChoice() ?? (system.matches ? "dark" : "light"));

  applyCurrent();
  system.addEventListener("change", applyCurrent);
  window.addEventListener("storage", applyCurrent); // the button was used in another tab
  document.addEventListener("DOMContentLoaded", () => {
    applyCurrent();
    document.getElementById("theme").addEventListener("click", () => {
      const next = root.dataset.theme === "dark" ? "light" : "dark";
      saveChoice(next);
      apply(next);
    });
  });
}
