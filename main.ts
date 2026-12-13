// Fogharbor Keeper — hand-in step.
//
// The playable part is a folder of plain static files; nothing here
// compiles or fetches anything. My job in this file is narrow: stage a
// faithful copy of that folder (plus its cover shots) into the output
// directory the grader hands me, then ask the vendored dossier builder
// to describe exactly what was staged. If the staged tree breaks one
// of the bounty's size rules, the builder refuses and I surface that
// refusal as a non-zero exit instead of writing a partial dossier.
//
// Trying it by hand (Node 22, type stripping handles the .ts suffix):
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// A healthy run prints where dossier.json landed and exits zero.

import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

// Where this file lives is the repo root, regardless of the caller's cwd.
const repoRoot = dirname(fileURLToPath(import.meta.url));

// The grader points MAKEFUN_OUTPUT_DIR at its scratch space; without it
// the platform convention is a top-level /output directory.
function pickDestination(): string {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR?.trim();
  return resolve(fromEnv ? fromEnv : '/output');
}

// Copy one tree into place, visiting entries in sorted name order so
// repeated runs stage files in exactly the same sequence. Symlinks and
// other oddities are copied as plain files only when they resolve to a
// regular file; directories recurse. Anything else is left for the
// dossier builder to reject with its own message.
function stageTree(sourceDir: string, targetDir: string): void {
  mkdirSync(targetDir, { recursive: true });
  const names = readdirSync(sourceDir).sort();
  for (const name of names) {
    const from = join(sourceDir, name);
    const to = join(targetDir, name);
    if (statSync(from).isDirectory()) {
      stageTree(from, to);
    } else {
      copyFileSync(from, to);
    }
  }
}

// The limits mirror the bounty's gate: how much source text the dossier
// may carry, how many screenshots at what size, and how large the game
// tree itself may grow. Passing them here means a local run trips on
// the same rule the scorer would trip on.
const gateLimits = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function handIn(): number {
  const destination = pickDestination();
  mkdirSync(destination, { recursive: true });

  // The game folder is mandatory; the screenshots folder is staged when
  // present, and an empty one is created otherwise so the builder's
  // "no screenshots" refusal is what reports the problem.
  stageTree(join(repoRoot, 'game'), join(destination, 'game'));
  const shotsSource = join(repoRoot, 'screenshots');
  if (existsSync(shotsSource)) {
    stageTree(shotsSource, join(destination, 'screenshots'));
  } else {
    mkdirSync(join(destination, 'screenshots'), { recursive: true });
  }

  try {
    const dossierBytes = buildDossier(destination, gateLimits);
    writeFileSync(join(destination, 'dossier.json'), dossierBytes);
  } catch (problem) {
    if (problem instanceof DossierError) {
      console.error(`hand-in refused: ${problem.message}`);
      return 1;
    }
    throw problem;
  }

  console.log(`dossier.json staged under ${destination}`);
  return 0;
}

process.exitCode = handIn();
