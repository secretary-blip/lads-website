/* Light or dark, before the first thing is painted. Loaded in the head and on
   its own, because pages with a strict content policy run no inline script. */
try {
  var saved = localStorage.getItem("lads-theme");
  if (saved) document.documentElement.setAttribute("data-theme", saved);
} catch (e) { /* private window */ }
