const HERE = new Set(['localhost', '127.0.0.1', '[::1]'])

const system = agent => /iPhone|iPod/.test(agent) ? 'iphone' : /Android/.test(agent) ? 'android' : 'other'

/** Where the page is open: on another machine than its server's, on which phone, and whether from its own icon. */
export const visitor = () => ({
  far: !HERE.has(location.hostname),
  system: system(navigator.userAgent),
  kept: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches,
})
