/**
 * speckit-plugin — DeepSeek Harness (DSH) host plugin.
 *
 * Installs the GitHub spec-kit (https://github.com/github/spec-kit)
 * spec-driven-development slash commands so they behave like they do in other
 * coding agents: typing `/speckit-specify`, `/speckit-plan`, `/speckit-tasks`,
 * etc. injects that command's prompt (with the user's `$ARGUMENTS` filled in)
 * as a fresh user message, which wakes the model to carry out the workflow.
 *
 * Everything the workflow needs is bundled in `content/`:
 *   - content/commands/*.md   — the slash command prompt templates
 *   - content/templates/*.md  — spec / plan / tasks / checklist / constitution templates
 *   - content/scripts/*       — bash + powershell + python helpers
 *   - content/memory/*.md     — default project constitution
 *
 * `/speckit-init` scaffolds the `.specify/` layout (templates, scripts, memory)
 * into the current project so the workflow commands can find their inputs.
 *
 * The plugin has zero npm dependencies: it uses only Node builtins and the
 * `commands` service injected by the harness.
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = join(__dirname, "..", "content");

export const name = "speckit-plugin";

/** Services this plugin requires; the fiber stays pending until they exist. */
export const inject = ["commands"];

/** Extract `description:` from the frontmatter and return the body. */
function parseTemplate(text) {
  const m = /^\s*---\r?\n([\s\S]*?)\r?\n---\s*\r?\n?/.exec(text);
  let description = "";
  let body = text;
  if (m) {
    const d = /^description:\s*(.+)\s*$/m.exec(m[1]);
    if (d) description = d[1].trim().replace(/^["']|["']$/g, "");
    body = text.slice(m[0].length);
  }
  return { description, body };
}

/** `speckit.specify.md` -> command name `speckit-specify`. */
function commandName(file) {
  return "speckit-" + file.replace(/^speckit\./, "").replace(/\.md$/i, "");
}

function hintFor(stem) {
  if (stem === "specify") return "[feature description]";
  if (stem === "constitution") return "[principles]";
  return "[context]";
}

/** Recursively copy a bundled content directory into the project. */
function copyTree(src, dst, written) {
  if (!existsSync(src)) return;
  mkdirSync(dst, { recursive: true });
  for (const ent of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, ent.name);
    const d = join(dst, ent.name);
    if (ent.isDirectory()) copyTree(s, d, written);
    else {
      writeFileSync(d, readFileSync(s));
      written.push(d);
    }
  }
}

export function apply(ctx) {
  const disposers = [];

  // 1) Register the spec-kit slash commands from bundled content.
  const commandsDir = join(CONTENT_DIR, "commands");
  let files = [];
  try {
    files = readdirSync(commandsDir).filter((f) => f.toLowerCase().endsWith(".md"));
  } catch (e) {
    console.warn(`dsh-spec-kit: cannot read ${commandsDir}: ${e.message}`);
  }

  for (const file of files) {
    const name = commandName(file);
    const stem = file.replace(/^speckit\./, "").replace(/\.md$/i, "");
    let parsed;
    try {
      parsed = parseTemplate(readFileSync(join(commandsDir, file), "utf8"));
    } catch (e) {
      console.warn(`dsh-spec-kit: read failed ${file}`);
      continue;
    }
    // DSH command names use dashes, not dots: align prose references too.
    const body = parsed.body.replace(/\/speckit\./g, "/speckit-");
    const description = parsed.description || name;

    try {
      disposers.push(
        ctx.commands.register({
          name,
          description,
          input: { hint: hintFor(stem) },
          handler: (invocation) => {
            const args = (invocation.rawInput || "").trim();
            const filled = body.split("$ARGUMENTS").join(args);
            try {
              invocation.agent.followup({
                content: [{ type: "text", text: filled }],
                source: { kind: "user" },
              });
            } catch (e) {
              return {
                kind: "error",
                text: `/${name}: ${(e && e.message) || "could not start"}`,
              };
            }
            return {
              kind: "success",
              text: `Running /${name}` + (args ? ` ${args}` : ""),
            };
          },
        }),
      );
    } catch (e) {
      console.warn(`dsh-spec-kit: register failed ${name}: ${e.message}`);
    }
  }

  // 2) /speckit-init: scaffold .specify/ into the current project.
  disposers.push(
    ctx.commands.register({
      name: "speckit-init",
      description: "Scaffold the .specify/ layout (templates, scripts, memory) into the current project.",
      input: { hint: "" },
      handler: () => {
        const sandboxPolicy = ctx.get("sandboxPolicy");
        const root = (sandboxPolicy && sandboxPolicy.workspaceRoot) || process.cwd();
        try {
          const specRoot = join(root, ".specify");
          const written = [];
          copyTree(join(CONTENT_DIR, "templates"), join(specRoot, "templates"), written);
          copyTree(join(CONTENT_DIR, "scripts"), join(specRoot, "scripts"), written);
          copyTree(join(CONTENT_DIR, "memory"), join(specRoot, "memory"), written);
          return {
            kind: "success",
            text:
              `Scaffolded ${resolve(specRoot)} (${written.length} files):\n` +
              written.map((w) => "  " + resolve(w)).join("\n"),
          };
        } catch (e) {
          return { kind: "error", text: "Scaffold failed: " + ((e && e.message) || e) };
        }
      },
    }),
  );

  // Tie unregistration to this plugin's fiber lifecycle.
  ctx.effect(
    () => () => {
      for (const d of disposers) d();
    },
    "dsh-spec-kit: unregister commands",
  );
}
