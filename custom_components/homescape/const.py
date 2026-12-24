"""What the parts of the integration have in common."""

import os

# The old name of the app stays wherever something is stored or addressed (CLAUDE.md > Key decisions)
DOMAIN = "homescape"
NAME = "Moj dom 3D"
ICON = "mdi:home-variant-outline"

# The page in the sidebar, and where the browser gets the files of the app (src/ha/embed.ts knows this address)
PANEL_PATH = DOMAIN
PANEL_ELEMENT = "homescape-panel"
FILES_URL = "/homescape_files"

# The built files of every release, which GitHub Pages publishes (npm run build:pages)
PACKAGES_URL = os.environ.get(
    "HOMESCAPE_PACKAGES", "https://rexrec1.github.io/antar.si/app"
)
