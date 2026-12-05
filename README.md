# Toko Atlas

> Toko Atlas works on its own: it doesn't need figma-console-mcp or its Toko Relay plugin, whatever the shared name suggests.

A lookup and script-check tool for agents that write Figma Plugin API code. It combines what [`@figma/plugin-typings`](https://www.npmjs.com/package/@figma/plugin-typings) says the API offers with what the field notes found actually breaks at runtime. The plan is one npm package that runs as a command-line tool and as an MCP server, next to any Figma tool that runs Plugin API code.

**Status:** research. There's nothing to install yet.

- [Vision and prototype results](docs/2026-12-05-vision.md)
- [Spike 00: index and search prototype](spikes/00-index-prototype/)
- [Spec: files and roles](spec/files-and-roles.md), meaning which code `atlas_check` checks and as what
