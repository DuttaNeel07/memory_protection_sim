/**
 * @file process.js
 * @description Process model representing an OS process with its address space and tables.
 * 
 * VIVA TOPICS:
 * - Process Address Space (Virtual Memory Layout):
 *   * Page 0 (0x0000) is deliberately kept unmapped (valid=0) so that null-pointer 
 *     dereferences trap immediately to the OS kernel.
 *   * Segments/Regions:
 *     - Text/Code (R-X): Machine instructions, read-only to prevent self-modifying code.
 *     - Data (RW-): Global/static variables.
 *     - Heap (RW-): Dynamically allocated memory (malloc).
 *     - Stack (RW-): Local variables and call frames, non-executable (NX) to prevent shellcode injection.
 * - Kernel Space vs User Space: Kernel pages (PID 0) have U=0, blocking user-mode processes.
 * - Resource Reclamation: When a process terminates, the OS frees all its allocated physical frames.
 */

import {
  PROCESS_STATES,
  REGION_TYPES,
  DEFAULT_REGION_PERMISSIONS,
  DEFAULT_PAGE_SIZE
} from './constants.js';
import { PageTable, PageTableEntry } from './pageTable.js';

export class Process {
  /**
   * @param {number} pid Process ID (0 for Kernel)
   * @param {string} name Friendly process label
   * @param {Object} options Configuration options
   */
  constructor(pid, name, options = {}) {
    this.pid = pid;
    this.name = name || `Process ${pid}`;
    this.state = PROCESS_STATES.RUNNING;
    this.isKernel = (pid === 0) || options.isKernel || false;
    this.pageTable = new PageTable(pid);
    
    // Segment table for base/limit segmentation mode
    // Map of segmentName => { name, base, limit, read, write, execute }
    this.segmentTable = new Map();

    // Virtual address space boundary (in number of virtual pages)
    // Accessing any VPN >= virtualPageLimit triggers OUT_OF_BOUNDS
    this.virtualPageLimit = options.virtualPageLimit ?? 16;
    this.pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;

    // Track memory regions
    this.regions = [];

    // Optional color for UI visualization
    this.color = options.color || this.assignDefaultColor(pid);
  }

  /**
   * Assigns distinct colors for visual distinction in UI
   * @param {number} pid 
   * @returns {string} Hex color
   */
  assignDefaultColor(pid) {
    if (pid === 0) return '#475569'; // Dark Slate Grey for OS Kernel
    const palette = [
      '#2563eb', // Blue
      '#059669', // Emerald
      '#d97706', // Amber
      '#7c3aed', // Purple
      '#db2777', // Pink
      '#0891b2', // Cyan
      '#ea580c'  // Orange
    ];
    return palette[(pid - 1) % palette.length];
  }

  /**
   * Allocates a specific region in the process virtual address space
   * @param {string} name 'code' | 'data' | 'heap' | 'stack' | 'kernel'
   * @param {number} startVpn Starting virtual page number
   * @param {number} pageCount Number of virtual pages
   * @param {Object} permissions { read, write, execute, user }
   * @param {import('./physicalMemory.js').PhysicalMemory} physicalMemory 
   * @returns {boolean} True if allocation succeeded
   */
  allocateRegion(name, startVpn, pageCount, permissions, physicalMemory) {
    const perms = permissions || DEFAULT_REGION_PERMISSIONS[name] || {
      read: true,
      write: false,
      execute: false,
      user: !this.isKernel
    };

    const allocatedVpns = [];

    for (let i = 0; i < pageCount; i++) {
      const vpn = startVpn + i;
      
      // Allocate physical frame from physical memory
      const frameNumber = physicalMemory.allocateFrame(
        this.pid,
        vpn,
        this.isKernel,
        `${this.name} [${name.toUpperCase()} P${i}]`
      );

      if (frameNumber === -1) {
        // Out of physical memory: Rollback already allocated frames in this region
        for (const rollbackVpn of allocatedVpns) {
          const entry = this.pageTable.getEntry(rollbackVpn);
          if (entry && entry.frame !== null) {
            physicalMemory.freeFrame(entry.frame);
          }
          this.pageTable.removeEntry(rollbackVpn);
        }
        return false;
      }

      // Populate Page Table Entry
      const pte = new PageTableEntry({
        frame: frameNumber,
        valid: true,
        present: true,
        read: perms.read,
        write: perms.write,
        execute: perms.execute,
        user: perms.user ?? (!this.isKernel),
        dirty: false,
        referenced: false,
        region: name
      });

      this.pageTable.setEntry(vpn, pte);
      allocatedVpns.push(vpn);
    }

    this.regions.push({
      name,
      startVpn,
      pageCount,
      permissions: perms
    });

    // Ensure virtual address limit spans beyond allocated region
    if (startVpn + pageCount > this.virtualPageLimit) {
      this.virtualPageLimit = startVpn + pageCount + 2;
    }

    return true;
  }

  /**
   * Sets up standard process regions (Code, Data, Heap, Stack) with unmapped Page 0
   * @param {import('./physicalMemory.js').PhysicalMemory} physicalMemory 
   */
  setupStandardRegions(physicalMemory) {
    if (this.isKernel) {
      // Kernel Process (PID 0): Identity-mapped low pages with supervisor rights
      this.allocateRegion(REGION_TYPES.KERNEL, 0, 2, DEFAULT_REGION_PERMISSIONS.kernel, physicalMemory);
      return;
    }

    // Page 0 is intentionally left unmapped (valid = 0) to trap NULL pointer dereference!
    this.pageTable.setEntry(0, new PageTableEntry({
      frame: null,
      valid: false, // Invalid page trap
      present: false,
      read: false,
      write: false,
      execute: false,
      user: true,
      region: 'null_trap'
    }));

    // Standard Layout:
    // Code: VPN 1 (R-X)
    // Data: VPN 2 (RW-)
    // Heap: VPN 3 (RW-)
    // Stack: VPN 5 (RW-) -- VPN 4 is an unallocated guard page
    this.allocateRegion(REGION_TYPES.CODE, 1, 1, DEFAULT_REGION_PERMISSIONS.code, physicalMemory);
    this.allocateRegion(REGION_TYPES.DATA, 2, 1, DEFAULT_REGION_PERMISSIONS.data, physicalMemory);
    this.allocateRegion(REGION_TYPES.HEAP, 3, 1, DEFAULT_REGION_PERMISSIONS.heap, physicalMemory);
    this.allocateRegion(REGION_TYPES.STACK, 5, 1, DEFAULT_REGION_PERMISSIONS.stack, physicalMemory);

    this.virtualPageLimit = 8; // Virtual pages 0..7
  }

  /**
   * Sets up standard segments for Base/Limit segmentation mode
   */
  setupStandardSegments() {
    this.segmentTable.clear();
    // Segment layout: name, base, limit (bytes), read, write, execute
    this.segmentTable.set(REGION_TYPES.CODE, {
      name: REGION_TYPES.CODE,
      base: 0x0000,
      limit: 0x0800, // 2048 bytes
      read: true,
      write: false,
      execute: true
    });
    this.segmentTable.set(REGION_TYPES.DATA, {
      name: REGION_TYPES.DATA,
      base: 0x0800,
      limit: 0x0800, // 2048 bytes
      read: true,
      write: true,
      execute: false
    });
    this.segmentTable.set(REGION_TYPES.HEAP, {
      name: REGION_TYPES.HEAP,
      base: 0x1000,
      limit: 0x0400, // 1024 bytes
      read: true,
      write: true,
      execute: false
    });
    this.segmentTable.set(REGION_TYPES.STACK, {
      name: REGION_TYPES.STACK,
      base: 0x1400,
      limit: 0x0400, // 1024 bytes
      read: true,
      write: true,
      execute: false
    });
  }

  /**
   * Terminate the process and free all associated physical frames.
   * @param {import('./physicalMemory.js').PhysicalMemory} physicalMemory 
   * @returns {number[]} Freed frame indices
   */
  terminate(physicalMemory) {
    this.state = PROCESS_STATES.TERMINATED;
    const freedFrames = physicalMemory.freeProcessFrames(this.pid);

    // Invalidate all page table entries
    for (const { pte } of this.pageTable.getAllEntries()) {
      pte.valid = false;
      pte.present = false;
      pte.frame = null;
    }

    return freedFrames;
  }

  /**
   * Checks if process has been terminated
   */
  isTerminated() {
    return this.state === PROCESS_STATES.TERMINATED;
  }

  /**
   * Simulates fork() with Copy-On-Write (COW).
   * Shares existing physical frames with child, but marks all writable pages 
   * in both parent and child as read-only with isCow = true.
   * 
   * @param {number} childPid 
   * @param {string} childName 
   * @param {import('./physicalMemory.js').PhysicalMemory} physicalMemory 
   * @returns {Process} Child process
   */
  cloneForCow(childPid, childName, physicalMemory) {
    const child = new Process(childPid, childName || `Child of ${this.name}`, {
      virtualPageLimit: this.virtualPageLimit,
      pageSize: this.pageSize
    });

    for (const { vpn, pte } of this.pageTable.getAllEntries()) {
      if (!pte.valid || pte.frame === null) {
        child.pageTable.setEntry(vpn, pte.clone());
        continue;
      }

      // If page is writable, configure Copy-On-Write
      if (pte.write) {
        pte.write = false;     // Hardware write bit cleared to trigger trap on write
        pte.isCow = true;      // OS marker that write fault should be handled as COW
      }

      // Increment physical frame reference count
      physicalMemory.shareFrame(pte.frame, childPid);

      // Create child PTE pointing to the same physical frame
      const childPte = pte.clone();
      child.pageTable.setEntry(vpn, childPte);
    }

    child.regions = JSON.parse(JSON.stringify(this.regions));
    return child;
  }
}
