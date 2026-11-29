/**
 * @file segmentation.js
 * @description Segmentation memory management mode (Base and Limit registers).
 * 
 * VIVA TOPICS:
 * - Paging vs Segmentation:
 *   * Paging:
 *     - Fixed-size blocks (Pages & Frames).
 *     - No external fragmentation!
 *     - Suffers from internal fragmentation (slack space in the final page).
 *     - Hardware-driven, transparent to the programmer.
 *   * Segmentation:
 *     - Variable-size logical blocks reflecting program structure (Code, Data, Heap, Stack).
 *     - No internal fragmentation!
 *     - Suffers from external fragmentation (holes between segments) requiring compaction.
 *     - Matches the programmer's view of memory.
 * - Hardware Segmentation Translation:
 *   1. Hardware extracts Segment Selector and Offset.
 *   2. Bounds Check: If Offset >= Limit -> Hardware Traps (SEGMENT_LIMIT / SIGSEGV).
 *   3. Protection Check: Verify R, W, X permissions on the segment descriptor.
 *   4. Physical Address = Base Register + Offset.
 */

import { ACCESS_TYPES, FAULT_TYPES, formatHex } from './constants.js';

export class SegmentDescriptor {
  /**
   * @param {string} name 
   * @param {number} base Physical starting address
   * @param {number} limit Maximum size in bytes
   * @param {Object} perms { read, write, execute }
   */
  constructor(name, base, limit, perms = {}) {
    this.name = name;
    this.base = base;
    this.limit = limit;
    this.read = perms.read ?? true;
    this.write = perms.write ?? false;
    this.execute = perms.execute ?? false;
  }

  getPermissionString() {
    const r = this.read ? 'R' : '-';
    const w = this.write ? 'W' : '-';
    const x = this.execute ? 'X' : '-';
    return `${r}${w}${x}`;
  }
}

export class SegmentationUnit {
  /**
   * Translates an access using Segmentation (Base + Limit).
   * 
   * @param {import('./process.js').Process} process 
   * @param {string} segmentName e.g. 'code' | 'data' | 'heap' | 'stack'
   * @param {number} offset Byte offset within segment
   * @param {string} accessType 'READ' | 'WRITE' | 'EXECUTE'
   * @returns {Object}
   */
  static translateAndAccess(process, segmentName, offset, accessType) {
    const steps = [];
    const result = {
      success: false,
      segmentName,
      offset,
      physicalAddress: null,
      accessType,
      fault: null,
      steps
    };

    // Step 1: Segment Descriptor Lookup
    steps.push({
      step: 1,
      name: 'SEGMENT_LOOKUP',
      description: `Locate Segment '${segmentName}' in Process ${process.pid} Segment Table.`,
      result: 'info',
      data: { segmentName, pid: process.pid }
    });

    const segment = process.segmentTable.get(segmentName);
    if (!segment) {
      steps.push({
        step: 1,
        name: 'SEGMENT_LOOKUP',
        description: `Segment '${segmentName}' does not exist in process descriptor table.`,
        result: 'fail',
        data: { segmentName }
      });
      result.fault = {
        type: FAULT_TYPES.INVALID_PAGE,
        message: `Segmentation Fault: Undefined segment '${segmentName}'.`,
        pid: process.pid,
        virtualAddress: offset,
        accessType
      };
      return result;
    }

    steps.push({
      step: 1,
      name: 'SEGMENT_LOOKUP',
      description: `Found Segment '${segmentName}': Base=${formatHex(segment.base, 4)}, Limit=${segment.limit}B (${formatHex(segment.limit, 4)}), Perms=[${segment.getPermissionString ? segment.getPermissionString() : ''}]`,
      result: 'pass',
      data: { base: segment.base, limit: segment.limit }
    });

    // Step 2: Limit / Bounds Check (offset < limit)
    if (offset < 0 || offset >= segment.limit) {
      steps.push({
        step: 2,
        name: 'LIMIT_CHECK',
        description: `Limit Violation! Offset ${offset} (${formatHex(offset, 4)}) >= Segment Limit ${segment.limit} (${formatHex(segment.limit, 4)}). Access trapped!`,
        result: 'fail',
        data: { offset, limit: segment.limit }
      });
      result.fault = {
        type: FAULT_TYPES.SEGMENT_LIMIT,
        message: `Segmentation Fault: Offset ${offset} exceeds segment '${segmentName}' limit ${segment.limit}.`,
        pid: process.pid,
        virtualAddress: offset,
        accessType
      };
      return result;
    }

    steps.push({
      step: 2,
      name: 'LIMIT_CHECK',
      description: `Limit check passed: Offset ${offset} < Limit ${segment.limit}.`,
      result: 'pass',
      data: { offset, limit: segment.limit }
    });

    // Step 3: Permission Check (R/W/X)
    let permPass = false;
    let failMsg = '';

    if (accessType === ACCESS_TYPES.READ) {
      if (segment.read) permPass = true;
      else failMsg = `Read permission bit is 0 (R=0).`;
    } else if (accessType === ACCESS_TYPES.WRITE) {
      if (segment.write) permPass = true;
      else failMsg = `Write permission denied! Segment is Read-Only (W=0).`;
    } else if (accessType === ACCESS_TYPES.EXECUTE) {
      if (segment.execute) permPass = true;
      else failMsg = `Execution denied! Segment is Non-Executable (X=0).`;
    }

    if (!permPass) {
      steps.push({
        step: 3,
        name: 'PERMISSION_CHECK',
        description: `Protection Fault: ${failMsg}`,
        result: 'fail',
        data: { accessType }
      });
      result.fault = {
        type: FAULT_TYPES.PROTECTION_VIOLATION,
        message: `Protection Violation: Denied ${accessType} access on segment '${segmentName}'.`,
        pid: process.pid,
        virtualAddress: offset,
        accessType
      };
      return result;
    }

    steps.push({
      step: 3,
      name: 'PERMISSION_CHECK',
      description: `Permission check passed for ${accessType}.`,
      result: 'pass',
      data: { accessType }
    });

    // Step 4: Compute Physical Address = Base + Offset
    const physicalAddress = segment.base + offset;
    result.physicalAddress = physicalAddress;

    steps.push({
      step: 4,
      name: 'COMPUTE_PHYSICAL_ADDRESS',
      description: `Physical Address = Base (${formatHex(segment.base, 4)}) + Offset (${formatHex(offset, 4)}) = ${formatHex(physicalAddress, 4)} (${physicalAddress})`,
      result: 'pass',
      data: { base: segment.base, offset, physicalAddress }
    });

    result.success = true;
    return result;
  }

  /**
   * Returns a comparative educational note on Paging vs Segmentation
   */
  static getComparisonNote() {
    return {
      title: 'Paging vs Segmentation Comparison',
      paging: {
        unit: 'Fixed-size blocks (Pages in Virtual Memory, Frames in RAM)',
        fragmentation: 'Internal Fragmentation only (slack bytes inside the last page). Zero External Fragmentation.',
        hardware: 'Page Table + MMU + TLB',
        programmerView: 'Invisible to programmer. Linear, contiguous virtual address space.',
        sharing: 'Can share individual pages (page-level granularity).'
      },
      segmentation: {
        unit: 'Variable-size logical blocks (Code, Data, Heap, Stack)',
        fragmentation: 'External Fragmentation (free memory holes scattered between segments). Zero Internal Fragmentation.',
        hardware: 'Segment Table (Base and Limit registers)',
        programmerView: 'Visible to programmer. Multi-segment 2D address space (Segment:Offset).',
        sharing: 'Can share entire logical units (e.g. shared libraries/code segments).'
      }
    };
  }
}
