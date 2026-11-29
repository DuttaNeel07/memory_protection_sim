/**
 * @file tlb.js
 * @description Translation Lookaside Buffer (TLB) hardware cache simulation.
 * 
 * VIVA TOPICS:
 * - What is a TLB?
 *   A fast associative hardware cache situated directly inside the MMU. It stores recent
 *   Virtual-to-Physical page translations (VPN -> Frame).
 * - Why is it needed?
 *   Without a TLB, every memory access requires at least two physical memory accesses:
 *   one to read the Page Table Entry, and another to access the actual data.
 * - Effective Access Time (EAT):
 *   Formula: EAT = Hit_Ratio * (T_tlb + T_mem) + (1 - Hit_Ratio) * (T_tlb + 2 * T_mem)
 *   When Hit_Ratio approaches 99%, EAT drops from ~200ns down to ~110ns!
 * - Eviction Policies:
 *   FIFO (First-In, First-Out) evicts the oldest loaded entry.
 *   LRU (Least Recently Used) evicts the entry idle for the longest duration.
 * - Context Switch: In systems without Address Space Identifiers (ASID), the TLB must be
 *   flushed whenever the OS switches processes to prevent Process A from using Process B's mappings.
 */

import {
  DEFAULT_TLB_SIZE,
  DEFAULT_TLB_ACCESS_TIME,
  DEFAULT_MEMORY_ACCESS_TIME,
  REPLACEMENT_POLICIES
} from './constants.js';

export class TLBEntry {
  /**
   * @param {number} pid Process ID (ASID)
   * @param {number} vpn Virtual Page Number
   * @param {number} frame Physical Frame Number
   * @param {Object} pte Snapshot of page permissions
   * @param {number} timestamp Logical timestamp
   */
  constructor(pid, vpn, frame, pte = null, timestamp = 0) {
    this.pid = pid;
    this.vpn = vpn;
    this.frame = frame;
    this.pte = pte;
    this.insertedAt = timestamp;
    this.lastUsed = timestamp;
  }
}

export class TLB {
  /**
   * @param {Object} options
   * @param {number} options.size Maximum entries (default 4)
   * @param {string} options.policy 'FIFO' | 'LRU' (default 'LRU')
   * @param {number} options.tlbAccessTime Time in nanoseconds (default 10ns)
   * @param {number} options.memoryAccessTime Time in nanoseconds (default 100ns)
   */
  constructor(options = {}) {
    this.size = options.size || DEFAULT_TLB_SIZE;
    this.policy = options.policy || REPLACEMENT_POLICIES.LRU;
    this.tlbAccessTime = options.tlbAccessTime || DEFAULT_TLB_ACCESS_TIME;
    this.memoryAccessTime = options.memoryAccessTime || DEFAULT_MEMORY_ACCESS_TIME;
    this.enabled = options.enabled !== undefined ? options.enabled : true;

    /** @type {TLBEntry[]} */
    this.entries = [];
    this.hits = 0;
    this.misses = 0;
    this.logicalClock = 0;
  }

  /**
   * Lookup a translation in the TLB associative cache
   * @param {number} pid 
   * @param {number} vpn 
   * @returns {TLBEntry|null}
   */
  lookup(pid, vpn) {
    if (!this.enabled) return null;

    this.logicalClock++;
    const entry = this.entries.find(e => e.pid === pid && e.vpn === vpn);

    if (entry) {
      this.hits++;
      entry.lastUsed = this.logicalClock;
      return entry;
    } else {
      this.misses++;
      return null;
    }
  }

  /**
   * Inserts a translation mapping into the TLB, evicting an entry if full
   * @param {number} pid 
   * @param {number} vpn 
   * @param {number} frame 
   * @param {Object} pte 
   * @returns {{ evicted: TLBEntry|null, inserted: TLBEntry }}
   */
  insert(pid, vpn, frame, pte = null) {
    if (!this.enabled) return { evicted: null, inserted: null };

    this.logicalClock++;

    // Check if already in TLB (update entry)
    const existingIndex = this.entries.findIndex(e => e.pid === pid && e.vpn === vpn);
    if (existingIndex !== -1) {
      const entry = this.entries[existingIndex];
      entry.frame = frame;
      entry.pte = pte;
      entry.lastUsed = this.logicalClock;
      return { evicted: null, inserted: entry };
    }

    let evicted = null;

    // If cache is full, evict a victim according to selected replacement policy
    if (this.entries.length >= this.size) {
      if (this.policy === REPLACEMENT_POLICIES.FIFO) {
        // Oldest inserted entry
        let oldestIndex = 0;
        let minInserted = this.entries[0].insertedAt;
        for (let i = 1; i < this.entries.length; i++) {
          if (this.entries[i].insertedAt < minInserted) {
            minInserted = this.entries[i].insertedAt;
            oldestIndex = i;
          }
        }
        evicted = this.entries.splice(oldestIndex, 1)[0];
      } else {
        // Least Recently Used (LRU) entry
        let lruIndex = 0;
        let minLastUsed = this.entries[0].lastUsed;
        for (let i = 1; i < this.entries.length; i++) {
          if (this.entries[i].lastUsed < minLastUsed) {
            minLastUsed = this.entries[i].lastUsed;
            lruIndex = i;
          }
        }
        evicted = this.entries.splice(lruIndex, 1)[0];
      }
    }

    const newEntry = new TLBEntry(pid, vpn, frame, pte, this.logicalClock);
    this.entries.push(newEntry);

    return { evicted, inserted: newEntry };
  }

  /**
   * Flushes all TLB entries (e.g. during process switch without ASID)
   */
  flush() {
    this.entries = [];
  }

  /**
   * Flushes all entries belonging to a terminated process
   * @param {number} pid 
   */
  flushProcess(pid) {
    this.entries = this.entries.filter(e => e.pid !== pid);
  }

  /**
   * Calculates TLB performance metrics:
   * - Hits, Misses, Total lookups
   * - Hit Ratio
   * - Effective Access Time (EAT)
   */
  getStats() {
    const total = this.hits + this.misses;
    const hitRatio = total > 0 ? (this.hits / total) : 0;

    // EAT = HitRatio * (T_tlb + T_mem) + (1 - HitRatio) * (T_tlb + 2 * T_mem)
    const hitTime = this.tlbAccessTime + this.memoryAccessTime;
    const missTime = this.tlbAccessTime + (2 * this.memoryAccessTime);
    const eat = (hitRatio * hitTime) + ((1 - hitRatio) * missTime);

    return {
      size: this.size,
      policy: this.policy,
      enabled: this.enabled,
      hits: this.hits,
      misses: this.misses,
      totalLookups: total,
      hitRatio: parseFloat((hitRatio * 100).toFixed(1)),
      effectiveAccessTime: parseFloat(eat.toFixed(2)),
      currentEntries: this.entries.map(e => ({
        pid: e.pid,
        vpn: e.vpn,
        frame: e.frame,
        lastUsed: e.lastUsed,
        insertedAt: e.insertedAt
      }))
    };
  }

  /**
   * Resets metrics
   */
  resetStats() {
    this.hits = 0;
    this.misses = 0;
    this.logicalClock = 0;
  }
}
