// Runs before the page is drawn, so a dark theme does not flash white first.
// It only reads the saved choice; the theme store (src/stores/theme.ts) takes over.
(function () {
  try {
    var saved = localStorage.getItem('bookpadel.theme');
    var dark = saved === 'dark' || (saved !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch (error) {
    document.documentElement.dataset.theme = 'light';
  }
})();
