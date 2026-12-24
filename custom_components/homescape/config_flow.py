"""Adding Moj dom 3D in Home Assistant: one press, then the files of the app are downloaded."""

from asyncio import Task
from typing import Any, override

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult

from .const import DOMAIN, NAME
from .files import DownloadError, async_get_files


class HomescapeConfigFlow(ConfigFlow, domain=DOMAIN):
    """There is nothing to set, only something to download."""

    _task: Task[None] | None = None
    _error = ""

    @override
    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Say what is about to happen."""
        if user_input is None:
            return self.async_show_form(step_id="user")
        return await self.async_step_download()

    async def async_step_download(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Download the files of the app."""
        files = await async_get_files(self.hass)
        if self._task is None:
            self._task = self.hass.async_create_task(files.async_download(self.async_update_progress))
        if not self._task.done():
            return self.async_show_progress(step_id="download", progress_action="download", progress_task=self._task)
        try:
            await self._task
        except DownloadError as error:
            self._error = str(error)
            return self.async_show_progress_done(next_step_id="again")
        finally:
            self._task = None
        return self.async_show_progress_done(next_step_id="finish")

    async def async_step_again(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Say why the download did not work, and try it again."""
        if user_input is None:
            return self.async_show_form(step_id="again", description_placeholders={"error": self._error})
        return await self.async_step_download()

    async def async_step_finish(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Put the app into the sidebar."""
        return self.async_create_entry(title=NAME, data={})
