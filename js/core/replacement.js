/**
 * @file replacement.js
 * @description Page Replacement Algorithms (FIFO and LRU).
 * 
 * VIVA TOPICS:
 * - What is Page Replacement?
 *   When all physical frames in RAM are occupied and a new page must be brought in
 *   (following a Page Fault), the OS must select a victim page to evict to disk.
 * - FIFO (First-In, First-Out):
 *   * Simplest policy: Maintains a queue of loaded pages and evicts the oldest one.
 *   * Suffer from Belady's Anomaly: Allocating MORE physical frames can actually 
 *     INCREASE the number of page faults!
 * - LRU (Least Recently Used):
 *   * Approximates OPT (Optimal Replacement).
 *   * Replaces the page that has not been referenced for the longest period of time.
 *   * Immune to Belady's Anomaly because it is a stack algorithm.
 *   * Hardware overhead: Requires hardware timestamp counter or shift-register aging.
 */

import { REPLACEMENT_POLICIES } from './constants.js';

export class PageReplacementSimulator {
  /**
   * Simulates a sequence of virtual page accesses through a fixed number of physical frames.
   * 
   * @param {number[]} referenceString Sequence of page numbers
   * @param {number} frameCount Number of available physical frames
   * @param {'FIFO'|'LRU'} policy Replacement policy to apply
   * @returns {{
   *   policy: string,
   *   frameCount: number,
   *   referenceString: number[],
   *   pageFaults: number,
   *   hits: number,
   *   steps: Array<{ page: number, hit: boolean, frames: number[], evicted: number|null }>
   * }}
   */
  static simulateReferenceString(referenceString, frameCount, policy = REPLACEMENT_POLICIES.FIFO) {
    if (!Array.isArray(referenceString) || frameCount <= 0) {
      throw new Error('Invalid reference string or frame count');
    }

    /** @type {number[]} Currently resident pages */
    const frames = [];
    /** For FIFO: tracks order of insertion */
    const fifoQueue = [];
    /** For LRU: tracks access timestamps Map<page, logicalTime> */
    const lruAccessMap = new Map();

    let pageFaults = 0;
    let hits = 0;
    let logicalClock = 0;
    const steps = [];

    for (const page of referenceString) {
      logicalClock++;
      const isHit = frames.includes(page);

      if (isHit) {
        hits++;
        if (policy === REPLACEMENT_POLICIES.LRU) {
          lruAccessMap.set(page, logicalClock);
        }
        steps.push({
          page,
          hit: true,
          frames: [...frames],
          evicted: null
        });
      } else {
        pageFaults++;
        let evicted = null;

        if (frames.length < frameCount) {
          // Free frame available
          frames.push(page);
          fifoQueue.push(page);
          lruAccessMap.set(page, logicalClock);
        } else {
          // Frames full: must evict victim
          if (policy === REPLACEMENT_POLICIES.FIFO) {
            evicted = fifoQueue.shift(); // Evict oldest
            const frameIndex = frames.indexOf(evicted);
            frames[frameIndex] = page;
            fifoQueue.push(page);
          } else {
            // LRU: Find page in frames with minimum logical timestamp
            let lruPage = frames[0];
            let minTime = lruAccessMap.get(lruPage) ?? 0;

            for (let i = 1; i < frames.length; i++) {
              const p = frames[i];
              const t = lruAccessMap.get(p) ?? 0;
              if (t < minTime) {
                minTime = t;
                lruPage = p;
              }
            }

            evicted = lruPage;
            const frameIndex = frames.indexOf(evicted);
            frames[frameIndex] = page;
            lruAccessMap.delete(evicted);
            lruAccessMap.set(page, logicalClock);
          }
        }

        steps.push({
          page,
          hit: false,
          frames: [...frames],
          evicted
        });
      }
    }

    return {
      policy,
      frameCount,
      referenceString: [...referenceString],
      pageFaults,
      hits,
      steps
    };
  }
}

/**
 * Manages physical frame replacement when RAM is exhausted during runtime
 */
export class FrameReplacementManager {
  /**
   * @param {string} policy 'FIFO' | 'LRU'
   */
  constructor(policy = REPLACEMENT_POLICIES.FIFO) {
    this.policy = policy;
    /** Map of frameNumber => insertionTime (for FIFO) */
    this.frameInsertionTimes = new Map();
    /** Map of frameNumber => lastAccessTime (for LRU) */
    this.frameLastAccessTimes = new Map();
    this.clock = 0;
  }

  /**
   * Records a frame allocation
   */
  recordAllocation(frameNumber) {
    this.clock++;
    this.frameInsertionTimes.set(frameNumber, this.clock);
    this.frameLastAccessTimes.set(frameNumber, this.clock);
  }

  /**
   * Records access to a frame (for LRU tracking)
   */
  recordAccess(frameNumber) {
    this.clock++;
    this.frameLastAccessTimes.set(frameNumber, this.clock);
  }

  /**
   * Chooses a victim frame among candidates (excluding kernel frames)
   * @param {import('./physicalMemory.js').PhysicalMemory} physicalMemory 
   * @returns {number} Victim frame index, or -1 if none can be evicted
   */
  chooseVictimFrame(physicalMemory) {
    const candidateFrames = [];
    for (let i = 0; i < physicalMemory.frameCount; i++) {
      const frame = physicalMemory.getFrame(i);
      // Kernel frames must NEVER be swapped out
      if (frame && !frame.isFree && !frame.isKernel) {
        candidateFrames.push(i);
      }
    }

    if (candidateFrames.length === 0) return -1;

    if (this.policy === REPLACEMENT_POLICIES.FIFO) {
      let victim = candidateFrames[0];
      let minTime = this.frameInsertionTimes.get(victim) ?? Infinity;

      for (const fn of candidateFrames) {
        const time = this.frameInsertionTimes.get(fn) ?? Infinity;
        if (time < minTime) {
          minTime = time;
          victim = fn;
        }
      }
      return victim;
    } else {
      // LRU policy
      let victim = candidateFrames[0];
      let minTime = this.frameLastAccessTimes.get(victim) ?? Infinity;

      for (const fn of candidateFrames) {
        const time = this.frameLastAccessTimes.get(fn) ?? Infinity;
        if (time < minTime) {
          minTime = time;
          victim = fn;
        }
      }
      return victim;
    }
  }

  /**
   * Removes tracking for a freed frame
   */
  forgetFrame(frameNumber) {
    this.frameInsertionTimes.delete(frameNumber);
    this.frameLastAccessTimes.delete(frameNumber);
  }
}
