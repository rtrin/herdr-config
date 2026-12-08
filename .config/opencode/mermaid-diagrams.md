# Mermaid diagrams

When asked for a diagram, use the mermaid_diagram tool to render Mermaid as SVG rather than returning only a Mermaid code block. Supported types: flowchart, sequenceDiagram, classDiagram, stateDiagram-v2, and erDiagram.

The tool returns a base64 SVG data URL. Embed a successful result as a Markdown image: ![Diagram](<returned URL>). If the client cannot display data URLs, explain the limitation instead of claiming the diagram is visible. Do not send diagram contents to external rendering services.
