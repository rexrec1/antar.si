// The tool column of the 3D view (ui/MapControls.tsx). Where it has too little room (a short window, the build bar of edit
// mode) most of its buttons are in the list behind "More".

/** Presses the button whose title starts with this */
export async function pressTool(p, title) {
  const button = p.locator(`button[title^="${title}"]`).first()
  const listed = !(await button.isVisible())
  if (listed) await p.click('#tools-more')
  await button.click()
  if (listed && (await p.isVisible('#tools-list'))) await p.click('#tools-more')
}
