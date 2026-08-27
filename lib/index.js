/**
 * speckit-plugin — DeepSeek Harness (DSH) host plugin.
 *
 * A spec-kit *installer*, not a pinned snapshot. Installing this plugin is a
 * one-time step. `/speckit-init` then:
 *
 *   1. fetches the current github/spec-kit at the moment it runs (git clone to
 *      a per-user cache, then `git pull` on later runs), so every project is
 *      initialized with the spec-kit version current at that time;
 *   2. scaffolds the project's `.specify/` layout (templates, scripts, memory)
 *      from that fresh checkout;
 *   3. (re)registers the `/speckit-*` slash commands from the freshly-fetched
 *      command templates.
 *
 * Command templates are processed the same way upstream spec-kit does:
 *   - `{SCRIPT}` resolves to the platform-appropriate helper script
 *     (`.specify/scripts/powershell/...` on Windows, `bash` elsewhere);
 *   - `{ARGS}` and `$ARGUMENTS` become the user's invocation text;
 *   - `__SPECKIT_COMMAND_<NAME>__` becomes `/speckit-<name>`.
 *
 * The plugin has zero npm dependencies beyond Node builtins and the harness's
 * `commands` service.
 */
import {
  readdirSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  rmSync,
} from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Override with a fork/mirror via the SPECKIT_REPO environment variable. */
const SPEC_KIT_REPO = process.env.SPECKIT_REPO || "https://github.com/github/spec-kit.git";
const CACHE_DIR = join(homedir(), ".dsh", "cache", "spec-kit");

export const name = "speckit-plugin";

/** Services this plugin requires; the fiber stays pending until they exist. */
export const inject = ["commands"];

function stripQuotes(s) {
  if (s.length >= 2 && ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'"))) {
    return s.slice(1, -1);
  }
  return s;
}

/** Extract `description:` and the `scripts:` block from frontmatter; return the body. */
function parseTemplate(text) {
  const lines = text.split(/\r?\n/);
  let description = "";
  const scripts = {};
  let body = text;
  if (lines.length > 0 && lines[0].trim() === "---") {
    let end = -1;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === "---") { end = i; break; }
    }
    if (end >= 0) {
      body = lines.slice(end + 1).join("\n");
      let inScripts = false;
      for (let i = 1; i < end; i++) {
        const line = lines[i];
        if (/^scripts:\s*$/.test(line)) { inScripts = true; continue; }
        if (inScripts) {
          const m = /^\s*([A-Za-z0-9_-]+):\s*(.+)$/.exec(line);
          if (m) scripts[m[1]] = m[2].trim();
          else if (line.trim() !== "") inScripts = false;
          continue;
        }
        const d = /^description:\s*(.+)$/.exec(line);
        if (d) description = stripQuotes(d[1].trim());
      }
    }
  }
  return { description, scripts, body };
}

/** Rewrite repo-relative `scripts/`, `memory/`, `templates/` refs to `.specify/…`. */
function rewritePaths(text) {
  return text
    .replace(/(^|[\s`"'()])(?:\.?\/)?memory\//g, "$1.specify/memory/")
    .replace(/(^|[\s`"'()])(?:\.?\/)?scripts\//g, "$1.specify/scripts/")
    .replace(/(^|[\s`"'()])(?:\.?\/)?templates\//g, "$1.specify/templates/")
    .replace(/\.specify\/\.specify\//g, ".specify/");
}

/** Choose the platform-appropriate script variant (ps on Windows, sh elsewhere). */
function selectScript(scripts, isWindows) {
  const order = isWindows ? ["ps", "py", "sh"] : ["sh", "py", "ps"];
  for (const v of order) if (scripts[v]) return { variant: v, command: scripts[v] };
  for (const v of ["sh", "ps", "py"]) if (scripts[v]) return { variant: v, command: scripts[v] };
  return undefined;
}

/** Process a raw command body into a ready-to-inject prompt. */
function processBody(body, scripts, isWindows) {
  let text = body;
  const sel = selectScript(scripts, isWindows);
  let scriptCommand = "";
  if (sel) {
    scriptCommand = rewritePaths(sel.command);
    if (sel.variant === "py") scriptCommand = "python " + scriptCommand;
  }
  text = text.replace(/\{SCRIPT\}/g, () => scriptCommand);
  text = text.replace(/\{ARGS\}/g, () => "$ARGUMENTS");
  text = text.replace(/__SPECKIT_COMMAND_([A-Z][A-Z0-9_]*)__/g, (_, n) => "/speckit-" + n.toLowerCase().replace(/_/g, "-"));
  return rewritePaths(text);
}

/** Recursively copy a directory tree. */
function copyTree(srcDir, dstDir, written) {
  if (!existsSync(srcDir)) return;
  mkdirSync(dstDir, { recursive: true });
  for (const ent of readdirSync(srcDir, { withFileTypes: true })) {
    const s = join(srcDir, ent.name);
    const d = join(dstDir, ent.name);
    if (ent.isDirectory()) copyTree(s, d, written);
    else {
      writeFileSync(d, readFileSync(s));
      written.push(d);
    }
  }
}

function cloneSpecKit() {
  mkdirSync(dirname(CACHE_DIR), { recursive: true });
  execFileSync("git", ["clone", "--depth", "1", SPEC_KIT_REPO, CACHE_DIR], { stdio: "pipe" });
}

/** Fetch the latest spec-kit into the cache and return its commit sha. */
function fetchSpecKit() {
  if (existsSync(join(CACHE_DIR, ".git"))) {
    try {
      execFileSync("git", ["-C", CACHE_DIR, "pull", "--ff-only"], { stdio: "pipe" });
    } catch (e) {
      rmSync(CACHE_DIR, { recursive: true, force: true });
      cloneSpecKit();
    }
  } else {
    cloneSpecKit();
  }
  return execFileSync("git", ["-C", CACHE_DIR, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
}

/** Scaffold `.specify/` into `root` from the fetched checkout. */
function scaffoldSpecify(root) {
  const specRoot = join(root, ".specify");
  const written = [];
  for (const f of ["spec-template.md", "plan-template.md", "tasks-template.md", "checklist-template.md", "constitution-template.md"]) {
    const src = join(CACHE_DIR, "templates", f);
    if (!existsSync(src)) continue;
    const dst = join(specRoot, "templates", f);
    mkdirSync(dirname(dst), { recursive: true });
    writeFileSync(dst, readFileSync(src));
    written.push(dst);
  }
  copyTree(join(CACHE_DIR, "scripts"), join(specRoot, "scripts"), written);
  copyTree(join(CACHE_DIR, ".specify", "memory"), join(specRoot, "memory"), written);
  return { specRoot, written };
}

export function apply(ctx) {
  let commandDisposers = [];

  function registerCommands() {
    for (const d of commandDisposers) d();
    commandDisposers = [];
    const cmdsDir = join(CACHE_DIR, "templates", "commands");
    let files = [];
    try {
      files = readdirSync(cmdsDir).filter((f) => f.toLowerCase().endsWith(".md")).sort();
    } catch (e) {
      return 0;
    }
    const isWindows = process.platform === "win32";
    let n = 0;
    for (const f of files) {
      const stem = f.replace(/\.md$/i, "");
      const text = readFileSync(join(cmdsDir, f), "utf8");
      const { description, scripts, body } = parseTemplate(text);
      const processed = processBody(body, scripts, isWindows);
      const name = "speckit-" + stem;
      const hint = stem === "specify" ? "[feature description]" : stem === "constitution" ? "[principles]" : "[context]";
      try {
        commandDisposers.push(
          ctx.commands.register({
            name,
            description: description || name,
            input: { hint },
            handler: (invocation) => {
              const args = (invocation.rawInput || "").trim();
              const filled = processed.split("$ARGUMENTS").join(args);
              try {
                invocation.agent.followup({
                  content: [{ type: "text", text: filled }],
                  source: { kind: "user" },
                });
              } catch (e) {
                return { kind: "error", text: "/" + name + ": " + ((e && e.message) || "could not start") };
              }
              return { kind: "success", text: "Running /" + name + (args ? " " + args : "") };
            },
          }),
        );
        n++;
      } catch (e) {
        console.warn("speckit-plugin: register failed " + name + ": " + e.message);
      }
    }
    return n;
  }

  function resolveRoot(invocation) {
    const sandboxPolicy = ctx.get("sandboxPolicy");
    if (sandboxPolicy && invocation && invocation.agent && invocation.agent.session) {
      try {
        return sandboxPolicy.resolve({ session: invocation.agent.session }).workspaceRoot;
      } catch (e) {
        /* fall through */
      }
    }
    return (sandboxPolicy && sandboxPolicy.workspaceRoot) || process.cwd();
  }

  ctx.commands.register({
    name: "speckit-init",
    description: "Fetch the current spec-kit and scaffold .specify/ + register the /speckit-* commands for this project.",
    handler: (invocation) => {
      try {
        const sha = fetchSpecKit();
        const root = resolveRoot(invocation);
        const { specRoot, written } = scaffoldSpecify(root);
        const n = registerCommands();
        return {
          kind: "success",
          text:
            "spec-kit " + sha.slice(0, 7) + "\n" +
            "Scaffolded " + resolve(specRoot) + " (" + written.length + " files)\n" +
            "Registered " + n + " slash commands (/speckit-*)",
        };
      } catch (e) {
        return { kind: "error", text: "spec-kit init failed: " + ((e && e.message) || e) };
      }
    },
  });

  // If a cached checkout already exists from a previous init, register the
  // workflow commands now so they're available without re-running init.
  if (existsSync(join(CACHE_DIR, ".git"))) {
    try {
      registerCommands();
    } catch (e) {
      /* ignore */
    }
  }

  // Tie unregistration to this plugin's fiber lifecycle.
  ctx.effect(
    () => () => {
      for (const d of commandDisposers) d();
    },
    "speckit-plugin: unregister commands",
  );
}
