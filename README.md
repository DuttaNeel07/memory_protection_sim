# Memory Protection Simulator (CLI)
**Interactive Operating Systems Simulator for Hardware MMU, Page Tables, and Kernel Faults**

[![Launch Live Terminal](https://img.shields.io/badge/▶_Launch_Live_Terminal-In_Browser-22c55e?style=for-the-badge&logo=gnubash&logoColor=white)](https://stackblitz.com/github/jhamanas/memory_protection_sim)

> ⚡ **Direct Web Terminal:** Click the button above (or [Open Live Terminal](https://stackblitz.com/github/jhamanas/memory_protection_sim)) to run the simulator directly in your browser with zero installation or cloning required!

A command-line simulator demonstrating how modern operating systems and hardware Memory Management Units (MMUs) enforce memory protection, isolate process address spaces, handle page faults, and trap illegal accesses (`SIGSEGV`).

Built with **pure Node.js 18+ (ES modules)** using standard built-in libraries (`readline`, `fs`, `process`). **Zero external dependencies, zero npm packages, zero build step.**

---

## 🚀 Quickstart

Run the simulator directly from your terminal:

```bash
# 1. Interactive REPL Mode (prompt: memsim>)
node cli/cli.js

# 2. Run a Single Command
node cli/cli.js -c "create editor 4; trace 1 0x1000 w"

# 3. Run the Full Automated Demonstration Script
node cli/cli.js --script cli/scripts/full_demo.msim

# 4. Run All Unit Tests
npm test
```

---

## 🏛️ Hardware MMU Translation Pipeline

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
├── package.json                # ES module configuration ("type": "module")
├── README.md                   # System documentation & usage guide
├── cli/                        # Command-Line Interface Subsystem
│   ├── cli.js                  # CLI entry: flag parsing, REPL, and batch mode
│   ├── repl.js                 # Readline loop, prompt "memsim>", tab-completion, history
│   ├── commands.js             # Command registry: dispatching, validators, "did you mean"
│   ├── parser.js               # Tokenizer, hex/dec addresses, rwx permissions, Levenshtein
│   ├── render.js               # Pure ASCII rendering (tables, box trace, bar chart, ANSI colors)
│   ├── session.js              # State wrapper connecting CLI to core OS engine
│   └── scripts/                # .msim demo scripts (all 7 scenarios + full_demo.msim)
├── js/
│   └── core/                   # 100% Standalone Core OS Engine (Node.js)
│       ├── constants.js        # Page sizes, fault types, permission flags, formatting
│       ├── physicalMemory.js   # Frame table, allocation, reference counting, free
│       ├── pageTable.js        # PageTableEntry (PTE) model & per-process table
│       ├── process.js          # Process model (code, data, heap, stack, kernel)
│       ├── mmu.js              # 9-stage hardware MMU translation pipeline
│       ├── segmentation.js     # Base/Limit segmentation mode translation
│       ├── tlb.js              # Hardware TLB cache (FIFO & LRU, EAT calculation)
│       ├── replacement.js      # Page replacement algorithms (FIFO & LRU)
│       ├── faultHandler.js     # Fault classification & OS trap handler
│       └── scenarios.js        # 7 attack & bug demonstration scenarios
└── tests/
    ├── core.test.js            # Automated Core OS engine tests (17 tests)
    └── cli.test.js             # Automated CLI & subsystem tests (18 tests)
```

---

## ⌨️ Command Reference

Addresses accept hexadecimal (`0x...`, e.g. `0x1000`) or decimal (`4096`). Permissions use the 3-character format (e.g. `r-x`, `rw-`, `r--`, `---`).

### Setup & Configuration
| Command | Meaning |
|---|---|
| `help [command]` | List all commands or view usage of a specific command |
| `config` | Display current hardware configuration |
| `config set frames <n>` | Set physical RAM frame count (4 to 256) |
| `config set pagesize <n>` | Set page size in bytes (`256`, `1024`, `4096`) |
| `config set mode <paging\|segmentation>` | Switch translation mode |
| `config set tlb <on\|off>` | Enable or disable hardware TLB cache |
| `config set nx <on\|off>` | Toggle No-Execute (NX / DEP) bit enforcement |
| `reset` | Reinitialize RAM and subsystems to clean state |

### Process Management
| Command | Meaning |
|---|---|
| `create <name> <pages>` | Create a process with allocated memory regions |
| `kill <pid>` | Terminate a process and reclaim its physical frames |
| `ps` | Display table of active processes and memory usage |
| `fork <pid>` | Fork process using Copy-On-Write (COW) |
| `protect <pid> <page> <perms>` | Change a page's permissions (e.g. `protect 1 2 r--`) |
| `share <pidA> <pageA> <pidB> <pageB> <permsB>` | Map a physical frame from Process A to Process B |

### Memory Access & Tracing
| Command | Meaning |
|---|---|
| `read <pid> <addr>` | Issue READ access |
| `write <pid> <addr>` | Issue WRITE access |
| `exec <pid> <addr>` | Issue EXECUTE access |
| `trace <pid> <addr> <r\|w\|x>` | Access memory and display full 9-stage hardware MMU trace |

### Inspection & Audit
| Command | Meaning |
|---|---|
| `pt <pid>` | View page table (VPN, Frame, V, P, Perms, U, D, Ref) |
| `seg <pid>` | View segment table in segmentation mode (Base, Limit, Perms) |
| `mem` | View physical memory map and frame ownership |
| `tlb` | View TLB cache slots, hit ratio, and Effective Access Time |
| `stats` | Display system fault counts with ASCII bar chart |
| `log [n]` | View recent access audit log entries |

### Scenarios & Scripts
| Command | Meaning |
|---|---|
| `scenario list` | List all 7 attack and bug demonstration scenarios |
| `scenario run <1-7>` | Run an attack scenario with step-by-step narration |
| `run <file.msim>` | Run a batch script file inside the REPL |
| `export log <file.csv>` | Export access log to CSV file |
| `export stats <file.json>` | Export system statistics to JSON file |
| `exit` / `quit` | Exit the CLI session |

---

## 📊 Sample Terminal Output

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

### 4. Fault Distribution Bar Chart (`stats`)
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

## 🎯 7 Attack & Bug Demonstration Scenarios

| # | Scenario | Flaw | MMU Hardware Defense |
|---|---|---|---|
| **1** | **Buffer Overflow** | Writing past array buffer into adjacent process | Process page table has no mapping $\to$ `OUT_OF_BOUNDS` trap |
| **2** | **Write to Code Segment** | Malware patching binary instructions | Code page is marked `R-X` ($W=0$) $\to$ `PROTECTION_VIOLATION` |
| **3** | **Execute from Stack** | Injecting shellcode onto stack | Stack is marked `RW-` ($X=0$) $\to$ NX Bit triggers `PROTECTION_VIOLATION` |
| **4** | **Kernel Memory Read** | User-mode process reading OS supervisor keys | User/Supervisor bit is set to $U=0$ $\to$ `PRIVILEGE_VIOLATION` |
| **5** | **Null Pointer Dereference**| Dereferencing `NULL` pointer (`0x0000`) | Page 0 is kept unmapped ($V=0$) $\to$ `INVALID_PAGE` trap |
| **6** | **Stack Overflow** | Unbounded recursion exhausting stack | Stack hits unmapped Guard Page $\to$ `INVALID_PAGE` trap |
| **7** | **Shared Memory Misuse** | Read-only consumer writing to shared frame | Process private PTE has $W=0$ $\to$ `PROTECTION_VIOLATION` |

---

## ⚖️ Paging vs. Segmentation Architecture

| Comparison Axis | Paging Mode | Segmentation Mode |
|---|---|---|
| **Memory Division** | Fixed-size blocks (Pages & Frames, e.g. 4096B) | Variable-size logical blocks (`code`, `data`, `heap`, `stack`) |
| **Hardware Registers** | Page Table Base Register (PTBR) + TLB | Segment Table Base and Limit Registers |
| **Address Calculation** | $\text{Physical} = (\text{PTE.frame} \times \text{PageSize}) + \text{Offset}$ | $\text{Physical} = \text{Segment.base} + \text{Offset}$ |
| **Bounds Enforcement** | $\text{VPN} < \text{VirtualPageLimit}$ | $\text{Offset} < \text{Segment.limit}$ |
| **Internal Fragmentation** | **Present:** Unused slack space in final page | **None:** Segment size matches memory exactly |
| **External Fragmentation** | **None:** Any page fits any free frame | **Present:** Free holes form between segments |

---

## 🧪 Automated Unit Tests

Run the test suite using standard Node.js:

```bash
npm test
```

Or run each test suite individually:
```bash
node tests/core.test.js    # Tests core MMU, fault handling, COW, TLB (17 tests)
node tests/cli.test.js     # Tests CLI parser, ASCII renderers, session (18 tests)
```

All 35 tests pass cleanly.
