# speckit-plugin

A DeepSeek Harness (DSH) **host plugin** that installs the
[GitHub spec-kit](https://github.com/github/spec-kit) spec-driven-development
slash commands, and keeps them current the same way the upstream `specify init`
CLI does: **each new project is initialized with the spec-kit version that is
current at init time.**

It is an *installer*, not a pinned snapshot. The plugin code is installed once;
`/speckit-init` fetches the latest spec-kit when you run it.

## How it works

- Install the plugin once.
- In a project, run `/speckit-init`. It:
  1. `git clone`s the current `github/spec-kit` into a per-user cache
     (`~/.dsh/cache/spec-kit`), or `git pull`s it on later runs;
  2. scaffolds the project's `.specify/` layout (templates, scripts, memory)
     from that fresh checkout;
  3. registers the `/speckit-*` slash commands from the freshly-fetched
     command templates.
- Every subsequent new project re-runs `/speckit-init`, so it gets whatever
  spec-kit version is current *then* — never a fixed, stale version.

## Commands

- `/speckit-init` — fetch current spec-kit + scaffold `.specify/` + register commands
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
**Restart the profile** (or start a new session) for it to load.

To remove:

```sh
dsh plugin --profile web remove speckit-plugin
```

## Notes

- Requires network at `/speckit-init` time (it fetches the repo). The fetched
  checkout is cached, so later inits are a fast `git pull`.
- Point it at a fork/mirror by setting the `SPECKIT_REPO` environment variable.
- Command names are `speckit-<name>` (upstream dots become dashes, because DSH
  command names allow only lowercase letters, digits, `_`, and `-`).
- `$ARGUMENTS` in a command body is replaced by whatever the user typed after
  the command name before the prompt reaches the model.
- Registry collisions (e.g. a name already registered by another plugin, such as
  `dsh-slash-commands`) are logged and skipped.

## License

MIT. The spec-kit command/template/script content it fetches belongs to
[github/spec-kit](https://github.com/github/spec-kit), also MIT-licensed.
