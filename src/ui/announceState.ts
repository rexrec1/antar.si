import { useMemo } from 'react'
import { create } from 'zustand'
import { type Speaker, speakersOf } from '@/ha/announce'
import { homeMark } from '@/ha/demoSource'
import { keep, ofDomain, sameRecords } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry } from '@/ha/types'
import type { ItemKind } from '@/model/types'
import { useItemOf } from './useHome'

/*
 * The message for everyone at home (ui/AnnounceDialog.tsx): whether its window is open, on which speakers it is spoken and
 * what was said last. The choice belongs to this device: the tablet in the hall may speak everywhere, a phone in one room.
 */

const KEY = 'homescape-announce'
/** So many of the last messages are offered again */
const LAST = 4

interface AnnounceState {
  open: boolean
  /** Picked speakers; null: nobody has picked yet, all that are no televisions */
  picked: string[] | null
  /** Own messages, newest first */
  said: string[]
}

function read(): Pick<AnnounceState, 'picked' | 'said'> {
  const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null)
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { picked?: unknown; said?: unknown }
    return { picked: texts(v?.picked), said: (texts(v?.said) ?? []).slice(0, LAST) }
  } catch {
    return { picked: null, said: [] }
  }
}

export const useAnnounce = create<AnnounceState>(() => ({ open: false, ...read() }))

const save = () => {
  const { picked, said } = useAnnounce.getState()
  try {
    localStorage.setItem(KEY, JSON.stringify({ picked, said }))
  } catch {
    /* storage unavailable */
  }
}

export const pickSpeakers = (picked: string[]) => {
  useAnnounce.setState({ picked })
  save()
}
export const rememberSaid = (text: string) => {
  useAnnounce.setState({ said: [text, ...useAnnounce.getState().said.filter((x) => x !== text)].slice(0, LAST) })
  save()
}

/** Things with a picture or a record: they speak only when they are picked */
const NO_SPEAKER: ItemKind[] = ['tv', 'projector', 'laserProjector', 'streamingBox', 'console', 'avReceiver', 'turntable', 'arcade']

/** A player says something new every few seconds while it plays: who can speak stays the same */
const foundOf = keep((entities: Entities, registry: HaRegistry | null) => [registry, homeMark(), ...['assist_satellite', 'notify', 'media_player', 'tts'].map((d) => ofDomain(entities, d))], speakersOf, sameRecords)

/** Everything that can speak at home, and what of it does */
export function useSpeakers(): { all: Speaker[]; on: string[] } {
  const found = useHa((s) => foundOf(s.entities, s.registry))
  const picked = useAnnounce((s) => s.picked)
  const places = useItemOf()
  return useMemo(() => {
    const speaks = (s: Speaker) => !s.screen && !NO_SPEAKER.includes(places.get(s.id)?.item.kind ?? 'speaker')
    const speakers = found.filter(speaks).map((s) => s.id)
    const all = [...found.filter(speaks), ...found.filter((s) => !speaks(s))]
    const ids = all.map((s) => s.id)
    const mine = picked?.filter((id) => ids.includes(id))
    // None is a choice too; but when all that were picked are gone, it starts anew
    return { all, on: mine && (mine.length || !picked?.length) ? mine : speakers.length ? speakers : ids }
  }, [found, picked, places])
}
