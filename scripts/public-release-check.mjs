/** Checks that what would be published is complete and safe to publish: npm run public:check */
import { access, lstat, readFile } from "node:fs/promises";
import { basename, dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { misspelled, publishedFiles } from "./privacy-scan.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const findings = [];

const requiredFiles = [
  "README.md",
  "LICENSE",
  "CHANGELOG.md",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "SECURITY.md",
  "SUPPORT.md",
  "docs/assets/bench.png",
  "docs/assets/bench-dark.png",
  "docs/assets/together.webp",
  "docs/assets/mark.svg",
  ".github/pull_request_template.md",
  ".github/ISSUE_TEMPLATE/bug_report.yml",
  ".github/ISSUE_TEMPLATE/feature_request.yml"
];
const runtimeFiles = new Set([".db", ".key", ".log", ".p12", ".pem", ".pfx", ".sqlite", ".sqlite3"]);

const exists = (path) => access(path).then(() => true, () => false);
const readText = (relative) => readFile(join(root, relative), "utf8");

for (const required of requiredFiles) {
  if (!(await exists(join(root, required)))) findings.push(`${required}: required file is missing`);
}

const files = await publishedFiles(root);
for (const file of await misspelled(root, files)) findings.push(`${file}: the disk spells this name with other capitals, so Linux would not find it. Rename it with git mv -f`);

for (const file of files) {
  const name = basename(file);
  if ((await lstat(join(root, file))).isSymbolicLink()) findings.push(`${file}: symbolic links are not allowed in the public source`);
  if (/^\.env(?:\.|$)/u.test(name) && name !== ".env.example") findings.push(`${file}: environment file must not be published`);
  if (runtimeFiles.has(extname(name).toLowerCase()) || /^id_(?:rsa|ed25519)$/u.test(name)) findings.push(`${file}: possible credential, database or log`);
}

const packages = files.filter((file) => basename(file) === "package.json");
for (const file of packages) {
  const { license, private: unpublished } = JSON.parse(await readText(file));
  if (license !== "Apache-2.0") findings.push(`${file}: license must be Apache-2.0`);
  if (unpublished !== true) findings.push(`${file}: must stay private until publishing packages is approved`);
}

const lockfile = JSON.parse(await readText("package-lock.json"));
for (const [path, { license, link }] of Object.entries(lockfile.packages ?? {})) {
  if (!path.includes("node_modules/") || link) continue;
  if (!license) findings.push(`package-lock.json: ${path} has no recorded license`);
  if (/\b(?:AGPL|GPL|SSPL)\b|Commons-Clause/iu.test(license ?? "")) findings.push(`package-lock.json: ${path} uses ${license}, which needs a review`);
}

/** Every published file and folder, spelled the way Linux needs it. */
const published = new Set(files.flatMap((file) => file.split("/").map((_name, depth, parts) => parts.slice(0, depth + 1).join("/"))));
for (const file of files.filter((path) => extname(path) === ".md")) {
  // Code blocks show examples, not links.
  const content = (await readText(file)).replace(/```[\s\S]*?```|`[^`\n]*`/gu, "");
  for (const [, raw] of content.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/gu)) {
    const target = decodeURIComponent(raw.trim().replace(/^<|>$/gu, "").split("#", 1)[0]);
    if (!target || /^(?:https?|mailto):/iu.test(target)) continue;
    const path = normalize(join(dirname(file), target)).replace(/\/$/u, "");
    if (path !== "." && !published.has(path)) findings.push(`${file}: links to ${target}, which is not published`);
  }
}

if (files.includes(".npmrc") && /(?:_authToken|_password|username)\s*=\s*(?!\$\{)[^\s#]+/iu.test(await readText(".npmrc"))) {
  findings.push(".npmrc: possible registry credential");
}

if (findings.length > 0) {
  console.error(`Public release check failed:\n${findings.map((finding) => `- ${finding}`).join("\n")}`);
  process.exit(1);
}
console.log(`Public release check passed: ${files.length} files, ${packages.length} packages.`);
