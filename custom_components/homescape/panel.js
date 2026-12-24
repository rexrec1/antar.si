/*
 * The page "Moj dom 3D" in Home Assistant's sidebar: the app in a frame that fills it. The app belongs to the same address, so
 * it uses the connection of the page around it (src/ha/embed.ts). Where the sidebar is out of sight (phones, upright tablets,
 * a sidebar somebody hides), a bar with the menu button stands above the app: without it there would be no way back.
 */
const STYLE = `
  :host { --around: calc(var(--safe-area-inset-top, 0px) + var(--safe-area-inset-bottom, 0px)); display: flex; flex-direction: column;
    height: calc(100vh - var(--around)); height: calc(100dvh - var(--around)); background: var(--primary-background-color) }
  header { display: flex; align-items: center; flex: none; height: 48px; padding: 0 4px; font: 500 17px var(--ha-font-family-body, Roboto, sans-serif);
    color: var(--app-header-text-color, var(--text-primary-color)); background: var(--app-header-background-color, var(--primary-color)) }
  header[hidden] { display: none }
  button { display: grid; place-items: center; width: 48px; height: 48px; padding: 0; border: 0; border-radius: 50%; color: inherit; background: none; cursor: pointer }
  button:focus-visible { outline: 2px solid currentColor; outline-offset: -6px }
  svg { width: 24px; height: 24px; fill: currentColor }
  iframe { flex: 1; width: 100%; min-height: 0; border: 0; display: block }
`

class HomescapePanel extends HTMLElement {
  #hass
  #narrow = false
  #bar
  #menu

  constructor() {
    super()
    const root = this.attachShadow({ mode: 'open' })
    // Material Design icon "menu"
    root.innerHTML = `<style>${STYLE}</style><header hidden><button type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z"/></svg></button><span></span></header>`
    this.#bar = root.querySelector('header')
    this.#menu = root.querySelector('button')
    this.#menu.addEventListener('click', () => this.dispatchEvent(new CustomEvent('hass-toggle-menu', { bubbles: true, composed: true, detail: {} })))
  }

  set hass(hass) {
    this.#hass = hass
    this.#draw()
  }

  set narrow(narrow) {
    this.#narrow = narrow
    this.#draw()
  }

  set panel(panel) {
    if (this.shadowRoot.querySelector('iframe')) return
    const frame = document.createElement('iframe')
    frame.title = panel.title
    frame.allow = 'autoplay; fullscreen; screen-wake-lock'
    frame.src = panel.config.url
    this.shadowRoot.querySelector('span').textContent = panel.title
    this.shadowRoot.append(frame)
  }

  #draw() {
    this.#bar.hidden = Boolean(this.#hass?.kioskMode) || (!this.#narrow && this.#hass?.dockedSidebar !== 'always_hidden')
    this.#menu.title = this.#hass?.localize?.('ui.sidebar.sidebar_toggle') ?? ''
  }
}

if (!customElements.get('homescape-panel')) customElements.define('homescape-panel', HomescapePanel)
