/* Runs in <head>, before the first paint: picks the view and the motion setting from the address, and holds the
   welcome layer until its entrance starts (shared.js), so the page never paints whole and then jumps back. */
(() => {
  const html = document.documentElement;
  const params = new URLSearchParams(location.search);
  html.classList.add('js');
  if (params.get('view') === 'web') html.classList.add('web');
  if (params.get('reduced') === '1') html.classList.add('reduce');
  if (params.get('shot') === '1') html.classList.add('shot'); // screenshots: no mockup toolbar
})();
