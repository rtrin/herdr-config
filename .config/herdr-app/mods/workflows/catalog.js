export const WORKFLOWS = [
  {
    id: "review",
    title: "Review PR",
    skill: "boundary-pr-review",
    detail: "Correctness, style & nits",
    placeholder: "https://github.com/hashicorp/boundary-mcp-server/pull/75",
    hint: "Read-only review and local checks. No source fixes or GitHub comments without approval.",
  },
  {
    id: "implement",
    title: "Implement tests",
    skill: "boundary-integration-implementation",
    detail: "Ticket → integration coverage",
    placeholder: "Paste a ticket URL and requirements, or describe the integration tests to implement…",
    hint: "Uses your host-catalog process. Existing permissions and learning checkpoints still apply; no commit or push.",
  },
];

export function workflow(id) {
  const found = WORKFLOWS.find(item => item.id === id);
  if (!found) throw new Error("Choose a known workflow.");
  return found;
}

export function launchArgs(id, task, folder, space) {
  const item = workflow(id);
  const text = task.trim();
  const directory = folder.trim();
  if (!text) throw new Error("Add a PR URL, ticket, or task first.");
  if (text.length > 20000 || /\u0000/.test(text)) throw new Error("The task must be at most 20,000 characters and contain no NUL characters.");
  if (!directory.startsWith("/") || /[\u0000-\u001f\u007f]/.test(directory)) {
    throw new Error("Choose an absolute local repository path without control characters.");
  }
  if (!space?.id || space.machine != null) throw new Error("Select a local space first; these skills are installed on this Mac.");
  const prompt = `Use @${item.skill} for the following task. Load the skill before starting and follow repository instructions and the active agent's approval rules. Do not commit, push, deploy, or post to GitHub without separate explicit approval.\n\n${text}`;
  return {
    name: item.title,
    space: space.id,
    folder: directory,
    argv: ["opencode", "--prompt", prompt],
    focus: true,
  };
}
