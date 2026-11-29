/**
 * @file physicalMemory.js
 * @description Physical Memory manager (Frame Table).
 * 
 * VIVA TOPICS:
 * - Frame Table: An OS data structure with one entry per physical memory frame.
 *   Tracks allocation status, owning PID, and virtual-to-physical mapping.
 * - Kernel Reservation: High/low memory partitioning where the OS kernel 
 *   reserves dedicated frames (PID 0) that user processes must not access.
 * - Reference Counting: Used for Shared Memory and Copy-On-Write (COW). 
 *   A frame is only physically freed when refCount reaches 0.
 */

import { DEFAULT_FRAME_COUNT, DEFAULT_PAGE_SIZE, DEFAULT_KERNEL_FRAMES } from './constants.js';

/**
 * Representation of a single physical memory frame
 */
export class PhysicalFrame {
  /**
   * @param {number} frameNumber 
   */
  constructor(frameNumber) {
    this.frameNumber = frameNumber;
    this.pid = null;             // Owning process ID (null if free)
    this.vpn = null;             // Virtual page number mapped to this frame
    this.isFree = true;          // Allocation flag
    this.isKernel = false;       // Kernel-reserved frame flag
    this.refCount = 0;           // Reference count for Shared Memory / COW
    this.sharedPids = new Set(); // Set of PIDs sharing this frame
    this.data = null;            // Simulated content string / identifier
  }

  /**
   * Resets the frame to an unallocated state
   */
  reset() {
    this.pid = null;
    this.vpn = null;
    this.isFree = true;
    this.isKernel = false;
    this.refCount = 0;
    this.sharedPids.clear();
    this.data = null;
  }
}

/**
 * Physical Memory manager representing the system RAM
 */
export class PhysicalMemory {
  /**
   * @param {number} frameCount Total number of frames in physical RAM
   * @param {number} pageSize Size of each frame/page in bytes
   * @param {number} kernelFrames Count of frames reserved for Kernel (PID 0)
   */
  constructor(frameCount = DEFAULT_FRAME_COUNT, pageSize = DEFAULT_PAGE_SIZE, kernelFrames = DEFAULT_KERNEL_FRAMES) {
    this.frameCount = frameCount;
    this.pageSize = pageSize;
    this.kernelFramesCount = kernelFrames;
    this.frames = [];

    this.initialize();
  }

  /**
   * Initialize or re-initialize physical memory frames
   */
  initialize() {
    this.frames = [];
    for (let i = 0; i < this.frameCount; i++) {
      this.frames.push(new PhysicalFrame(i));
    }
    this.reserveKernelFrames(this.kernelFramesCount);
  }

  /**
   * Reserve dedicated frames for the OS Kernel (PID 0)
   * @param {number} count 
   * @param {number} kernelPid 
   */
  reserveKernelFrames(count = DEFAULT_KERNEL_FRAMES, kernelPid = 0) {
    const limit = Math.min(count, this.frameCount);
    for (let i = 0; i < limit; i++) {
      const frame = this.frames[i];
      frame.pid = kernelPid;
      frame.vpn = i; // Identity or kernel page mapping
      frame.isFree = false;
      frame.isKernel = true;
      frame.refCount = 1;
      frame.sharedPids.add(kernelPid);
      frame.data = `Kernel Page ${i} (OS Core)`;
    }
  }

  /**
   * Allocates the first available free frame to a process.
   * @param {number} pid Owning process ID
   * @param {number} vpn Virtual Page Number
   * @param {boolean} isKernel Whether this is a kernel-mode allocation
   * @param {string} data Simulated data content
   * @returns {number} Allocated frame number, or -1 if memory is full (Out of Memory)
   */
  allocateFrame(pid, vpn, isKernel = false, data = null) {
    for (let i = 0; i < this.frameCount; i++) {
      const frame = this.frames[i];
      if (frame.isFree) {
        frame.isFree = false;
        frame.pid = pid;
        frame.vpn = vpn;
        frame.isKernel = isKernel;
        frame.refCount = 1;
        frame.sharedPids.clear();
        frame.sharedPids.add(pid);
        frame.data = data || `PID ${pid}: Page ${vpn}`;
        return i;
      }
    }
    return -1; // No free frame available
  }

  /**
   * Allocates a specific frame by index (e.g. for deterministic testing or kernel mapping)
   * @param {number} frameNumber 
   * @param {number} pid 
   * @param {number} vpn 
   * @param {boolean} isKernel 
   * @returns {boolean} True if successfully allocated
   */
  allocateSpecificFrame(frameNumber, pid, vpn, isKernel = false, data = null) {
    if (frameNumber < 0 || frameNumber >= this.frameCount) return false;
    const frame = this.frames[frameNumber];
    if (!frame.isFree) return false;

    frame.isFree = false;
    frame.pid = pid;
    frame.vpn = vpn;
    frame.isKernel = isKernel;
    frame.refCount = 1;
    frame.sharedPids.clear();
    frame.sharedPids.add(pid);
    frame.data = data || `PID ${pid}: Page ${vpn}`;
    return true;
  }

  /**
   * Increases reference count of a frame for Shared Memory or Copy-On-Write (COW).
   * @param {number} frameNumber 
   * @param {number} newPid 
   * @returns {boolean}
   */
  shareFrame(frameNumber, newPid) {
    const frame = this.getFrame(frameNumber);
    if (!frame || frame.isFree) return false;
    frame.refCount += 1;
    frame.sharedPids.add(newPid);
    return true;
  }

  /**
   * Decrements reference count of a frame. If refCount reaches 0, the frame is freed.
   * @param {number} frameNumber 
   * @param {number} pid 
   * @returns {boolean} True if frame was freed, false if still held by other references
   */
  decrementRefOrFree(frameNumber, pid) {
    const frame = this.getFrame(frameNumber);
    if (!frame || frame.isFree) return false;

    frame.sharedPids.delete(pid);
    frame.refCount = Math.max(0, frame.refCount - 1);

    if (frame.refCount === 0) {
      frame.reset();
      return true; // Completely freed
    } else {
      // If primary owner terminated, reassign primary PID to another remaining sharing process
      if (frame.pid === pid) {
        const remaining = Array.from(frame.sharedPids);
        frame.pid = remaining.length > 0 ? remaining[0] : null;
      }
      return false; // Still referenced
    }
  }

  /**
   * Explicitly frees a frame by number, resetting it entirely.
   * @param {number} frameNumber 
   */
  freeFrame(frameNumber) {
    const frame = this.getFrame(frameNumber);
    if (frame) {
      frame.reset();
    }
  }

  /**
   * Frees all physical frames owned or shared by a terminated process.
   * @param {number} pid Process ID whose resources must be reclaimed
   * @returns {number[]} Array of frame numbers that were freed or unlinked
   */
  freeProcessFrames(pid) {
    const affectedFrames = [];
    for (let i = 0; i < this.frameCount; i++) {
      const frame = this.frames[i];
      if (!frame.isFree && (frame.pid === pid || frame.sharedPids.has(pid))) {
        this.decrementRefOrFree(i, pid);
        affectedFrames.push(i);
      }
    }
    return affectedFrames;
  }

  /**
   * Retrieve frame by index
   * @param {number} frameNumber 
   * @returns {PhysicalFrame|null}
   */
  getFrame(frameNumber) {
    if (frameNumber < 0 || frameNumber >= this.frameCount) return null;
    return this.frames[frameNumber];
  }

  /**
   * Check if a frame is free
   * @param {number} frameNumber 
   * @returns {boolean}
   */
  isFrameFree(frameNumber) {
    const f = this.getFrame(frameNumber);
    return f ? f.isFree : false;
  }

  /**
   * Get physical memory utilization metrics
   */
  getStats() {
    let freeFrames = 0;
    let kernelFrames = 0;
    let userFrames = 0;

    for (const f of this.frames) {
      if (f.isFree) {
        freeFrames++;
      } else if (f.isKernel) {
        kernelFrames++;
      } else {
        userFrames++;
      }
    }

    const usedFrames = this.frameCount - freeFrames;
    const utilizationPct = ((usedFrames / this.frameCount) * 100).toFixed(1);

    return {
      totalFrames: this.frameCount,
      freeFrames,
      usedFrames,
      kernelFrames,
      userFrames,
      utilizationPct: parseFloat(utilizationPct)
    };
  }
}
