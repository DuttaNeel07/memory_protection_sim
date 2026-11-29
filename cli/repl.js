/**
 * @file repl.js
 * @description Interactive Read-Eval-Print Loop (REPL) using Node.js readline.
 * 
 * FEATURES:
 * - Custom prompt: 'memsim> '
 * - In-memory history and line-editing
 * - Tab-completion for commands, subcommands, and active PIDs
 * - Graceful exit on Ctrl+D (EOF) or Ctrl+C (SIGINT)
 */

import readline from 'node:readline';
import { dispatchCommand, COMMANDS } from './commands.js';

/**
 * Tab-completer function for readline
 * @param {import('./session.js').Session} session 
 * @param {string} line 
 * @returns {[string[], string]}
 */
export function createCompleter(session) {
  return function completer(line) {
    const tokens = line.trimStart().split(/\s+/);
    const commandList = Object.keys(COMMANDS);

    if (tokens.length <= 1) {
      const current = tokens[0] || '';
      const hits = commandList.filter(c => c.startsWith(current.toLowerCase()));
      return [hits.length ? hits : commandList, current];
    }

    const first = tokens[0].toLowerCase();

    // Subcommand completion for 'config set <param>'
    if (first === 'config' && tokens.length === 2) {
      const sub = ['set'];
      const hits = sub.filter(s => s.startsWith(tokens[1].toLowerCase()));
      return [hits.length ? hits : sub, tokens[1]];
    }

    if (first === 'config' && tokens[1]?.toLowerCase() === 'set' && tokens.length === 3) {
      const params = ['frames', 'pagesize', 'mode', 'tlb', 'tlbsize', 'tlbpolicy', 'replace', 'nx'];
      const hits = params.filter(p => p.startsWith(tokens[2].toLowerCase()));
      return [hits.length ? hits : params, tokens[2]];
    }

    // Subcommand completion for 'scenario <list|run>'
    if (first === 'scenario' && tokens.length === 2) {
      const sub = ['list', 'run'];
      const hits = sub.filter(s => s.startsWith(tokens[1].toLowerCase()));
      return [hits.length ? hits : sub, tokens[1]];
    }

    // Subcommand completion for 'export <log|stats>'
    if (first === 'export' && tokens.length === 2) {
      const sub = ['log', 'stats'];
      const hits = sub.filter(s => s.startsWith(tokens[1].toLowerCase()));
      return [hits.length ? hits : sub, tokens[1]];
    }

    // PID completion for commands expecting a PID as second token
    const pidCommands = ['kill', 'pt', 'seg', 'fork', 'read', 'write', 'exec', 'access', 'trace', 'protect'];
    if (pidCommands.includes(first) && tokens.length === 2) {
      const activePids = Array.from(session.processes.keys()).map(String);
      const hits = activePids.filter(p => p.startsWith(tokens[1]));
      return [hits.length ? hits : activePids, tokens[1]];
    }

    return [[], line];
  };
}

/**
 * Starts the interactive REPL session
 * @param {import('./session.js').Session} session 
 * @returns {Promise<void>}
 */
export function startRepl(session) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: 'memsim> ',
      completer: createCompleter(session)
    });

    if (!session.config.quiet && !session.config.json) {
      console.log('Memory Protection Simulator Interactive CLI (Type "help" for commands, "exit" to quit)');
      console.log(`Paging Architecture: ${session.config.frames} frames x ${session.config.pageSize}B | Mode: ${session.config.mode}\n`);
    }

    rl.prompt();

    rl.on('line', async (line) => {
      const trimmed = line.trim();
      if (!trimmed) {
        rl.prompt();
        return;
      }

      const res = await dispatchCommand(session, trimmed);

      if (session.config.json) {
        console.log(JSON.stringify(res.json ?? { ok: res.ok, message: res.text }));
      } else if (res.text) {
        console.log(res.text);
      }

      if (res.exit) {
        rl.close();
        return;
      }

      rl.prompt();
    });

    rl.on('close', () => {
      resolve();
    });

    rl.on('SIGINT', () => {
      console.log('\nUse "exit" or Ctrl+D to quit.');
      rl.prompt();
    });
  });
}
