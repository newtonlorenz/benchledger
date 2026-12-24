import { execFileSync } from "node:child_process";
import { lstat, readdir, readFile } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Looks for private data in what could be published: files tracked by Git plus
// untracked files that are not ignored. Without Git, every file is scanned.

export const textExtensions = new Set([
  ".css",
  ".html",
  ".js",
  ".cjs",
  ".json",
  ".md",
  ".mjs",
  ".svg",
  ".ts",
  ".tsx",
  ".txt",
  ".webmanifest",
  ".yaml",
  ".yml"
]);
export const ignoredDirectories = new Set([
  ".git",
  "coverage",
  "dist",
  "node_modules",
  "private",
  "data",
  "backups"
]);
export const extensionlessTextFiles = new Set([
  ".dockerignore",
  ".env.example",
  ".gitignore",
  ".npmrc",
  "LICENSE"
]);

export const prohibited = [
  {
    label: "private Gmail message identifier",
    // Match a populated Gmail-style hexadecimal message ID, not the legacy
    // schema field name used by synthetic importer tests.
    pattern: /\b(?:email|gmail)_id\b\s*:\s*["'`][0-9a-f]{12,}["'`]/i
  },
  { label: "Amazon order number", pattern: /\b\d{3}-\d{7}-\d{7}\b/ },
  { label: "Bambu order number", pattern: /\bEN\d{18,}\b/ },
  { label: "private inventory source path", pattern: /(?:^|["'`\s])\.\.\/inventory\/inventory\.json\b/ },
  { label: "plaintext bearer token", pattern: /authorization\s*[:=]\s*["'`]bearer\s+[a-z0-9._~-]{32,}/i },
  {
    label: "legacy brand identifier",
    pattern: new RegExp(["forge", "[ _-]?", "ledger"].join(""), "i")
  },
  { label: "local macOS user path", pattern: /\/Users\/[^/\s]+\// },
  { label: "private deployment address", pattern: /\b192\.168\.4\.(?:34|54)\b/ },
  {
    label: "maintainer private identity",
    pattern: new RegExp(`\\b${["Grae", "tzer"].join("")}\\b`, "i")
  }
];

export function isScannedTextFile(relativePath) {
  const name = basename(relativePath);
  return textExtensions.has(extname(name)) || extensionlessTextFiles.has(name);
}

/** Returns the labels of every prohibited pattern found in the content. */
export function findProhibited(content) {
  return prohibited.filter((rule) => rule.pattern.test(content)).map((rule) => rule.label);
}

/**
 * Lists repository-relative paths Git would publish: tracked files plus
 * untracked files that are not ignored. Returns null when Git is unavailable
 * or the directory is not a work tree, so callers can fall back to a walk.
 */
export function gitCandidateFiles(rootPath) {
  try {
    const output = execFileSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: rootPath, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 }
    );
    return [...new Set(output.split("\0").filter(Boolean))];
  } catch {
    return null;
  }
}

async function walk(rootPath, directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(rootPath, path)));
    else files.push(relative(rootPath, path));
  }
  return files;
}

/** Repository-relative paths of everything that would be published. */
export async function publishedFiles(rootPath, { useGit = true } = {}) {
  const listed = useGit ? gitCandidateFiles(rootPath) : null;
  if (!listed) return (await walk(rootPath, rootPath)).sort();
  const files = [];
  for (const rel of listed) {
    // A tracked file that is gone from the work tree has nothing to publish.
    const found = await lstat(join(rootPath, rel)).catch(() => null);
    if (found?.isFile() || found?.isSymbolicLink()) files.push(rel);
  }
  return files.sort();
}

/** Those that Git knows by another spelling than the disk. macOS and Windows open them all the same, and Linux does not find them. */
export async function misspelled(rootPath, files) {
  const folders = new Map();
  const isThere = async (folder, name) => {
    if (!folders.has(folder)) folders.set(folder, readdir(join(rootPath, folder)).catch(() => []));
    return (await folders.get(folder)).includes(name);
  };
  const wrong = [];
  for (const file of files) {
    const parts = file.split("/");
    const found = await Promise.all(parts.map((name, depth) => isThere(parts.slice(0, depth).join("/"), name)));
    if (found.includes(false)) wrong.push(file);
  }
  return wrong;
}

/** The text files among them. */
export const collectFiles = async (rootPath, options) => (await publishedFiles(rootPath, options)).filter(isScannedTextFile);

export async function scan(rootPath, options) {
  const findings = [];
  for (const rel of await collectFiles(rootPath, options)) {
    const content = await readFile(join(rootPath, rel), "utf8");
    for (const label of findProhibited(content)) findings.push(`${rel.split(sep).join("/")}: ${label}`);
  }
  return findings;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const rootPath = fileURLToPath(new URL("../", import.meta.url));
  const findings = await scan(rootPath);
  if (findings.length > 0) {
    console.error("BenchLedger privacy scan failed:\n" + findings.map((finding) => `- ${finding}`).join("\n"));
    process.exit(1);
  }
  console.log("BenchLedger privacy scan passed.");
}
