/**
 * @file scenarios.js
 * @description Attack and Bug Demonstration Scenarios for Memory Protection.
 * 
 * VIVA TOPICS:
 * 1. Buffer Overflow into another process: Hardware page tables isolate address spaces.
 * 2. Write to Code Segment: Read-Only text segment stops code injection/modification.
 * 3. Execute from Stack/Data (NX Bit / DEP): W^X stops shellcode execution.
 * 4. User reads Kernel Memory: Ring 3 vs Ring 0 supervisor bit (U=0) stops privilege escalation.
 * 5. Null Pointer Dereference: Page 0 is kept unmapped (valid=0) to catch NULL traps.
 * 6. Stack Overflow: Guard page detects uncontrolled recursion before memory corruption.
 * 7. Shared Page Misuse: Same physical frame can have distinct permissions per process.
 */

import { ACCESS_TYPES, FAULT_TYPES } from './constants.js';
import { PageTableEntry } from './pageTable.js';

export const SCENARIO_DEFINITIONS = [
  {
    id: 'buffer_overflow',
    title: '1. Buffer Overflow into Another Process',
    tag: 'Process Isolation',
    description: 'Process A attempts to write past its buffer into memory owned by Process B.',
    vivaTopic: 'Virtual Address Space Isolation & Hardware Bounds Checking',
    explanation: 'In physical memory, Process A and B reside in adjacent RAM frames. However, Process A only possesses virtual addresses mapped in its own Page Table. An overflowed pointer in Process A cannot address Process B because Process A\'s page table has no mapping for Process B\'s physical frames. The MMU immediately traps the out-of-bounds access with SIGSEGV.',
    run: (app) => {
      // Setup: ensure Process 1 and 2 exist
      app.resetSystem();
      const proc1 = app.processes.get(1); // WebBrowser
      const proc2 = app.processes.get(2); // TextEditor

      return [
        {
          narration: 'Process 1 (WebBrowser) allocates a buffer in its Data segment at virtual address 0x2000.',
          action: () => app.executeAccess(1, 0x2000, ACCESS_TYPES.WRITE)
        },
        {
          narration: 'Attacker injects an oversized 16KB payload without bounds checking, trying to overflow past Process 1\'s address space into Process 2\'s memory (address 0x9000).',
          action: () => app.executeAccess(1, 0x9000, ACCESS_TYPES.WRITE)
        }
      ];
    }
  },
  {
    id: 'write_code',
    title: '2. Write to Code Segment (Self-Modifying Code / Text Overwrite)',
    tag: 'W^X Protection',
    description: 'A rogue thread attempts to overwrite machine instructions in the Text segment (R-X).',
    vivaTopic: 'Code Integrity & Read-Only Text Pages',
    explanation: 'Compiled program code is loaded into pages flagged as Read-Execute (R-X). When malware tries to patch instructions in memory (e.g. flipping an authorization check), the MMU checks the W permission bit. Seeing W=0, the MMU asserts a PROTECTION_VIOLATION trap and the OS terminates the process with SIGSEGV.',
    run: (app) => {
      app.resetSystem();
      return [
        {
          narration: 'Process 1 executes a valid instruction fetch from its Code segment at address 0x1000 (VPN 1, R-X).',
          action: () => app.executeAccess(1, 0x1000, ACCESS_TYPES.READ)
        },
        {
          narration: 'Malware attempts to modify the machine code at 0x1000 by issuing a WRITE instruction.',
          action: () => app.executeAccess(1, 0x1000, ACCESS_TYPES.WRITE)
        }
      ];
    }
  },
  {
    id: 'nx_stack',
    title: '3. Execute from Stack/Data (NX Bit / DEP)',
    tag: 'Exploit Mitigation',
    description: 'An attacker injects shellcode onto the stack and attempts to execute it.',
    vivaTopic: 'No-Execute (NX / XD) Bit & Data Execution Prevention (DEP)',
    explanation: 'The NX (No-Execute) hardware bit prevents instructions from executing out of writable data segments (like the Stack or Heap). When shellcode branches to the stack (0x5000), the MMU flags a PROTECTION_VIOLATION because the execute bit is 0. Toggling NX off simulates legacy architectures where stack shellcode was executable.',
    run: (app) => {
      app.resetSystem();
      return [
        {
          narration: 'Exploit writes binary shellcode payload onto the stack buffer at address 0x5000 (VPN 5, RW-).',
          action: () => app.executeAccess(1, 0x5000, ACCESS_TYPES.WRITE)
        },
        {
          narration: 'Exploit overwrites the function return pointer to branch CPU instruction fetch to the stack address 0x5000.',
          action: () => app.executeAccess(1, 0x5000, ACCESS_TYPES.EXECUTE)
        }
      ];
    }
  },
  {
    id: 'read_kernel',
    title: '4. User Reads Kernel Memory (Meltdown / Privilege Violation)',
    tag: 'Ring 0 vs Ring 3',
    description: 'A user-mode process attempts to read confidential OS supervisor data.',
    vivaTopic: 'CPU Privilege Rings & User/Supervisor (U/S) Bit',
    explanation: 'Operating systems map kernel structures into high memory or low frames with the User/Supervisor bit set to Supervisor (U=0). When user code (Ring 3) attempts to dereference a kernel page, the hardware MMU checks CPU privilege level. Because the process is in user mode, the MMU triggers a PRIVILEGE_VIOLATION exception, stopping the read before data reaches registers.',
    run: (app) => {
      app.resetSystem();
      const proc1 = app.processes.get(1);
      // Map an explicit kernel page at VPN 6
      proc1.pageTable.setEntry(6, new PageTableEntry({
        frame: 0, // Frame 0 is Kernel Core
        valid: true,
        present: true,
        read: true,
        write: true,
        execute: true,
        user: false, // Supervisor only!
        region: 'kernel'
      }));
      app.updateAllViews();

      return [
        {
          narration: 'User application attempts to read OS Kernel encryption keys mapped at virtual address 0x6000 (VPN 6, U=0).',
          action: () => app.executeAccess(1, 0x6000, ACCESS_TYPES.READ)
        }
      ];
    }
  },
  {
    id: 'null_dereference',
    title: '5. Null Pointer Dereference',
    tag: 'Fault Trapping',
    description: 'Software dereferences a NULL pointer (address 0x0000).',
    vivaTopic: 'Unmapped Virtual Page 0 & Immediate Exception Trapping',
    explanation: 'Modern operating systems deliberately leave the first virtual page (0x0000 - 0x0FFF) completely unmapped (valid = 0). When a program attempts to read or write *ptr where ptr == NULL (or offset from null), the MMU detects valid=0 and raises an INVALID_PAGE fault. This instantly catches null pointer bugs instead of silently reading or corrupting low memory.',
    run: (app) => {
      app.resetSystem();
      return [
        {
          narration: 'Application calls a function returning a NULL pointer: int *config = NULL; int val = config->id (offset 0x0004).',
          action: () => app.executeAccess(1, 0x0004, ACCESS_TYPES.READ)
        }
      ];
    }
  },
  {
    id: 'stack_overflow',
    title: '6. Stack Overflow (Guard Page Breach)',
    tag: 'Memory Boundaries',
    description: 'Uncontrolled recursion forces the stack to grow past its allocated boundary into the guard page.',
    vivaTopic: 'Stack Guard Pages & Out-of-Bounds Detection',
    explanation: 'The stack grows downwards in memory. The OS leaves an unmapped Guard Page immediately below the stack. If infinite recursion (e.g. recursive factorial with no base case) pushes stack frames beyond the allocated stack page (VPN 5) into the unallocated guard page (VPN 4), the MMU triggers an INVALID_PAGE / OUT_OF_BOUNDS exception before the stack can corrupt heap data.',
    run: (app) => {
      app.resetSystem();
      return [
        {
          narration: 'Application pushes local variables onto its allocated stack page at address 0x5FF0 (VPN 5, Stack).',
          action: () => app.executeAccess(1, 0x5FF0, ACCESS_TYPES.WRITE)
        },
        {
          narration: 'Infinite recursion exhausts the stack page; CPU attempts to push the next stack frame into the unmapped Guard Page at 0x4FF0 (VPN 4).',
          action: () => app.executeAccess(1, 0x4FF0, ACCESS_TYPES.WRITE)
        }
      ];
    }
  },
  {
    id: 'shared_misuse',
    title: '7. Shared Page Misuse (Violating Read-Only Sharing)',
    tag: 'Inter-Process Sharing',
    description: 'A read-only consumer of a shared memory region attempts to write to the shared frame.',
    vivaTopic: 'Independent Per-Process Page Table Permissions on Shared Frames',
    explanation: 'Physical memory allows two processes to map the exact same physical frame. However, each process has its OWN Page Table Entry! Process 1 can have Read-Write (RW-) permissions while Process 2 has Read-Only (R--). When Process 2 attempts to write to the shared memory, its private PTE blocks the write with PROTECTION_VIOLATION, safeguarding Process 1\'s shared data.',
    run: (app) => {
      app.resetSystem();
      const pm = app.physicalMemory;
      const proc1 = app.processes.get(1); // Process 1: Producer (RW)
      const proc2 = app.processes.get(2); // Process 2: Consumer (Read-Only)

      // Allocate a shared frame at Frame 10
      const sharedFrameNum = 10;
      pm.allocateSpecificFrame(sharedFrameNum, 1, 4, false, 'Shared IPC Buffer');
      pm.shareFrame(sharedFrameNum, 2);

      // Map into Process 1 as Read-Write at VPN 4
      proc1.pageTable.setEntry(4, new PageTableEntry({
        frame: sharedFrameNum,
        valid: true,
        present: true,
        read: true,
        write: true,
        execute: false,
        user: true,
        isShared: true,
        region: 'shared_rw'
      }));

      // Map into Process 2 as Read-Only at VPN 4
      proc2.pageTable.setEntry(4, new PageTableEntry({
        frame: sharedFrameNum,
        valid: true,
        present: true,
        read: true,
        write: false, // Read-Only!
        execute: false,
        user: true,
        isShared: true,
        region: 'shared_ro'
      }));

      app.updateAllViews();

      return [
        {
          narration: 'Process 1 (Producer, RW-) writes data into shared memory at address 0x4000 (Frame 10).',
          action: () => app.executeAccess(1, 0x4000, ACCESS_TYPES.WRITE)
        },
        {
          narration: 'Process 2 (Consumer, Read-Only) reads the data from shared memory at address 0x4000 (Frame 10).',
          action: () => app.executeAccess(2, 0x4000, ACCESS_TYPES.READ)
        },
        {
          narration: 'Process 2 attempts an illegal WRITE to the shared buffer at address 0x4000 (Violating its R-only permission).',
          action: () => app.executeAccess(2, 0x4000, ACCESS_TYPES.WRITE)
        }
      ];
    }
  }
];
