/** After a save that was refused: the first field that says why, in view and focused (a dialog first, else the page) */
export const showFirstError = () => requestAnimationFrame(() => {
  const scope = document.querySelector(".dialog, .qa") || document;
  const el = scope.querySelector('[aria-invalid="true"], [role="alert"]');
  if (!el) return;
  el.scrollIntoView({ block: "center" });
  (el.matches("input, select, textarea") ? el : el.closest("form")?.querySelector("input, select, textarea") || el).focus?.({ preventScroll: true });
});
