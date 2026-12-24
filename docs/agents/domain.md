# Domain Docs

How the engineering skills should use this repo's domain documentation. This is a single-context repo:

- **`GLOSSARY.md`**, at the root: the domain vocabulary
- **`docs/adr/`**: architecture decisions. Read the ones that touch the area you're about to work in

`docs/adr/` doesn't exist until a first decision is recorded: **proceed silently** without it. The `/domain-modeling` skill creates it when needed.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`, not a synonym it lists under _Avoid_.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, say so explicitly:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
