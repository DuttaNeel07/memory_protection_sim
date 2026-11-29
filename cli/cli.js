#!/usr/bin/env node
/**
 * @file cli.js
 * @description Main command-line entry point for the Memory Protection Simulator.
 * 
 * RUN MODES:
 * 1. Interactive REPL:      node cli/cli.js
 * 2. Single Command Mode:   node cli/cli.js -c "read 1 0x2004"
 * 3. Script / Batch Mode:   node cli/cli.js --script cli/scripts/full_demo.msim
 * 
 * OPTIONS:
 *   --no-color       Disable ANSI color escapes
 *   --frames N       Set physical memory frame count (default 16)
 *   --pagesize N     Set page size in bytes (256, 1024, 4096)
 *   --mode MODE      Set memory architecture: paging or segmentation
 *   --json           Print machine-readable JSON per command
 *   --quiet          Suppress startup banner and prompt echoes
 *   -c CMD           Execute a single command and exit
 *   --script FILE    Execute a batch .msim script file
 *   -h, --help       Display CLI help and options
 */

import fs from 'node:fs';
import process from 'node:process';
import { Session } from './session.js';
import { dispatchCommand } from './commands.js';
import { startRepl } from './repl.js';

/**
 * Parses command-line flags from process.argv
 * @param {string[]} argv 
 */
export function parseCliArgs(argv) {
  const flags = {
    noColor: false,
    json: false,
    quiet: false,
    command: null,
    scriptFile: null,
    frames: null,
    pageSize: null,
    mode: null,
    help: false
  };

  const args = argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--no-color') {
      flags.noColor = true;
    } else if (arg === '--json') {
      flags.json = true;
    } else if (arg === '--quiet' || arg === '-q') {
      flags.quiet = true;
    } else if (arg === '-h' || arg === '--help') {
      flags.help = true;
    } else if (arg === '-c') {
      flags.command = args[++i] || '';
    } else if (arg === '--script') {
      flags.scriptFile = args[++i] || null;
    } else if (arg === '--frames') {
      flags.frames = parseInt(args[++i], 10);
    } else if (arg === '--pagesize') {
      flags.pageSize = parseInt(args[++i], 10);
    } else if (arg === '--mode') {
      flags.mode = (args[++i] || '').toUpperCase();
    }
  }

  return flags;
}

/**
 * Main execution flow
 */
async function main() {
  const flags = parseCliArgs(process.argv);

  if (flags.help) {
    console.log(`
Memory Protection Simulator CLI
Usage:
  node cli/cli.js [options]
  node cli/cli.js -c "<command>"
  node cli/cli.js --script <file.msim>

Options:
  --no-color       Disable colored output
  --frames <n>     Physical RAM frames (default 16)
  --pagesize <n>   Page size in bytes: 256, 1024, or 4096 (default 4096)
  --mode <mode>    Architecture: paging or segmentation (default paging)
  --json           Print output as JSON objects
  --quiet, -q      Suppress greeting banner
  -c "<command>"   Execute a single command and exit
  --script <file>  Execute a batch script file
  -h, --help       Show this help message
`);
    process.exit(0);
  }

  // Automatic no-color when output is piped or NO_COLOR is set
  const isPiped = !process.stdout.isTTY;
  const enableColor = !flags.noColor && !flags.json && !isPiped && !process.env.NO_COLOR;

  // Initialize session with CLI options
  const session = new Session({
    frames: flags.frames || undefined,
    pageSize: flags.pageSize || undefined,
    mode: flags.mode || undefined,
    color: enableColor,
    json: flags.json,
    quiet: flags.quiet
  });

  // MODE 1: Command mode (-c)
  if (flags.command !== null) {
    const rawCmds = flags.command.split(/[;\n]/).map(c => c.trim()).filter(Boolean);
    let lastCode = 0;

    for (const cmd of rawCmds) {
      if (rawCmds.length > 1 && !flags.json && !flags.quiet) {
        console.log(`> ${cmd}`);
      }

      const res = await dispatchCommand(session, cmd);

      if (flags.json) {
        console.log(JSON.stringify(res.json ?? { ok: res.ok, message: res.text }));
      } else if (res.text) {
        console.log(res.text);
      }

      if (!res.ok && res.code === 2) {
        lastCode = 2;
        break;
      }
    }

    process.exit(lastCode);
  }

  // MODE 2: Script / Batch execution mode (--script <file>)
  if (flags.scriptFile !== null) {
    if (!fs.existsSync(flags.scriptFile)) {
      console.error(`Error: Script file not found: ${flags.scriptFile}`);
      process.exit(3); // Exit code 3 = script file error
    }

    let fileContent = '';
    try {
      fileContent = fs.readFileSync(flags.scriptFile, 'utf8');
    } catch (err) {
      console.error(`Error reading script file: ${err.message}`);
      process.exit(3);
    }

    const lines = fileContent.split(/\r?\n/);
    let exitCode = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#')) {
        continue;
      }

      // Echo each command before its output in batch mode (unless in JSON mode)
      if (!flags.json && !flags.quiet) {
        console.log(`> ${line}`);
      }

      const res = await dispatchCommand(session, line);

      if (flags.json) {
        console.log(JSON.stringify(res.json ?? { ok: res.ok, message: res.text }));
      } else if (res.text) {
        console.log(res.text);
      }

      // Exit code check: A denied access is NOT an error (exit 0)
      // Only invalid/unknown commands exit with code 2
      if (!res.ok && res.code === 2) {
        console.error(`Batch execution error on line ${i + 1}: ${res.error}`);
        process.exit(2);
      }
    }

    process.exit(exitCode);
  }

  // MODE 3: Interactive REPL
  await startRepl(session);
}

// Execute when run as main script
main().catch((err) => {
  console.error('Fatal CLI Error:', err);
  process.exit(1);
});
