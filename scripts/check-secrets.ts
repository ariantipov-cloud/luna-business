import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export interface SecretScanFinding {
  file: string;
  category: string;
}

const knownCredentialPatterns: ReadonlyArray<readonly [string, RegExp]> = [
  ["OpenAI-style API key", /\bsk-[A-Za-z0-9_-]{20,}\b/u],
  ["xAI API key", /\bxai-[A-Za-z0-9_-]{32,}\b/u],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})\b/u],
  ["Telegram bot token", /\b[0-9]{8,12}:[A-Za-z0-9_-]{35,}\b/u],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/u],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/u],
  ["Slack token", /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/u],
  ["private key material", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u],
  ["database URL with a password", /\bpostgres(?:ql)?:\/\/[^:/\s]+:[^@\s]{8,}@/iu]
];

const namedSecretAssignment = /^\s*(?:(?:export\s+)?(?:const|let|var)\s+)?[a-z0-9_$]*(?:api[_-]?key|access[_-]?token|bot[_-]?token|webhook[_-]?secret|client[_-]?secret|password)\s*[:=]\s*["'`]?([A-Za-z0-9_+-]{24,})["'`]?\s*[,;]?\s*$/gimu;
const exampleValue = /(?:synthetic|example|placeholder|changeme|replace-with|your[_-]?)/iu;

export function findSecretCategories(content: string): string[] {
  const categories = knownCredentialPatterns
    .filter(([, pattern]) => pattern.test(content))
    .map(([category]) => category);

  namedSecretAssignment.lastIndex = 0;
  for (const match of content.matchAll(namedSecretAssignment)) {
    const candidate = match[1];
    if (candidate !== undefined && !exampleValue.test(candidate)) {
      categories.push("credential-like value assigned to a secret variable");
      break;
    }
  }

  return [...new Set(categories)];
}

export function scanGitFiles(repositoryRoot = process.cwd()): SecretScanFinding[] {
  const root = resolve(repositoryRoot);
  const listedFiles = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: root,
    encoding: "buffer",
    stdio: ["ignore", "pipe", "pipe"]
  }).toString("utf8").split("\0").filter(Boolean);
  const findings: SecretScanFinding[] = [];

  for (const file of listedFiles) {
    const absolutePath = resolve(root, file);
    if (!absolutePath.startsWith(`${root}${sep}`)) continue;
    const fileInfo = lstatSync(absolutePath);
    if (!fileInfo.isFile() || fileInfo.isSymbolicLink()) continue;
    const contents = readFileSync(absolutePath);
    if (contents.includes(0)) continue;
    for (const category of findSecretCategories(contents.toString("utf8"))) {
      findings.push({ file, category });
    }
  }

  return findings;
}

function run(): number {
  const findings = scanGitFiles();
  if (findings.length === 0) {
    process.stdout.write("Secret scan passed: no credential patterns found in repository files.\n");
    return 0;
  }

  process.stderr.write("Possible credentials found; values are intentionally not displayed:\n");
  for (const finding of findings) {
    process.stderr.write(`- ${finding.file}: ${finding.category}\n`);
  }
  return 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = run();
  } catch {
    process.stderr.write("Secret scan could not inspect repository files.\n");
    process.exitCode = 2;
  }
}
