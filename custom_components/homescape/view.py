"""The files of the app for the browser."""

from pathlib import Path
from typing import Protocol

from aiohttp import web
from aiohttp.hdrs import CACHE_CONTROL

from homeassistant.helpers.http import HomeAssistantView

from .const import FILES_URL


class Served(Protocol):
    """Something with files to hand out."""

    served: dict[str, Path]


class FilesView(HomeAssistantView):
    """Hands out the files of the app: its code, nothing of the home.

    Without a login, like everything in /local: the page signs in as the user who opens it, only then it sees anything.
    """

    url = FILES_URL + "/{path:.*}"
    extra_urls = [FILES_URL]
    name = "homescape:files"
    requires_auth = False

    def __init__(self, files: Served) -> None:
        """Remember whose files these are."""
        self._files = files

    async def get(self, request: web.Request, path: str | None = None) -> web.StreamResponse:
        """Return a file by its name, the page itself without one."""
        if path is None:
            # Typed without the slash at the end: the page looks for its parts below it
            raise web.HTTPFound(FILES_URL + "/")
        if (file := self._files.served.get(path or "index.html")) is None:
            raise web.HTTPNotFound
        # Every build gives the files in assets/ new names, everything else is asked for again
        keep = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
        return web.FileResponse(file, headers={CACHE_CONTROL: keep})
