// Waits until the page says yes, also when its answer takes a moment (most test hooks are promises). p.waitForFunction goes on
// at once then: it takes the promise itself for a yes.
export async function untilPage(p, fn, arg, { timeout = 60_000 } = {}) {
  for (const end = Date.now() + timeout; ; await p.waitForTimeout(100)) {
    const got = await p.evaluate(fn, arg)
    if (got) return got
    if (Date.now() > end) throw new Error(`Not within ${timeout / 1000} s: ${fn}`)
  }
}
