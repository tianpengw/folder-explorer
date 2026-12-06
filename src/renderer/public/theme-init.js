(function () {
  try {
    var preference = 'system'
    var raw = window.localStorage.getItem('fe.workspace.v1')
    if (raw) {
      var parsed = JSON.parse(raw)
      if (parsed && (parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system')) {
        preference = parsed.theme
      }
    }
    var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    var resolved = preference === 'system' ? (dark ? 'dark' : 'light') : preference
    document.documentElement.dataset.theme = resolved
    document.documentElement.style.colorScheme = resolved
  } catch (error) {
    document.documentElement.dataset.theme = 'light'
  }
})()
