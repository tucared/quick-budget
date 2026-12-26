---
name: dogfood
description: Explore the running app like a user to find bugs and UX issues, with evidence for each. Use when asked to dogfood, QA, bug hunt or do exploratory testing.
allowed-tools: Bash(npx agent-browser:*)
---

# Dogfood

The guide ships with the installed `agent-browser`, so read it from there first:

```bash
npx agent-browser skills get dogfood
npx agent-browser skills path dogfood   # {SKILL_DIR} in the guide: the report template and issue taxonomy
```

In this repo:

- Write every `agent-browser` in the guide as `npx agent-browser`, also where it says not to.
- The target is `http://localhost:3000`. Viewports, sign-in and test data: "Testing in the browser" in `AGENTS.md`.
- `npm run test:e2e` covers the standard flows: spend your time on what it doesn't.
- Keep the output in `dogfood-output/`, which git ignores. Give the findings in your answer too: the user may be on a phone, without access to the files.
