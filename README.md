# speckit-plugin

A self-contained DeepSeek Harness (DSH) **host plugin** that installs the
[GitHub spec-kit](https://github.com/github/spec-kit) spec-driven-development
slash commands so you can use them the same way you would in other coding
agents.

Once loaded, typing `/` in the composer lists the commands, and selecting one
(with optional arguments) injects that command's prompt as a fresh user message:

- `/speckit-constitution` — establish project principles
- `/speckit-specify` — create/update the feature specification
- `/speckit-clarify` — clarify underspecified requirements
- `/speckit-plan` — generate the technical plan
- `/speckit-tasks` — break the plan into dependency-ordered tasks
- `/speckit-implement` — execute the tasks
- `/speckit-analyze` — cross-artifact consistency analysis
- `/speckit-checklist` — generate a quality checklist
- `/speckit-converge` — reconcile code vs spec and append remaining work
- `/speckit-taskstoissues` — convert tasks into GitHub issues
- `/speckit-init` — scaffold the `.specify/` layout into the current project

## What is bundled

Everything the workflow needs ships inside the plugin (no external files):

- `content/commands/*.md` — the slash command prompt templates
- `content/templates/*.md` — spec / plan / tasks / checklist / constitution templates
- `content/scripts/` — `bash`, `powershell`, and `python` helper scripts
- `content/memory/constitution.md` — default project constitution

## Install

Install from GitHub:

```sh
dsh plugin --profile web add github:fusunyu/speckit-plugin
```

or from a local checkout:

```sh
dsh plugin --profile web add ./speckit-plugin
```

Because the package declares `dsh.bundle.patch`, it becomes a profile *bundle*
automatically and its `cordis.patch.yml` inserts it into the host composition.
**Restart the profile** (or start a new session) for it to load, then type `/`
in the composer to confirm the commands appear.

To remove:

```sh
dsh plugin --profile web remove speckit-plugin
```

## First use in a project

Run `/speckit-init` in a workspace to scaffold `.specify/` (templates, scripts,
memory), then use the workflow commands. Feature specs are created under
`specs/` by the commands themselves, exactly like the upstream spec-kit flow.

## Behavior

- Command names are `speckit-<name>` (dots in the upstream names become dashes,
  because DSH command names allow only lowercase letters, digits, `_`, and `-`).
- `$ARGUMENTS` in a command body is replaced by whatever the user typed after
  the command name before the prompt reaches the model.
- Registry collisions (e.g. a name already registered by another plugin) are
  logged and skipped.

## License

MIT. The command, template, and script content under `content/` is derived from
[github/spec-kit](https://github.com/github/spec-kit), which is also MIT-licensed.
