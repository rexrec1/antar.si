"""The packages with the built files of the app, on the disk. Nothing in here knows about Home Assistant."""

import io
from pathlib import Path
import re
import shutil
import tarfile
import tempfile

# A package has about 20 MB, 26 MB unpacked. More than this is no package of ours.
MAX_SIZE = 100_000_000
MAX_FILES = 5_000


class PackageError(Exception):
    """What was downloaded is not a package of the app."""


def version_key(version: str) -> tuple[int, ...]:
    """Return a version as numbers that can be compared."""
    return tuple(int(part) for part in re.findall(r"\d+", version))


def is_older(version: str, than: str) -> bool:
    """Return if a version came before another one."""
    return version_key(version) < version_key(than)


def version_of(folder: Path) -> str | None:
    """Return the version of the app in a folder, None when there is no whole one in it."""
    try:
        version = (folder / "version.txt").read_text(encoding="utf-8").strip()
    except (OSError, UnicodeDecodeError):
        return None
    if not re.fullmatch(r"\d+(\.\d+)*[\w.-]*", version):
        return None
    return version if (folder / "index.html").is_file() else None


def newest(cache: Path) -> Path | None:
    """Return the folder with the newest version, and delete everything else in the cache."""
    if not cache.is_dir():
        return None
    folders = sorted(
        (folder for folder in cache.iterdir() if folder.is_dir()),
        key=lambda folder: version_key(version_of(folder) or ""),
    )
    best = folders.pop() if folders and version_of(folders[-1]) else None
    for folder in folders:
        shutil.rmtree(folder, ignore_errors=True)
    return best


def tidy(cache: Path, keep: set[str | None]) -> None:
    """Delete the versions nobody needs any more. The one before the newest stays: open pages still load parts of it."""
    for folder in cache.iterdir():
        if folder.is_dir() and folder.name not in keep:
            shutil.rmtree(folder, ignore_errors=True)


def unpack(data: bytes, cache: Path) -> Path:
    """Unpack a package into the cache and return its folder, which is named after its version.

    It is unpacked under another name first: a folder with the name of a version is always a whole one.
    """
    cache.mkdir(parents=True, exist_ok=True)
    fresh = Path(tempfile.mkdtemp(prefix="new-", dir=cache))
    try:
        _extract(data, fresh)
        if (version := version_of(fresh)) is None:
            raise PackageError("The package does not contain the app")
        target = cache / version
        if target.exists():
            shutil.rmtree(target)
        fresh.rename(target)
    except tarfile.TarError as error:
        raise PackageError(f"The package cannot be unpacked: {error}") from error
    finally:
        shutil.rmtree(fresh, ignore_errors=True)
    return target


def _extract(data: bytes, folder: Path) -> None:
    """Write the files of a package into a folder: only files and folders, only below it, and no more than there may be."""
    size = 0
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as package:
        for count, member in enumerate(package):
            size += member.size
            if count >= MAX_FILES or size > MAX_SIZE:
                raise PackageError("The package is too large")
            if not (member.isfile() or member.isdir()):
                raise PackageError(f"The package contains something else: {member.name}")
            package.extract(member, folder, filter="data")


def files_in(folder: Path) -> dict[str, Path]:
    """Return every file of a folder by its path below it. Only these are served, so no address leads out of the folder."""
    return {
        file.relative_to(folder).as_posix(): file
        for file in folder.rglob("*")
        if file.is_file()
    }
