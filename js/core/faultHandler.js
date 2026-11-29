/**
 * @file faultHandler.js
 * @description OS Fault Handler and Access Logger.
 * 
 * VIVA TOPICS:
 * - Hardware Exception to OS Trap:
 *   When the MMU detects an illegal access, it asserts a CPU trap line. The CPU saves
 *   the instruction pointer (IP) and context, switches to kernel mode, and executes
 *   the OS trap/fault handler.
 * - Recoverable Faults vs Fatal Exceptions:
 *   * PAGE_FAULT is recoverable: The OS brings the missing page into RAM and resumes
 *     the process without terminating it.
 *   * SIGSEGV (Out of bounds, Invalid page, Protection violation, Privilege violation)
 *     is fatal: The process breached memory security. The OS sends signal 11 (SIGSEGV)
 *     and forcibly terminates the offending process to protect system integrity.
 * - Resource Reclamation:
 *   Upon termination, the OS reclaims all frames owned by the process so other
 *   programs can allocate memory without leaks.
 */

import { FAULT_TYPES, PROCESS_STATES, formatHex } from './constants.js';

export class FaultHandler {
  constructor() {
    /** @type {Array<Object>} */
    this.logs = [];
    this.logCounter = 0;

    /** Running statistics */
    this.stats = {
      totalAccesses: 0,
      successfulAccesses: 0,
      totalFaults: 0,
      terminatedProcesses: 0,
      faultCounts: {
        [FAULT_TYPES.OUT_OF_BOUNDS]: 0,
        [FAULT_TYPES.INVALID_PAGE]: 0,
        [FAULT_TYPES.PAGE_FAULT]: 0,
        [FAULT_TYPES.PROTECTION_VIOLATION]: 0,
        [FAULT_TYPES.PRIVILEGE_VIOLATION]: 0,
        [FAULT_TYPES.SEGMENT_LIMIT]: 0
      }
    };
  }

  /**
   * Evaluates the MMU translation result, determines the appropriate OS response,
   * performs kernel actions (e.g. SIGSEGV termination or page swap), and logs the event.
   * 
   * @param {import('./mmu.js').TranslationResult} result 
   * @param {import('./process.js').Process} process 
   * @param {import('./physicalMemory.js').PhysicalMemory} physicalMemory 
   * @param {Object} options 
   * @returns {Object} Logged event object
   */
  handleAccessResult(result, process, physicalMemory, options = {}) {
    this.stats.totalAccesses++;
    this.logCounter++;

    const timestamp = new Date().toLocaleTimeString();
    const pid = process ? process.pid : result.fault?.pid ?? -1;
    const processName = process ? process.name : `PID ${pid}`;
    const virtualAddress = result.virtualAddress;
    const accessType = result.accessType;

    let logEntry = null;

    if (result.success) {
      this.stats.successfulAccesses++;
      logEntry = {
        id: this.logCounter,
        timestamp,
        pid,
        processName,
        virtualAddress,
        virtualAddressHex: formatHex(virtualAddress),
        physicalAddress: result.physicalAddress,
        physicalAddressHex: formatHex(result.physicalAddress),
        accessType,
        success: true,
        tlbHit: result.tlbHit,
        faultType: null,
        osAction: 'ACCESS_GRANTED: MMU translation verified and allowed.',
        explanation: result.isCowResolved
          ? `Write to Copy-On-Write page resolved: Private frame allocated. Modified successfully.`
          : `Valid ${accessType} access mapped to Frame ${result.frame} at offset ${result.offset}.`,
        steps: result.steps
      };
    } else {
      this.stats.totalFaults++;
      const fault = result.fault;
      const faultType = fault ? fault.type : FAULT_TYPES.OUT_OF_BOUNDS;
      
      if (this.stats.faultCounts[faultType] !== undefined) {
        this.stats.faultCounts[faultType]++;
      }

      let osAction = '';
      let isFatal = false;
      let freedFrames = [];

      switch (faultType) {
        case FAULT_TYPES.OUT_OF_BOUNDS:
          osAction = 'SIGSEGV: Process exceeded virtual address space limit. OS forcibly terminated process.';
          isFatal = true;
          break;

        case FAULT_TYPES.INVALID_PAGE:
          osAction = 'SIGSEGV: Dereferencing unmapped page (valid = 0, e.g. NULL pointer). OS terminated process.';
          isFatal = true;
          break;

        case FAULT_TYPES.PROTECTION_VIOLATION:
          osAction = 'SIGSEGV: Hardware permission check failed (W on R-only or X on NX page). OS terminated process.';
          isFatal = true;
          break;

        case FAULT_TYPES.PRIVILEGE_VIOLATION:
          osAction = 'SIGSEGV: User-mode process breached kernel supervisor boundary (U=0). OS terminated process.';
          isFatal = true;
          break;

        case FAULT_TYPES.SEGMENT_LIMIT:
          osAction = 'SIGSEGV: Offset exceeded segment limit register. OS terminated process.';
          isFatal = true;
          break;

        case FAULT_TYPES.PAGE_FAULT:
          osAction = 'PAGE_FAULT (Recoverable): Page valid but not present in RAM. OS scheduled disk fetch.';
          isFatal = false;
          break;

        default:
          osAction = 'SIGSEGV: Unknown memory fault. OS terminated process.';
          isFatal = true;
          break;
      }

      // If fatal fault, invoke OS kernel process termination and frame reclamation
      if (isFatal && process && !process.isTerminated()) {
        freedFrames = process.terminate(physicalMemory);
        this.stats.terminatedProcesses++;
        osAction += ` Reclaimed frames: [${freedFrames.join(', ') || 'none'}].`;
      }

      logEntry = {
        id: this.logCounter,
        timestamp,
        pid,
        processName,
        virtualAddress,
        virtualAddressHex: formatHex(virtualAddress),
        physicalAddress: null,
        physicalAddressHex: 'N/A',
        accessType,
        success: false,
        tlbHit: result.tlbHit,
        faultType,
        osAction,
        explanation: fault?.message || 'Access denied by memory protection subsystem.',
        freedFrames,
        steps: result.steps
      };
    }

    this.logs.unshift(logEntry); // Most recent first
    return logEntry;
  }

  /**
   * Retrieves all logged entries
   */
  getLogs() {
    return this.logs;
  }

  /**
   * Returns current statistics summary
   */
  getStats() {
    return {
      ...this.stats,
      faultCounts: { ...this.stats.faultCounts }
    };
  }

  /**
   * Resets all logs and statistics
   */
  reset() {
    this.logs = [];
    this.logCounter = 0;
    this.stats.totalAccesses = 0;
    this.stats.successfulAccesses = 0;
    this.stats.totalFaults = 0;
    this.stats.terminatedProcesses = 0;
    for (const key of Object.keys(this.stats.faultCounts)) {
      this.stats.faultCounts[key] = 0;
    }
  }
}
