// Keeps the roof off in every page of a check's browser. A roof that is down catches the pointer (src/scene/enterRoom.ts:
// a press opens the room below it), and most checks press what stands inside.
export function roofOff(browser) {
  const open = browser.newContext.bind(browser)
  browser.newContext = async (options) => {
    const context = await open(options)
    await context.addInitScript(() => {
      try {
        if (localStorage.getItem('homescape-roof-v2') == null) localStorage.setItem('homescape-roof-v2', 'off')
      } catch {
        /* a page without storage */
      }
    })
    return context
  }
  return browser
}
