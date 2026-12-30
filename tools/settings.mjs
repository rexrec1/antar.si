// Steps in the settings window (ui/SettingsDialog.tsx) that several checks need

/** Opens the settings on a page: 'tablet', 'look', 'sound' or 'home' */
export async function openSettings(p, page) {
  if (!(await p.locator('#settings').isVisible())) {
    const wide = await p.locator('#settings-open').isVisible()
    // On a phone they stand in the three-dot menu
    if (!wide && !(await p.locator('#settings-open-mobile').isVisible())) await p.click('header button[title="More"]')
    await p.click(wide ? '#settings-open' : '#settings-open-mobile')
  }
  await p.click(`[data-settings-page="${page}"]`)
}

/** Picture quality: 'auto', 'high', 'standard' or 'lite' */
export async function pickQuality(p, quality) {
  await openSettings(p, 'look')
  await p.click(`#settings [role="group"][aria-label="Picture quality"] [data-segment="${quality}"]`)
  await p.click('#settings-close')
}
