# Reviewability

Before finishing work:

1. Verify the result, not just the code.
2. For UI, frontend, visual, or user-facing changes:
   - Run the app.
   - Exercise the changed flow.
   - Capture a screenshot of the relevant final state.
   - Read or attach the screenshot so it is visible in the response.
3. Include the screenshot path(s) and a one-sentence explanation of what each shows.
4. If a screenshot is not applicable, say so and report the relevant tests or verification instead.
5. Never claim visual verification if the app could not be run; explain the blocker.

## Actual capture method

- Use Chrome DevTools MCP as the primary tool for browser automation, interactive testing, debugging, and web UI screenshots. Playwright MCP is disabled; do not enable it unless the user requests it.
- For web UI, use the configured Chrome DevTools MCP server. Start the app, navigate to the changed route, set a representative viewport, perform the relevant interaction, wait for the final visible state, and use DevTools' screenshot capture.
- Keep project-level automated test suites (including Playwright Test, if present) unchanged. DevTools MCP is not a replacement for repeatable CI tests or cross-browser coverage.
- Capture the rendered application state—not source code, a terminal window, or a loading screen. Include the URL/route and viewport in the final explanation.
- For responsive changes, capture both a desktop viewport and a mobile viewport when both are relevant.
- For native Apple apps, use the configured XcodeBuildMCP simulator workflow and capture the simulator after exercising the changed flow.
- Read the captured image back before finishing so the screenshot itself is verified, then include its path or attachment in the response.
- If no browser or simulator capture tool is available, do not fabricate visual verification. State the limitation and report the closest available verification.

Prefer one useful screenshot over several redundant ones.
