---
name: agent-browser
description: Drive a browser from the command line. Use when a task needs a web page opened, clicked through, filled in, read or screenshotted, such as checking a change in the running app.
allowed-tools: Bash(npx agent-browser:*)
---

# agent-browser

The guide ships with the installed version, so read it from there before your first command:

```bash
npx agent-browser skills get core
```

It ends with a table of references (commands, authentication, video and more). Load one with `npx agent-browser skills get core --ref <name>`.

Write every `agent-browser` in the guide as `npx agent-browser`. For this app's viewports, sign-in and test data, follow "Testing in the browser" in `AGENTS.md`; for launch flags, `docs/agents/environments.md`.
