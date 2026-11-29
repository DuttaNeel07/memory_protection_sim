/**
 * @file pageTable.js
 * @description Page Table Entry (PTE) and per-process Page Table structure.
 * 
 * VIVA TOPICS:
 * - Valid Bit vs Present Bit:
 *   * Valid Bit (1/0): Indicates if the virtual page is part of the process's valid address space.
 *     If valid = 0, address is illegal -> SIGSEGV (Invalid Page Fault).
 *   * Present Bit (1/0): Indicates if the valid page currently resides in physical RAM.
 *     If present = 0, page is on disk/backing store -> Recoverable PAGE_FAULT.
 * - Hardware Protection Bits:
 *   * R (Read), W (Write), X (Execute): Checked against CPU instruction type.
 *   * U (User/Supervisor): If U=0 (Kernel), user-mode code attempting access triggers PRIVILEGE_VIOLATION.
 * - Hardware Tracking Bits:
 *   * Referenced Bit: Set to 1 on read/write/execute; used by page replacement policies.
 *   * Dirty Bit: Set to 1 on write; indicates page was modified and must be written to disk on swap.
 */

/**
 * Single Page Table Entry (PTE)
 */
export class PageTableEntry {
  /**
   * @param {Object} options 
   */
  constructor(options = {}) {
    this.frame = options.frame ?? null;          // Physical frame index (number or null)
    this.valid = options.valid ?? true;          // Belongs to process's address space
    this.present = options.present ?? true;      // Currently loaded in physical RAM
    this.read = options.read ?? true;            // Read permission
    this.write = options.write ?? false;         // Write permission
    this.execute = options.execute ?? false;     // Execute permission (NX bit)
    this.user = options.user ?? true;            // User accessible (false = Kernel supervisor only)
    this.dirty = options.dirty ?? false;         // Modified by a write access
    this.referenced = options.referenced ?? false;// Accessed by read/write/execute
    
    // Advanced features metadata
    this.isCow = options.isCow ?? false;         // Copy-On-Write flag
    this.isShared = options.isShared ?? false;   // Shared memory flag
    this.region = options.region ?? 'custom';    // 'code' | 'data' | 'heap' | 'stack' | 'kernel'
  }

  /**
   * Clones this entry (useful for fork simulation)
   * @returns {PageTableEntry}
   */
  clone() {
    return new PageTableEntry({
      frame: this.frame,
      valid: this.valid,
      present: this.present,
      read: this.read,
      write: this.write,
      execute: this.execute,
      user: this.user,
      dirty: this.dirty,
      referenced: this.referenced,
      isCow: this.isCow,
      isShared: this.isShared,
      region: this.region
    });
  }

  /**
   * Returns a concise permission string like "RW- U" or "R-X K"
   */
  getPermissionString() {
    const r = this.read ? 'R' : '-';
    const w = this.write ? 'W' : '-';
    const x = this.execute ? 'X' : '-';
    const u = this.user ? 'U' : 'K';
    return `${r}${w}${x} ${u}`;
  }
}

/**
 * Per-process Page Table mapping Virtual Page Numbers (VPN) to PageTableEntry
 */
export class PageTable {
  /**
   * @param {number} pid Owning process ID
   */
  constructor(pid) {
    this.pid = pid;
    /** @type {Map<number, PageTableEntry>} */
    this.entries = new Map();
  }

  /**
   * Sets or updates a page table entry for a given VPN
   * @param {number} vpn 
   * @param {PageTableEntry|Object} pteOrOptions 
   * @returns {PageTableEntry}
   */
  setEntry(vpn, pteOrOptions) {
    const pte = (pteOrOptions instanceof PageTableEntry)
      ? pteOrOptions
      : new PageTableEntry(pteOrOptions);
    this.entries.set(vpn, pte);
    return pte;
  }

  /**
   * Retrieves the PTE for a given VPN
   * @param {number} vpn 
   * @returns {PageTableEntry|null}
   */
  getEntry(vpn) {
    return this.entries.get(vpn) || null;
  }

  /**
   * Checks if an entry exists for the given VPN
   * @param {number} vpn 
   * @returns {boolean}
   */
  hasEntry(vpn) {
    return this.entries.has(vpn);
  }

  /**
   * Removes an entry from the page table
   * @param {number} vpn 
   * @returns {boolean}
   */
  removeEntry(vpn) {
    return this.entries.delete(vpn);
  }

  /**
   * Returns all entries sorted by VPN
   * @returns {Array<{ vpn: number, pte: PageTableEntry }>}
   */
  getAllEntries() {
    const result = [];
    for (const [vpn, pte] of this.entries.entries()) {
      result.push({ vpn, pte });
    }
    return result.sort((a, b) => a.vpn - b.vpn);
  }

  /**
   * Clears the entire page table
   */
  clear() {
    this.entries.clear();
  }

  /**
   * Returns the count of entries in this page table
   */
  size() {
    return this.entries.size;
  }
}
