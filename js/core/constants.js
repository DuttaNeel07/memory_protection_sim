/**
 * @file constants.js
 * @description Central system constants, fault definitions, and permission specifications.
 * 
 * VIVA TOPICS:
 * - Address Translation: Virtual Address = (VPN * Page_Size) + Offset.
 * - Protection Bits: R (Read), W (Write), X (Execute), U (User/Supervisor mode).
 * - Fault Classification: Difference between recoverable faults (PAGE_FAULT) and 
 *   unrecoverable protection exceptions (SIGSEGV).
 */

/** Supported page sizes in bytes */
export const PAGE_SIZES = [256, 1024, 4096];

/** Default system configurations */
export const DEFAULT_PAGE_SIZE = 4096;
export const DEFAULT_FRAME_COUNT = 16;
export const DEFAULT_KERNEL_FRAMES = 2; // Frames 0 and 1 reserved for OS Kernel (PID 0)
export const DEFAULT_TLB_SIZE = 4;
export const DEFAULT_TLB_ACCESS_TIME = 10;   // 10 ns
export const DEFAULT_MEMORY_ACCESS_TIME = 100; // 100 ns

/**
 * Access types attempted by a CPU instruction
 */
export const ACCESS_TYPES = Object.freeze({
  READ: 'READ',
  WRITE: 'WRITE',
  EXECUTE: 'EXECUTE'
});

/**
 * Fault / Exception types raised by MMU or OS memory subsystem
 */
export const FAULT_TYPES = Object.freeze({
  OUT_OF_BOUNDS: 'OUT_OF_BOUNDS',           // Address outside process virtual space
  INVALID_PAGE: 'INVALID_PAGE',             // PTE valid bit is 0 (unmapped / null pointer)
  PAGE_FAULT: 'PAGE_FAULT',                 // PTE valid = 1, present = 0 (swapped out)
  PROTECTION_VIOLATION: 'PROTECTION_VIOLATION', // Permission bit missing (W on R-only, X on NX)
  PRIVILEGE_VIOLATION: 'PRIVILEGE_VIOLATION',   // User process touching kernel-only page
  SEGMENT_LIMIT: 'SEGMENT_LIMIT'            // Offset exceeds segment limit (Segmentation mode)
});

/**
 * Process life-cycle states
 */
export const PROCESS_STATES = Object.freeze({
  RUNNING: 'Running',
  TERMINATED: 'Terminated'
});

/**
 * Standard memory regions in a process virtual address space
 */
export const REGION_TYPES = Object.freeze({
  CODE: 'code',
  DATA: 'data',
  HEAP: 'heap',
  STACK: 'stack',
  KERNEL: 'kernel'
});

/**
 * Default permissions per memory segment / region
 * - Code: Read-Execute (R-X)
 * - Data, Heap, Stack: Read-Write (RW-)
 * - Kernel: Read-Write-Execute, Supervisor mode only (U = false)
 */
export const DEFAULT_REGION_PERMISSIONS = Object.freeze({
  [REGION_TYPES.CODE]: { read: true, write: false, execute: true, user: true },
  [REGION_TYPES.DATA]: { read: true, write: true, execute: false, user: true },
  [REGION_TYPES.HEAP]: { read: true, write: true, execute: false, user: true },
  [REGION_TYPES.STACK]: { read: true, write: true, execute: false, user: true },
  [REGION_TYPES.KERNEL]: { read: true, write: true, execute: true, user: false }
});

/**
 * MMU Operating Modes
 */
export const MODES = Object.freeze({
  PAGING: 'PAGING',
  SEGMENTATION: 'SEGMENTATION'
});

/**
 * Page / TLB Replacement Policies
 */
export const REPLACEMENT_POLICIES = Object.freeze({
  FIFO: 'FIFO',
  LRU: 'LRU'
});

/**
 * Helper to split a virtual address into Virtual Page Number (VPN) and page offset.
 * 
 * In binary, given Page Size = 2^k:
 * - Offset is the lower k bits (address % pageSize)
 * - VPN is the higher bits (floor(address / pageSize))
 * 
 * @param {number} virtualAddress 
 * @param {number} pageSize 
 * @returns {{ vpn: number, offset: number, pageOffsetBits: number }}
 */
export function splitAddress(virtualAddress, pageSize = DEFAULT_PAGE_SIZE) {
  if (typeof virtualAddress !== 'number' || isNaN(virtualAddress) || virtualAddress < 0) {
    throw new Error(`Invalid virtual address: ${virtualAddress}`);
  }
  if (!PAGE_SIZES.includes(pageSize)) {
    throw new Error(`Unsupported page size: ${pageSize}. Must be 256, 1024, or 4096.`);
  }

  const offset = virtualAddress % pageSize;
  const vpn = Math.floor(virtualAddress / pageSize);
  const pageOffsetBits = Math.log2(pageSize);

  return { vpn, offset, pageOffsetBits };
}

/**
 * Formats a number into hexadecimal string with specified width.
 * @param {number} val 
 * @param {number} width 
 * @returns {string} e.g. "0x000F"
 */
export function formatHex(val, width = 4) {
  if (val === null || val === undefined || isNaN(val)) return 'N/A';
  return '0x' + val.toString(16).toUpperCase().padStart(width, '0');
}

/**
 * Formats permission flags into canonical string like "R-X" or "RW-U"
 * @param {{read: boolean, write: boolean, execute: boolean, user?: boolean}} p 
 * @returns {string}
 */
export function formatPermissions(p) {
  if (!p) return '----';
  const r = p.read ? 'R' : '-';
  const w = p.write ? 'W' : '-';
  const x = p.execute ? 'X' : '-';
  const u = (p.user !== undefined && !p.user) ? 'K' : 'U'; // K = Kernel, U = User
  return `${r}${w}${x} ${u}`;
}
