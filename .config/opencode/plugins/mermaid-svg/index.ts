import { Plugin } from "@opencode/plugin";
import renderer from "@goupdate3/opencode-mermaid/tool";

export default Plugin.define({
  id: "mermaid-svg",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.add({
        name: "mermaid_diagram",
        description: renderer.description,
        input: {
          type: "object",
          properties: { code: { type: "string", description: "Raw Mermaid source" } },
          required: ["code"],
          additionalProperties: false,
        },
        async execute(input) {
          const content = await renderer.execute(input as { code: string });
          return { content };
        },
      });
    });
  },
});
