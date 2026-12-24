import type { Auth, Connection } from 'home-assistant-js-websocket'

/*
 * Running inside Home Assistant. Moj dom 3D can live in Home Assistant's sidebar in three ways (docs/home-assistant.md): as an
 * integration (custom_components/homescape), as an app with an ingress panel, or as a Webpage dashboard pointing at the built
 * files in /config/www/homescape. All of them load the app in a same-origin iframe of the Home Assistant frontend, so the app
 * reuses the frontend's own authenticated connection (window.parent.hassConnection): no second login and no token stored by the
 * app. When the built files are opened from Home Assistant's address without the frontend around them, the app signs in through
 * Home Assistant's own login page at that address.
 */

interface HostWindow extends Window {
  hassConnection?: Promise<{ auth: Auth; conn: Connection }>
}

/** The Home Assistant frontend's connection when Moj dom 3D is shown inside it, else null */
export function hostConnection(): Promise<{ auth: Auth; conn: Connection }> | null {
  try {
    if (window.parent === window) return null
    return (window.parent as HostWindow).hassConnection ?? null
  } catch {
    // A cross-origin parent (for example another site embedding Moj dom 3D) is not Home Assistant
    return null
  }
}

/** Moj dom 3D is served by Home Assistant itself (the integration, /local/..., an app's ingress path or HACS files) */
export const servedByHomeAssistant = () => /^\/(local|api\/hassio_ingress|hacsfiles|homescape_files)\//.test(location.pathname)
