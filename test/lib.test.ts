// The extension's reading of the machine and of a project, apart from Raycast: which projects it knows (Raycast
// Extension REQ1, REQ10, Project Registry REQ13), how a row is found as typed (REQ3), and the links it opens and copies (REQ4, REQ13).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { blueprintEntry, docEntries, markedSnippet, matches, taskEntry } from "../src/lib/index";
import { findEidos, scriptRunner } from "../src/lib/eidos";
import { canMovePin, movePin, openSections, pinnedFirst, togglePin } from "../src/lib/pins";
import { knownWorkspaces } from "../src/lib/workspaces";
import { projectLook, workspaceLook } from "../src/lib/looks";
import {
  escapeXml,
  letterOf,
  lookColors,
  lucideShapes,
  projectIcon,
  tileHue,
  workspaceIcon,
} from "../src/lib/look-icon";
import { markdownLink, openLink } from "../src/lib/links";
import {
  distinctNames,
  knownProjects,
  projectName,
  projectNameAndLook,
  projectsFolder,
  recentProjects,
  registeredProjects,
  shownFolder,
  withFolders,
} from "../src/lib/projects";

function project(folder: string, product?: string): string {
  mkdirSync(path.join(folder, ".eidos", "plugins", "eidosmd"), { recursive: true });
  writeFileSync(path.join(folder, ".eidos", "Framework.yaml"), "eidos_version: 5.10.0\n");
  if (product)
    writeFileSync(
      path.join(folder, ".eidos", "plugins", "eidosmd", "settings.yaml"),
      `# a comment\nproduct: ${product}\n`,
    );
  return folder;
}

test("the projects are the app's recent ones, newest first, then the projects folder's and the named folders', each once", async () => {
  const home = mkdtempSync(path.join(tmpdir(), "eidos-raycast-"));
  const data = path.join(home, "data");
  mkdirSync(data);
  const acme = project(path.join(home, "dev", "acme", "Blueprints"), "Acme");
  mkdirSync(path.join(home, "dev", "acme", ".git"));
  const north = project(path.join(home, "Documents", "Eidos", "Clients", "Northwind"));
  const side = project(path.join(home, "side", "idea"));
  project(path.join(home, "side", "node_modules", "ignored"));
  const projectsRoot = path.join(home, "Documents", "Eidos");
  writeFileSync(path.join(data, "preferences.yaml"), `# projects_folder: where\nprojects_folder: ${projectsRoot}\n`);
  writeFileSync(
    path.join(data, "state.json"),
    JSON.stringify({
      recent: [
        { root: acme, opened: "2026-11-09T19:00:00.000Z" },
        { root: path.join(home, "gone"), opened: "2026-11-08T19:00:00.000Z" },
        { root: north, opened: "2026-11-07T19:00:00.000Z" },
      ],
      windows: [],
      pathOffer: null,
      zoom: 0,
    }),
  );
  const found = await knownProjects({ dataDir: data, extraFolders: [path.join(home, "side")] });
  assert.deepEqual(
    found.map((entry) => [entry.name, entry.root, entry.opened !== null]),
    [
      ["Acme", acme, true],
      ["Northwind", north, true],
      ["idea", side, false],
    ],
    "a moved project is left out, one listed twice is listed once, and node_modules is never searched",
  );
  assert.deepEqual(
    (await knownProjects({ dataDir: data, extraFolders: [path.join(home, "side")], includeRecent: false })).map(
      (entry) => entry.name,
    ),
    ["idea", "Northwind"],
    "without the recent list, only the folders' projects, by name",
  );
});

test("the recent list is read from its `recent` entries alone, and a missing or broken file gives none", () => {
  const data = mkdtempSync(path.join(tmpdir(), "eidos-raycast-"));
  assert.deepEqual(recentProjects(data), []);
  writeFileSync(path.join(data, "state.json"), "{ not json");
  assert.deepEqual(recentProjects(data), []);
  writeFileSync(
    path.join(data, "state.json"),
    JSON.stringify({ recent: [{ root: "/a", opened: "x" }, { root: 3 }, null] }),
  );
  assert.deepEqual(recentProjects(data), [{ root: "/a", opened: "x" }]);
});

test("the registry's projects come first, starred then newest, and it wins over the old recent list", async () => {
  const home = mkdtempSync(path.join(tmpdir(), "eidos-raycast-"));
  const data = path.join(home, "data");
  mkdirSync(data);
  const acme = project(path.join(home, "Documents", "Eidos", "acme"), "Acme");
  const north = project(path.join(home, "Documents", "Eidos", "north"), "Northwind");
  const old = project(path.join(home, "old"), "Old");
  writeFileSync(path.join(data, "preferences.yaml"), `projects_folder: ${path.join(home, "empty")}\n`);
  writeFileSync(
    path.join(data, "state.json"),
    JSON.stringify({ recent: [{ root: old, opened: "2026-12-01T00:00:00.000Z" }] }),
  );
  writeFileSync(
    path.join(data, "projects.json"),
    JSON.stringify({
      version: 1,
      projects: [
        { name: "acme", root: acme, added: "2026-11-01T00:00:00.000Z", opened: "2026-12-10T00:00:00.000Z" },
        {
          name: "north",
          root: north,
          added: "2026-11-01T00:00:00.000Z",
          opened: "2026-11-02T00:00:00.000Z",
          starred: true,
        },
        { name: "gone", root: path.join(home, "gone"), added: "x", opened: "2026-12-11T00:00:00.000Z" },
      ],
    }),
  );
  const found = await knownProjects({ dataDir: data });
  assert.deepEqual(
    found.map((entry) => [entry.name, entry.opened !== null, entry.starred]),
    [
      ["Northwind", true, true],
      ["Acme", true, false],
    ],
    "starred first, a moved project left out, and the old recent list not read beside the registry",
  );
});

test("the registry reads `projects` alone, and a missing or broken file is null", () => {
  const data = mkdtempSync(path.join(tmpdir(), "eidos-raycast-"));
  assert.equal(registeredProjects(data), null);
  writeFileSync(path.join(data, "projects.json"), "{ not json");
  assert.equal(registeredProjects(data), null);
  writeFileSync(
    path.join(data, "projects.json"),
    JSON.stringify({ projects: [{ root: "/a", added: "y" }, { root: "relative", opened: "x" }, { root: 3 }, null] }),
  );
  assert.deepEqual(registeredProjects(data), [{ root: "/a", opened: "y", starred: false }]);
});

test("the projects folder is Documents/Eidos until the app's preferences name another", () => {
  const data = mkdtempSync(path.join(tmpdir(), "eidos-raycast-"));
  assert.equal(projectsFolder(data, "/home/ana"), path.join("/home/ana", "Documents", "Eidos"));
  writeFileSync(path.join(data, "preferences.yaml"), "projects_folder: null\n");
  assert.equal(projectsFolder(data, "/home/ana"), path.join("/home/ana", "Documents", "Eidos"));
  writeFileSync(path.join(data, "preferences.yaml"), "projects_folder: '~/Work/Eidos'\n");
  assert.equal(projectsFolder(data, "/home/ana"), path.join("/home/ana", "Work", "Eidos"));
});

test("a project is named by its product, else its repository, else its folder", () => {
  const home = mkdtempSync(path.join(tmpdir(), "eidos-raycast-"));
  assert.equal(projectName(project(path.join(home, "a"), '"Ledger"')), "Ledger");
  mkdirSync(path.join(home, "repo", ".git"), { recursive: true });
  assert.equal(projectName(project(path.join(home, "repo", "Blueprints"))), "repo");
  assert.equal(projectName(project(path.join(home, "plain"))), "plain");
});

test("a row is found by every typed word, in any case, in its id, title, summary, or a property", () => {
  const entry = blueprintEntry({
    id: "B-A54",
    title: "Raycast Extension",
    summary: "Opens projects from Raycast.",
    collection: "specs",
    folder: "integrations",
    path: "specs/integrations/raycast-extension.md",
    properties: { maturity: "Infant", tags: ["launcher", "mac"] },
  });
  assert.equal(entry.route, "/b/specs/integrations/raycast-extension.md");
  assert.equal(entry.place, "specs/integrations");
  assert.ok(matches(entry, "b-a54"));
  assert.ok(matches(entry, "EXTENSION raycast"));
  assert.ok(matches(entry, "infant launcher"));
  assert.ok(!matches(entry, "raycast windows"), "every word, not any");
});

test("a top-level doc opens at its own page, and a task at the route the CLI gives it", () => {
  const docs = docEntries({
    top_level: [
      { title: "Orientation", path: "../orientation.md" },
      { title: "Odd", path: "elsewhere.md" },
    ],
  });
  assert.deepEqual(
    docs.map((doc) => [doc.title, doc.file, doc.route]),
    [["Orientation", "orientation.md", "/doc/orientation.md"]],
  );
  const task = taskEntry({
    name: "t-a00-a-task",
    id: "T-A00",
    file: "backlog/t-a00-a-task.md",
    href: "/p/backlog/tasks/t-a00-a-task",
    title: "A task",
    status: "Done",
    open: false,
    assignee: ["brenton"],
    properties: {},
    checklists: { acceptance: [{ done: true, text: "it works" }] },
  });
  assert.equal(task.route, "/p/backlog/tasks/t-a00-a-task");
  assert.equal(task.task?.open, false);
  assert.ok(matches(task, "@brenton".slice(1)));
});

test("the links name the project and the page, and a copied link is relative to the project", () => {
  assert.equal(openLink("/Users/ana/My Product"), "eidosmd://open?project=%2FUsers%2Fana%2FMy%20Product");
  assert.equal(openLink("C:\\p", "/b/specs/login.md"), "eidosmd://open?project=C%3A%5Cp&to=%2Fb%2Fspecs%2Flogin.md");
  assert.equal(markdownLink("Login [beta]", "specs/log in.md"), "[Login \\[beta\\]](specs/log%20in.md)");
  assert.equal(markedSnippet("…the [Passke]ys…"), "…the **Passke**ys…");
  assert.equal(
    markedSnippet("… The Format _[What] a [course] is made of_, video…"),
    "… The Format **What** a **course** is made of, video…",
  );
  assert.equal(markedSnippet("…## [How] They Compete…"), "…**How** They Compete…");
  assert.equal(markedSnippet("set the [snake]_case flag"), "set the **snake**_case flag");
});

test("a project folder is added once, by its whole path, and shown with ~ for the home folder", () => {
  // kept folders are whole paths as path.resolve gives them on this platform (E:\a on Windows)
  const [a, b] = [path.resolve("/a"), path.resolve("/b")];
  assert.deepEqual(withFolders([a], ["/b", "/a", "/b/"]), [a, b]);
  const home = path.resolve("/home/ana");
  assert.equal(shownFolder(path.join(home, "dev"), home), `~${path.sep}dev`);
  assert.equal(shownFolder(home, home), "~");
  assert.equal(shownFolder(path.resolve("/home/anabel/dev"), home), path.resolve("/home/anabel/dev"));
});

test("projects that share a name are told apart by where each sits in its repository, as the app's tabs are", () => {
  const home = mkdtempSync(path.join(tmpdir(), "eidos-raycast-"));
  mkdirSync(path.join(home, "examples", ".git"), { recursive: true });
  const academy = project(path.join(home, "examples", "academy"));
  const world = project(path.join(home, "examples", "world"));
  const solo = project(path.join(home, "solo"), "Solo");
  assert.deepEqual(
    distinctNames([
      { root: academy, ...projectNameAndLook(academy), opened: null, starred: false },
      { root: world, ...projectNameAndLook(world), opened: null, starred: false },
      { root: solo, ...projectNameAndLook(solo), opened: null, starred: false },
    ]).map((entry) => entry.name),
    ["examples · academy", "examples · world", "Solo"],
  );
});

test("a Windows script is never run through the shell: the extension runs what Eidos MD's or npm's script would", () => {
  const app = scriptRunner(
    "C:\\Users\\ana\\AppData\\Local\\eidosmd\\bin\\eidos.cmd",
    '@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"C:\\Program Files\\Eidos MD\\Eidos MD.exe" -e "const p=require(\'path\')" -- %*\r\n',
  );
  assert.equal(app?.file, "C:\\Program Files\\Eidos MD\\Eidos MD.exe");
  assert.equal(app?.lead[0], "-e");
  assert.equal(app?.env.ELECTRON_RUN_AS_NODE, "1");
  const npm = scriptRunner(
    "/npm/eidos.cmd",
    '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\n"%_prog%"  "%dp0%\\node_modules\\eidosmd\\dist\\src\\cli.js" %*\r\n',
  );
  assert.equal(npm?.file, process.execPath);
  assert.deepEqual(npm?.lead, [path.join("/npm", "node_modules", "eidosmd", "dist", "src", "cli.js")]);
  assert.equal(
    scriptRunner("/x/other.cmd", "@echo off\r\nsomething %*\r\n"),
    null,
    "a script it cannot read is not run",
  );
});

test("a changed eidos Command preference is used at once, not the runner found for the one before", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "eidos-command-"));
  const first = path.join(folder, "eidos-one");
  const second = path.join(folder, "eidos-two");
  writeFileSync(first, "");
  writeFileSync(second, "");
  assert.equal((await findEidos(first)).file, first);
  assert.equal((await findEidos(second)).file, second, "the new preference is found");
  assert.equal((await findEidos(first)).file, first, "going back finds the first again");
});

test("the workspaces are the app's list, newest first, each read from its file, and a list that is missing or broken gives none", () => {
  const home = mkdtempSync(path.join(tmpdir(), "eidos-raycast-"));
  const data = path.join(home, "data");
  mkdirSync(data);
  assert.deepEqual(knownWorkspaces(data), []);
  writeFileSync(path.join(data, "workspaces.json"), "{ not json");
  assert.deepEqual(knownWorkspaces(data), []);
  writeFileSync(path.join(data, "workspaces.json"), JSON.stringify({ version: 1, workspaces: "no" }));
  assert.deepEqual(knownWorkspaces(data), []);

  const home1 = path.join(home, "Eidos Home.eidos-workspace");
  writeFileSync(
    home1,
    JSON.stringify({
      eidos_workspace: 1,
      name: "  ",
      projects: [{ id: "a", name: "Core", path: "./core/Blueprints" }, { id: "b", path: "./jira" }, null],
    }),
  );
  const client = path.join(home, "client.eidos-workspace");
  writeFileSync(
    client,
    JSON.stringify({ eidos_workspace: 1, id: "w-1", name: "Client Work", look: { icon: "x" }, projects: [] }),
  );
  const newer = path.join(home, "newer.eidos-workspace");
  writeFileSync(newer, JSON.stringify({ eidos_workspace: 2, name: "Newer", projects: [] }));
  const notOne = path.join(home, "not.eidos-workspace");
  writeFileSync(notOne, JSON.stringify({ name: "Not", projects: [] }));
  const wrongKind = path.join(home, "other.json");
  writeFileSync(wrongKind, JSON.stringify({ eidos_workspace: 1, name: "Other", projects: [] }));
  writeFileSync(
    path.join(data, "workspaces.json"),
    JSON.stringify({
      version: 1,
      workspaces: [
        { file: home1, opened: "2026-12-01T00:00:00.000Z", left_out: ["b"] },
        { file: client, opened: "2026-12-20T00:00:00.000Z" },
        { file: home1, opened: "2026-12-30T00:00:00.000Z" },
        { file: newer, opened: "2026-12-21T00:00:00.000Z" },
        { file: notOne, opened: "2026-12-21T00:00:00.000Z" },
        { file: wrongKind, opened: "2026-12-21T00:00:00.000Z" },
        { file: path.join(home, "gone.eidos-workspace"), opened: "2026-12-21T00:00:00.000Z" },
        { file: "relative.eidos-workspace", opened: "2026-12-21T00:00:00.000Z" },
        null,
      ],
    }),
  );
  assert.deepEqual(
    knownWorkspaces(data).map(({ look, ...rest }) => ({ ...rest, icon: look.icon })),
    [
      { file: client, name: "Client Work", opened: "2026-12-20T00:00:00.000Z", projects: [], icon: null },
      { file: home1, name: "Eidos Home", opened: "2026-12-01T00:00:00.000Z", projects: ["Core", "jira"], icon: null },
    ],
    "an icon that is neither Lucide nor an emoji is dropped",
  );
});

function noLook(name: string) {
  return { name, icon: null, color: null, image: null };
}

function pretend(root: string, starred = false) {
  return { root, name: path.basename(root), opened: null, starred, look: noLook(path.basename(root)) };
}

test("a pin is added last and taken off in place, and moves only among the pins shown", () => {
  assert.deepEqual(togglePin(["/a"], "/b"), ["/a", "/b"]);
  assert.deepEqual(togglePin(["/a", "/b", "/c"], "/b"), ["/a", "/c"]);
  const pins = ["/a", "/hidden", "/b", "/c"];
  const shown = ["/a", "/b", "/c"];
  assert.equal(canMovePin(shown, "/a", -1), false, "the first cannot move up");
  assert.equal(canMovePin(shown, "/c", 1), false, "the last cannot move down");
  assert.equal(canMovePin(shown, "/hidden", 1), false, "a pin not shown has no moves");
  assert.deepEqual(
    movePin(pins, shown, "/b", -1),
    ["/b", "/hidden", "/a", "/c"],
    "past the hidden pin, which keeps its place",
  );
  assert.deepEqual(movePin(pins, shown, "/b", 1), ["/a", "/hidden", "/c", "/b"]);
  assert.deepEqual(movePin(pins, shown, "/a", -1), pins, "a move that cannot be made changes nothing");
});

test("Open Project's sections list each project and workspace once, and the type chosen filters every one", () => {
  const projects = [pretend("/star", true), pretend("/one"), pretend("/two"), pretend("/pinned-star", true)];
  const workspaces = [
    { file: "/w.eidos-workspace", name: "W", opened: null, projects: [], look: noLook("W") },
    { file: "/v.eidos-workspace", name: "V", opened: null, projects: [], look: noLook("V") },
  ];
  const pins = ["/two", "/gone", "/v.eidos-workspace", "/pinned-star"];
  const paths = (rows: Array<{ path: string }>) => rows.map((row) => row.path);
  const all = openSections(projects, workspaces, pins, "all");
  assert.deepEqual(
    paths(all.pinned),
    ["/two", "/v.eidos-workspace", "/pinned-star"],
    "in pin order, a gone pin not shown",
  );
  assert.deepEqual(paths(all.starred), ["/star"]);
  assert.deepEqual(paths(all.workspaces), ["/w.eidos-workspace"]);
  assert.deepEqual(paths(all.projects), ["/one"]);
  const onlyProjects = openSections(projects, workspaces, pins, "projects");
  assert.deepEqual(paths(onlyProjects.pinned), ["/two", "/pinned-star"]);
  assert.deepEqual(paths(onlyProjects.workspaces), []);
  const onlyWorkspaces = openSections(projects, workspaces, pins, "workspaces");
  assert.deepEqual(paths(onlyWorkspaces.pinned), ["/v.eidos-workspace"]);
  assert.deepEqual([...onlyWorkspaces.starred, ...onlyWorkspaces.projects], []);
});

test("Search Project lists the pinned projects first, in pin order, then the rest as they came", () => {
  const { pinned, rest } = pinnedFirst(
    [pretend("/a"), pretend("/b"), pretend("/c")],
    ["/c", "/w.eidos-workspace", "/a"],
  );
  assert.deepEqual([pinned.map((one) => one.root), rest.map((one) => one.root)], [["/c", "/a"], ["/b"]]);
});

// What a drawn look holds, read back from its light and dark SVGs.
function drawn(icon: ReturnType<typeof projectIcon>): { light: string; dark: string } | { file: string } {
  if (icon.kind === "file") return { file: icon.file };
  return { light: decodeURIComponent(icon.light), dark: decodeURIComponent(icon.dark) };
}

test("a project's look is its settings' icons.project alone, its image only by its own name and only when it is there", () => {
  const home = mkdtempSync(path.join(tmpdir(), "eidos-raycast-"));
  const root = project(path.join(home, "p"));
  const settings = path.join(root, ".eidos", "plugins", "eidosmd", "settings.yaml");
  writeFileSync(
    settings,
    [
      "product: Ledger",
      "icons:",
      "  folders:",
      "    specs:",
      "      icon: lucide:folder",
      "      color: red",
      "  blueprints:",
      "    B-A1:",
      "      icon: 🎉",
      "  project:",
      "    color: '#2A5AA8'",
      "",
    ].join("\n"),
  );
  assert.deepEqual(
    projectNameAndLook(root),
    {
      name: "Ledger",
      look: { name: "Ledger", icon: null, color: "#2a5aa8", image: null },
    },
    "a folder's or a blueprint's icon is never taken for the project's",
  );
  writeFileSync(
    settings,
    "product: Ledger\nicons:\n  project:\n    icon: lucide:book\n    image: ../../../secret.png\n",
  );
  writeFileSync(path.join(home, "secret.png"), "");
  assert.equal(projectNameAndLook(root).look.image, null, "an image is named, never a path");
  writeFileSync(settings, "product: Ledger\nicons:\n  project:\n    image: project-image.png\n");
  assert.equal(projectNameAndLook(root).look.image, null, "an image that is not there is no image");
  writeFileSync(path.join(root, ".eidos", "plugins", "eidosmd", "project-image.png"), "");
  assert.equal(
    projectNameAndLook(root).look.image,
    path.join(root, ".eidos", "plugins", "eidosmd", "project-image.png"),
  );
  writeFileSync(settings, "product: Ledger\nicons: [broken\n");
  assert.deepEqual(
    projectNameAndLook(root),
    {
      name: "Ledger",
      look: { name: "Ledger", icon: null, color: null, image: null },
    },
    "settings that do not parse still give the product, and no look",
  );
  assert.deepEqual(projectLook({ icons: { project: { icon: "not an icon", color: "chartreuse" } } }, root, "x"), {
    name: "x",
    icon: null,
    color: null,
    image: null,
  });
  assert.equal(projectLook({ icons: { project: { icon: "👩🏽‍💻" } } }, root, "x").icon, "👩🏽‍💻");
  assert.equal(projectLook({ icons: { project: { icon: "7" } } }, root, "x").icon, null, "a digit alone is no emoji");
});

test("a workspace's look is `look` in its file, its image a file beside it", () => {
  const home = mkdtempSync(path.join(tmpdir(), "eidos-raycast-"));
  const file = path.join(home, "Team.eidos-workspace");
  writeFileSync(path.join(home, "Team.workspace-image.webp"), "");
  assert.deepEqual(
    workspaceLook({ look: { icon: "lucide:rocket", color: "teal", image: "Team.workspace-image.webp" } }, file, "Team"),
    {
      name: "Team",
      icon: "lucide:rocket",
      color: "teal",
      image: path.join(home, "Team.workspace-image.webp"),
    },
  );
  assert.equal(workspaceLook({ look: { image: "sub/Team.workspace-image.webp" } }, file, "Team").image, null);
  assert.equal(workspaceLook({ look: { image: "Team.workspace-image.exe" } }, file, "Team").image, null);
  assert.deepEqual(workspaceLook({ look: "red" }, file, "Team"), {
    name: "Team",
    icon: null,
    color: null,
    image: null,
  });
});

test("a project's badge is its image, else its Lucide icon, else its emoji, else its letter, in its color or its name's hue", () => {
  const look = (part: object) => ({ name: "Acme", icon: null, color: null, image: null, ...part });
  assert.deepEqual(drawn(projectIcon(look({ image: "/p/project-image.png", icon: "lucide:book" }))), {
    file: "/p/project-image.png",
  });
  const lucide = drawn(projectIcon(look({ icon: "lucide:book", color: "teal" })));
  assert.ok("light" in lucide && lucide.light.includes("<path") && !lucide.light.includes("<text"));
  assert.ok(
    "light" in lucide && lucide.light.includes("#1f7a7a") && lucide.dark.includes("#6fcbcb"),
    "a tone, light and dark",
  );
  const emoji = drawn(projectIcon(look({ icon: "🚀" })));
  assert.ok("light" in emoji && emoji.light.includes(">🚀</text>"));
  const unknown = drawn(projectIcon(look({ icon: "lucide:no-such-icon", color: "#123abc" })));
  assert.ok("light" in unknown && unknown.light.includes(">A</text>"), "an icon Lucide lacks falls to the letter");
  assert.ok(
    "light" in unknown && unknown.light.includes("#123abc") && unknown.dark.includes("#123abc"),
    "a hex color in both",
  );
  assert.deepEqual(lookColors("#630d82", null), ["#630d82", "#a97aba"], "a deep color is lifted in dark to read");
  assert.deepEqual(lookColors("#fff59d", null), ["#8c8756", "#fff59d"], "a pale one is deepened in light");
  const plain = drawn(projectIcon(look({})));
  const [light, dark] = lookColors(null, "Acme");
  assert.ok("light" in plain && plain.light.includes(light) && plain.dark.includes(dark));
  assert.equal(tileHue("Acme"), tileHue("Acme"));
  assert.notEqual(tileHue("Academy"), tileHue("Ledger"), "names spread over the hues");
});

test("a letter that SVG would read as markup is escaped, and a letter past the BMP is kept whole", () => {
  const amp = drawn(projectIcon({ name: "& Co", icon: null, color: null, image: null }));
  assert.ok("light" in amp && amp.light.includes(">&#38;</text>"));
  const lt = drawn(projectIcon({ name: "<b>", icon: null, color: null, image: null }));
  assert.ok("light" in lt && lt.light.includes(">&#60;</text>") && !lt.light.includes("<b>"));
  assert.equal(letterOf("𝔊raph"), "𝔊");
  assert.equal(letterOf("ünder"), "Ü");
  assert.equal(letterOf("  "), "·");
  assert.equal(escapeXml(`"'`), "&#34;&#39;");
});

test("a workspace's mark is its image, else its icon, else the hub, in its color or the app's accent", () => {
  const look = (part: object) => ({ name: "W", icon: null, color: null, image: null, ...part });
  const hub = drawn(workspaceIcon(look({})));
  assert.ok(
    "light" in hub && hub.light.includes("#a8492a") && hub.dark.includes("#e08a63") && !hub.light.includes("<rect"),
  );
  const colored = drawn(workspaceIcon(look({ color: "purple" })));
  assert.ok("light" in colored && colored.light.includes("#6b3fa0"));
  const icon = drawn(workspaceIcon(look({ icon: "lucide:rocket" })));
  assert.ok("light" in icon && icon.light.includes("<path") && !icon.light.includes("M6.4 8a1.6"));
  assert.deepEqual(drawn(workspaceIcon(look({ image: "/w/W.workspace-image.png" }))), {
    file: "/w/W.workspace-image.png",
  });
});

test("a Lucide icon keeps every attribute of its shapes, the numbered ones of a line included", () => {
  assert.match(lucideShapes("lucide:gamepad-2") ?? "", /<line(?= )(?=[^>]* x1="6")(?=[^>]* x2="10")(?=[^>]* y1="11")/);
});
