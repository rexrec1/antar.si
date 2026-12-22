// Steps in the settings window (ui/SettingsDialog.tsx) that several checks need

/** Opens the settings on a page: 'tablet', 'look', 'sound' or 'home' */
export async function openSettings(p, page) {
  if (!(await p.locator('#settings').isVisible())) await p.click((await p.locator('#settings-open').isVisible()) ? '#settings-open' : '#settings-open-mobile')
  await p.click(`[data-settings-page="${page}"]`)
}

/** Picture quality: 'auto', 'high', 'standard' or 'lite' */
export async function pickQuality(p, quality) {
  await openSettings(p, 'look')
  await p.click(`#settings [role="group"][aria-label="Picture quality"] [data-segment="${quality}"]`)
  await p.click('#settings-close')
}
