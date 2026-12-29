"""The files of the app: the ones that are on the disk, and the way of newer ones to it."""

import asyncio
from collections.abc import Callable
from itertools import chain, repeat
import logging
from pathlib import Path

from aiohttp import ClientError, ClientTimeout

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.loader import async_get_integration
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN, NAME, PACKAGES_URL
from .package import (
    MAX_SIZE,
    PackageError,
    files_in,
    is_older,
    newest,
    tidy,
    unpack,
    version_of,
)
from .view import FilesView

_LOGGER = logging.getLogger(__name__)

HERE = Path(__file__).parent
CHUNK = 256 * 1024
TIMEOUT = ClientTimeout(total=None, connect=30, sock_read=60)
# How long to wait before the next try after an update, in seconds: a package is there a few minutes after its release
TRIES = (0, 60, 300, 900)


class DownloadError(Exception):
    """The files of the app could not be downloaded; the text says why."""


class AppFiles:
    """The files of the newest version of the app that is on this Home Assistant."""

    def __init__(self, hass: HomeAssistant, version: str) -> None:
        """Start without any file."""
        self._hass = hass
        # Not in the folder of the integration, which an update replaces, and not in the backups
        self.cache = Path(hass.config.path(".cache", DOMAIN))
        # The version of the integration: the app must not be older
        self.wanted = version
        self.version: str | None = None
        # A build of one's own lies beside this file: it is never replaced
        self.own = False
        self.served: dict[str, Path] = {}
        self._current: dict[str, Path] = {}
        self._lock = asyncio.Lock()
        # ETags of packages that turned out to be older than what is wanted
        self._older: set[str] = set()

    @property
    def ready(self) -> bool:
        """Return if there is an app to show."""
        return self.version is not None

    @property
    def outdated(self) -> bool:
        """Return if the app has yet to follow an update of the integration."""
        return self.version is None or is_older(self.version, self.wanted)

    async def async_load(self) -> None:
        """Look for the files on the disk: a build of one's own beside this file, else the last download."""
        found = await self._hass.async_add_executor_job(self._find)
        if found is not None:
            self._serve(*found)

    def _find(self) -> tuple[str, dict[str, Path]] | None:
        """Return the version and the files that are on the disk."""
        own = HERE / "www"
        self.own = (own / "index.html").is_file()
        if self.own:
            return version_of(own) or self.wanted, files_in(own)
        if (folder := newest(self.cache)) is None:
            return None
        return folder.name, files_in(folder)

    @callback
    def _serve(self, version: str, files: dict[str, Path]) -> None:
        """Hand out these files from now on.

        The names in assets/ carry a hash of their content. Those of the version before stay available: a page that is
        open still loads parts of itself.
        """
        before = {name: file for name, file in self._current.items() if name.startswith("assets/")}
        self.served = before | files | {"panel.js": HERE / "panel.js"}
        self._current = files
        self.version = version

    async def async_download(self, progress: Callable[[float], None] | None = None) -> None:
        """Download the app: this version of it, or the latest one that is published. Raises DownloadError."""
        async with self._lock:
            if not self.outdated:
                return
            for name in (f"homescape-{self.wanted}", "homescape"):
                found, etag = await self._async_take(name, progress)
                if not self.outdated:
                    return
                if found and etag:
                    self._older.add(etag)
            if not self.ready:
                raise DownloadError(f"{PACKAGES_URL} has no package")

    async def async_update(self, version: str, progress: Callable[[float], None] | None = None) -> None:
        """Download a newer app than the one in use, for an integration that stays as it is (updates.py). Raises DownloadError."""
        async with self._lock:
            if not is_older(self.version or "", version):
                return
            await self._async_take(f"homescape-{version}", progress)
            if is_older(self.version or "", version):
                raise DownloadError(f"{PACKAGES_URL} has no package of version {version}")

    async def _async_take(self, name: str, progress: Callable[[float], None] | None) -> tuple[bool, str | None]:
        """Download a package and use the app in it when it is newer. Returns if there is one, and its ETag."""
        if (package := await self._async_fetch(name, progress)) is None:
            return False, None
        data, etag = package
        try:
            folder, files = await self._hass.async_add_executor_job(self._unpack, data)
        except (PackageError, OSError) as error:
            raise DownloadError(str(error)) from error
        if (before := self.version) is None or is_older(before, folder.name):
            self._serve(folder.name, files)
            _LOGGER.info("%s %s is ready", NAME, folder.name)
            await self._hass.async_add_executor_job(tidy, self.cache, {folder.name, before})
        return True, etag

    def _unpack(self, data: bytes) -> tuple[Path, dict[str, Path]]:
        """Unpack a download and return its folder and its files."""
        folder = unpack(data, self.cache)
        return folder, files_in(folder)

    async def _async_fetch(
        self, name: str, progress: Callable[[float], None] | None
    ) -> tuple[bytes, str | None] | None:
        """Return a package and its ETag, None when it is not there (yet) or known to be too old."""
        url = f"{PACKAGES_URL}/{name}.tar.gz"
        session = async_get_clientsession(self._hass)
        try:
            async with session.get(url, timeout=TIMEOUT) as response:
                if response.status == 404:
                    return None
                response.raise_for_status()
                etag = response.headers.get("ETag")
                if etag in self._older:
                    return None
                size = response.content_length or 0
                data = bytearray()
                async for chunk in response.content.iter_chunked(CHUNK):
                    data += chunk
                    if len(data) > MAX_SIZE:
                        raise DownloadError(f"{url} is too large")
                    if progress and size:
                        progress(min(1.0, len(data) / size))
        except (ClientError, TimeoutError) as error:
            raise DownloadError(str(error) or type(error).__name__) from error
        return bytes(data), etag

    async def async_keep_up(self) -> None:
        """Fetch the app that belongs to an updated integration, while the one that is there stays in use."""
        for wait in chain(TRIES, repeat(3600)):
            await asyncio.sleep(wait)
            try:
                await self.async_download()
            except DownloadError as error:
                _LOGGER.warning("%s %s could not be downloaded yet: %s", NAME, self.wanted, error)
            if not self.outdated:
                return


DATA_FILES: HassKey[AppFiles] = HassKey(DOMAIN)


async def async_get_files(hass: HomeAssistant) -> AppFiles:
    """Return the files of the app, which the browser gets from now on."""
    if (files := hass.data.get(DATA_FILES)) is not None:
        return files
    integration = await async_get_integration(hass, DOMAIN)
    files = hass.data[DATA_FILES] = AppFiles(hass, str(integration.version))
    hass.http.register_view(FilesView(files))
    await files.async_load()
    return files
