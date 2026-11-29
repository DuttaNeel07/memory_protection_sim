/**
 * @file mmu.js
 * @description Memory Management Unit (MMU) hardware simulation.
 * Performs virtual-to-physical address translation and multi-stage protection checks.
 * 
 * VIVA TOPICS:
 * - MMU Hardware Role: Translates virtual addresses to physical addresses on every CPU memory cycle.
 * - Hardware Protection Checks:
 *   1. Address Bounds: Virtual Page Number within process limits.
 *   2. Valid Bit: Page is in process address space (catches NULL pointer / unmapped memory).
 *   3. Present Bit: Page is in RAM (triggers PAGE_FAULT if 0).
 *   4. Privilege Level (U/S): Ring 3 (User) vs Ring 0 (Kernel).
 *   5. Access Permissions (R/W/X): Verified against instruction type.
 * - NX Bit (No-Execute / EDB): Hardware feature preventing execution from writable pages (Data/Stack).
 * - Step-by-Step Hardware Pipeline: Returns every evaluation stage for visual tracing.
 */

import {
  ACCESS_TYPES,
  FAULT_TYPES,
  DEFAULT_PAGE_SIZE,
  splitAddress,
  formatHex
} from './constants.js';

export class MMU {
  /**
   * @param {Object} options 
   * @param {number} options.pageSize 
   * @param {boolean} options.nxEnabled Whether No-Execute (NX) bit enforcement is active
   * @param {import('./tlb.js').TLB} options.tlb Optional TLB cache
   */
  constructor(options = {}) {
    this.pageSize = options.pageSize || DEFAULT_PAGE_SIZE;
    this.nxEnabled = options.nxEnabled !== undefined ? options.nxEnabled : true;
    this.tlb = options.tlb || null;
  }

  /**
   * Executes the full MMU translation and protection pipeline.
   * 
   * Pipeline Steps:
   * 1. Address Splitting (VPN + Offset)
   * 2. Bounds Check (VPN within process virtual address space)
   * 3. TLB Lookup (Hit/Miss)
   * 4. Page Table Walk & Valid Check (valid === 1)
   * 5. Present Bit Check (present === 1; if 0 -> PAGE_FAULT)
   * 6. Privilege Check (Kernel page touched by User process)
   * 7. Access Permission Check (R/W/X against access type, COW resolution)
   * 8. Physical Address Computation (frame * pageSize + offset)
   * 9. Tracking Bits Update (referenced = 1, dirty = 1 on write)
   * 
   * @param {import('./process.js').Process} process 
   * @param {number} virtualAddress 
   * @param {string} accessType 'READ' | 'WRITE' | 'EXECUTE'
   * @param {Object} context Additional execution context (e.g. physicalMemory, pageFaultHandler)
   * @returns {TranslationResult}
   */
  translateAndAccess(process, virtualAddress, accessType, context = {}) {
    const steps = [];
    const result = {
      success: false,
      virtualAddress,
      physicalAddress: null,
      vpn: null,
      offset: null,
      frame: null,
      accessType,
      tlbHit: false,
      fault: null,
      steps: steps,
      isCowResolved: false
    };

    // Ensure accessType is valid
    if (!Object.values(ACCESS_TYPES).includes(accessType)) {
      throw new Error(`Invalid access type: ${accessType}. Must be READ, WRITE, or EXECUTE.`);
    }

    // STEP 1: Address Splitting
    let split;
    try {
      split = splitAddress(virtualAddress, this.pageSize);
    } catch (err) {
      steps.push({
        step: 1,
        name: 'SPLIT_ADDRESS',
        description: `Invalid address: ${err.message}`,
        result: 'fail',
        data: { virtualAddress }
      });
      result.fault = {
        type: FAULT_TYPES.OUT_OF_BOUNDS,
        message: err.message,
        pid: process ? process.pid : -1,
        virtualAddress,
        accessType
      };
      return result;
    }

    const { vpn, offset, pageOffsetBits } = split;
    result.vpn = vpn;
    result.offset = offset;

    steps.push({
      step: 1,
      name: 'SPLIT_ADDRESS',
      description: `Split ${formatHex(virtualAddress)} with Page Size ${this.pageSize}B (${pageOffsetBits} offset bits) -> VPN: ${vpn} (${formatHex(vpn, 2)}), Offset: ${offset} (${formatHex(offset, 3)})`,
      result: 'pass',
      data: { vpn, offset, pageOffsetBits, virtualAddress }
    });

    // Check if process is valid and running
    if (!process || process.isTerminated()) {
      steps.push({
        step: 2,
        name: 'PROCESS_STATUS',
        description: `Process ${process ? process.pid : 'UNKNOWN'} is not running.`,
        result: 'fail',
        data: { pid: process ? process.pid : null }
      });
      result.fault = {
        type: FAULT_TYPES.OUT_OF_BOUNDS,
        message: 'Process is terminated or does not exist.',
        pid: process ? process.pid : -1,
        virtualAddress,
        accessType
      };
      return result;
    }

    // STEP 2: Bounds Check
    if (vpn >= process.virtualPageLimit) {
      steps.push({
        step: 2,
        name: 'BOUNDS_CHECK',
        description: `VPN ${vpn} exceeds process address space limit (${process.virtualPageLimit} pages). Access is out of bounds!`,
        result: 'fail',
        data: { vpn, limit: process.virtualPageLimit }
      });
      result.fault = {
        type: FAULT_TYPES.OUT_OF_BOUNDS,
        message: `Segmentation Fault: Virtual page ${vpn} exceeds virtual address limit ${process.virtualPageLimit}.`,
        pid: process.pid,
        virtualAddress,
        accessType
      };
      return result;
    }

    steps.push({
      step: 2,
      name: 'BOUNDS_CHECK',
      description: `VPN ${vpn} is within process bounds (limit: ${process.virtualPageLimit} pages).`,
      result: 'pass',
      data: { vpn, limit: process.virtualPageLimit }
    });

    // STEP 3: TLB Lookup (if TLB is present & enabled)
    let tlbEntry = null;
    let tlbHit = false;
    if (this.tlb && this.tlb.enabled) {
      tlbEntry = this.tlb.lookup(process.pid, vpn);
      if (tlbEntry) {
        tlbHit = true;
        result.tlbHit = true;
        steps.push({
          step: 3,
          name: 'TLB_LOOKUP',
          description: `TLB HIT! Found mapping for PID ${process.pid}, VPN ${vpn} -> Frame ${tlbEntry.frame}. Skipping page table memory walk.`,
          result: 'pass',
          data: { pid: process.pid, vpn, frame: tlbEntry.frame }
        });
      } else {
        steps.push({
          step: 3,
          name: 'TLB_LOOKUP',
          description: `TLB MISS for PID ${process.pid}, VPN ${vpn}. Hardware page table walk required.`,
          result: 'info',
          data: { pid: process.pid, vpn }
        });
      }
    } else {
      steps.push({
        step: 3,
        name: 'TLB_LOOKUP',
        description: `TLB is disabled or not configured. Proceeding to page table walk.`,
        result: 'info',
        data: { tlbEnabled: false }
      });
    }

    // STEP 4: Page Table Walk & Valid Check
    const pte = process.pageTable.getEntry(vpn);

    if (!pte || !pte.valid) {
      steps.push({
        step: 4,
        name: 'VALID_CHECK',
        description: `PTE for VPN ${vpn} has valid = 0 (or unmapped). NULL pointer or invalid page access detected!`,
        result: 'fail',
        data: { vpn, valid: pte ? pte.valid : 0 }
      });
      result.fault = {
        type: FAULT_TYPES.INVALID_PAGE,
        message: `Segmentation Fault: Invalid page reference at VPN ${vpn} (valid = 0).`,
        pid: process.pid,
        virtualAddress,
        accessType
      };
      return result;
    }

    steps.push({
      step: 4,
      name: 'VALID_CHECK',
      description: `Page table walk succeeded. PTE at VPN ${vpn} is VALID (valid = 1). Mapped to Frame ${pte.frame !== null ? pte.frame : 'None'}.`,
      result: 'pass',
      data: { vpn, frame: pte.frame, valid: pte.valid }
    });

    // STEP 5: Present Bit Check
    if (!pte.present) {
      // If a page fault handler is provided, try to resolve it
      if (context.pageFaultHandler && typeof context.pageFaultHandler === 'function') {
        steps.push({
          step: 5,
          name: 'PRESENT_CHECK',
          description: `PTE present bit is 0! Page not in RAM. Triggering OS Page Fault Handler...`,
          result: 'info',
          data: { vpn, present: false }
        });

        const resolved = context.pageFaultHandler(process, vpn, pte, context);
        if (resolved) {
          steps.push({
            step: 5,
            name: 'PAGE_FAULT_RESOLVE',
            description: `Page Fault successfully resolved by OS. Page loaded into Frame ${pte.frame}. Present bit set to 1.`,
            result: 'pass',
            data: { vpn, frame: pte.frame, present: pte.present }
          });
        } else {
          steps.push({
            step: 5,
            name: 'PRESENT_CHECK',
            description: `Page Fault resolution failed (Out of memory / swap error).`,
            result: 'fail',
            data: { vpn, present: false }
          });
          result.fault = {
            type: FAULT_TYPES.PAGE_FAULT,
            message: `Page Fault: Page not present in physical RAM (valid=1, present=0).`,
            pid: process.pid,
            virtualAddress,
            accessType
          };
          return result;
        }
      } else {
        steps.push({
          step: 5,
          name: 'PRESENT_CHECK',
          description: `PTE present bit is 0! Page is valid but not loaded in physical RAM. Raising PAGE_FAULT exception to OS.`,
          result: 'fail',
          data: { vpn, present: false }
        });
        result.fault = {
          type: FAULT_TYPES.PAGE_FAULT,
          message: `Page Fault: Page ${vpn} not present in physical RAM (valid=1, present=0).`,
          pid: process.pid,
          virtualAddress,
          accessType
        };
        return result;
      }
    } else {
      steps.push({
        step: 5,
        name: 'PRESENT_CHECK',
        description: `Page is PRESENT in physical RAM (present = 1).`,
        result: 'pass',
        data: { vpn, present: true, frame: pte.frame }
      });
    }

    // STEP 6: Privilege Check (Kernel vs User mode)
    if (!pte.user && !process.isKernel) {
      steps.push({
        step: 6,
        name: 'PRIVILEGE_CHECK',
        description: `Access Denied! Page ${vpn} requires SUPERVISOR privilege (U=0/Kernel), but Process ${process.pid} is running in USER mode.`,
        result: 'fail',
        data: { vpn, userBit: pte.user, isKernel: process.isKernel }
      });
      result.fault = {
        type: FAULT_TYPES.PRIVILEGE_VIOLATION,
        message: `Privilege Violation: User-mode process ${process.pid} attempted to access kernel-protected page ${vpn}.`,
        pid: process.pid,
        virtualAddress,
        accessType
      };
      return result;
    }

    steps.push({
      step: 6,
      name: 'PRIVILEGE_CHECK',
      description: `Privilege check passed. Process privilege level satisfies page requirement (${pte.user ? 'User accessible' : 'Kernel mode'}).`,
      result: 'pass',
      data: { userBit: pte.user, isKernel: process.isKernel }
    });

    // STEP 7: Permission Check (R / W / X)
    let permissionPassed = false;
    let failReason = '';

    if (accessType === ACCESS_TYPES.READ) {
      if (pte.read) {
        permissionPassed = true;
      } else {
        failReason = `Read permission bit is 0 (R=0). Cannot read from this page.`;
      }
    } else if (accessType === ACCESS_TYPES.WRITE) {
      if (pte.write) {
        permissionPassed = true;
      } else if (pte.isCow && context.physicalMemory) {
        // Copy-On-Write Resolution
        steps.push({
          step: 7,
          name: 'COW_DETECTION',
          description: `Write to Copy-On-Write page detected (W=0, isCow=true). Triggering OS Copy-On-Write handler...`,
          result: 'info',
          data: { vpn, oldFrame: pte.frame }
        });

        const oldFrameObj = context.physicalMemory.getFrame(pte.frame);
        if (oldFrameObj && oldFrameObj.refCount > 1) {
          // Allocate a new private physical frame
          const newFrame = context.physicalMemory.allocateFrame(
            process.pid,
            vpn,
            process.isKernel,
            `${process.name} [Private COW Page ${vpn}]`
          );

          if (newFrame !== -1) {
            context.physicalMemory.decrementRefOrFree(pte.frame, process.pid);
            pte.frame = newFrame;
            pte.write = true;
            pte.isCow = false;
            result.isCowResolved = true;
            permissionPassed = true;

            steps.push({
              step: 7,
              name: 'COW_RESOLVED',
              description: `COW Completed: Allocated private Frame ${newFrame}, decremented shared reference on Frame ${oldFrameObj.frameNumber}. Write permission granted.`,
              result: 'pass',
              data: { newFrame, oldFrame: oldFrameObj.frameNumber }
            });
          } else {
            failReason = `Out of memory: Unable to allocate private frame for Copy-On-Write.`;
          }
        } else {
          // Sole owner remaining: promote directly to writable
          pte.write = true;
          pte.isCow = false;
          result.isCowResolved = true;
          permissionPassed = true;

          steps.push({
            step: 7,
            name: 'COW_RESOLVED',
            description: `COW Completed: Process is sole owner of Frame ${pte.frame}. Elevated write permission directly without allocation.`,
            result: 'pass',
            data: { frame: pte.frame }
          });
        }
      } else {
        failReason = `Write permission denied! Page is Read-Only (W=0). Attempted modification of protected memory.`;
      }
    } else if (accessType === ACCESS_TYPES.EXECUTE) {
      if (pte.execute) {
        permissionPassed = true;
      } else if (!this.nxEnabled) {
        // NX bit disabled: execution permitted even if execute bit is 0
        permissionPassed = true;
        steps.push({
          step: 7,
          name: 'NX_OVERRIDE',
          description: `WARNING: NX (No-Execute) protection is DISABLED. Instruction fetch allowed from non-executable page (X=0).`,
          result: 'info',
          data: { nxEnabled: false }
        });
      } else {
        failReason = `Execution Denied! NX (No-Execute) protection blocked execution from non-executable page (X=0).`;
      }
    }

    if (!permissionPassed) {
      steps.push({
        step: 7,
        name: 'PERMISSION_CHECK',
        description: `Protection Fault: ${failReason} [PTE: ${pte.getPermissionString()}]`,
        result: 'fail',
        data: { accessType, permissions: pte.getPermissionString() }
      });
      result.fault = {
        type: FAULT_TYPES.PROTECTION_VIOLATION,
        message: `Protection Violation: Denied ${accessType} access on page ${vpn} [Perms: ${pte.getPermissionString()}].`,
        pid: process.pid,
        virtualAddress,
        accessType
      };
      return result;
    }

    steps.push({
      step: 7,
      name: 'PERMISSION_CHECK',
      description: `Permission check passed. Instruction ${accessType} allowed [Perms: ${pte.getPermissionString()}].`,
      result: 'pass',
      data: { accessType, permissions: pte.getPermissionString() }
    });

    // STEP 8: Physical Address Computation
    const frame = pte.frame;
    result.frame = frame;
    const physicalAddress = (frame * this.pageSize) + offset;
    result.physicalAddress = physicalAddress;

    steps.push({
      step: 8,
      name: 'COMPUTE_PHYSICAL_ADDRESS',
      description: `Physical Address = (Frame ${frame} * ${this.pageSize}) + Offset ${offset} = ${formatHex(physicalAddress, 4)} (${physicalAddress})`,
      result: 'pass',
      data: { frame, offset, pageSize: this.pageSize, physicalAddress }
    });

    // STEP 9: Hardware Tracking Bits Update
    pte.referenced = true;
    if (accessType === ACCESS_TYPES.WRITE) {
      pte.dirty = true;
    }

    // Update TLB on successful walk if TLB is active
    if (this.tlb && this.tlb.enabled && !tlbHit) {
      this.tlb.insert(process.pid, vpn, frame, pte);
    }

    steps.push({
      step: 9,
      name: 'UPDATE_TRACKING_BITS',
      description: `Updated hardware bits: Referenced = 1${accessType === ACCESS_TYPES.WRITE ? ', Dirty = 1' : ''}. Memory access complete!`,
      result: 'info',
      data: { referenced: pte.referenced, dirty: pte.dirty }
    });

    result.success = true;
    return result;
  }
}
