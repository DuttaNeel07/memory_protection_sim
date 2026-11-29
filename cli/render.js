/**
 * @file render.js
 * @description Pure string rendering functions for the Memory Protection Simulator CLI:
 * - ANSI color management with automatic fallback / stripping
 * - ASCII table, box, and bar-chart generators matching exact output specs
 * - Step trace visualizer, page table viewer, frame map, and stats reports
 */

import { formatHex } from '../js/core/constants.js';

// ANSI escape sequences
const ANSI = {
  RESET: '\x1b[0m',
  BOLD: '\x1b[1m',
  DIM: '\x1b[2m',
  RED: '\x1b[31m',
  GREEN: '\x1b[32m',
  YELLOW: '\x1b[33m',
  BLUE: '\x1b[34m',
  MAGENTA: '\x1b[35m',
  CYAN: '\x1b[36m',
  WHITE: '\x1b[37m'
};

const ANSI_REGEX = /\x1b\[[0-9;]*m/g;

/**
 * Strips all ANSI escape codes from a string
 * @param {string} str 
 * @returns {string}
 */
export function stripAnsi(str) {
  if (typeof str !== 'string') return '';
  return str.replace(ANSI_REGEX, '');
}

/**
 * Wraps text with ANSI code if color is enabled
 * @param {string} text 
 * @param {string} code 
 * @param {boolean} [enable=true] 
 * @returns {string}
 */
export function color(text, code, enable = true) {
  if (!enable || text === undefined || text === null) return String(text ?? '');
  return `${code}${text}${ANSI.RESET}`;
}

export const green = (text, enable = true) => color(text, ANSI.GREEN, enable);
export const red = (text, enable = true) => color(text, ANSI.RED, enable);
export const yellow = (text, enable = true) => color(text, ANSI.YELLOW, enable);
export const cyan = (text, enable = true) => color(text, ANSI.CYAN, enable);
export const bold = (text, enable = true) => color(text, ANSI.BOLD, enable);
export const dim = (text, enable = true) => color(text, ANSI.DIM, enable);

/**
 * Renders the configuration table
 * @param {Object} cfg 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderConfig(cfg, enableColor = true) {
  const lines = [];
  lines.push(bold(cyan('=== System Configuration ===', enableColor), enableColor));
  lines.push(`  Mode:             ${bold(cfg.mode, enableColor)}`);
  lines.push(`  Page Size:        ${cfg.pageSize} bytes (${Math.log2(cfg.pageSize)} offset bits)`);
  lines.push(`  Physical Frames:  ${cfg.frames} (${(cfg.frames * cfg.pageSize) / 1024} KB RAM)`);
  lines.push(`  TLB Cache:        ${cfg.tlb ? green('ENABLED', enableColor) : yellow('DISABLED', enableColor)}`);
  lines.push(`  TLB Size:         ${cfg.tlbSize} entries`);
  lines.push(`  TLB Policy:       ${cfg.tlbPolicy}`);
  lines.push(`  TLB Latency:      ${cfg.tlbTime} ns`);
  lines.push(`  Memory Latency:   ${cfg.memTime} ns`);
  lines.push(`  Page Replacement: ${cfg.replace}`);
  lines.push(`  NX Bit (No-Exec): ${cfg.nx ? green('ENFORCED', enableColor) : red('DISABLED', enableColor)}`);
  lines.push(`  Color Mode:       ${cfg.color ? 'ANSI' : 'Plain Text'}`);
  return lines.join('\n');
}

/**
 * Renders the command list or detailed command help
 * @param {Object} commands Command registry
 * @param {string} [specificCommand=null] 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderHelp(commands, specificCommand = null, enableColor = true) {
  if (specificCommand) {
    const cmd = commands[specificCommand.toLowerCase()];
    if (!cmd) {
      return red(`No help available for unknown command '${specificCommand}'.`, enableColor);
    }
    const lines = [];
    lines.push(bold(cyan(`COMMAND: ${specificCommand}`, enableColor), enableColor));
    lines.push(`  ${bold('Usage:', enableColor)}       ${cmd.usage}`);
    lines.push(`  ${bold('Description:', enableColor)} ${cmd.description}`);
    if (cmd.details) {
      lines.push(`  ${bold('Details:', enableColor)}     ${cmd.details}`);
    }
    return lines.join('\n');
  }

  const lines = [];
  lines.push(bold(cyan('=== Memory Protection Simulator - Command Reference ===', enableColor), enableColor));
  lines.push('');

  const categories = {
    'Setup & Configuration': ['help', 'config', 'reset'],
    'Process Management': ['create', 'kill', 'ps', 'fork', 'protect', 'share'],
    'Memory Access': ['read', 'write', 'exec', 'trace', 'access'],
    'Hardware Inspection': ['pt', 'seg', 'mem', 'tlb', 'log', 'stats'],
    'Scenarios & Scripts': ['scenario', 'run', 'export'],
    'Session Utility': ['history', 'clear', 'exit', 'quit']
  };

  for (const [cat, names] of Object.entries(categories)) {
    lines.push(bold(yellow(`[${cat}]`, enableColor), enableColor));
    for (const name of names) {
      const cmd = commands[name];
      if (cmd) {
        const usagePad = cmd.usage.padEnd(36, ' ');
        lines.push(`  ${cyan(usagePad, enableColor)} ${cmd.description}`);
      }
    }
    lines.push('');
  }

  lines.push(`Type ${bold('help <command>', enableColor)} for detailed parameter usage.`);
  return lines.join('\n');
}

/**
 * Renders the short access result format:
 * [OK] pid=1 READ 0x1010 -> page 1, offset 0x010 -> frame 5 -> physical 0x5010 (TLB: HIT)
 * [DENIED] PROTECTION_VIOLATION - write to read-only page
 * 
 * @param {Object} res 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderAccessShort(res, enableColor = true) {
  const pid = res.pid;
  const access = res.accessType;
  const vaddrHex = '0x' + (res.virtualAddress || 0).toString(16).toUpperCase().padStart(4, '0');

  if (res.success) {
    if (res.segmentName) {
      const offsetHex = '0x' + (res.offset || 0).toString(16).toUpperCase().padStart(3, '0');
      const paddrHex = '0x' + (res.physicalAddress || 0).toString(16).toUpperCase().padStart(4, '0');
      const tag = green('[OK]', enableColor);
      return `${tag} pid=${pid} ${access} ${vaddrHex} -> segment '${res.segmentName}', offset ${offsetHex} -> physical ${paddrHex}`;
    }

    const vpn = res.vpn !== null ? res.vpn : Math.floor(res.virtualAddress / (res.pageSize || 4096));
    const offsetHex = '0x' + (res.offset || 0).toString(16).toUpperCase().padStart(3, '0');
    const paddrHex = '0x' + (res.physicalAddress || 0).toString(16).toUpperCase().padStart(4, '0');
    const tlbTag = res.tlbHit ? 'TLB: HIT' : 'TLB: MISS';
    const tag = green('[OK]', enableColor);

    return `${tag} pid=${pid} ${access} ${vaddrHex} -> page ${vpn}, offset ${offsetHex} -> frame ${res.frame} -> physical ${paddrHex} (${tlbTag})`;
  } else {
    const faultType = res.fault?.type || 'FAULT';
    const tag = red('[DENIED]', enableColor);
    const reason = res.fault?.message || 'Access denied';
    const action = res.osAction ? `\nOS action: ${res.osAction}` : '';

    return `${tag} pid=${pid} ${access} ${vaddrHex} -> ${faultType} - ${reason}${action}`;
  }
}

/**
 * Pads a string to target width based on its visible character length (ignoring ANSI codes)
 * @param {string} text 
 * @param {number} width 
 * @param {'left'|'right'|'center'} [align='left'] 
 * @returns {string}
 */
export function padVisible(text, width, align = 'left') {
  const visibleLen = stripAnsi(text).length;
  const diff = Math.max(0, width - visibleLen);
  if (align === 'right') return ' '.repeat(diff) + text;
  if (align === 'center') {
    const left = Math.floor(diff / 2);
    const right = diff - left;
    return ' '.repeat(left) + text + ' '.repeat(right);
  }
  return text + ' '.repeat(diff);
}

/**
 * Formats concise step descriptions for the ASCII trace table
 * @param {Object} step 
 * @param {Object} res 
 * @returns {string}
 */
function formatStepDescription(step, res) {
  const d = step.data || {};
  switch (step.name) {
    case 'SPLIT_ADDRESS':
      return `Split: page=${d.vpn}, offset=${d.offset} (page size ${res.pageSize || 4096})`;
    case 'BOUNDS_CHECK':
      return step.result === 'pass'
        ? `Bounds check: page ${d.vpn} < ${d.limit} pages`
        : `Bounds check: page ${d.vpn} >= ${d.limit} pages`;
    case 'TLB_LOOKUP':
      return d.frame !== undefined
        ? `TLB lookup: HIT (frame=${d.frame})`
        : 'TLB lookup: MISS';
    case 'VALID_CHECK':
      return step.result === 'pass'
        ? `Page table walk: frame=${d.frame !== null ? d.frame : 'None'}`
        : 'Page table walk: invalid page (valid=0)';
    case 'PRESENT_CHECK':
      return step.result === 'pass'
        ? 'Valid bit = 1, Present bit = 1'
        : 'Valid bit = 1, Present bit = 0 (PAGE FAULT)';
    case 'PRIVILEGE_CHECK':
      return step.result === 'pass'
        ? (d.userBit ? 'Privilege: user page' : 'Privilege: supervisor mode')
        : 'Privilege: user touching kernel page';
    case 'PERMISSION_CHECK': {
      const accessChar = res.accessType === 'WRITE' ? 'W' : (res.accessType === 'READ' ? 'R' : 'X');
      const perms = d.permissions ? d.permissions.toLowerCase().replace(/\s+/g, '') : 'r-x';
      return step.result === 'pass'
        ? `Permission: allowed ${res.accessType}`
        : `Permission: need ${accessChar}, page has ${perms}`;
    }
    case 'COW_DETECTION':
    case 'COW_RESOLVED':
      return `Copy-On-Write: duplicated to frame ${d.newFrame || res.frame}`;
    case 'COMPUTE_PHYSICAL_ADDRESS':
      if (res.segmentName) {
        return `Compute: Base ${formatHex(d.base)} + Offset ${formatHex(d.offset)} = ${formatHex(d.physicalAddress)}`;
      }
      return `Compute: frame ${d.frame} * ${d.pageSize || 4096} + ${d.offset} = ${formatHex(d.physicalAddress)}`;
    case 'UPDATE_TRACKING_BITS':
      return `Update: ref=1${d.dirty ? ', dirty=1' : ''}`;
    default:
      return step.description;
  }
}

/**
 * Renders full 9-stage MMU step trace table matching exact spec:
 * 
 * ACCESS  pid=1 (editor)  WRITE  vaddr=0x2004
 * ┌────┬────────────────────────────────────────────┬────────┐
 * │ #  │ Step                                       │ Result │
 * ├────┼────────────────────────────────────────────┼────────┤
 * │ 1  │ Split: page=2, offset=4 (page size 4096)   │  ✔     │
 * ...
 * └────┴────────────────────────────────────────────┴────────┘
 * [DENIED] PROTECTION_VIOLATION - write to read-only page
 * OS action: SIGSEGV sent, process 1 terminated, 3 frames freed
 * 
 * @param {Object} res 
 * @param {string} procName 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderTrace(res, procName = 'process', enableColor = true) {
  const lines = [];
  const vaddrHex = formatHex(res.virtualAddress);
  lines.push(`ACCESS  pid=${res.pid} (${procName})  ${res.accessType}  vaddr=${vaddrHex}`);

  // Box drawing characters
  const TL = '┌', TR = '┐', BL = '└', BR = '┘';
  const H = '─', V = '│', T = '┬', B = '┴', CROSS = '┼';
  const L_DIV = '├', R_DIV = '┤';

  // Columns: # (4 chars), Step (44 chars), Result (8 chars)
  const c1 = 4, c2 = 44, c3 = 8;

  lines.push(`${TL}${H.repeat(c1)}${T}${H.repeat(c2)}${T}${H.repeat(c3)}${TR}`);
  lines.push(`${V} ${padVisible('#', c1 - 2)} ${V} ${padVisible('Step', c2 - 2)} ${V} ${padVisible('Result', c3 - 2)} ${V}`);
  lines.push(`${L_DIV}${H.repeat(c1)}${CROSS}${H.repeat(c2)}${CROSS}${H.repeat(c3)}${R_DIV}`);

  const steps = res.steps || [];
  for (const step of steps) {
    const num = padVisible(String(step.step), c1 - 2);
    
    let desc = formatStepDescription(step, res);
    if (desc.length > c2 - 2) {
      desc = desc.substring(0, c2 - 5) + '...';
    }
    const descPadded = padVisible(desc, c2 - 2);

    let icon = 'ℹ';
    if (step.result === 'pass') icon = green('✔', enableColor);
    else if (step.result === 'fail') icon = red('✘', enableColor);
    else icon = cyan('ℹ', enableColor);

    const resultCol = padVisible(` ${icon}`, c3 - 2, 'center');
    lines.push(`${V} ${num} ${V} ${descPadded} ${V} ${resultCol} ${V}`);
  }

  lines.push(`${BL}${H.repeat(c1)}${B}${H.repeat(c2)}${B}${H.repeat(c3)}${BR}`);

  // Bottom verdict
  if (res.success) {
    const paddrHex = formatHex(res.physicalAddress);
    const frameStr = res.frame !== undefined && res.frame !== null ? ` (Frame ${res.frame})` : '';
    lines.push(`${green('[OK]', enableColor)} Translation verified -> Physical Address: ${bold(paddrHex, enableColor)}${frameStr}`);
  } else {
    const faultType = res.fault?.type || 'FAULT';
    let msg = res.fault?.message || 'Access denied by memory protection';
    if (faultType === 'PROTECTION_VIOLATION' && res.accessType === 'WRITE') {
      msg = 'write to read-only page';
    }
    lines.push(`${red('[DENIED]', enableColor)} ${bold(faultType, enableColor)} - ${msg}`);
  }

  if (res.osAction) {
    lines.push(`OS action: ${res.osAction}`);
  }

  return lines.join('\n');
}

/**
 * Renders the Process Table (ps)
 * @param {Array<import('../js/core/process.js').Process>} processes 
 * @param {import('../js/core/physicalMemory.js').PhysicalMemory} pm 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderProcessList(processes, pm, enableColor = true) {
  const lines = [];
  lines.push(bold(cyan('PID   Name             State       Pages  Frames  Status', enableColor), enableColor));

  for (const proc of processes) {
    const pidStr = String(proc.pid).padEnd(5, ' ');
    const nameStr = proc.name.padEnd(16, ' ');
    
    let stateStr = proc.state;
    if (proc.isTerminated()) {
      stateStr = red(stateStr.padEnd(11, ' '), enableColor);
    } else {
      stateStr = green(stateStr.padEnd(11, ' '), enableColor);
    }

    const pagesCount = proc.pageTable.size();
    let framesCount = 0;
    for (let i = 0; i < pm.frameCount; i++) {
      const f = pm.getFrame(i);
      if (f && !f.isFree && (f.pid === proc.pid || f.sharedPids.has(proc.pid))) {
        framesCount++;
      }
    }

    const pagesStr = String(pagesCount).padEnd(6, ' ');
    const framesStr = String(framesCount).padEnd(7, ' ');
    const roleStr = proc.isKernel ? dim('(Kernel)', enableColor) : '';

    lines.push(`${pidStr} ${nameStr} ${stateStr} ${pagesStr} ${framesStr} ${roleStr}`);
  }

  return lines.join('\n');
}

/**
 * Renders the Page Table matching exact spec:
 * 
 * Page table of PID 1 (editor)
 * VPN  Frame  V P  R W X  U  D Ref
 *  0     3    1 1  r - x  u  0  1
 *  1     5    1 1  r w -  u  1  1
 *  2     -    0 0  - - -  -  -  -
 * 
 * @param {import('../js/core/process.js').Process} proc 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderPageTable(proc, enableColor = true) {
  const lines = [];
  lines.push(`Page table of PID ${proc.pid} (${proc.name})`);
  lines.push(bold(cyan('VPN  Frame  V P  R W X  U  D Ref', enableColor), enableColor));

  const entries = proc.pageTable.getAllEntries();
  if (entries.length === 0) {
    lines.push(' (no entries)');
    return lines.join('\n');
  }

  for (const { vpn, pte } of entries) {
    const vpnStr = String(vpn).padStart(2, ' ');

    if (!pte.valid) {
      lines.push(`${vpnStr}     -    0 0  - - -  -  -  -`);
      continue;
    }

    const frameStr = (pte.frame !== null) ? String(pte.frame).padStart(5, ' ') : '    -';
    const vStr = pte.valid ? '1' : '0';
    const pStr = pte.present ? '1' : '0';

    const rChar = pte.read ? 'r' : '-';
    const wChar = pte.write ? 'w' : '-';
    const xChar = pte.execute ? 'x' : '-';
    const uChar = pte.user ? 'u' : 'k';

    const dStr = pte.dirty ? '1' : '0';
    const refStr = pte.referenced ? '1' : '0';

    let coloredPerms = `${rChar} ${wChar} ${xChar}`;
    if (enableColor) {
      if (pte.write) coloredPerms = green(coloredPerms, enableColor);
      else coloredPerms = yellow(coloredPerms, enableColor);
    }

    let extra = '';
    if (pte.isCow) extra += ' [COW]';
    if (pte.isShared) extra += ' [SHM]';

    lines.push(`${vpnStr} ${frameStr}    ${vStr} ${pStr}  ${coloredPerms}  ${uChar}  ${dStr}  ${refStr}${dim(extra, enableColor)}`);
  }

  return lines.join('\n');
}

/**
 * Renders the Segment Table for Segmentation mode:
 * 
 * Segment table of PID 1 (editor)
 * Segment   Base    Limit    R W X  Range
 * code     0x0000  0x0800    r - x  0x0000 - 0x07FF
 * ...
 * 
 * @param {import('../js/core/process.js').Process} proc 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderSegmentTable(proc, enableColor = true) {
  const lines = [];
  lines.push(`Segment table of PID ${proc.pid} (${proc.name}) [Segmentation Mode]`);
  lines.push(bold(cyan('Segment   Base    Limit    R W X  Range', enableColor), enableColor));

  const segments = Array.from(proc.segmentTable.values());
  if (segments.length === 0) {
    lines.push(' (no segments defined)');
    return lines.join('\n');
  }

  for (const seg of segments) {
    const nameStr = seg.name.padEnd(8, ' ');
    const baseStr = formatHex(seg.base, 4);
    const limitStr = formatHex(seg.limit, 4);

    const rChar = seg.read ? 'r' : '-';
    const wChar = seg.write ? 'w' : '-';
    const xChar = seg.execute ? 'x' : '-';
    const perms = `${rChar} ${wChar} ${xChar}`;

    const endAddr = seg.base + seg.limit - 1;
    const range = `${baseStr} - ${formatHex(endAddr, 4)}`;

    lines.push(`${nameStr}  ${baseStr}  ${limitStr}    ${perms}  ${range}`);
  }

  return lines.join('\n');
}

/**
 * Renders the Physical Memory Map matching exact spec:
 * 
 * Physical memory (16 frames x 4096 B)  used: 9/16 (56%)
 * Frame: 00 01 02 03 04 05 06 07 08 09 10 11 12 13 14 15
 * Owner:  K  K  1  1  2  1  2  -  -  -  -  -  -  -  -  -
 * Legend: K = kernel, number = PID, - = free
 * 
 * @param {import('../js/core/physicalMemory.js').PhysicalMemory} pm 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderMemoryMap(pm, enableColor = true) {
  const stats = pm.getStats();
  const lines = [];

  lines.push(`Physical memory (${pm.frameCount} frames x ${pm.pageSize} B)  used: ${stats.usedFrames}/${stats.totalFrames} (${stats.utilizationPct}%)`);

  let frameHeader = 'Frame:';
  let ownerRow =    'Owner:';

  for (let i = 0; i < pm.frameCount; i++) {
    const f = pm.getFrame(i);
    const fNum = String(i).padStart(2, '0');
    frameHeader += ` ${fNum}`;

    if (f.isFree) {
      ownerRow += '  -';
    } else if (f.isKernel) {
      ownerRow += `  ${bold('K', enableColor)}`;
    } else {
      const pidStr = String(f.pid).padStart(2, ' ');
      ownerRow += ` ${pidStr}`;
    }
  }

  lines.push(dim(frameHeader, enableColor));
  lines.push(ownerRow);
  lines.push(dim('Legend: K = kernel, number = PID, - = free', enableColor));

  return lines.join('\n');
}

/**
 * Renders TLB slots table and stats
 * @param {import('../js/core/tlb.js').TLB} tlb 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderTlb(tlb, enableColor = true) {
  const stats = tlb.getStats();
  const lines = [];

  lines.push(bold(cyan(`TLB Cache (${tlb.policy}, size: ${tlb.size}) - ${tlb.enabled ? green('ACTIVE', enableColor) : yellow('DISABLED', enableColor)}`, enableColor), enableColor));
  lines.push(bold('Slot  PID  VPN    Frame  LastUsed/Inserted', enableColor));

  if (stats.currentEntries.length === 0) {
    lines.push(' (TLB is empty)');
  } else {
    stats.currentEntries.forEach((e, idx) => {
      const slotStr = String(idx).padEnd(5, ' ');
      const pidStr = String(e.pid).padEnd(4, ' ');
      const vpnStr = String(e.vpn).padEnd(6, ' ');
      const frameStr = String(e.frame).padEnd(6, ' ');
      const meta = tlb.policy === 'FIFO' ? `Order: ${e.insertedAt}` : `Clock: ${e.lastUsed}`;
      lines.push(`${slotStr} ${pidStr} ${vpnStr} ${frameStr} ${meta}`);
    });
  }

  lines.push(`Lookups: ${stats.totalLookups}   Hits: ${stats.hits}   Misses: ${stats.misses}   Hit Ratio: ${stats.hitRatio}%`);
  lines.push(`Effective Access Time (EAT): ${stats.effectiveAccessTime} ns`);

  return lines.join('\n');
}

/**
 * Renders system statistics with ASCII bar chart matching exact spec:
 * 
 * Faults by type
 *  OUT_OF_BOUNDS        ██░░░░░░░░  2
 *  INVALID_PAGE         █░░░░░░░░░  1
 *  PAGE_FAULT           ████░░░░░░  4
 *  PROTECTION_VIOLATION ███░░░░░░░  3
 *  PRIVILEGE_VIOLATION  █░░░░░░░░░  1
 * Total accesses: 40   Allowed: 29   Denied: 7   Page faults handled: 4
 * TLB: hits=21 misses=19 hit ratio=52.5%   EAT=...ns
 * 
 * @param {Object} faultStats 
 * @param {Object} tlbStats 
 * @param {Object} memStats 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderStats(faultStats, tlbStats, memStats, enableColor = true) {
  const lines = [];
  lines.push(bold(cyan('Faults by type', enableColor), enableColor));

  const counts = faultStats.faultCounts || {};
  const maxFault = Math.max(1, ...Object.values(counts));
  const barWidth = 10;

  for (const [type, count] of Object.entries(counts)) {
    const typePad = type.padEnd(20, ' ');
    const filled = Math.round((count / maxFault) * barWidth);
    const empty = barWidth - filled;
    const bar = '█'.repeat(filled) + '░'.repeat(empty);

    const coloredBar = count > 0 ? red(bar, enableColor) : dim(bar, enableColor);
    lines.push(` ${typePad} ${coloredBar}  ${count}`);
  }

  const deniedCount = faultStats.totalFaults - (counts['PAGE_FAULT'] || 0);
  lines.push(`Total accesses: ${faultStats.totalAccesses}   Allowed: ${faultStats.successfulAccesses}   Denied: ${deniedCount}   Page faults handled: ${counts['PAGE_FAULT'] || 0}`);
  lines.push(`TLB: hits=${tlbStats.hits} misses=${tlbStats.misses} hit ratio=${tlbStats.hitRatio}%   EAT=${tlbStats.effectiveAccessTime}ns`);
  lines.push(`RAM Utilization: ${memStats.usedFrames}/${memStats.totalFrames} frames (${memStats.utilizationPct}%)   Terminated processes: ${faultStats.terminatedProcesses}`);

  return lines.join('\n');
}

/**
 * Renders the access log entries
 * @param {Array<Object>} logs 
 * @param {number} count 
 * @param {boolean} enableColor 
 * @returns {string}
 */
export function renderLog(logs = [], count = 10, enableColor = true) {
  const lines = [];
  lines.push(bold(cyan(`=== Access History (Last ${Math.min(count, logs.length)} entries) ===`, enableColor), enableColor));

  if (!logs || logs.length === 0) {
    lines.push(' (no memory accesses recorded)');
    return lines.join('\n');
  }

  const slice = logs.slice(0, count);
  for (const entry of slice) {
    const verdict = entry.success ? green('[OK]    ', enableColor) : red('[DENIED]', enableColor);
    const pidStr = `PID ${entry.pid}`.padEnd(7, ' ');
    const typeStr = entry.accessType.padEnd(7, ' ');
    const vaddr = entry.virtualAddressHex.padEnd(8, ' ');
    const paddr = entry.physicalAddressHex ? `-> PA ${entry.physicalAddressHex}` : '-> [No PA]';
    const explanation = entry.explanation || '';

    lines.push(`#${entry.id} ${verdict} ${pidStr} ${typeStr} ${vaddr} ${paddr} | ${explanation}`);
  }

  return lines.join('\n');
}
