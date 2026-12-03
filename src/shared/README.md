# Shared

Code used by both the main process and the renderer, such as the types and
constants for the messages they exchange. Nothing here may import Electron,
Node or React, since both sides load it.

Most of it is now the core's, in the `offlane-core` package
(`offlane-core/shared/...`, the same rules). What is left here is used only
by the app: its pages' own rules and what only its main and its pages
exchange.
