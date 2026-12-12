# HabitBloom plugin for Claude

Bundles the HabitBloom connector with a `habit-coach` skill and a `/checkin` command.

1. Deploy `mcp-server/` and put its URL in `.claude-plugin/plugin.json` (under `mcpServers`) in place of `YOUR-HABITBLOOM-MCP-HOST`.
2. Set `HABITBLOOM_TOKEN` in your environment to the `hb_…` token from HabitBloom → Settings → Privacy.
3. Claude Code: `claude plugin install ./claude-plugin` (or add it to a marketplace).
