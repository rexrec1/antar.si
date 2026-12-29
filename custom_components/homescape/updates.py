"""A newer app while Home Assistant runs: which one is published, and its way into use without a restart.

The app is only files for the browser, so a newer one can take over at any time. The page asks (src/ha/appUpdate.ts): the
published version is looked up a few times a day while somebody has the app open, and downloaded only when an administrator
wants it. The integration itself is updated by the Marketplace; an app that needs a newer one says so in its version.json.
"""

import asyncio
from datetime import datetime, timedelta
import logging
import re
from typing import Any

from aiohttp import ClientError, ClientTimeout

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util import dt as dt_util
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN, NAME, PACKAGES_URL
from .files import AppFiles, DownloadError
from .package import is_older

_LOGGER = logging.getLogger(__name__)

TIMEOUT = ClientTimeout(total=30)
# How often to look by itself, and how soon again when that did not work
EVERY = timedelta(hours=6)
AGAIN = timedelta(hours=1)


class Updates:
    """The newest version that is published, and how far its download is."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, files: AppFiles) -> None:
        """Start without knowing anything."""
        self._hass = hass
        self._entry = entry
        self._files = files
        self._lock = asyncio.Lock()
        self._next: datetime | None = None
        self._latest: str | None = None
        self._size: int | None = None
        # The oldest integration that the newest app works with
        self._needs: str | None = None
        self._checked: datetime | None = None
        self._error: str | None = None
        # From 0 to 1 while a version is downloaded
        self._progress: float | None = None

    @callback
    def status(self, admin: bool) -> dict[str, Any]:
        """Return what the page shows about it."""
        return {
            "version": self._files.version,
            "latest": self._latest,
            "size": self._size,
            "checked": self._checked.isoformat() if self._checked else None,
            "error": self._error,
            "progress": self._progress,
            "blocked": self._blocked() or (None if admin else "user"),
        }

    def _blocked(self) -> str | None:
        """Return why the page cannot update the app, None when it can."""
        if self._files.own:
            return "own"
        if self._needs and is_older(self._files.wanted, self._needs):
            return "integration"
        return None

    async def async_look(self, now: bool = False) -> None:
        """Look up the newest version; without somebody who wants to know it now only every few hours."""
        async with self._lock:
            if not now and self._next and dt_util.utcnow() < self._next:
                return
            try:
                self._read(await self._async_published())
            except (ClientError, TimeoutError, ValueError) as error:
                self._error = str(error) or type(error).__name__
                self._next = dt_util.utcnow() + AGAIN
                _LOGGER.debug("The newest version of %s could not be looked up: %s", NAME, self._error)
            else:
                self._error = None
                self._checked = dt_util.utcnow()
                self._next = self._checked + EVERY

    async def _async_published(self) -> Any:
        """Return what the project says about its newest release."""
        session = async_get_clientsession(self._hass)
        async with session.get(f"{PACKAGES_URL}/version.json", timeout=TIMEOUT) as response:
            response.raise_for_status()
            return await response.json(content_type=None)

    @callback
    def _read(self, published: Any) -> None:
        """Take over a version.json. The version becomes a part of an address: numbers and dots, nothing else."""

        def number(key: str) -> str | None:
            value = published.get(key) if isinstance(published, dict) else None
            return value if isinstance(value, str) and re.fullmatch(r"\d+(\.\d+)+", value) else None

        if (latest := number("version")) is None:
            raise ValueError(f"{PACKAGES_URL}/version.json names no version")
        size = published.get("size")
        self._latest, self._needs = latest, number("integration")
        self._size = size if isinstance(size, int) and size > 0 else None

    @callback
    def async_install(self) -> bool:
        """Start the download of the newest version, unless it is under way; False when the page cannot do that."""
        if self._latest is None or self._blocked():
            return False
        if self._progress is None:
            self._progress, self._error = 0.0, None
            self._entry.async_create_background_task(self._hass, self._async_install(self._latest), "homescape_app_update")
        return True

    async def _async_install(self, version: str) -> None:
        """Download a version, which the browser gets from then on."""

        @callback
        def progress(part: float) -> None:
            self._progress = part

        try:
            await self._files.async_update(version, progress)
        except DownloadError as error:
            self._error = str(error)
            _LOGGER.warning("%s %s could not be downloaded: %s", NAME, version, error)
        finally:
            self._progress = None


DATA_UPDATES: HassKey[Updates] = HassKey(f"{DOMAIN}_updates")


@callback
def async_start_updates(hass: HomeAssistant, entry: ConfigEntry, files: AppFiles) -> None:
    """Answer the questions of the page while the integration is loaded."""
    hass.data[DATA_UPDATES] = Updates(hass, entry, files)

    @callback
    def stop() -> None:
        """Know nothing any more once the integration is gone."""
        hass.data.pop(DATA_UPDATES, None)

    entry.async_on_unload(stop)
    for command in (ws_status, ws_look, ws_install):
        websocket_api.async_register_command(hass, command)


@callback
def _answer(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Send how things stand."""
    if (updates := hass.data.get(DATA_UPDATES)) is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, f"{NAME} is not loaded")
        return
    connection.send_result(msg["id"], updates.status(connection.user.is_admin))


@websocket_api.websocket_command({"type": "homescape/update"})
@websocket_api.async_response
async def ws_status(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """How things stand; looks up the newest version when that was some hours ago."""
    if updates := hass.data.get(DATA_UPDATES):
        await updates.async_look()
    _answer(hass, connection, msg)


@websocket_api.websocket_command({"type": "homescape/update/check"})
@websocket_api.async_response
async def ws_look(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Looks up the newest version right away."""
    if updates := hass.data.get(DATA_UPDATES):
        await updates.async_look(now=True)
    _answer(hass, connection, msg)


@websocket_api.websocket_command({"type": "homescape/update/install"})
@websocket_api.require_admin
@callback
def ws_install(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Starts the download of the newest version; how far it is stands in the next answers."""
    if (updates := hass.data.get(DATA_UPDATES)) and not updates.async_install():
        connection.send_error(msg["id"], websocket_api.ERR_NOT_SUPPORTED, "There is no version that can be installed from here")
        return
    _answer(hass, connection, msg)
