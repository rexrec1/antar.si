"""Moj dom 3D in the sidebar of Home Assistant.

For every installation without apps (Container, Core, a tablet that runs Home Assistant itself), and for whoever installs it
from the Marketplace or HACS. The integration has no entities: it keeps the built files of the app (files.py), hands them out
(view.py), puts a page with them into the sidebar (panel.js) and brings in a newer app when the page asks for it (updates.py).
The app itself runs in the browser, with the login of the person who looks at it.
"""

import shutil

from homeassistant.components import frontend, panel_custom
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryNotReady

from .const import DOMAIN, FILES_URL, ICON, NAME, PANEL_ELEMENT, PANEL_PATH
from .files import AppFiles, DownloadError, async_get_files
from .updates import async_start_updates

type HomescapeConfigEntry = ConfigEntry[AppFiles]


async def async_setup_entry(hass: HomeAssistant, entry: HomescapeConfigEntry) -> bool:
    """Put the app into the sidebar."""
    files = entry.runtime_data = await async_get_files(hass)
    if not files.ready:
        # Added on another computer: the files are not in the backups
        try:
            await files.async_download()
        except DownloadError as error:
            raise ConfigEntryNotReady(
                translation_domain=DOMAIN,
                translation_key="download_failed",
                translation_placeholders={"error": str(error)},
            ) from error

    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_PATH,
        webcomponent_name=PANEL_ELEMENT,
        sidebar_title=NAME,
        sidebar_icon=ICON,
        module_url=f"{FILES_URL}/panel.js?v={files.wanted}",
        config={"url": f"{FILES_URL}/index.html"},
        require_admin=False,
    )

    async_start_updates(hass, entry, files)
    if files.outdated:
        entry.async_create_background_task(hass, files.async_keep_up(), "homescape_update")
    return True


async def async_unload_entry(hass: HomeAssistant, entry: HomescapeConfigEntry) -> bool:
    """Take the app out of the sidebar."""
    frontend.async_remove_panel(hass, PANEL_PATH)
    return True


async def async_remove_entry(hass: HomeAssistant, entry: HomescapeConfigEntry) -> None:
    """Delete the files of the app. The plan of the home belongs to its user in Home Assistant and stays."""
    files = await async_get_files(hass)
    files.version, files.served = None, {}
    await hass.async_add_executor_job(shutil.rmtree, files.cache, True)
