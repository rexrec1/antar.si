import { ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import { useRinging } from '@/ha/timers'
import { COUNTDOWN, inSeason, isEve, SHOW, showYear, toMidnight } from '@/model/festive'
import { useLayout } from '@/model/layoutStore'
import { useView } from '@/scene/camera'
import { useSeason } from '@/scene/useFestive'
import { floorPlanWorkspaceActive } from '@/model/floorPlanActive'
import { useCameras } from './cameraState'
import { goHome, wake } from './idle'
import { usePanel } from './panelState'
import { saidGoodNight, useRoutine } from './routine'
import { useSaver } from './saverState'
import { useSettings } from './settingsState'
import { isWall, useTablet } from './tablet'
import { useYearEnd } from './yearEndState'

/*
 * The turn of the year (model/festive.ts): the last seconds are counted on the screen, at midnight fireworks go up over the
 * 3D home (scene/Fireworks.tsx). A tablet on the wall wakes up for it and shows the whole home, unless the home sleeps
 * ("Good night" or the alarm set to night). Somebody who is in the middle of something only gets the greeting. Without
 * festive lights (switched off in the house's exterior) nothing of this happens. A rehearsal is possible at any time.
 */

/** Before midnight the tablet wakes up this long (s); the greeting stays this long after it */
const WAKE = 30
const GREETING = 14
/** A rehearsal (s) */
const REHEARSAL = 45

/** Test: moves the clock of the turn of the year (ms) */
let shift = 0
export const yearNow = () => Date.now() + shift

const wanted = () => useLayout.getState().layout?.look?.festive !== 'off'
const asleep = (now: number) => ofDomain(useHa.getState().entities, 'alarm_control_panel').some((e) => e.state === 'armed_night') || saidGoodNight(useRoutine.getState().slept, now)
/** Whether the whole home is on the screen and nobody is busy with something else */
function free() {
  const L = useLayout.getState()
  const V = useView.getState()
  return L.mode === 'view' && !L.selection && !V.dashboard && !V.plan && (V.fps || V.focus.kind === 'house') && !useCameras.getState().view && !floorPlanWorkspaceActive()
}

/** Whether the panel on the right was open: it makes room for the show (not remembered: after a reload it is as before) */
let panel = false
/** Somebody touched the screen: the interface stays, the fireworks go on behind it */
let touched = false

/** The interface fades out and the camera goes down in front of the house: the sky above it is free */
function cinema() {
  if (touched || useView.getState().fps || useYearEnd.getState().cinema) return
  panel = usePanel.getState().open
  if (panel) usePanel.setState({ open: false })
  useYearEnd.setState({ cinema: true })
  useView.getState().setHeat(null)
  useView.getState().request({ kind: 'house', sky: true })
}
/** The interface and the usual view are back */
export function endCinema(byTouch = false) {
  if (byTouch) touched = true
  if (!useYearEnd.getState().cinema) return
  if (panel) usePanel.setState({ open: true })
  useYearEnd.setState({ cinema: false })
  const { focus, request } = useView.getState()
  if (focus.kind === 'house' && focus.sky) request({ kind: 'house' })
}

/** Fireworks for so many seconds; the first one writes the year */
export function startShow(year: number, seconds: number) {
  cinema()
  const now = performance.now()
  useSeason.setState({ show: { from: now, to: now + seconds * 1000, year } })
}
export function stopShow() {
  useSeason.setState({ show: null })
  useYearEnd.setState({ left: null })
}
/** Fireworks now, over the whole home */
export function rehearse() {
  useSettings.getState().close()
  touched = false
  if (!useView.getState().fps) {
    goHome()
    useView.getState().setDashboard(false)
  }
  startShow(showYear(yearNow()), REHEARSAL)
}

let timer: ReturnType<typeof setTimeout> | undefined
let woken = 0
let begun = 0
function look() {
  clearTimeout(timer)
  const now = yearNow()
  // Automated browsers see the same house all year round, unless a test moves the clock
  const season = navigator.webdriver && !shift ? useSeason.getState().season : inSeason(now)
  if (useSeason.getState().season !== season) useSeason.setState({ season })
  const { left, year } = toMidnight(now)
  const eve = isEve(now) && wanted() && (!navigator.webdriver || shift !== 0)
  const s = useYearEnd.getState()
  const minute = Math.floor(now / 60_000) * 60_000
  if (s.eve !== eve || s.year !== year || (eve && s.now !== minute)) useYearEnd.setState({ eve, year, now: minute })
  if (wanted() && left <= WAKE && left > -SHOW) {
    const up = !document.hidden && !asleep(now)
    // A tablet on the wall gets ready: the clock goes away, the whole home comes back
    if (up && left > 0 && woken !== year && isWall(useTablet.getState()) && useLayout.getState().mode === 'view') {
      woken = year
      wake()
      goHome()
      useView.getState().setDashboard(false)
    }
    const covered = useSaver.getState().on && !useSaver.getState().leaving
    if (left > COUNTDOWN) touched = false
    else if (left > 0 && up && !covered && free()) cinema()
    if (up && !covered && left > -GREETING) useYearEnd.setState({ left: Math.ceil(left) })
    else if (s.left !== null) useYearEnd.setState({ left: null })
    // Whoever opens the app a little later still sees the rest
    if (up && !covered && left <= 0 && begun !== year && free()) {
      begun = year
      startShow(year, SHOW + left)
    }
  } else if (s.left !== null) useYearEnd.setState({ left: null })
  const wait = left > WAKE + 60 ? Math.min(30_000, (left - WAKE - 30) * 1000) : left > COUNTDOWN + 1 ? 1000 : left > -SHOW ? 1000 - (((now % 1000) + 1000) % 1000) + 5 : 30_000
  timer = setTimeout(look, wait)
}

/** Starts watching the calendar; returns the function that ends it (App) */
export function startYearEnd() {
  look()
  const off = [
    useSeason.subscribe((s, p) => {
      if (!s.show && p.show) endCinema()
    }),
    // Someone rings, a timer runs out, the alarm sounds: all of that belongs on the screen
    useCameras.subscribe((s) => {
      if (s.view) endCinema()
    }),
    useRinging.subscribe((s) => {
      if (s.ids.length) endCinema()
    }),
    useHa.subscribe((s, p) => {
      if (useYearEnd.getState().cinema && s.entities !== p.entities && ofDomain(s.entities, 'alarm_control_panel').some((e) => e.state === 'triggered')) endCinema()
    }),
  ]
  return () => {
    clearTimeout(timer)
    off.forEach((f) => f())
  }
}
/** Test hook: as if midnight were so many seconds away (negative: the new year has begun) */
export function midnightIn(seconds: number) {
  shift = toMidnight(Date.now()).left * 1000 - seconds * 1000
  woken = begun = 0
  look()
}
