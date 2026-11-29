# Memory Protection & Virtual Memory Simulator
**Interactive Operating Systems Laboratory for Hardware MMU, Page Tables, Kernel Faults, and Command-Line Interface**

[![CI Tests](https://github.com/jhamanas/memory_protection_sim/actions/workflows/ci.yml/badge.svg)](https://github.com/jhamanas/memory_protection_sim/actions)
[![Live GUI Demo](https://img.shields.io/badge/Live_GUI-Open_Simulator-38bdf8?style=flat-square&logo=googlechrome)](https://jhamanas.github.io/memory_protection_sim/)
[![Open in GitHub Codespaces](https://img.shields.io/badge/CLI-Run_in_Codespaces-22c55e?style=flat-square&logo=github)](https://github.com/jhamanas/memory_protection_sim/codespaces)
[![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz.svg)](https://stackblitz.com/github/jhamanas/memory_protection_sim)

> 🚀 **Live Browser GUI Demo:** [https://jhamanas.github.io/memory_protection_sim/](https://jhamanas.github.io/memory_protection_sim/)  
> 💻 **Run CLI in Browser:** Open in [GitHub Codespaces](https://github.com/jhamanas/memory_protection_sim/codespaces) or [StackBlitz](https://stackblitz.com/github/jhamanas/memory_protection_sim).

An interactive, zero-dependency simulator demonstrating how modern operating systems and hardware Memory Management Units (MMUs) enforce memory protection, isolate process address spaces, handle page faults, and trap illegal accesses (SIGSEGV).

Built using **plain HTML5, CSS3, vanilla ES6 modules, and standard Node.js libraries** with **zero external dependencies, zero build steps, and zero CDN dependencies**. The core simulation engine is strictly decoupled from the DOM and fully tested under Node.js automated unit testing.

---

## 🏛️ System Architecture

```
+---------------------------------------------------------------------------------------+
|                                CPU INSTRUCTION CYCLE                                  |
|   Access Request: (PID, Virtual Address, Access Type: READ | WRITE | EXECUTE)         |
+---------------------------------------------------------------------------------------+
                                           |
                                           v
+---------------------------------------------------------------------------------------+
|                            HARDWARE MMU TRANSLATION PIPELINE                          |
|                                                                                       |
|  [Step 1] Address Splitting:                                                          |
|           VPN = floor(VirtualAddress / PageSize)                                      |
|           Offset = VirtualAddress % PageSize                                          |
|                                                                                       |
|  [Step 2] Bounds Check:                                                               |
|           Is VPN < Process.VirtualPageLimit? ───(No)───> [TRAP: OUT_OF_BOUNDS]        |
|                                                                                       |
|  [Step 3] TLB Cache Lookup:                                                           |
|           Hit?  ──(Yes)──> Extract Frame, skip memory walk                            |
|           Miss? ──(No)───> Walk Page Table, insert on success                         |
|                                                                                       |
|  [Step 4] Page Table Walk & Valid Bit Check:                                          |
|           Is PTE.valid == 1? ───────────────────(No)───> [TRAP: INVALID_PAGE (NULL)]  |
|                                                                                       |
|  [Step 5] Present Bit Check:                                                          |
|           Is PTE.present == 1? ─────────────────(No)───> [FAULT: PAGE_FAULT (Swap)]   |
|                                                          (OS loads frame, retries)    |
|                                                                                       |
|  [Step 6] Privilege Level Check:                                                      |
|           Is PTE.user == 0 && Process.isKernel == false? > [TRAP: PRIVILEGE_VIOLATION]|
|                                                                                       |
|  [Step 7] Access Permissions Check (R / W / X):                                       |
|           • READ:    PTE.read == 0? ────────────(Yes)──> [TRAP: PROTECTION_VIOLATION] |
|           • WRITE:   PTE.write == 0?                                                  |
|                      └── Is PTE.isCow == true? ─(Yes)──> [OS COW Handler: Duplicates] |
|                      └── Otherwise ─────────────(Yes)──> [TRAP: PROTECTION_VIOLATION] |
|           • EXECUTE: PTE.execute == 0 && NX_on? (Yes)──> [TRAP: PROTECTION_VIOLATION] |
|                                                                                       |
|  [Step 8] Compute Physical Address:                                                   |
|           Physical Address = (PTE.frame * PageSize) + Offset                          |
|                                                                                       |
|  [Step 9] Hardware Tracking Bits Update:                                              |
|           PTE.referenced = 1; (if WRITE: PTE.dirty = 1)                               |
+---------------------------------------------------------------------------------------+
            |                                                      |
    (Translation Success)                                    (Hardware Trap)
            v                                                      v
+-----------------------+                              +-----------------------+
|  PHYSICAL RAM FRAMES  |                              |    OS KERNEL TRAP     |
|   Frame Table Update  |                              |  Signal 11: SIGSEGV   |
|  Read/Write/Exec Data |                              |   Process Terminated  |
+-----------------------+                              |  Reclaim Frame Table  |
                                                       +-----------------------+
```

---

## 📁 File Structure

```
memory-protection-simulator/
├── index.html                  # Responsive dashboard layout and panels
├── package.json                # ES module configuration ("type": "module", "bin": {"memsim": "cli/cli.js"})
├── README.md                   # Complete architectural guide & documentation
├── cli/                        # Menu-Free Command-Driven Terminal Interface (Node.js 18+)
│   ├── cli.js                  # CLI entry: flag parsing, REPL, and batch mode
│   ├── repl.js                 # Readline loop, prompt "memsim> ", tab-completion, history
│   ├── commands.js             # Command registry: dispatching, validators, "did you mean"
│   ├── parser.js               # Tokenizer, hex/dec addresses, rwx permissions, Levenshtein
│   ├── render.js               # Pure ASCII rendering (tables, box trace, bar chart, ANSI colors)
│   ├── session.js              # State wrapper connecting CLI to core OS engine
│   └── scripts/                # .msim demo scripts (all 7 scenarios + full_demo.msim)
│       ├── scenario1_buffer_overflow.msim
│       ├── scenario2_write_code.msim
│       ├── scenario3_nx_stack.msim
│       ├── scenario4_read_kernel.msim
│       ├── scenario5_null_ptr.msim
│       ├── scenario6_stack_overflow.msim
│       ├── scenario7_shared_misuse.msim
│       └── full_demo.msim
├── css/
│   └── style.css               # Accessible styling, responsive grids, animations
├── js/
│   ├── core/                   # 100% DOM-Independent Core OS Subsystems
│   │   ├── constants.js        # Page sizes, fault types, permission flags, formatting
│   │   ├── physicalMemory.js   # Frame table, allocation, reference counting, free
│   │   ├── pageTable.js        # PageTableEntry (PTE) model & per-process table
│   │   ├── process.js          # Process model (code, data, heap, stack, kernel)
│   │   ├── mmu.js              # 9-stage hardware MMU translation pipeline
│   │   ├── segmentation.js     # Base/Limit segmentation mode translation
│   │   ├── tlb.js              # Hardware TLB cache (FIFO & LRU, EAT calculation)
│   │   ├── replacement.js      # Page replacement algorithms (FIFO & LRU)
│   │   ├── faultHandler.js     # Fault classification & OS trap handler
│   │   └── scenarios.js        # 7 attack & bug demonstration scenarios
│   ├── ui/                     # UI Presentation Components
│   │   ├── memoryMap.js        # Physical RAM frame grid & hover tooltips
│   │   ├── pageTableView.js    # Page / Segment Table dynamic inspector
│   │   ├── accessLog.js        # Audit trail of allowed/denied memory cycles
│   │   ├── translationView.js  # Animated step-by-step MMU pipeline visualizer
│   │   ├── controls.js         # Control panel & manual access forms
│   │   ├── scenarioRunner.js   # Interactive narrated attack walkthroughs
│   │   └── advancedView.js     # TLB slots, EAT calculator, reference string runner
│   └── main.js                 # Application orchestrator bridging core & UI
└── tests/
    ├── core.test.js            # Automated Node.js core OS unit test suite (17 tests)
    └── cli.test.js             # Automated Node.js CLI test suite (18 tests)
```

---

## 💻 Command-Line Interface (CLI)

The simulator includes a menu-free, command-driven CLI built using only standard Node.js 18+ libraries (`readline`, `fs`, `process`) with **zero external dependencies**.

### Run Modes

1. **Interactive REPL Mode:**
   ```bash
   node cli/cli.js
   ```
   Provides a clean `memsim> ` prompt, arrow key history, line editing, and smart **tab-completion** for commands, subcommands, and active process PIDs.

2. **Single Command Mode (`-c`):**
   ```bash
   node cli/cli.js -c "create editor 4; trace 1 0x1000 w"
   ```

3. **Batch / Script Execution Mode (`--script`):**
   ```bash
   node cli/cli.js --script cli/scripts/full_demo.msim
   node cli/cli.js --script cli/scripts/scenario1_buffer_overflow.msim
   ```
   Runs `.msim` script files line-by-line, ignores `#` comments, and echoes commands before their formatted output.

4. **Machine-Readable JSON Mode (`--json`):**
   ```bash
   node cli/cli.js --json -c "config"
   node cli/cli.js --json -c "create editor 4; read 1 0x1000"
   ```

### Options & Flags

| Flag | Meaning |
|---|---|
| `-c "<cmd>"` | Execute command string and exit |
| `--script <file.msim>` | Execute a batch script file |
| `--no-color` | Disable ANSI colored text (plain ASCII output) |
| `--frames <n>` | Configure RAM frame count (e.g. `--frames 32`, default 16) |
| `--pagesize <n>` | Configure page size in bytes (`256`, `1024`, `4096`, default 4096) |
| `--mode <mode>` | Architecture mode: `paging` or `segmentation` (default paging) |
| `--json` | Print output as JSON objects for machine consumption |
| `-q`, `--quiet` | Suppress greeting banner |
| `-h`, `--help` | Show command line options |

### Exit Codes in Batch Mode

- `0`: All commands executed cleanly. *(Note: A denied memory access is a valid simulated OS trap, NOT an error, so it exits with 0).*
- `2`: Invalid syntax, wrong argument count, or unknown command.
- `3`: Script file not found or unreadable.

---

## ⌨️ CLI Command Reference

Addresses accept hexadecimal (`0x...`, e.g. `0x1000`) or decimal (`4096`). Permissions use the 3-character form `rwx` with `-` for disabled bits (e.g. `r-x`, `rw-`, `r--`, `---`).

### Setup & Hardware Configuration
| Command | Meaning |
|---|---|
| `help [command]` | List all commands or view detailed usage of a specific command |
| `config` | Show current hardware configuration |
| `config set frames <n>` | Change RAM frame count (4 to 256, when no user processes exist) |
| `config set pagesize <n>` | Change page size (`256`, `1024`, `4096`) |
| `config set mode <paging\|segmentation>` | Switch between Paging and Base/Limit Segmentation |
| `config set tlb <on\|off>` | Enable or disable hardware TLB cache |
| `config set tlbsize <n>` | Configure TLB associative slot count (1 to 16) |
| `config set tlbpolicy <fifo\|lru>` | Set TLB eviction policy |
| `config set replace <fifo\|lru>` | Set page replacement policy |
| `config set nx <on\|off>` | Toggle No-Execute (NX / DEP) hardware bit enforcement |
| `reset` | Reinitialize RAM and all subsystems to a clean state |

### Process Management
| Command | Meaning |
|---|---|
| `create <name> <pages>` | Create a process with allocated regions (Code `r-x`, Data `rw-`, Heap `rw-`, Stack `rw-`) |
| `kill <pid>` | Terminate a process and reclaim its physical frames |
| `ps` | Display table of processes: PID, name, state, pages, and frame count |
| `fork <pid>` | Fork process with Copy-On-Write (COW) memory sharing |
| `protect <pid> <page> <perms>` | Change a page's permission bits (e.g. `protect 1 2 r--`) |
| `share <pidA> <pageA> <pidB> <pageB> <permsB>` | Map Process A's physical frame into Process B with specified permissions |

### Memory Access
| Command | Meaning |
|---|---|
| `read <pid> <addr>` | Issue READ access |
| `write <pid> <addr>` | Issue WRITE access |
| `exec <pid> <addr>` | Issue EXECUTE access |
| `access <pid> <addr> <r\|w\|x>` | Generic access with specified access type |
| `trace <pid> <addr> <r\|w\|x>` | Access memory and render the complete 9-stage MMU hardware step table |

### Hardware Inspection
| Command | Meaning |
|---|---|
| `pt <pid>` | Display page table of a process (VPN, Frame, V, P, Perms, U, D, Ref) |
| `seg <pid>` | Display segment table in Segmentation mode (Base, Limit, Perms, Range) |
| `mem` | Display physical memory map (Frame table, owner PIDs, free frames) |
| `tlb` | Display TLB cache contents, hits, misses, hit ratio, and Effective Access Time |
| `tlb flush` | Clear all TLB associative cache slots |
| `log [n]` | View recent memory access audit log entries (default 10) |
| `log clear` | Clear access log history |
| `stats` | Display fault counts with ASCII bar chart, EAT, and RAM utilization |

### Scenarios & Automation
| Command | Meaning |
|---|---|
| `scenario list` | List all 7 attack and bug demonstration scenarios |
| `scenario run <number\|name>` | Set up and run a scenario with step-by-step live narration |
| `run <file.msim>` | Execute a script file inside the interactive REPL |
| `export log <file.csv>` | Export audit log history to CSV |
| `export stats <file.json>` | Export performance statistics to JSON |
| `history` | Display commands executed during the current session |
| `clear` | Clear the terminal screen |
| `exit` / `quit` | Exit the CLI session |

---

## 📊 Sample CLI Output Formats

### 1. 9-Stage MMU Hardware Trace (`trace 1 0x1000 w`)
```text
ACCESS  pid=1 (WebBrowser)  WRITE  vaddr=0x1000
┌────┬────────────────────────────────────────────┬────────┐
│ #  │ Step                                       │ Result │
├────┼────────────────────────────────────────────┼────────┤
│ 1  │ Split: page=1, offset=0 (page size 4096)   │    ✔   │
│ 2  │ Bounds check: page 1 < 6 pages             │    ✔   │
│ 3  │ TLB lookup: MISS                           │    ℹ   │
│ 4  │ Page table walk: frame=2                   │    ✔   │
│ 5  │ Valid bit = 1, Present bit = 1             │    ✔   │
│ 6  │ Privilege: user page                       │    ✔   │
│ 7  │ Permission: need W, page has r-xu          │    ✘   │
└────┴────────────────────────────────────────────┴────────┘
[DENIED] PROTECTION_VIOLATION - write to read-only page
OS action: SIGSEGV: Hardware permission check failed (W on R-only or X on NX page). OS terminated process. Reclaimed frames: [2, 3, 4, 5].
```

### 2. Process Table (`ps`)
```text
PID   Name             State       Pages  Frames  Status
0     Kernel           Running     2      2       (Kernel)
1     WebBrowser       Running     5      4       
2     TextEditor       Running     5      4       
```

### 3. Page Table Inspection (`pt 1`)
```text
Page table of PID 1 (WebBrowser)
VPN  Frame  V P  R W X  U  D Ref
 0     -    0 0  - - -  -  -  -
 1     2    1 1  r - x  u  0  0
 2     3    1 1  r w -  u  0  0
 3     4    1 1  r w -  u  0  0
 4     5    1 1  r w -  u  0  0
```

### 4. Physical Memory Map (`mem`)
```text
Physical memory (16 frames x 4096 B)  used: 10/16 (62.5%)
Frame: 00 01 02 03 04 05 06 07 08 09 10 11 12 13 14 15
Owner:  K  K  1  1  1  1  2  2  2  2  -  -  -  -  -  -
Legend: K = kernel, number = PID, - = free
```

### 5. System Statistics & Fault Bar Chart (`stats`)
```text
Faults by type
 OUT_OF_BOUNDS        ░░░░░░░░░░  0
 INVALID_PAGE         ░░░░░░░░░░  0
 PAGE_FAULT           ░░░░░░░░░░  0
 PROTECTION_VIOLATION ██████████  1
 PRIVILEGE_VIOLATION  ░░░░░░░░░░  0
 SEGMENT_LIMIT        ░░░░░░░░░░  0
Total accesses: 3   Allowed: 2   Denied: 1   Page faults handled: 0
TLB: hits=2 misses=1 hit ratio=66.7%   EAT=143.33ns
RAM Utilization: 2/16 frames (12.5%)   Terminated processes: 1
```

---

## 🎯 How Scenarios Map to Operating System Concepts

The simulator features **7 attack and bug demonstration scenarios** with step-by-step narration:

### 1. Buffer Overflow into Another Process
* **Software Flaw:** Process 1 allocates a buffer in its data segment. An input function without bounds checking receives an oversized payload, attempting to write into Process 2's physical frames.
* **Hardware MMU Defense:** Virtual address spaces are strictly private. Process 1 only possesses mappings defined in its own page table. Attempting to write to an unmapped virtual address triggers an immediate `OUT_OF_BOUNDS` trap.
* **OS Response:** The CPU asserts a trap line. The OS kernel dispatches `SIGSEGV` and forcibly terminates Process 1. Process 2 remains completely unharmed.

### 2. Write to Code Segment (Self-Modifying Code / Text Overwrite)
* **Software Flaw:** Malicious shellcode attempts to patch binary instructions in the Text segment (e.g. flipping an authorization conditional `if (!isAdmin)`).
* **Hardware MMU Defense:** The compiler and OS mark code pages as Read-Execute (`R-X`, `write = 0`). Step 7 of the MMU checks the write bit. Seeing `W=0`, it raises `PROTECTION_VIOLATION`.
* **OS Response:** The OS kernel halts execution with `SIGSEGV`, preventing unauthorized code alteration.

### 3. Execute from Stack/Data (NX Bit / DEP)
* **Software Flaw:** Classic stack buffer overflow. An attacker writes executable shellcode onto the stack (`RW-`) and overwrites the function return pointer to branch CPU execution to the stack.
* **Hardware MMU Defense:** The No-Execute (NX / XD) bit enforces the $W \oplus X$ (Write XOR Execute) policy. Because `execute = 0`, the MMU blocks instruction fetch with `PROTECTION_VIOLATION`.
* **Interactive Feature:** Toggling NX off demonstrates how legacy architectures without DEP permitted stack shellcode execution.

### 4. User Reads Kernel Memory (Supervisor Privilege Violation)
* **Software Flaw:** A user-space malware process (Ring 3) attempts to read confidential OS kernel data (Ring 0 / Supervisor mode), such as encryption keys or page tables mapped in lower physical frames.
* **Hardware MMU Defense:** Kernel pages have the User/Supervisor bit set to supervisor (`U=0`). In Step 6, the MMU verifies the CPU's current privilege level. Because the process is running in user mode, access is rejected with `PRIVILEGE_VIOLATION`.
* **OS Response:** Kernel terminates the offending user process with `SIGSEGV` before any data can reach user registers.

### 5. Null Pointer Dereference
* **Software Flaw:** A programmer dereferences an uninitialized or null pointer (`int *ptr = NULL; int val = *ptr;`), targeting address `0x0000` (or offset `0x0004`).
* **Hardware MMU Defense:** The OS deliberately keeps Virtual Page 0 completely unmapped (`valid = 0`). In Step 4, the MMU detects `valid = 0` and raises an `INVALID_PAGE` exception.
* **OS Response:** Dispatches `SIGSEGV`, crashing the buggy process immediately rather than allowing it to read garbage memory.

### 6. Stack Overflow (Guard Page Collision)
* **Software Flaw:** Unbounded recursion (such as recursive factorial with no base case) repeatedly pushes stack frames, growing the stack downwards beyond its allocated page.
* **Hardware MMU Defense:** The operating system positions an unmapped **Guard Page** (`valid = 0`) directly adjacent to the stack. When the stack grows into this guard space, the MMU halts with `INVALID_PAGE`.
* **OS Response:** Trapping on the guard page allows the OS to terminate the process cleanly and diagnose a Stack Overflow before the stack can overwrite heap or global variables.

### 7. Shared Page Misuse (Violating Read-Only Sharing)
* **Software Flaw:** Process 1 (Producer, `RW-`) and Process 2 (Consumer, `R--`) share Frame 10. Process 2 attempts an unauthorized write to modify the shared buffer.
* **Hardware MMU Defense:** Physical memory allows sharing one frame across multiple processes, but **each process maintains its own private Page Table Entry**. Process 2's PTE has `W=0`.
* **OS Response:** Process 2's write is blocked with `PROTECTION_VIOLATION` and Process 2 is terminated. Process 1's shared data is completely preserved.

---

## ⚖️ Paging vs. Segmentation Architecture

| Comparison Axis | Paging Mode | Segmentation Mode |
|---|---|---|
| **Memory Division** | Fixed-size blocks (Pages & Frames, e.g. 4096B) | Variable-size logical blocks (`code`, `data`, `heap`, `stack`) |
| **Hardware Registers** | Page Table Base Register (PTBR) + TLB | Segment Table Base and Limit Registers |
| **Address Calculation** | $\text{Physical} = (\text{PTE.frame} \times \text{PageSize}) + \text{Offset}$ | $\text{Physical} = \text{Segment.base} + \text{Offset}$ |
| **Bounds Enforcement** | $\text{VPN} < \text{VirtualPageLimit}$ | $\text{Offset} < \text{Segment.limit}$ |
| **Internal Fragmentation** | **Present:** Unused slack space in the final page | **None:** Segment sizes match required memory exactly |
| **External Fragmentation** | **None:** Any page fits into any free frame | **Present:** Free memory holes form between segments |
| **Programmer Model** | Transparent linear 1D virtual address space | Modular 2D address space: `[Segment : Offset]` |

---

## ⚡ Advanced Virtual Memory Features

### 1. Translation Lookaside Buffer (TLB) & Effective Access Time
The TLB is a high-speed associative hardware cache inside the MMU that stores recent `(PID, VPN) -> Frame` translations to eliminate extra memory walks.
* **Eviction Policies:** Supports both **FIFO** (First-In, First-Out) and **LRU** (Least Recently Used).
* **Effective Access Time (EAT):** Dynamically calculated using hit ratio $\alpha$, TLB latency $T_{tlb}$, and memory latency $T_{mem}$:
  $$\text{EAT} = \alpha \times (T_{tlb} + T_{mem}) + (1 - \alpha) \times (T_{tlb} + 2 \times T_{mem})$$
* **Performance Gain:** With $T_{tlb} = 10\text{ns}$ and $T_{mem} = 100\text{ns}$, a 95% hit ratio reduces access latency from 210ns down to 115ns.

### 2. Page Replacement (FIFO vs. LRU)
When physical RAM frames are exhausted and a swapped-out page is accessed (`PAGE_FAULT`), the OS selects a victim frame to evict:
* **FIFO:** Evicts the oldest loaded frame. Susceptible to **Belady's Anomaly** (allocating more frames can increase page faults).
* **LRU:** Evicts the frame unreferenced for the longest time. Stack algorithm immune to Belady's Anomaly.
* **Reference String Verification:** Testing the reference string `7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2` with 3 frames yields:
  * **FIFO:** Exactly **10 Page Faults**
  * **LRU:** Exactly **9 Page Faults**

### 3. Copy-On-Write (COW) Fork Simulation
* When `fork()` is called, the OS duplicates the parent's page table without copying physical frames.
* Writable pages in both parent and child are temporarily downgraded to Read-Only (`write = 0, isCow = true`), and the physical frame `refCount` increments to 2.
* When either process writes to the shared page, the MMU triggers a COW trap. The OS allocates a private frame, copies the data, decrements the old frame's reference count, and elevates permissions to `write = 1, isCow = false`.

### 4. Inter-Process Shared Memory
* Allows multiple processes to map the exact same physical frame with independent permissions.
* Process 1 can hold Read-Write permissions while Process 2 holds Read-Only permissions.

---

## 🧪 Automated Test Suites

Both test suites run using Node.js standard assertions (`node:assert`) with zero test framework dependencies:

```bash
# 1. Run core OS engine unit tests (17 tests)
node tests/core.test.js

# 2. Run CLI parser, rendering, and session tests (18 tests)
node tests/cli.test.js

# 3. Run full automated batch demonstration script
node cli/cli.js --script cli/scripts/full_demo.msim
```

All 35 unit and integration tests pass cleanly!
