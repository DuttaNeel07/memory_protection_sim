/**
 * @file commands.js
 * @description Central Command Registry for the Memory Protection Simulator CLI.
 * Maps command keywords to usage definitions, argument validators, and execution handlers.
 */

import fs from 'node:fs';
import {
  parseAddress,
  parsePermissions,
  parseAccessType,
  parsePositiveInt,
  findClosestCommand,
  tokenize
} from './parser.js';
import {
  renderHelp,
  renderConfig,
  renderAccessShort,
  renderTrace,
  renderProcessList,
  renderPageTable,
  renderSegmentTable,
  renderMemoryMap,
  renderTlb,
  renderStats,
  renderLog,
  green,
  red,
  yellow,
  cyan,
  bold,
  dim
} from './render.js';
import { SCENARIO_DEFINITIONS } from '../js/core/scenarios.js';

/**
 * Command Registry Mapping
 * @type {Record<string, { usage: string, description: string, details?: string, handler: Function }>}
 */
export const COMMANDS = {
  // ---------------------------------------------------------------------------
  // Setup & Configuration
  // ---------------------------------------------------------------------------
  help: {
    usage: 'help [command]',
    description: 'List all commands or view detailed usage of one',
    handler: async (session, args) => {
      const specific = args[0] || null;
      const text = renderHelp(COMMANDS, specific, session.config.color);
      return { ok: true, text, json: { command: 'help', specific } };
    }
  },

  config: {
    usage: 'config [set <param> <value>]',
    description: 'View or modify system hardware settings',
    details: 'Parameters: frames <n>, pagesize <256|1024|4096>, mode <paging|segmentation>, tlb <on|off>, tlbsize <n>, replace <fifo|lru>, nx <on|off>',
    handler: async (session, args) => {
      if (args.length === 0) {
        const text = renderConfig(session.config, session.config.color);
        return { ok: true, text, json: session.config };
      }

      if (args[0].toLowerCase() === 'set') {
        if (args.length < 3) {
          return {
            ok: false,
            text: red(`Usage: config set <param> <value>`, session.config.color),
            error: 'Missing arguments'
          };
        }
        const param = args[1];
        const val = args[2];
        const res = session.setConfig(param, val);

        if (res.ok) {
          return {
            ok: true,
            text: green(`[OK] ${res.message}`, session.config.color),
            json: { ok: true, param, value: val, message: res.message }
          };
        } else {
          return {
            ok: false,
            text: red(`[CONFIG ERROR] ${res.error}`, session.config.color),
            error: res.error,
            json: { ok: false, error: res.error }
          };
        }
      }

      return {
        ok: false,
        text: red(`Invalid config command. Usage: config or config set <param> <value>`, session.config.color),
        error: 'Invalid syntax'
      };
    }
  },

  reset: {
    usage: 'reset',
    description: 'Reinitialize RAM and subsystems to clean state',
    handler: async (session) => {
      const res = session.reset();
      return {
        ok: true,
        text: green(`[OK] ${res.message}`, session.config.color),
        json: { ok: true, action: 'reset' }
      };
    }
  },

  // ---------------------------------------------------------------------------
  // Process Management
  // ---------------------------------------------------------------------------
  create: {
    usage: 'create <name> <pages>',
    description: 'Create a new process with the specified number of pages',
    details: 'Allocates standard memory regions: Code (r-x), Data (rw-), Heap (rw-), Stack (rw-). Page 0 is reserved as unmapped null trap.',
    handler: async (session, args) => {
      if (args.length < 2) {
        return { ok: false, text: red('Usage: create <name> <pages>', session.config.color), error: 'Usage: create <name> <pages>' };
      }
      const name = args[0];
      const pageRes = parsePositiveInt(args[1], 1, 128);
      if (!pageRes.ok) {
        return { ok: false, text: red(`Invalid page count: ${pageRes.error}`, session.config.color), error: pageRes.error };
      }

      const res = session.createProcess(name, pageRes.value);
      if (!res.ok) {
        return { ok: false, text: red(`[CREATE FAILED] ${res.error}`, session.config.color), error: res.error };
      }

      const text = `${green('[OK]', session.config.color)} Created process '${name}' with PID ${res.pid} (${pageRes.value} virtual pages allocated).`;
      return { ok: true, text, json: { ok: true, pid: res.pid, name, pages: pageRes.value } };
    }
  },

  kill: {
    usage: 'kill <pid>',
    description: 'Forcibly terminate a process and reclaim its physical frames',
    handler: async (session, args) => {
      if (args.length < 1) {
        return { ok: false, text: red('Usage: kill <pid>', session.config.color), error: 'Usage: kill <pid>' };
      }
      const pidRes = parsePositiveInt(args[0], 0);
      if (!pidRes.ok) return { ok: false, text: red(pidRes.error, session.config.color), error: pidRes.error };

      const res = session.killProcess(pidRes.value);
      if (!res.ok) {
        return { ok: false, text: red(`[KILL FAILED] ${res.error}`, session.config.color), error: res.error };
      }

      const text = `${green('[OK]', session.config.color)} Terminated process ${res.name} (PID ${res.pid}). Reclaimed frames: [${res.freedFrames.join(', ') || 'none'}].`;
      return { ok: true, text, json: { ok: true, pid: res.pid, freedFrames: res.freedFrames } };
    }
  },

  ps: {
    usage: 'ps',
    description: 'Display table of all processes, state, and frame usage',
    handler: async (session) => {
      const text = renderProcessList(Array.from(session.processes.values()), session.physicalMemory, session.config.color);
      const list = Array.from(session.processes.values()).map(p => ({
        pid: p.pid,
        name: p.name,
        state: p.state,
        pages: p.pageTable.size()
      }));
      return { ok: true, text, json: list };
    }
  },

  fork: {
    usage: 'fork <pid>',
    description: 'Simulate fork() with Copy-On-Write',
    details: 'Duplicates parent process page table, sharing physical frames as read-only. First write triggers a private copy.',
    handler: async (session, args) => {
      if (args.length < 1) {
        return { ok: false, text: red('Usage: fork <pid>', session.config.color), error: 'Usage: fork <pid>' };
      }
      const pidRes = parsePositiveInt(args[0], 1);
      if (!pidRes.ok) return { ok: false, text: red(pidRes.error, session.config.color), error: pidRes.error };

      const res = session.forkProcess(pidRes.value);
      if (!res.ok) {
        return { ok: false, text: red(`[FORK FAILED] ${res.error}`, session.config.color), error: res.error };
      }

      const text = `${green('[OK]', session.config.color)} Forked PID ${res.parentPid} -> Created Child PID ${res.childPid} ('${res.childName}') with Copy-On-Write. Shared pages set to read-only.`;
      return { ok: true, text, json: { ok: true, parentPid: res.parentPid, childPid: res.childPid } };
    }
  },

  protect: {
    usage: 'protect <pid> <page> <perms>',
    description: 'Change permission mask on a page table entry (e.g. protect 1 0 r--)',
    details: 'Permissions must be a 3-character string: rwx, r-x, rw-, r--, or ---',
    handler: async (session, args) => {
      if (args.length < 3) {
        return { ok: false, text: red('Usage: protect <pid> <page> <perms>', session.config.color), error: 'Usage: protect <pid> <page> <perms>' };
      }
      const pidRes = parsePositiveInt(args[0], 0);
      const pageRes = parsePositiveInt(args[1], 0);
      const permsRes = parsePermissions(args[2]);

      if (!pidRes.ok) return { ok: false, text: red(pidRes.error, session.config.color), error: pidRes.error };
      if (!pageRes.ok) return { ok: false, text: red(pageRes.error, session.config.color), error: pageRes.error };
      if (!permsRes.ok) return { ok: false, text: red(permsRes.error, session.config.color), error: permsRes.error };

      const res = session.protectPage(pidRes.value, pageRes.value, permsRes);
      if (!res.ok) {
        return { ok: false, text: red(`[PROTECT FAILED] ${res.error}`, session.config.color), error: res.error };
      }

      const text = `${green('[OK]', session.config.color)} ${res.message}`;
      return { ok: true, text, json: { ok: true, pid: pidRes.value, page: pageRes.value, perms: permsRes.mask } };
    }
  },

  share: {
    usage: 'share <pidA> <pageA> <pidB> <pageB> <permsB>',
    description: 'Map Process A physical frame into Process B with specified permissions',
    handler: async (session, args) => {
      if (args.length < 5) {
        return { ok: false, text: red('Usage: share <pidA> <pageA> <pidB> <pageB> <permsB>', session.config.color), error: 'Missing arguments' };
      }
      const pidA = parsePositiveInt(args[0], 0);
      const pageA = parsePositiveInt(args[1], 0);
      const pidB = parsePositiveInt(args[2], 0);
      const pageB = parsePositiveInt(args[3], 0);
      const permsB = parsePermissions(args[4]);

      if (!pidA.ok || !pageA.ok || !pidB.ok || !pageB.ok || !permsB.ok) {
        return { ok: false, text: red('Invalid share arguments. Check PIDs, page numbers, and permission string.', session.config.color), error: 'Invalid arguments' };
      }

      const res = session.sharePage(pidA.value, pageA.value, pidB.value, pageB.value, permsB);
      if (!res.ok) {
        return { ok: false, text: red(`[SHARE FAILED] ${res.error}`, session.config.color), error: res.error };
      }

      const text = `${green('[OK]', session.config.color)} ${res.message}`;
      return { ok: true, text, json: { ok: true, pidA: pidA.value, pageA: pageA.value, pidB: pidB.value, pageB: pageB.value, permsB: permsB.mask } };
    }
  },

  // ---------------------------------------------------------------------------
  // Memory Access Commands
  // ---------------------------------------------------------------------------
  read: {
    usage: 'read <pid> <addr>',
    description: 'Issue READ access (instruction fetch or data read)',
    handler: async (session, args) => handleGenericAccess(session, args, 'READ', false)
  },

  write: {
    usage: 'write <pid> <addr>',
    description: 'Issue WRITE access (store or modify data)',
    handler: async (session, args) => handleGenericAccess(session, args, 'WRITE', false)
  },

  exec: {
    usage: 'exec <pid> <addr>',
    description: 'Issue EXECUTE access (branch / execute instruction)',
    handler: async (session, args) => handleGenericAccess(session, args, 'EXECUTE', false)
  },

  access: {
    usage: 'access <pid> <addr> <r|w|x>',
    description: 'Generic memory access with specified type',
    handler: async (session, args) => {
      if (args.length < 3) {
        return { ok: false, text: red('Usage: access <pid> <addr> <r|w|x>', session.config.color), error: 'Usage: access <pid> <addr> <r|w|x>' };
      }
      const type = parseAccessType(args[2]);
      if (!type) {
        return { ok: false, text: red(`Invalid access type '${args[2]}'. Use 'r', 'w', or 'x'.`, session.config.color), error: 'Invalid access type' };
      }
      return handleGenericAccess(session, [args[0], args[1]], type, false);
    }
  },

  trace: {
    usage: 'trace <pid> <addr> <r|w|x>',
    description: 'Detailed 9-stage hardware MMU translation step trace',
    details: 'Displays an ASCII table showing every evaluation step: split, bounds, TLB, page table walk, present bit, privilege, permissions, and physical address computation.',
    handler: async (session, args) => {
      if (args.length < 3) {
        return { ok: false, text: red('Usage: trace <pid> <addr> <r|w|x>', session.config.color), error: 'Usage: trace <pid> <addr> <r|w|x>' };
      }
      const type = parseAccessType(args[2]);
      if (!type) {
        return { ok: false, text: red(`Invalid access type '${args[2]}'. Use 'r', 'w', or 'x'.`, session.config.color), error: 'Invalid access type' };
      }
      return handleGenericAccess(session, [args[0], args[1]], type, true);
    }
  },

  // ---------------------------------------------------------------------------
  // Hardware Inspection
  // ---------------------------------------------------------------------------
  pt: {
    usage: 'pt <pid>',
    description: 'Display page table of a process (VPN, Frame, V, P, Perms, D, Ref)',
    handler: async (session, args) => {
      if (args.length < 1) {
        return { ok: false, text: red('Usage: pt <pid>', session.config.color), error: 'Usage: pt <pid>' };
      }
      const pidRes = parsePositiveInt(args[0], 0);
      if (!pidRes.ok) return { ok: false, text: red(pidRes.error, session.config.color), error: pidRes.error };

      const proc = session.processes.get(pidRes.value);
      if (!proc) return { ok: false, text: red(`Process ${pidRes.value} not found.`, session.config.color), error: 'Not found' };

      const text = renderPageTable(proc, session.config.color);
      return { ok: true, text, json: proc.pageTable.getAllEntries() };
    }
  },

  seg: {
    usage: 'seg <pid>',
    description: 'Display segment table (Base, Limit, Perms) in Segmentation mode',
    handler: async (session, args) => {
      if (args.length < 1) {
        return { ok: false, text: red('Usage: seg <pid>', session.config.color), error: 'Usage: seg <pid>' };
      }
      const pidRes = parsePositiveInt(args[0], 0);
      if (!pidRes.ok) return { ok: false, text: red(pidRes.error, session.config.color), error: pidRes.error };

      const proc = session.processes.get(pidRes.value);
      if (!proc) return { ok: false, text: red(`Process ${pidRes.value} not found.`, session.config.color), error: 'Not found' };

      const text = renderSegmentTable(proc, session.config.color);
      return { ok: true, text, json: Array.from(proc.segmentTable.values()) };
    }
  },

  mem: {
    usage: 'mem',
    description: 'Display physical memory map (Frame table, owner PIDs, free frames)',
    handler: async (session) => {
      const text = renderMemoryMap(session.physicalMemory, session.config.color);
      return { ok: true, text, json: session.physicalMemory.getStats() };
    }
  },

  tlb: {
    usage: 'tlb [flush]',
    description: 'Display TLB cache contents and hit/miss counts, or flush entries',
    handler: async (session, args) => {
      if (args[0] && args[0].toLowerCase() === 'flush') {
        session.tlb.flush();
        const text = `${green('[OK]', session.config.color)} TLB flushed. All associative slots cleared.`;
        return { ok: true, text, json: { ok: true, action: 'tlb_flush' } };
      }

      const text = renderTlb(session.tlb, session.config.color);
      return { ok: true, text, json: session.tlb.getStats() };
    }
  },

  log: {
    usage: 'log [n | clear]',
    description: 'View recent memory access audit log entries (default 10) or clear history',
    handler: async (session, args) => {
      if (args[0] && args[0].toLowerCase() === 'clear') {
        session.faultHandler.reset();
        return { ok: true, text: green('[OK] Access log history cleared.', session.config.color), json: { ok: true, action: 'log_clear' } };
      }

      const count = args[0] ? parseInt(args[0], 10) || 10 : 10;
      const text = renderLog(session.faultHandler.getLogs(), count, session.config.color);
      return { ok: true, text, json: session.faultHandler.getLogs().slice(0, count) };
    }
  },

  stats: {
    usage: 'stats',
    description: 'Display system fault counts with ASCII bar chart, EAT, and RAM usage',
    handler: async (session) => {
      const faultStats = session.faultHandler.getStats();
      const tlbStats = session.tlb.getStats();
      const memStats = session.physicalMemory.getStats();

      const text = renderStats(faultStats, tlbStats, memStats, session.config.color);
      return {
        ok: true,
        text,
        json: {
          faults: faultStats,
          tlb: tlbStats,
          memory: memStats
        }
      };
    }
  },

  // ---------------------------------------------------------------------------
  // Scenarios & Scripts
  // ---------------------------------------------------------------------------
  scenario: {
    usage: 'scenario <list | run <number|name>>',
    description: 'List or execute one of the 7 attack/bug demonstration scenarios',
    handler: async (session, args) => {
      if (args.length === 0 || args[0].toLowerCase() === 'list') {
        const lines = [bold(cyan('=== Attack & Bug Demonstration Scenarios ===', session.config.color), session.config.color)];
        SCENARIO_DEFINITIONS.forEach((s, idx) => {
          lines.push(`  ${bold(`${idx + 1}.`, session.config.color)} ${bold(s.title, session.config.color)}`);
          lines.push(`     Concept: ${s.vivaTopic}`);
          lines.push(`     Command: ${cyan(`scenario run ${idx + 1}`, session.config.color)}`);
        });
        return { ok: true, text: lines.join('\n'), json: SCENARIO_DEFINITIONS.map(s => ({ id: s.id, title: s.title })) };
      }

      if (args[0].toLowerCase() === 'run') {
        if (args.length < 2) {
          return { ok: false, text: red('Usage: scenario run <number|name>', session.config.color), error: 'Missing scenario selector' };
        }
        const selector = args[1].toLowerCase();
        let scenario = null;

        const num = parseInt(selector, 10);
        if (!isNaN(num) && num >= 1 && num <= SCENARIO_DEFINITIONS.length) {
          scenario = SCENARIO_DEFINITIONS[num - 1];
        } else {
          scenario = SCENARIO_DEFINITIONS.find(s => s.id.toLowerCase() === selector || s.title.toLowerCase().includes(selector));
        }

        if (!scenario) {
          return { ok: false, text: red(`Unknown scenario '${selector}'. Type 'scenario list'.`, session.config.color), error: 'Scenario not found' };
        }

        return runScenarioInCli(session, scenario);
      }

      return { ok: false, text: red('Usage: scenario list OR scenario run <number|name>', session.config.color), error: 'Invalid syntax' };
    }
  },

  run: {
    usage: 'run <script_file.msim>',
    description: 'Execute commands from a script file inside the current session',
    handler: async (session, args) => {
      if (args.length < 1) {
        return { ok: false, text: red('Usage: run <file.msim>', session.config.color), error: 'Usage: run <file.msim>' };
      }
      const filePath = args[0];
      if (!fs.existsSync(filePath)) {
        return { ok: false, text: red(`Script file not found: ${filePath}`, session.config.color), error: 'File not found', code: 3 };
      }

      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split(/\r?\n/);
      const outputLines = [cyan(`[EXECUTING SCRIPT: ${filePath}]`, session.config.color)];

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith('#')) continue;

        outputLines.push(bold(`> ${line}`, session.config.color));
        const res = await dispatchCommand(session, line);
        if (res.text) outputLines.push(res.text);

        if (!res.ok && res.code === 2) {
          // Unknown or syntax error
          outputLines.push(red(`[SCRIPT ERROR at line ${i + 1}]: Execution stopped.`, session.config.color));
          return { ok: false, text: outputLines.join('\n'), code: 2, error: res.error };
        }
      }

      outputLines.push(green(`[SCRIPT COMPLETED]`, session.config.color));
      return { ok: true, text: outputLines.join('\n'), json: { ok: true, script: filePath } };
    }
  },

  export: {
    usage: 'export <log <file.csv> | stats <file.json>>',
    description: 'Save access history to CSV or performance statistics to JSON',
    handler: async (session, args) => {
      if (args.length < 2) {
        return { ok: false, text: red('Usage: export log <file.csv> OR export stats <file.json>', session.config.color), error: 'Missing arguments' };
      }
      const type = args[0].toLowerCase();
      const path = args[1];

      if (type === 'log') {
        const res = session.exportLog(path);
        return { ok: true, text: green(`[OK] Exported ${res.count} access log entries to '${path}'.`, session.config.color), json: res };
      } else if (type === 'stats') {
        const res = session.exportStats(path);
        return { ok: true, text: green(`[OK] Exported system statistics to '${path}'.`, session.config.color), json: res };
      } else {
        return { ok: false, text: red(`Invalid export target '${type}'. Use 'log' or 'stats'.`, session.config.color), error: 'Invalid export type' };
      }
    }
  },

  // ---------------------------------------------------------------------------
  // Utility
  // ---------------------------------------------------------------------------
  history: {
    usage: 'history',
    description: 'Show commands executed during this CLI session',
    handler: async (session) => {
      if (session.history.length === 0) {
        return { ok: true, text: ' (command history is empty)', json: [] };
      }
      const lines = session.history.map((cmd, i) => `  ${String(i + 1).padStart(3, ' ')}  ${cmd}`);
      return { ok: true, text: lines.join('\n'), json: session.history };
    }
  },

  clear: {
    usage: 'clear',
    description: 'Clear the terminal screen',
    handler: async () => {
      process.stdout.write('\x1b[2J\x1b[0;0H');
      return { ok: true, text: '', json: { ok: true } };
    }
  },

  exit: {
    usage: 'exit',
    description: 'Exit the simulator CLI',
    handler: async () => {
      return { ok: true, exit: true, text: 'Exiting Memory Protection Simulator. Goodbye!' };
    }
  },

  quit: {
    usage: 'quit',
    description: 'Exit the simulator CLI',
    handler: async () => {
      return { ok: true, exit: true, text: 'Exiting Memory Protection Simulator. Goodbye!' };
    }
  }
};

/**
 * Handles read/write/exec/access command execution
 */
function handleGenericAccess(session, args, accessType, isTrace = false) {
  if (args.length < 2) {
    const verb = accessType.toLowerCase();
    const usage = isTrace ? `trace <pid> <addr> <r|w|x>` : `${verb} <pid> <addr>`;
    return { ok: false, text: red(`Usage: ${usage}`, session.config.color), error: `Usage: ${usage}` };
  }

  const pidRes = parsePositiveInt(args[0], 0);
  const addrRes = parseAddress(args[1]);

  if (!pidRes.ok) return { ok: false, text: red(pidRes.error, session.config.color), error: pidRes.error };
  if (!addrRes.ok) return { ok: false, text: red(addrRes.error, session.config.color), error: addrRes.error };

  const pid = pidRes.value;
  const vaddr = addrRes.value;

  const res = session.handleAccess(pid, vaddr, accessType);

  if (res.error && !res.steps) {
    return { ok: false, text: red(`[ACCESS ERROR] ${res.error}`, session.config.color), error: res.error };
  }

  const text = isTrace
    ? renderTrace(res, res.procName, session.config.color)
    : renderAccessShort(res, session.config.color);

  return {
    ok: true, // Note: Memory denial is a simulated OS outcome, NOT a CLI execution failure!
    text,
    json: {
      ok: res.success,
      fault: res.fault?.type || null,
      pid,
      vaddr,
      access: accessType,
      physicalAddress: res.physicalAddress,
      tlbHit: res.tlbHit,
      action: res.osAction || null,
      freedFrames: res.freedFrames || []
    }
  };
}

/**
 * Executes an attack/bug demonstration scenario inside the CLI
 */
function runScenarioInCli(session, scenario) {
  const lines = [];
  lines.push(bold(cyan(`\n=== SCENARIO: ${scenario.title} ===`, session.config.color), session.config.color));
  lines.push(`Category:    ${scenario.tag}`);
  lines.push(`Description: ${scenario.description}`);
  lines.push(`Viva Focus:  ${scenario.vivaTopic}`);
  lines.push('');

  // Create an adapter interface expected by scenarios.js run(app)
  const appAdapter = {
    resetSystem: () => {
      session.reset();
      session.initDemoProcesses();
    },
    processes: session.processes,
    physicalMemory: session.physicalMemory,
    updateAllViews: () => {},
    executeAccess: (pid, addr, type) => {
      const res = session.handleAccess(pid, addr, type);
      const formatted = renderAccessShort(res, session.config.color);
      lines.push(`  -> Access: ${formatted}`);
      return res;
    }
  };

  const steps = scenario.run(appAdapter);
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    lines.push(bold(yellow(`[Step ${i + 1}/${steps.length}] ${s.narration}`, session.config.color), session.config.color));
    s.action();
  }

  lines.push('');
  lines.push(bold(green(`✔ Scenario completed. Check 'log' or 'stats' for full audit report.`, session.config.color), session.config.color));
  lines.push(dim(`Explanation: ${scenario.explanation}`, session.config.color));

  return {
    ok: true,
    text: lines.join('\n'),
    json: { ok: true, scenario: scenario.id, title: scenario.title }
  };
}

/**
 * Dispatches a line of input to the command registry
 * 
 * @param {import('./session.js').Session} session 
 * @param {string} line 
 * @returns {Promise<{ ok: boolean, text?: string, error?: string, json?: any, exit?: boolean, code?: number }>}
 */
export async function dispatchCommand(session, line) {
  if (!line || typeof line !== 'string') return { ok: true, text: '' };

  const tokens = tokenize(line);
  if (tokens.length === 0) return { ok: true, text: '' };

  const cmdName = tokens[0].toLowerCase();
  const args = tokens.slice(1);

  session.history.push(line.trim());

  const cmd = COMMANDS[cmdName];
  if (cmd) {
    try {
      return await cmd.handler(session, args);
    } catch (err) {
      return {
        ok: false,
        text: red(`[INTERNAL ERROR]: ${err.message}`, session.config.color),
        error: err.message,
        code: 2
      };
    }
  }

  // Unknown command handler with "did you mean" suggestion (Levenshtein distance <= 2)
  const validCmds = Object.keys(COMMANDS);
  const suggestion = findClosestCommand(cmdName, validCmds, 2);

  let msg = `Unknown command '${cmdName}'. Type 'help'.`;
  if (suggestion) {
    msg += ` Did you mean '${suggestion}'?`;
  }

  return {
    ok: false,
    text: red(msg, session.config.color),
    error: msg,
    code: 2 // Exit code 2 for invalid or unknown command
  };
}
