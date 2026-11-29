/**
 * @file session.js
 * @description Holds the active simulation state (core OS objects) for one CLI session.
 * 
 * VIVA TOPICS:
 * - Architectural Decoupling: Bridges CLI command handlers to the core simulation engine.
 * - Hardware State Lifecycle: Maintains Process Table, Frame Table, TLB associative slots,
 *   Fault Handler audit logs, and hardware configuration.
 */

import fs from 'node:fs';
import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_FRAME_COUNT,
  PAGE_SIZES,
  MODES,
  ACCESS_TYPES,
  FAULT_TYPES,
  REPLACEMENT_POLICIES,
  DEFAULT_REGION_PERMISSIONS,
  REGION_TYPES
} from '../js/core/constants.js';
import { PhysicalMemory } from '../js/core/physicalMemory.js';
import { Process } from '../js/core/process.js';
import { MMU } from '../js/core/mmu.js';
import { FaultHandler } from '../js/core/faultHandler.js';
import { TLB } from '../js/core/tlb.js';
import { FrameReplacementManager } from '../js/core/replacement.js';
import { SegmentationUnit } from '../js/core/segmentation.js';
import { PageTableEntry } from '../js/core/pageTable.js';

export class Session {
  /**
   * @param {Object} [initialConfig={}]
   */
  constructor(initialConfig = {}) {
    this.config = {
      frames: initialConfig.frames ?? DEFAULT_FRAME_COUNT,
      pageSize: initialConfig.pageSize ?? DEFAULT_PAGE_SIZE,
      mode: initialConfig.mode ? initialConfig.mode.toUpperCase() : MODES.PAGING,
      tlb: initialConfig.tlb !== undefined ? initialConfig.tlb : true,
      tlbSize: initialConfig.tlbSize ?? 4,
      tlbPolicy: initialConfig.tlbPolicy ?? REPLACEMENT_POLICIES.LRU,
      tlbTime: initialConfig.tlbTime ?? 10,
      memTime: initialConfig.memTime ?? 100,
      replace: initialConfig.replace ?? REPLACEMENT_POLICIES.LRU,
      nx: initialConfig.nx !== undefined ? initialConfig.nx : true,
      color: initialConfig.color !== undefined ? initialConfig.color : true,
      json: initialConfig.json !== undefined ? initialConfig.json : false,
      quiet: initialConfig.quiet !== undefined ? initialConfig.quiet : false
    };

    /** @type {Map<number, Process>} */
    this.processes = new Map();
    this.nextPid = 1;
    this.history = [];

    this.initHardware();
  }

  /**
   * Initializes or re-initializes core hardware subsystems and reserves Kernel frames
   */
  initHardware() {
    this.physicalMemory = new PhysicalMemory(this.config.frames, this.config.pageSize);
    this.tlb = new TLB({
      size: this.config.tlbSize,
      policy: this.config.tlbPolicy,
      tlbAccessTime: this.config.tlbTime,
      memoryAccessTime: this.config.memTime,
      enabled: this.config.tlb
    });
    this.mmu = new MMU({
      pageSize: this.config.pageSize,
      nxEnabled: this.config.nx,
      tlb: this.tlb
    });
    this.faultHandler = new FaultHandler();
    this.frameReplacementManager = new FrameReplacementManager(this.config.replace);

    this.processes.clear();

    // Create OS Kernel (PID 0) with reserved frames 0 and 1
    const kernel = new Process(0, 'Kernel', {
      isKernel: true,
      pageSize: this.config.pageSize,
      virtualPageLimit: 4
    });
    kernel.pageTable.setEntry(0, new PageTableEntry({
      frame: 0,
      valid: true,
      present: true,
      read: true,
      write: true,
      execute: true,
      user: false,
      region: 'kernel'
    }));
    kernel.pageTable.setEntry(1, new PageTableEntry({
      frame: 1,
      valid: true,
      present: true,
      read: true,
      write: true,
      execute: true,
      user: false,
      region: 'kernel'
    }));
    this.processes.set(0, kernel);

    this.nextPid = 1;
  }

  /**
   * Initializes standard demo user processes (PID 1: WebBrowser, PID 2: TextEditor)
   * used by demonstration scenarios and interactive tutorials.
   */
  initDemoProcesses() {
    const proc1 = new Process(1, 'WebBrowser', { pageSize: this.config.pageSize });
    proc1.setupStandardRegions(this.physicalMemory);
    proc1.setupStandardSegments();
    this.processes.set(1, proc1);

    const proc2 = new Process(2, 'TextEditor', { pageSize: this.config.pageSize });
    proc2.setupStandardRegions(this.physicalMemory);
    proc2.setupStandardSegments();
    this.processes.set(2, proc2);

    for (let i = 0; i < this.physicalMemory.frameCount; i++) {
      const f = this.physicalMemory.getFrame(i);
      if (f && !f.isFree && !f.isKernel) {
        this.frameReplacementManager.recordAllocation(i);
      }
    }

    this.nextPid = 3;
  }

  /**
   * Resets simulation state to initial clean slate
   */
  reset() {
    this.initHardware();
    return { ok: true, message: `System reset. Physical RAM reinitialized (${this.config.frames} frames x ${this.config.pageSize}B).` };
  }

  /**
   * Checks whether active user processes (PID > 0) currently exist
   * @returns {boolean}
   */
  hasUserProcesses() {
    for (const [pid, proc] of this.processes.entries()) {
      if (pid > 0 && !proc.isTerminated()) return true;
    }
    return false;
  }

  /**
   * Sets a configuration parameter
   * @param {string} key 
   * @param {any} value 
   * @returns {{ ok: boolean, message?: string, error?: string }}
   */
  setConfig(key, value) {
    const k = key.toLowerCase();

    // Hardware parameters that require clean process table
    if (k === 'frames' || k === 'pagesize' || k === 'mode') {
      if (this.hasUserProcesses()) {
        return {
          ok: false,
          error: `Cannot change '${key}' while active user processes exist. Run 'reset' first.`
        };
      }
    }

    switch (k) {
      case 'frames': {
        const n = parseInt(value, 10);
        if (isNaN(n) || n < 4 || n > 256) {
          return { ok: false, error: 'Frames must be an integer between 4 and 256' };
        }
        this.config.frames = n;
        this.initHardware();
        return { ok: true, message: `Physical memory frames set to ${n}.` };
      }

      case 'pagesize': {
        const n = parseInt(value, 10);
        if (!PAGE_SIZES.includes(n)) {
          return { ok: false, error: `Page size must be 256, 1024, or 4096 bytes.` };
        }
        this.config.pageSize = n;
        this.initHardware();
        return { ok: true, message: `Page size set to ${n} bytes.` };
      }

      case 'mode': {
        const m = String(value).toUpperCase();
        if (m !== MODES.PAGING && m !== MODES.SEGMENTATION) {
          return { ok: false, error: `Mode must be 'paging' or 'segmentation'.` };
        }
        this.config.mode = m;
        return { ok: true, message: `Memory translation mode set to ${m}.` };
      }

      case 'tlb': {
        const v = String(value).toLowerCase();
        const enabled = (v === 'on' || v === 'true' || v === '1' || v === 'enabled');
        this.config.tlb = enabled;
        this.tlb.enabled = enabled;
        return { ok: true, message: `TLB cache ${enabled ? 'ENABLED' : 'DISABLED'}.` };
      }

      case 'tlbsize': {
        const n = parseInt(value, 10);
        if (isNaN(n) || n < 1 || n > 64) {
          return { ok: false, error: 'TLB size must be between 1 and 64.' };
        }
        this.config.tlbSize = n;
        this.tlb.size = n;
        return { ok: true, message: `TLB size set to ${n} entries.` };
      }

      case 'tlbpolicy': {
        const pol = String(value).toUpperCase();
        if (pol !== REPLACEMENT_POLICIES.FIFO && pol !== REPLACEMENT_POLICIES.LRU) {
          return { ok: false, error: `TLB policy must be 'fifo' or 'lru'.` };
        }
        this.config.tlbPolicy = pol;
        this.tlb.policy = pol;
        return { ok: true, message: `TLB replacement policy set to ${pol}.` };
      }

      case 'replace': {
        const pol = String(value).toUpperCase();
        if (pol !== REPLACEMENT_POLICIES.FIFO && pol !== REPLACEMENT_POLICIES.LRU) {
          return { ok: false, error: `Page replacement policy must be 'fifo' or 'lru'.` };
        }
        this.config.replace = pol;
        this.frameReplacementManager.policy = pol;
        return { ok: true, message: `Page replacement policy set to ${pol}.` };
      }

      case 'nx': {
        const v = String(value).toLowerCase();
        const enabled = (v === 'on' || v === 'true' || v === '1' || v === 'enabled');
        this.config.nx = enabled;
        this.mmu.nxEnabled = enabled;
        return { ok: true, message: `NX (No-Execute) protection ${enabled ? 'ENFORCED' : 'DISABLED'}.` };
      }

      default:
        return { ok: false, error: `Unknown configuration key '${key}'. Type 'config' to view settings.` };
    }
  }

  /**
   * Creates a new user process with allocated memory regions
   * @param {string} name Friendly label
   * @param {number} [pageCount=4] Virtual page count
   * @returns {{ ok: boolean, process?: Process, error?: string }}
   */
  createProcess(name, pageCount = 4) {
    const pages = Math.max(1, parseInt(pageCount, 10) || 4);
    const pid = this.nextPid++;

    const proc = new Process(pid, name, {
      pageSize: this.config.pageSize,
      virtualPageLimit: pages + 2
    });

    // Default regions configuration
    // Page 0: Unmapped (null trap)
    proc.pageTable.setEntry(0, new PageTableEntry({
      frame: null,
      valid: false,
      present: false,
      read: false,
      write: false,
      execute: false,
      user: true,
      region: 'null_trap'
    }));

    // Distribute pages into regions: Code (R-X), Data (RW-), Heap (RW-), Stack (RW-)
    const allocations = [
      { name: REGION_TYPES.CODE, perms: DEFAULT_REGION_PERMISSIONS.code },
      { name: REGION_TYPES.DATA, perms: DEFAULT_REGION_PERMISSIONS.data },
      { name: REGION_TYPES.HEAP, perms: DEFAULT_REGION_PERMISSIONS.heap },
      { name: REGION_TYPES.STACK, perms: DEFAULT_REGION_PERMISSIONS.stack }
    ];

    for (let i = 1; i <= pages; i++) {
      const allocIdx = (i - 1) % allocations.length;
      const alloc = allocations[allocIdx];
      const frame = this.physicalMemory.allocateFrame(pid, i, false, `${name} [${alloc.name}]`);

      if (frame === -1) {
        // RAM full during creation
        proc.terminate(this.physicalMemory);
        return { ok: false, error: `Out of physical memory: Unable to allocate frame for page ${i}.` };
      }

      proc.pageTable.setEntry(i, new PageTableEntry({
        frame,
        valid: true,
        present: true,
        read: alloc.perms.read,
        write: alloc.perms.write,
        execute: alloc.perms.execute,
        user: true,
        region: alloc.name
      }));

      this.frameReplacementManager.recordAllocation(frame);
    }

    proc.setupStandardSegments();
    this.processes.set(pid, proc);

    return { ok: true, process: proc, pid };
  }

  /**
   * Kills/terminates a process and reclaims its frames
   * @param {number} pid 
   * @returns {{ ok: boolean, freedFrames?: number[], error?: string }}
   */
  killProcess(pid) {
    const proc = this.processes.get(pid);
    if (!proc) {
      return { ok: false, error: `Process ${pid} not found.` };
    }
    if (proc.isKernel) {
      return { ok: false, error: `Cannot kill OS Kernel (PID 0).` };
    }
    if (proc.isTerminated()) {
      return { ok: false, error: `Process ${pid} is already terminated.` };
    }

    const freedFrames = proc.terminate(this.physicalMemory);
    this.tlb.flushProcess(pid);

    this.faultHandler.handleAccessResult({
      success: false,
      virtualAddress: 0,
      accessType: 'TERMINATE',
      fault: {
        type: 'MANUAL_TERMINATION',
        message: `User killed process ${pid}. Freed frames: [${freedFrames.join(', ')}]`
      },
      steps: []
    }, proc, this.physicalMemory);

    return { ok: true, freedFrames, pid, name: proc.name };
  }

  /**
   * Executes a memory access in the current mode
   * @param {number} pid 
   * @param {number} virtualAddress 
   * @param {'READ'|'WRITE'|'EXECUTE'} accessType 
   * @returns {Object}
   */
  handleAccess(pid, virtualAddress, accessType) {
    const proc = this.processes.get(pid);
    if (!proc) {
      return {
        ok: false,
        error: `Process PID ${pid} does not exist.`,
        pid,
        virtualAddress,
        accessType
      };
    }

    let result;

    if (this.config.mode === MODES.PAGING) {
      result = this.mmu.translateAndAccess(proc, virtualAddress, accessType, {
        physicalMemory: this.physicalMemory,
        pageFaultHandler: (p, vpn, pte, ctx) => this.handlePageFault(p, vpn, pte, ctx)
      });

      if (result.frame !== null) {
        this.frameReplacementManager.recordAccess(result.frame);
      }
    } else {
      // Segmentation Mode: Base + Limit
      let segmentName = 'code';
      let offset = virtualAddress;

      if (virtualAddress < 0x0800) {
        segmentName = 'code';
        offset = virtualAddress;
      } else if (virtualAddress < 0x1000) {
        segmentName = 'data';
        offset = virtualAddress - 0x0800;
      } else if (virtualAddress < 0x1400) {
        segmentName = 'heap';
        offset = virtualAddress - 0x1000;
      } else if (virtualAddress < 0x1800) {
        segmentName = 'stack';
        offset = virtualAddress - 0x1400;
      } else {
        segmentName = 'stack';
        offset = virtualAddress - 0x1400; // Exceeds limit -> triggers LIMIT_CHECK fault
      }

      result = SegmentationUnit.translateAndAccess(proc, segmentName, offset, accessType);
      result.virtualAddress = virtualAddress;
    }

    // Pass to fault handler to determine OS signal and resource reclamation
    const loggedEntry = this.faultHandler.handleAccessResult(result, proc, this.physicalMemory);

    return {
      ...result,
      pid: proc.pid,
      ok: result.success,
      procName: proc.name,
      osAction: loggedEntry.osAction,
      freedFrames: loggedEntry.freedFrames || []
    };
  }

  /**
   * Page Fault Handler with Live Page Replacement
   */
  handlePageFault(process, vpn, pte, context) {
    // Attempt free frame allocation
    let frameNumber = this.physicalMemory.allocateFrame(process.pid, vpn, process.isKernel);

    if (frameNumber !== -1) {
      pte.frame = frameNumber;
      pte.present = true;
      this.frameReplacementManager.recordAllocation(frameNumber);
      return true;
    }

    // RAM exhausted: evict victim using FIFO or LRU
    const victimFrame = this.frameReplacementManager.chooseVictimFrame(this.physicalMemory);
    if (victimFrame === -1) return false;

    const oldFrameObj = this.physicalMemory.getFrame(victimFrame);
    const victimPid = oldFrameObj.pid;
    const victimVpn = oldFrameObj.vpn;

    const victimProc = this.processes.get(victimPid);
    if (victimProc) {
      const victimPte = victimProc.pageTable.getEntry(victimVpn);
      if (victimPte) {
        victimPte.present = false;
        victimPte.frame = null;
      }
    }

    oldFrameObj.pid = process.pid;
    oldFrameObj.vpn = vpn;
    oldFrameObj.isFree = false;
    oldFrameObj.isKernel = false;
    oldFrameObj.refCount = 1;
    oldFrameObj.sharedPids.clear();
    oldFrameObj.sharedPids.add(process.pid);
    oldFrameObj.data = `${process.name} [Swapped In Page ${vpn}]`;

    pte.frame = victimFrame;
    pte.present = true;

    this.frameReplacementManager.recordAllocation(victimFrame);
    return true;
  }

  /**
   * Simulates fork() with Copy-On-Write
   * @param {number} parentPid 
   * @returns {{ ok: boolean, childPid?: number, error?: string }}
   */
  forkProcess(parentPid) {
    const parent = this.processes.get(parentPid);
    if (!parent) return { ok: false, error: `Process ${parentPid} not found.` };
    if (parent.isKernel) return { ok: false, error: `Cannot fork Kernel process.` };
    if (parent.isTerminated()) return { ok: false, error: `Cannot fork terminated process ${parentPid}.` };

    const childPid = this.nextPid++;
    const child = parent.cloneForCow(childPid, `Child of ${parent.name}`, this.physicalMemory);

    this.processes.set(childPid, child);
    return { ok: true, parentPid, childPid, childName: child.name };
  }

  /**
   * Alters permissions for a page in a process's page table
   * @param {number} pid 
   * @param {number} vpn 
   * @param {{ read: boolean, write: boolean, execute: boolean, mask: string }} perms 
   * @returns {{ ok: boolean, message?: string, error?: string }}
   */
  protectPage(pid, vpn, perms) {
    const proc = this.processes.get(pid);
    if (!proc) return { ok: false, error: `Process ${pid} not found.` };
    if (proc.isTerminated()) return { ok: false, error: `Process ${pid} is terminated.` };

    const pte = proc.pageTable.getEntry(vpn);
    if (!pte) {
      return { ok: false, error: `Page ${vpn} is not mapped in Process ${pid}'s page table.` };
    }

    pte.read = perms.read;
    pte.write = perms.write;
    pte.execute = perms.execute;

    // Flush TLB entry if present
    this.tlb.flushProcess(pid);

    return {
      ok: true,
      message: `Permissions for PID ${pid} Page ${vpn} updated to '${perms.mask}'.`
    };
  }

  /**
   * Maps a physical frame from Process A into Process B with specific permissions
   * @param {number} pidA 
   * @param {number} pageA 
   * @param {number} pidB 
   * @param {number} pageB 
   * @param {{ read: boolean, write: boolean, execute: boolean, mask: string }} permsB 
   * @returns {{ ok: boolean, message?: string, error?: string }}
   */
  sharePage(pidA, pageA, pidB, pageB, permsB) {
    const procA = this.processes.get(pidA);
    const procB = this.processes.get(pidB);

    if (!procA || procA.isTerminated()) return { ok: false, error: `Process A (${pidA}) not active.` };
    if (!procB || procB.isTerminated()) return { ok: false, error: `Process B (${pidB}) not active.` };

    const pteA = procA.pageTable.getEntry(pageA);
    if (!pteA || !pteA.valid || pteA.frame === null) {
      return { ok: false, error: `Process A does not own a valid physical frame at page ${pageA}.` };
    }

    const frameNum = pteA.frame;
    this.physicalMemory.shareFrame(frameNum, pidB);

    procB.pageTable.setEntry(pageB, new PageTableEntry({
      frame: frameNum,
      valid: true,
      present: true,
      read: permsB.read,
      write: permsB.write,
      execute: permsB.execute,
      user: true,
      isShared: true,
      region: 'shared_ipc'
    }));

    return {
      ok: true,
      message: `Mapped Frame ${frameNum} (from PID ${pidA} Page ${pageA}) into PID ${pidB} Page ${pageB} with permissions '${permsB.mask}'.`
    };
  }

  /**
   * Exports access log history to CSV
   * @param {string} filePath 
   */
  exportLog(filePath) {
    const logs = this.faultHandler.getLogs();
    const headers = 'ID,Timestamp,PID,Process,AccessType,VirtualAddress,PhysicalAddress,Verdict,FaultType,Explanation\n';
    const rows = logs.map(l => 
      `${l.id},"${l.timestamp}",${l.pid},"${l.processName}",${l.accessType},"${l.virtualAddressHex}","${l.physicalAddressHex || 'N/A'}",${l.success ? 'ALLOWED' : 'DENIED'},"${l.faultType || 'NONE'}","${(l.explanation || '').replace(/"/g, '""')}"`
    ).join('\n');

    fs.writeFileSync(filePath, headers + rows, 'utf8');
    return { ok: true, count: logs.length, filePath };
  }

  /**
   * Exports simulator statistics to JSON
   * @param {string} filePath 
   */
  exportStats(filePath) {
    const faultStats = this.faultHandler.getStats();
    const tlbStats = this.tlb.getStats();
    const memStats = this.physicalMemory.getStats();

    const data = {
      timestamp: new Date().toISOString(),
      config: this.config,
      faults: faultStats,
      tlb: tlbStats,
      memory: memStats
    };

    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    return { ok: true, filePath };
  }
}
