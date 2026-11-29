/**
 * @file core.test.js
 * @description Unit tests for memory protection core engine using plain Node assert.
 * 
 * Tests covered:
 * 1. Correct address splitting for each page size (256, 1024, 4096).
 * 2. Each fault type is raised in the right situation:
 *    - OUT_OF_BOUNDS
 *    - INVALID_PAGE
 *    - PAGE_FAULT (and process is NOT terminated)
 *    - PROTECTION_VIOLATION (Write to R-only, Execute on NX page)
 *    - PRIVILEGE_VIOLATION (User touching kernel page)
 *    - SEGMENT_LIMIT (Offset exceeding segment limit)
 * 3. Write to R-only page is denied, and read from it is allowed.
 * 4. User access to kernel page is denied, kernel access allowed.
 * 5. TLB hit/miss/eviction behavior (FIFO & LRU, EAT calculation).
 * 6. FIFO and LRU victim selection on known reference string:
 *    [7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2] with 3 frames:
 *    - FIFO = 10 faults
 *    - LRU = 9 faults
 * 7. Copy-on-write makes a private copy on first write.
 * 8. Terminating a process frees its physical frames.
 */

import assert from 'node:assert';
import {
  PAGE_SIZES,
  DEFAULT_PAGE_SIZE,
  DEFAULT_FRAME_COUNT,
  ACCESS_TYPES,
  FAULT_TYPES,
  PROCESS_STATES,
  REGION_TYPES,
  REPLACEMENT_POLICIES,
  splitAddress
} from '../js/core/constants.js';
import { PhysicalMemory } from '../js/core/physicalMemory.js';
import { PageTable, PageTableEntry } from '../js/core/pageTable.js';
import { Process } from '../js/core/process.js';
import { MMU } from '../js/core/mmu.js';
import { FaultHandler } from '../js/core/faultHandler.js';
import { TLB } from '../js/core/tlb.js';
import { PageReplacementSimulator } from '../js/core/replacement.js';
import { SegmentationUnit, SegmentDescriptor } from '../js/core/segmentation.js';

let passedTests = 0;
let totalTests = 0;

function test(name, fn) {
  totalTests++;
  try {
    fn();
    passedTests++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(err);
    throw err;
  }
}

console.log('\n======================================================');
console.log('   MEMORY PROTECTION SIMULATOR - CORE UNIT TESTS');
console.log('======================================================\n');

// -----------------------------------------------------------------------------
// SUITE 1: Address Splitting
// -----------------------------------------------------------------------------
console.log('SUITE 1: Address Splitting for Configurable Page Sizes');

test('Address splitting for 4096-byte pages (12 offset bits)', () => {
  // 0x1234 = 4660. 4660 / 4096 = 1 (VPN), 4660 % 4096 = 564 (Offset 0x234)
  const res = splitAddress(0x1234, 4096);
  assert.strictEqual(res.vpn, 1, 'VPN should be 1');
  assert.strictEqual(res.offset, 0x0234, 'Offset should be 0x234');
  assert.strictEqual(res.pageOffsetBits, 12, 'Page offset bits should be 12');

  const zeroRes = splitAddress(0x0000, 4096);
  assert.strictEqual(zeroRes.vpn, 0);
  assert.strictEqual(zeroRes.offset, 0);

  const edgeRes = splitAddress(4095, 4096);
  assert.strictEqual(edgeRes.vpn, 0);
  assert.strictEqual(edgeRes.offset, 4095);

  const edgeRes2 = splitAddress(4096, 4096);
  assert.strictEqual(edgeRes2.vpn, 1);
  assert.strictEqual(edgeRes2.offset, 0);
});

test('Address splitting for 1024-byte pages (10 offset bits)', () => {
  // 0x1234 = 4660. 4660 / 1024 = 4 (VPN), 4660 % 1024 = 564 (Offset)
  const res = splitAddress(0x1234, 1024);
  assert.strictEqual(res.vpn, 4, 'VPN should be 4');
  assert.strictEqual(res.offset, 564, 'Offset should be 564');
  assert.strictEqual(res.pageOffsetBits, 10, 'Page offset bits should be 10');
});

test('Address splitting for 256-byte pages (8 offset bits)', () => {
  // 0x1234 = 4660. 4660 / 256 = 18 (VPN), 4660 % 256 = 52 (Offset)
  const res = splitAddress(0x1234, 256);
  assert.strictEqual(res.vpn, 18, 'VPN should be 18');
  assert.strictEqual(res.offset, 52, 'Offset should be 52');
  assert.strictEqual(res.pageOffsetBits, 8, 'Page offset bits should be 8');
});

// -----------------------------------------------------------------------------
// SUITE 2: Fault Types & Situations
// -----------------------------------------------------------------------------
console.log('\nSUITE 2: Fault Classification & OS Exception Handling');

test('Fault OUT_OF_BOUNDS raised when address exceeds process virtual limits', () => {
  const pm = new PhysicalMemory(16, 4096);
  const proc = new Process(1, 'Proc-Bounds', { virtualPageLimit: 4 });
  proc.setupStandardRegions(pm); // Limit set to 8
  proc.virtualPageLimit = 4; // Restrict to VPN 0..3

  const mmu = new MMU({ pageSize: 4096 });
  const faultHandler = new FaultHandler();

  // Attempt access at VPN 10 (address 10 * 4096 = 40960)
  const res = mmu.translateAndAccess(proc, 40960, ACCESS_TYPES.READ);
  assert.strictEqual(res.success, false, 'Translation must fail');
  assert.strictEqual(res.fault.type, FAULT_TYPES.OUT_OF_BOUNDS, 'Must be OUT_OF_BOUNDS');

  // OS response
  const log = faultHandler.handleAccessResult(res, proc, pm);
  assert.strictEqual(proc.state, PROCESS_STATES.TERMINATED, 'Process must be terminated on SIGSEGV');
  assert.strictEqual(faultHandler.getStats().terminatedProcesses, 1);
});

test('Fault INVALID_PAGE raised on valid=0 (Null pointer dereference)', () => {
  const pm = new PhysicalMemory(16, 4096);
  const proc = new Process(1, 'Proc-Null');
  proc.setupStandardRegions(pm); // Sets page 0 as valid = false

  const mmu = new MMU({ pageSize: 4096 });
  const faultHandler = new FaultHandler();

  // Access address 0x0004 (VPN 0, offset 4)
  const res = mmu.translateAndAccess(proc, 0x0004, ACCESS_TYPES.READ);
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.fault.type, FAULT_TYPES.INVALID_PAGE, 'Must be INVALID_PAGE');

  faultHandler.handleAccessResult(res, proc, pm);
  assert.strictEqual(proc.state, PROCESS_STATES.TERMINATED, 'Process must terminate on null dereference');
});

test('Fault PAGE_FAULT raised on valid=1, present=0 (Recoverable, NOT terminated)', () => {
  const pm = new PhysicalMemory(16, 4096);
  const proc = new Process(1, 'Proc-PageFault');
  proc.setupStandardRegions(pm);

  // Set VPN 2 (Data page) as swapped out (valid=true, present=false)
  const pte = proc.pageTable.getEntry(2);
  pte.present = false;

  const mmu = new MMU({ pageSize: 4096 });
  const faultHandler = new FaultHandler();

  // Access VPN 2 (address 2 * 4096 = 8192)
  const res = mmu.translateAndAccess(proc, 8192, ACCESS_TYPES.READ);
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.fault.type, FAULT_TYPES.PAGE_FAULT, 'Must trigger PAGE_FAULT');

  faultHandler.handleAccessResult(res, proc, pm);
  // CRITICAL OS RULE: A PAGE_FAULT is recoverable! Process must NOT be terminated!
  assert.strictEqual(proc.state, PROCESS_STATES.RUNNING, 'Process must remain RUNNING on page fault');
  assert.strictEqual(faultHandler.getStats().faultCounts[FAULT_TYPES.PAGE_FAULT], 1);
});

test('Fault PROTECTION_VIOLATION on writing to R-only page and executing from NX page', () => {
  const pm = new PhysicalMemory(16, 4096);
  const proc = new Process(1, 'Proc-Perms');
  proc.setupStandardRegions(pm);

  const mmu = new MMU({ pageSize: 4096, nxEnabled: true });
  const faultHandler = new FaultHandler();

  // 1. VPN 1 is Code (R-X: read=true, write=false, execute=true)
  // Attempting WRITE to code page 1 (address 4096)
  const writeRes = mmu.translateAndAccess(proc, 4096, ACCESS_TYPES.WRITE);
  assert.strictEqual(writeRes.success, false);
  assert.strictEqual(writeRes.fault.type, FAULT_TYPES.PROTECTION_VIOLATION);

  // 2. VPN 2 is Data (RW-: read=true, write=true, execute=false)
  // Attempting EXECUTE on data page 2 (address 8192) with NX bit enabled
  const execRes = mmu.translateAndAccess(proc, 8192, ACCESS_TYPES.EXECUTE);
  assert.strictEqual(execRes.success, false);
  assert.strictEqual(execRes.fault.type, FAULT_TYPES.PROTECTION_VIOLATION);
});

test('Fault PRIVILEGE_VIOLATION when user process touches kernel page', () => {
  const pm = new PhysicalMemory(16, 4096);
  const userProc = new Process(1, 'UserApp');
  userProc.setupStandardRegions(pm);

  // Map VPN 6 as a kernel page (user = false)
  userProc.pageTable.setEntry(6, new PageTableEntry({
    frame: 0,
    valid: true,
    present: true,
    read: true,
    write: true,
    execute: true,
    user: false // Kernel supervisor only!
  }));

  const mmu = new MMU({ pageSize: 4096 });
  const faultHandler = new FaultHandler();

  // User process accesses VPN 6 (address 6 * 4096 = 24576)
  const res = mmu.translateAndAccess(userProc, 24576, ACCESS_TYPES.READ);
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.fault.type, FAULT_TYPES.PRIVILEGE_VIOLATION);

  faultHandler.handleAccessResult(res, userProc, pm);
  assert.strictEqual(userProc.state, PROCESS_STATES.TERMINATED, 'Process terminated for privilege breach');
});

// -----------------------------------------------------------------------------
// SUITE 3: Read/Write Permission Tests
// -----------------------------------------------------------------------------
console.log('\nSUITE 3: Read and Write Permission Enforcement');

test('Write to R-only page is denied, and Read from it is allowed', () => {
  const pm = new PhysicalMemory(16, 4096);
  const proc = new Process(2, 'Proc-RO');
  proc.setupStandardRegions(pm);

  // VPN 1 is Code segment (R-X)
  const codeAddr = 1 * 4096 + 100;
  const mmu = new MMU({ pageSize: 4096 });

  // Read must succeed
  const readRes = mmu.translateAndAccess(proc, codeAddr, ACCESS_TYPES.READ);
  assert.strictEqual(readRes.success, true, 'Read on R-only page must be allowed');
  assert.strictEqual(readRes.fault, null);
  assert(readRes.physicalAddress !== null, 'Physical address must be computed');

  // Write must fail
  const writeRes = mmu.translateAndAccess(proc, codeAddr, ACCESS_TYPES.WRITE);
  assert.strictEqual(writeRes.success, false, 'Write on R-only page must be denied');
  assert.strictEqual(writeRes.fault.type, FAULT_TYPES.PROTECTION_VIOLATION);
});

// -----------------------------------------------------------------------------
// SUITE 4: Kernel Access Tests
// -----------------------------------------------------------------------------
console.log('\nSUITE 4: Kernel Supervisor Memory Protection');

test('User access to kernel page is denied, Kernel access is allowed', () => {
  const pm = new PhysicalMemory(16, 4096);
  const kernelProc = new Process(0, 'Kernel', { isKernel: true });
  kernelProc.setupStandardRegions(pm);

  const userProc = new Process(1, 'UserApp');
  userProc.setupStandardRegions(pm);
  // User process has PTE mapped to kernel frame with user = false
  userProc.pageTable.setEntry(0, new PageTableEntry({
    frame: 0,
    valid: true,
    present: true,
    read: true,
    write: true,
    execute: true,
    user: false
  }));

  const mmu = new MMU({ pageSize: 4096 });

  // User access -> DENIED
  const userAccess = mmu.translateAndAccess(userProc, 0, ACCESS_TYPES.READ);
  assert.strictEqual(userAccess.success, false);
  assert.strictEqual(userAccess.fault.type, FAULT_TYPES.PRIVILEGE_VIOLATION);

  // Kernel access -> ALLOWED
  const kernelAccess = mmu.translateAndAccess(kernelProc, 0, ACCESS_TYPES.READ);
  assert.strictEqual(kernelAccess.success, true, 'Kernel must be allowed to access kernel pages');
});

// -----------------------------------------------------------------------------
// SUITE 5: TLB Cache Behavior
// -----------------------------------------------------------------------------
console.log('\nSUITE 5: TLB Hit/Miss, Eviction (FIFO/LRU), and EAT');

test('TLB hit, miss, and entry insertion behavior', () => {
  const tlb = new TLB({ size: 4, policy: REPLACEMENT_POLICIES.FIFO });
  assert.strictEqual(tlb.lookup(1, 0), null, 'First lookup must be TLB Miss');
  assert.strictEqual(tlb.misses, 1);

  // Insert mapping
  tlb.insert(1, 0, 5, { read: true, write: true });
  const entry = tlb.lookup(1, 0);
  assert.notStrictEqual(entry, null, 'Second lookup must be TLB Hit');
  assert.strictEqual(entry.frame, 5);
  assert.strictEqual(tlb.hits, 1);
});

test('TLB FIFO and LRU eviction policy', () => {
  // Test FIFO: entries 1, 2, 3, 4. Inserting 5 should evict 1
  const fifoTlb = new TLB({ size: 3, policy: REPLACEMENT_POLICIES.FIFO });
  fifoTlb.insert(1, 10, 0);
  fifoTlb.insert(1, 20, 1);
  fifoTlb.insert(1, 30, 2);

  // Access 10 (in FIFO, this should not change its eviction position)
  fifoTlb.lookup(1, 10);

  // Insert 4th entry
  const fifoEvict = fifoTlb.insert(1, 40, 3);
  assert.strictEqual(fifoEvict.evicted.vpn, 10, 'FIFO must evict first inserted VPN 10');

  // Test LRU: entries 10, 20, 30. Access 10, then insert 40.
  // 20 is the least recently used!
  const lruTlb = new TLB({ size: 3, policy: REPLACEMENT_POLICIES.LRU });
  lruTlb.insert(1, 10, 0);
  lruTlb.insert(1, 20, 1);
  lruTlb.insert(1, 30, 2);

  // Touch 10 (making 20 the LRU)
  lruTlb.lookup(1, 10);

  const lruEvict = lruTlb.insert(1, 40, 3);
  assert.strictEqual(lruEvict.evicted.vpn, 20, 'LRU must evict least recently accessed VPN 20');

  // Verify EAT calculation
  const stats = lruTlb.getStats();
  assert(stats.effectiveAccessTime > 0, 'EAT must be calculated');
});

// -----------------------------------------------------------------------------
// SUITE 6: Page Replacement on Known Reference String
// -----------------------------------------------------------------------------
console.log('\nSUITE 6: Page Replacement Verification on Known Reference String');

test('FIFO page replacement on reference string [7,0,1,2,0,3,0,4,2,3,0,3,2] with 3 frames gives exactly 10 faults', () => {
  const refString = [7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2];
  const result = PageReplacementSimulator.simulateReferenceString(
    refString,
    3,
    REPLACEMENT_POLICIES.FIFO
  );

  console.log(`    FIFO Page Faults: ${result.pageFaults}, Hits: ${result.hits}`);
  assert.strictEqual(result.pageFaults, 10, 'FIFO must yield exactly 10 page faults on this reference string');
  assert.strictEqual(result.hits, 3, 'FIFO must yield exactly 3 hits');
});

test('LRU page replacement on reference string [7,0,1,2,0,3,0,4,2,3,0,3,2] with 3 frames gives exactly 9 faults', () => {
  const refString = [7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2];
  const result = PageReplacementSimulator.simulateReferenceString(
    refString,
    3,
    REPLACEMENT_POLICIES.LRU
  );

  console.log(`    LRU Page Faults: ${result.pageFaults}, Hits: ${result.hits}`);
  assert.strictEqual(result.pageFaults, 9, 'LRU must yield exactly 9 page faults on this reference string');
  assert.strictEqual(result.hits, 4, 'LRU must yield exactly 4 hits');
});

// -----------------------------------------------------------------------------
// SUITE 7: Copy-On-Write (COW) Simulation
// -----------------------------------------------------------------------------
console.log('\nSUITE 7: Copy-On-Write (COW) Private Frame Duplication');

test('Copy-On-Write creates shared read-only frames, then duplicates on first write', () => {
  const pm = new PhysicalMemory(16, 4096);
  const parent = new Process(1, 'Parent');
  parent.setupStandardRegions(pm);

  // Parent Data page is VPN 2
  const parentPte = parent.pageTable.getEntry(2);
  const initialFrame = parentPte.frame;
  assert.strictEqual(parentPte.write, true, 'Initial data page must be writable');

  // Fork child with Copy-On-Write
  const child = parent.cloneForCow(2, 'Child', pm);

  // Both parent and child must have write=false and isCow=true
  assert.strictEqual(parentPte.write, false, 'Parent page must become write=false after fork');
  assert.strictEqual(parentPte.isCow, true, 'Parent page must be marked isCow=true');

  const childPte = child.pageTable.getEntry(2);
  assert.strictEqual(childPte.frame, initialFrame, 'Child must share parent physical frame');
  assert.strictEqual(childPte.write, false, 'Child page must be write=false');
  assert.strictEqual(childPte.isCow, true, 'Child page must be marked isCow=true');

  // Physical frame refCount must be 2
  const sharedFrame = pm.getFrame(initialFrame);
  assert.strictEqual(sharedFrame.refCount, 2, 'Shared frame refCount must be 2');

  // Read from child -> must succeed without modifying frame
  const mmu = new MMU({ pageSize: 4096 });
  const readRes = mmu.translateAndAccess(child, 2 * 4096, ACCESS_TYPES.READ, { physicalMemory: pm });
  assert.strictEqual(readRes.success, true);
  assert.strictEqual(sharedFrame.refCount, 2, 'Read access does not trigger COW');

  // Write from child -> MMU catches COW trap, allocates private frame, elevates write permission!
  const writeRes = mmu.translateAndAccess(child, 2 * 4096, ACCESS_TYPES.WRITE, { physicalMemory: pm });
  assert.strictEqual(writeRes.success, true, 'COW write must succeed');
  assert.strictEqual(writeRes.isCowResolved, true, 'MMU must report COW resolution');

  // Verify child now owns a different private frame!
  assert.notStrictEqual(childPte.frame, initialFrame, 'Child must now point to newly allocated private frame');
  assert.strictEqual(childPte.write, true, 'Child page must now be writable');
  assert.strictEqual(childPte.isCow, false, 'Child isCow must now be false');

  // Old frame refCount decremented back to 1
  assert.strictEqual(sharedFrame.refCount, 1, 'Original frame refCount must decrement to 1');
  assert.strictEqual(parentPte.frame, initialFrame, 'Parent must still point to original frame');
});

// -----------------------------------------------------------------------------
// SUITE 8: Process Termination & Frame Reclamation
// -----------------------------------------------------------------------------
console.log('\nSUITE 8: Process Termination and Memory Reclamation');

test('Terminating a process frees all its physical frames in physical memory', () => {
  const pm = new PhysicalMemory(16, 4096);
  const proc = new Process(1, 'Proc-Reclaim');
  proc.setupStandardRegions(pm);

  // Gather all frames allocated to this process
  const allocatedFrames = [];
  for (const { pte } of proc.pageTable.getAllEntries()) {
    if (pte.valid && pte.frame !== null) {
      allocatedFrames.push(pte.frame);
      assert.strictEqual(pm.isFrameFree(pte.frame), false, `Frame ${pte.frame} must be allocated`);
    }
  }

  assert(allocatedFrames.length > 0, 'Process must own allocated frames');

  // Terminate process
  const freed = proc.terminate(pm);
  assert.strictEqual(proc.state, PROCESS_STATES.TERMINATED);

  // Verify all frames are now completely free in physical RAM
  for (const fn of allocatedFrames) {
    const frame = pm.getFrame(fn);
    assert.strictEqual(frame.isFree, true, `Frame ${fn} must be marked free`);
    assert.strictEqual(frame.pid, null, `Frame ${fn} owner PID must be cleared`);
    assert.strictEqual(frame.refCount, 0, `Frame ${fn} refCount must be 0`);
  }
});

// -----------------------------------------------------------------------------
// SUITE 9: Segmentation Mode
// -----------------------------------------------------------------------------
console.log('\nSUITE 9: Base/Limit Segmentation Translation and Protection');

test('Segmentation bounds checking and permission enforcement', () => {
  const proc = new Process(1, 'Proc-Seg');
  proc.setupStandardSegments();

  // Code segment: base 0x0000, limit 0x0800 (2048 bytes), perms: R-X
  // Valid Read
  const validRead = SegmentationUnit.translateAndAccess(proc, 'code', 100, ACCESS_TYPES.READ);
  assert.strictEqual(validRead.success, true);
  assert.strictEqual(validRead.physicalAddress, 100);

  // Write to R-only code segment -> PROTECTION_VIOLATION
  const invalidWrite = SegmentationUnit.translateAndAccess(proc, 'code', 100, ACCESS_TYPES.WRITE);
  assert.strictEqual(invalidWrite.success, false);
  assert.strictEqual(invalidWrite.fault.type, FAULT_TYPES.PROTECTION_VIOLATION);

  // Offset exceeding limit -> SEGMENT_LIMIT fault
  const limitExceeded = SegmentationUnit.translateAndAccess(proc, 'code', 3000, ACCESS_TYPES.READ);
  assert.strictEqual(limitExceeded.success, false);
  assert.strictEqual(limitExceeded.fault.type, FAULT_TYPES.SEGMENT_LIMIT);

  // Offset exactly equal to limit -> SEGMENT_LIMIT fault (limits are 0-indexed bounds)
  const boundaryLimit = SegmentationUnit.translateAndAccess(proc, 'code', 0x0800, ACCESS_TYPES.READ);
  assert.strictEqual(boundaryLimit.success, false);
  assert.strictEqual(boundaryLimit.fault.type, FAULT_TYPES.SEGMENT_LIMIT);

  // Data segment: base 0x0800, limit 0x0800, perms: RW-
  const dataWrite = SegmentationUnit.translateAndAccess(proc, 'data', 200, ACCESS_TYPES.WRITE);
  assert.strictEqual(dataWrite.success, true);
  assert.strictEqual(dataWrite.physicalAddress, 0x0800 + 200);

  // Undefined segment lookup
  const undefSeg = SegmentationUnit.translateAndAccess(proc, 'nonexistent', 0, ACCESS_TYPES.READ);
  assert.strictEqual(undefSeg.success, false);
  assert.strictEqual(undefSeg.fault.type, FAULT_TYPES.INVALID_PAGE);

  // Verification of educational comparison note
  const comparison = SegmentationUnit.getComparisonNote();
  assert(comparison.paging.fragmentation.includes('Internal'));
  assert(comparison.segmentation.fragmentation.includes('External'));
});

console.log('\n======================================================');
console.log(` ALL CORE TESTS PASSED: ${passedTests} / ${totalTests} tests succeeded!`);
console.log('======================================================\n');
