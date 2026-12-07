try {
  var storedScheme = localStorage.getItem('color-scheme');
  if (storedScheme === 'light' || storedScheme === 'dark') {
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.content = storedScheme;
  }
} catch (e) {}
