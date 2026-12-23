import { useEffect, useState } from 'react'

/** Addresses look like #/trades/calculator, so views can be linked to and the back button works. */
const part = (i: number) => location.hash.split('/')[i] ?? ''
export const currentTab = () => part(1)

/** The part of the address after the tab, limited to known views. The first is the default. */
export function useView<T extends string>(tab: string, options: readonly (readonly [T, string])[]): [T, (v: T) => void] {
  const read = () => (part(1) === tab ? options.find(([id]) => id === part(2))?.[0] : undefined) ?? options[0]![0]
  const [view, setView] = useState<T>(read)
  useEffect(() => {
    const onHash = () => { if (part(1) === tab) setView(read()) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  })
  return [view, (v) => { location.hash = `#/${tab}/${v}` }]
}
