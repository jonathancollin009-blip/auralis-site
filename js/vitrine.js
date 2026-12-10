(() => {
  const menu = document.querySelector('.menu');
  const nav = document.getElementById('primary');
  function showMenu(show) {
    nav.classList.toggle('open', show);
    menu.setAttribute('aria-expanded', String(show));
  }
  menu.addEventListener('click', () => showMenu(menu.getAttribute('aria-expanded') === 'false'));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('open')) {
      showMenu(false);
      menu.focus();
    }
  });
  const languages = document.querySelectorAll('[data-lang]');
  const appPreview = document.getElementById('app-preview');
  function syncLanguage() {
    if (appPreview) {
      const lang = document.documentElement.lang;
      appPreview.src = '/images/ecoutes-app-' + lang + '.webp';
      appPreview.alt = appPreview.getAttribute('data-alt-' + lang);
    }
    for (const button of languages) {
      button.setAttribute('aria-pressed', String(button.dataset.lang === document.documentElement.lang));
    }
  }
  for (const button of languages) {
    button.addEventListener('click', () => {
      setLang(button.dataset.lang);
      syncLanguage();
    });
  }
  syncLanguage();

  // Preserve bookmarks from the original single-page site.
  const destinations = {concept:'generateur', modes:'generateur', prix:'generateur', galerie:'generateur',
    web:'application', methode:'methode', frequences:'methode'};
  function followOldBookmark() {
    const hash = location.hash;
    const page = destinations[hash.slice(1)];
    if (page && !document.getElementById(hash.slice(1))) location.replace('/' + page + hash);
  }
  followOldBookmark();
  window.addEventListener('hashchange', followOldBookmark);
})();
