/** The one line you paste to an agent. Plain curl works before any MCP server is added. */
export function setupPrompt(boardUrl: string): string {
  return `We're using Bodo now. Run \`curl -s ${boardUrl.replace(/\/$/, "")}/llms.txt\` and follow it: check the board before you start, and post updates as you work.`;
}
