# Local screenshot handling

- When a local screenshot is captured and the user needs to open it, run `open "<absolute screenshot path>"` with the shell tool.
- Do not return `file://` or `file:///` links for local screenshots; OpenCode only accepts HTTP(S) links.
- In the final response, include the absolute screenshot path and the `open "<path>"` command that was used.
