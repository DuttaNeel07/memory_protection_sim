/**
 * @file main.js
 * @description Main application controller connecting core OS logic with UI views.
 * Supports Paging, Base/Limit Segmentation, TLB, Page Replacement, Shared Memory, and COW.
 * 
 * VIVA TOPICS:
 * - Separation of Concerns: The simulation logic in /core knows nothing about HTML/CSS.
 *   This controller subscribes to UI events, calls core methods, and forwards results
 *   to UI rendering components.
 * - Hardware Subsystems:
 *   * TLB: Associative cache for fast virtual-to-physical address translation.
 *   * Page Replacement (FIFO / LRU): Evicts victim pages when physical frames are exhausted.
 *   * Copy-On-Write (COW): Optimizes process creation by lazily duplicating pages only on write.
 *   * Inter-Process Shared Memory: Allows disparate processes to share physical RAM safely.
 */

import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_FRAME_COUNT,
  MODES,
  ACCESS_TYPES,
  FAULT_TYPES,
  REPLACEMENT_POLICIES
} from './core/constants.js';
import { PhysicalMemory } from './core/physicalMemory.js';
import { Process } from './core/process.js';
import { MMU } from './core/mmu.js';
import { FaultHandler } from './core/faultHandler.js';
import { TLB } from './core/tlb.js';
import { SegmentationUnit } from './core/segmentation.js';
import { FrameReplacementManager } from './core/replacement.js';
import { PageTableEntry } from './core/pageTable.js';

import { MemoryMapView } from './ui/memoryMap.js';
import { PageTableView } from './ui/pageTableView.js';
import { AccessLogView } from './ui/accessLog.js';
import { TranslationView } from './ui/translationView.js';
import { ControlsView } from './ui/controls.js';
import { ScenarioRunnerView } from './ui/scenarioRunner.js';
import { AdvancedView } from './ui/advancedView.js';

export class SimulatorApp {
  constructor() {
    // Current Configuration
    this.mode = MODES.PAGING;
    this.pageSize = DEFAULT_PAGE_SIZE;
    this.frameCount = DEFAULT_FRAME_COUNT;
    this.nxEnabled = true;
    this.tlbEnabled = true;
    this.tlbPolicy = REPLACEMENT_POLICIES.LRU;
    this.pageReplacementPolicy = REPLACEMENT_POLICIES.LRU;

    // Core Subsystems
    this.physicalMemory = new PhysicalMemory(this.frameCount, this.pageSize);
    this.tlb = new TLB({ size: 4, policy: this.tlbPolicy, enabled: this.tlbEnabled });
    this.mmu = new MMU({ pageSize: this.pageSize, nxEnabled: this.nxEnabled, tlb: this.tlb });
    this.faultHandler = new FaultHandler();
    this.frameReplacementManager = new FrameReplacementManager(this.pageReplacementPolicy);

    // Process Table: Map of PID => Process
    /** @type {Map<number, Process>} */
    this.processes = new Map();
    this.selectedPid = 1;
    this.nextPid = 3;

    // UI View Components
    this.memoryMapView = null;
    this.pageTableView = null;
    this.accessLogView = null;
    this.translationView = null;
    this.controlsView = null;
    this.scenarioRunnerView = null;
    this.advancedView = null;

    // Track active highlights
    this.lastActiveFrame = null;
    this.lastHighlightedItem = null; // VPN or Segment Name
  }

  /**
   * Initializes the simulator and UI components
   */
  init() {
    this.initCoreProcesses();
    this.initUIComponents();
    this.updateAllViews();
    console.log('Memory Protection Simulator initialized successfully.');
  }

  /**
   * Pre-allocates Kernel (PID 0) and sample User Processes (PID 1 & PID 2)
   */
  initCoreProcesses() {
    this.processes.clear();

    // Kernel Process (PID 0)
    const kernel = new Process(0, 'OS Kernel', { isKernel: true, pageSize: this.pageSize });
    kernel.setupStandardRegions(this.physicalMemory);
    this.processes.set(0, kernel);

    // Process 1: WebBrowser
    const proc1 = new Process(1, 'WebBrowser', { pageSize: this.pageSize });
    proc1.setupStandardRegions(this.physicalMemory);
    proc1.setupStandardSegments();
    this.processes.set(1, proc1);

    // Process 2: TextEditor
    const proc2 = new Process(2, 'TextEditor', { pageSize: this.pageSize });
    proc2.setupStandardRegions(this.physicalMemory);
    proc2.setupStandardSegments();
    this.processes.set(2, proc2);

    // Track initial allocations in replacement manager
    for (let i = 0; i < this.physicalMemory.frameCount; i++) {
      const f = this.physicalMemory.getFrame(i);
      if (f && !f.isFree && !f.isKernel) {
        this.frameReplacementManager.recordAllocation(i);
      }
    }

    this.selectedPid = 1;
  }

  /**
   * Initializes UI view components and binds event handlers
   */
  initUIComponents() {
    // Memory Map View
    const memGridEl = document.getElementById('memory-grid');
    this.memoryMapView = new MemoryMapView(memGridEl);

    // Page / Segment Table View
    const pteBodyEl = document.getElementById('pte-tbody');
    const pteHeadEl = document.getElementById('pte-thead');
    const pteTitleEl = document.getElementById('page-table-title');
    this.pageTableView = new PageTableView(pteBodyEl, pteHeadEl, pteTitleEl);

    // Access Log View
    const logFeedEl = document.getElementById('log-feed');
    this.accessLogView = new AccessLogView(logFeedEl);

    // Translation Step View
    const translationStepsEl = document.getElementById('translation-steps');
    this.translationView = new TranslationView(translationStepsEl);

    // Scenario Runner View
    const scenarioContainerEl = document.getElementById('scenario-container');
    if (scenarioContainerEl) {
      this.scenarioRunnerView = new ScenarioRunnerView(scenarioContainerEl, this);
    }

    // Advanced Subsystems View
    const advancedElements = {
      btnForkCow: document.getElementById('btn-fork-cow'),
      btnSetupShared: document.getElementById('btn-setup-shared'),
      btnFlushTlb: document.getElementById('btn-flush-tlb'),
      btnResetStats: document.getElementById('btn-reset-stats'),
      btnRunRefString: document.getElementById('btn-run-ref-string'),
      tlbTableBody: document.getElementById('tlb-tbody'),
      eatBreakdown: document.getElementById('eat-breakdown'),
      faultsBreakdownContainer: document.getElementById('faults-breakdown-container'),
      inputTlbTime: document.getElementById('input-tlb-time'),
      inputMemTime: document.getElementById('input-mem-time'),
      inputRefString: document.getElementById('input-ref-string'),
      inputRefFrames: document.getElementById('input-ref-frames'),
      refStringResults: document.getElementById('ref-string-results')
    };
    this.advancedView = new AdvancedView(advancedElements, this);

    // Controls View
    const controlElements = {
      accessForm: document.getElementById('manual-access-form'),
      accessPid: document.getElementById('access-pid'),
      accessAddress: document.getElementById('access-address'),
      accessType: document.getElementById('access-type'),
      processSelect: document.getElementById('process-select'),
      inputProcessName: document.getElementById('new-process-name'),
      btnCreateProcess: document.getElementById('btn-create-process'),
      btnKillProcess: document.getElementById('btn-kill-process'),
      btnReset: document.getElementById('btn-reset-system'),
      btnModePaging: document.getElementById('btn-mode-paging'),
      btnModeSeg: document.getElementById('btn-mode-seg'),
      selectPageSize: document.getElementById('select-page-size'),
      selectFrameCount: document.getElementById('select-frame-count'),
      toggleNx: document.getElementById('toggle-nx'),
      toggleTlb: document.getElementById('toggle-tlb'),
      selectTlbPolicy: document.getElementById('select-tlb-policy')
    };

    this.controlsView = new ControlsView(controlElements, {
      onAccess: (pid, address, type, segmentName) => this.executeAccess(pid, address, type, true, segmentName),
      onSelectProcess: (pid) => this.selectProcess(pid),
      onCreateProcess: (name) => this.createProcess(name),
      onTerminateProcess: (pid) => this.terminateProcess(pid),
      onReset: () => this.resetSystem(),
      onModeChange: (mode) => this.setMode(mode),
      onConfigChange: (config) => this.handleConfigChange(config)
    });

    // Preset Buttons
    this.bindPresetButtons();
  }

  /**
   * Binds one-click quick access preset buttons
   */
  bindPresetButtons() {
    const bindBtn = (id, pid, addr, type, segmentName = null) => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.addEventListener('click', () => {
          if (this.mode === MODES.SEGMENTATION) {
            const seg = segmentName || 'code';
            this.controlsView.triggerPresetAccess(pid, addr, type, seg);
          } else {
            this.controlsView.triggerPresetAccess(pid, addr, type);
          }
        });
      }
    };

    bindBtn('preset-read-code', 1, 0x1000, ACCESS_TYPES.READ, 'code');      // Code (R-X)
    bindBtn('preset-write-data', 1, 0x2000, ACCESS_TYPES.WRITE, 'data');    // Data (RW-)
    bindBtn('preset-write-code', 1, 0x1000, ACCESS_TYPES.WRITE, 'code');    // Code write trap
    bindBtn('preset-exec-stack', 1, 0x5000, ACCESS_TYPES.EXECUTE, 'stack'); // Stack NX trap
    bindBtn('preset-null-ptr', 1, 0x0004, ACCESS_TYPES.READ, 'data');       // Null trap / Seg limit
    bindBtn('preset-read-kernel', 1, 0x0000, ACCESS_TYPES.READ, 'code');    // Kernel trap
  }

  /**
   * Executes a virtual memory access in either Paging or Segmentation mode
   * @param {number} pid 
   * @param {number} addressOrOffset 
   * @param {string} accessType 
   * @param {boolean} animateAnimation 
   * @param {string|null} segmentName 
   */
  executeAccess(pid, addressOrOffset, accessType, animateAnimation = true, segmentName = null) {
    const proc = this.processes.get(pid);
    if (!proc) {
      alert(`Process with PID ${pid} not found.`);
      return;
    }

    let result;

    if (this.mode === MODES.PAGING) {
      result = this.mmu.translateAndAccess(proc, addressOrOffset, accessType, {
        physicalMemory: this.physicalMemory,
        pageFaultHandler: (p, vpn, pte, ctx) => this.handleRuntimePageFault(p, vpn, pte, ctx)
      });

      this.lastActiveFrame = result.frame;
      this.lastHighlightedItem = result.vpn;

      if (result.frame !== null) {
        this.frameReplacementManager.recordAccess(result.frame);
      }
    } else {
      // Segmentation Mode: Base + Limit translation
      const targetSeg = segmentName || 'code';
      result = SegmentationUnit.translateAndAccess(proc, targetSeg, addressOrOffset, accessType);
      
      this.lastActiveFrame = null;
      this.lastHighlightedItem = targetSeg;
    }

    // Process OS response and log
    this.faultHandler.handleAccessResult(result, proc, this.physicalMemory);

    // If process was terminated, update selected process if needed
    if (proc.isTerminated() && this.selectedPid === pid) {
      this.selectedPid = pid;
    }

    // Refresh all views
    this.updateAllViews(result.steps, animateAnimation);
    return result;
  }

  /**
   * Runtime OS Page Fault Handler with Live Page Replacement
   * Invoked when a valid page has present = 0
   * 
   * @param {Process} process 
   * @param {number} vpn 
   * @param {PageTableEntry} pte 
   * @param {Object} context 
   * @returns {boolean} True if page was loaded into RAM
   */
  handleRuntimePageFault(process, vpn, pte, context) {
    // 1. Check if free frame is available
    let frameNumber = this.physicalMemory.allocateFrame(process.pid, vpn, process.isKernel, `${process.name} [Page ${vpn}]`);

    if (frameNumber !== -1) {
      // Free frame allocated
      pte.frame = frameNumber;
      pte.present = true;
      this.frameReplacementManager.recordAllocation(frameNumber);
      return true;
    }

    // 2. RAM is exhausted: Select victim frame using selected replacement policy (FIFO/LRU)
    const victimFrame = this.frameReplacementManager.chooseVictimFrame(this.physicalMemory);
    if (victimFrame === -1) return false;

    const oldFrameObj = this.physicalMemory.getFrame(victimFrame);
    const victimPid = oldFrameObj.pid;
    const victimVpn = oldFrameObj.vpn;

    // Evict victim page from owning process
    const victimProc = this.processes.get(victimPid);
    if (victimProc) {
      const victimPte = victimProc.pageTable.getEntry(victimVpn);
      if (victimPte) {
        victimPte.present = false; // Page swapped out to disk
        victimPte.frame = null;
      }
    }

    // Assign frame to faulting process
    oldFrameObj.pid = process.pid;
    oldFrameObj.vpn = vpn;
    oldFrameObj.isFree = false;
    oldFrameObj.isKernel = false;
    oldFrameObj.refCount = 1;
    oldFrameObj.sharedPids.clear();
    oldFrameObj.sharedPids.add(process.pid);
    oldFrameObj.data = `${process.name} [Swapped In Page ${vpn}]`;

    pte.frame = victimFrame;
    pte.present = true;

    this.frameReplacementManager.recordAllocation(victimFrame);

    console.log(`[OS Page Replacement] Evicted PID ${victimPid} VPN ${victimVpn} from Frame ${victimFrame} (${this.frameReplacementManager.policy}). Loaded PID ${process.pid} VPN ${vpn}.`);
    return true;
  }

  /**
   * Simulates fork() with Copy-On-Write (COW)
   */
  forkCurrentProcessCow() {
    const parent = this.processes.get(this.selectedPid);
    if (!parent || parent.isTerminated() || parent.isKernel) {
      alert('Please select an active user process to fork.');
      return;
    }

    const childPid = this.nextPid++;
    const child = parent.cloneForCow(childPid, `Child of ${parent.name}`, this.physicalMemory);

    this.processes.set(childPid, child);
    this.selectedPid = childPid;

    this.faultHandler.handleAccessResult({
      success: true,
      virtualAddress: 0,
      accessType: 'FORK',
      physicalAddress: 0,
      frame: 0,
      offset: 0,
      isCowResolved: false,
      tlbHit: false,
      steps: [
        {
          step: 1,
          name: 'COW_FORK_INIT',
          description: `OS executed fork() for PID ${parent.pid} -> Child PID ${childPid}. All writable physical frames shared with refCount incremented.`,
          result: 'pass',
          data: { parentPid: parent.pid, childPid }
        },
        {
          step: 2,
          name: 'COW_PERMISSIONS',
          description: `All writable PTEs in parent and child marked with write=0 and isCow=true. First write will duplicate private frame.`,
          result: 'pass',
          data: {}
        }
      ]
    }, child, this.physicalMemory);

    this.updateAllViews();
  }

  /**
   * Sets up Inter-Process Shared Memory between Process 1 (RW) and Process 2 (R-Only)
   */
  setupSharedMemoryDemo() {
    const proc1 = this.processes.get(1);
    const proc2 = this.processes.get(2);

    if (!proc1 || !proc2 || proc1.isTerminated() || proc2.isTerminated()) {
      alert('Processes 1 and 2 must both be active to set up shared memory. Try resetting system first.');
      return;
    }

    // Allocate physical Frame 10 for sharing
    const sharedFrameNum = 10;
    this.physicalMemory.freeFrame(sharedFrameNum);
    this.physicalMemory.allocateSpecificFrame(sharedFrameNum, 1, 4, false, 'IPC Shared Frame (RW/RO)');
    this.physicalMemory.shareFrame(sharedFrameNum, 2);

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

    this.faultHandler.handleAccessResult({
      success: true,
      virtualAddress: 4 * this.pageSize,
      accessType: 'SHM_ATTACH',
      physicalAddress: sharedFrameNum * this.pageSize,
      frame: sharedFrameNum,
      offset: 0,
      isCowResolved: false,
      tlbHit: false,
      steps: [
        {
          step: 1,
          name: 'SHM_ATTACH',
          description: `Mapped Physical Frame ${sharedFrameNum} to Process 1 (VPN 4, RW-) and Process 2 (VPN 4, R--).`,
          result: 'pass',
          data: { frame: sharedFrameNum }
        }
      ]
    }, proc1, this.physicalMemory);

    this.updateAllViews();
  }

  /**
   * Selects a process to inspect in the Page / Segment Table view
   * @param {number} pid 
   */
  selectProcess(pid) {
    this.selectedPid = pid;
    this.lastHighlightedItem = null;
    this.pageTableView.render(this.processes.get(pid), null, this.mode);
  }

  /**
   * Creates a new user process and allocates its memory regions & segments
   * @param {string} name 
   */
  createProcess(name) {
    const pid = this.nextPid++;
    const proc = new Process(pid, name, { pageSize: this.pageSize });
    const success = proc.setupStandardRegions(this.physicalMemory);
    proc.setupStandardSegments();

    this.processes.set(pid, proc);
    this.selectedPid = pid;
    this.updateAllViews();
  }

  /**
   * Terminates a process and reclaims its memory
   * @param {number} pid 
   */
  terminateProcess(pid) {
    const proc = this.processes.get(pid);
    if (!proc || proc.isTerminated()) return;

    if (proc.isKernel) {
      alert('The OS Kernel (PID 0) cannot be terminated!');
      return;
    }

    const freed = proc.terminate(this.physicalMemory);
    this.tlb.flushProcess(pid);

    this.faultHandler.handleAccessResult({
      success: false,
      virtualAddress: 0,
      accessType: 'TERMINATE',
      fault: {
        type: 'MANUAL_TERMINATION',
        message: `User manually terminated ${proc.name} (PID ${pid}). Freed frames: [${freed.join(', ')}]`
      },
      steps: []
    }, proc, this.physicalMemory);

    this.updateAllViews();
  }

  /**
   * Toggles operating mode between Paging and Segmentation
   * @param {string} mode 
   */
  setMode(mode) {
    this.mode = mode;
    this.lastHighlightedItem = null;
    this.lastActiveFrame = null;

    const modeBadge = document.getElementById('stat-mode');
    if (modeBadge) modeBadge.textContent = mode;

    const eduBox = document.getElementById('edu-note-box');
    if (eduBox) {
      if (mode === MODES.SEGMENTATION) {
        eduBox.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;">
            <div>
              <h4 style="color:#38bdf8;margin-bottom:0.4rem;">📐 Segmentation Mode Activated (Base & Limit Registers)</h4>
              <p style="margin-bottom:0.5rem;">
                Address translation uses <strong>Physical Address = Base + Offset</strong>, verified against the <strong>Limit</strong> register.
              </p>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;font-size:0.75rem;margin-top:0.4rem;">
                <div style="background:var(--bg-surface-elevated);padding:0.5rem;border-radius:4px;border:1px solid var(--border-color);">
                  <strong style="color:#60a5fa;">Paging Trade-offs:</strong><br>
                  • Internal Fragmentation: Yes (unused space in last page)<br>
                  • External Fragmentation: <strong>None</strong><br>
                  • View: 1D linear address space (Hardware-managed)
                </div>
                <div style="background:var(--bg-surface-elevated);padding:0.5rem;border-radius:4px;border:1px solid var(--border-color);">
                  <strong style="color:#f59e0b;">Segmentation Trade-offs:</strong><br>
                  • Internal Fragmentation: <strong>None</strong><br>
                  • External Fragmentation: <strong>Yes</strong> (free holes between segments)<br>
                  • View: 2D logical units [Segment : Offset]
                </div>
              </div>
            </div>
            <button class="btn btn-secondary btn-sm" onclick="document.getElementById('edu-note-box').style.display='none'">✕ Dismiss</button>
          </div>
        `;
        eduBox.style.display = 'block';
      } else {
        eduBox.style.display = 'none';
      }
    }

    this.controlsView.setMode(mode);
    this.updateAllViews();
  }

  /**
   * Handles dynamic configuration changes (Page size, Frame count, TLB, NX)
   */
  handleConfigChange(config) {
    if (config.pageSize !== undefined && config.pageSize !== this.pageSize) {
      this.pageSize = config.pageSize;
      this.resetSystem();
      return;
    }

    if (config.frameCount !== undefined && config.frameCount !== this.frameCount) {
      this.frameCount = config.frameCount;
      this.resetSystem();
      return;
    }

    if (config.nxEnabled !== undefined) {
      this.nxEnabled = config.nxEnabled;
      this.mmu.nxEnabled = this.nxEnabled;
      if (this.scenarioRunnerView) this.scenarioRunnerView.render();
    }

    if (config.tlbEnabled !== undefined) {
      this.tlbEnabled = config.tlbEnabled;
      this.tlb.enabled = this.tlbEnabled;
    }

    if (config.tlbPolicy !== undefined) {
      this.tlbPolicy = config.tlbPolicy;
      this.tlb.policy = this.tlbPolicy;
    }

    this.updateAllViews();
  }

  /**
   * Resets the entire simulation to initial clean state
   */
  resetSystem() {
    this.physicalMemory = new PhysicalMemory(this.frameCount, this.pageSize);
    this.tlb = new TLB({ size: 4, policy: this.tlbPolicy, enabled: this.tlbEnabled });
    this.mmu = new MMU({ pageSize: this.pageSize, nxEnabled: this.nxEnabled, tlb: this.tlb });
    this.faultHandler.reset();
    this.frameReplacementManager = new FrameReplacementManager(this.pageReplacementPolicy);
    this.nextPid = 3;

    this.initCoreProcesses();
    this.lastActiveFrame = null;
    this.lastHighlightedItem = null;

    this.updateAllViews();
  }

  /**
   * Updates all views and top-level metrics
   * @param {Array<Object>} steps 
   * @param {boolean} animateTranslation 
   */
  updateAllViews(steps = null, animateTranslation = true) {
    // 1. Physical Memory Map
    this.memoryMapView.render(this.physicalMemory, this.lastActiveFrame, this.processes);

    // 2. Page / Segment Table View
    const selectedProc = this.processes.get(this.selectedPid);
    this.pageTableView.render(selectedProc, this.lastHighlightedItem, this.mode);

    // 3. Access History Log
    this.accessLogView.render(this.faultHandler.getLogs());

    // 4. Translation Steps View
    if (steps) {
      this.translationView.render(steps, animateTranslation);
    }

    // 5. Update Process Dropdown
    this.controlsView.updateProcessList(Array.from(this.processes.values()), this.selectedPid);

    // 6. Advanced Subsystems View (TLB Table, EAT, Faults Breakdown)
    if (this.advancedView) {
      this.advancedView.update();
    }

    // 7. Update Top Header Status Pills & Stats Dashboard
    this.updateMetrics();
  }

  /**
   * Updates top header pills and stat dashboard cards
   */
  updateMetrics() {
    const memStats = this.physicalMemory.getStats();
    const tlbStats = this.tlb.getStats();
    const faultStats = this.faultHandler.getStats();

    // Header pills
    const pillPageSize = document.getElementById('stat-page-size');
    const pillRam = document.getElementById('stat-ram');
    const pillUtil = document.getElementById('stat-util');
    const pillMode = document.getElementById('stat-mode');

    if (pillPageSize) pillPageSize.textContent = `${this.pageSize}B`;
    if (pillRam) pillRam.textContent = `${this.frameCount} Frames (${(this.frameCount * this.pageSize) / 1024} KB)`;
    if (pillUtil) pillUtil.textContent = `${memStats.utilizationPct}% (${memStats.usedFrames}/${memStats.totalFrames})`;
    if (pillMode) pillMode.textContent = this.mode;

    // Stat Dashboard Cards
    const elFaultCount = document.getElementById('metric-total-faults');
    const elTlbRatio = document.getElementById('metric-tlb-ratio');
    const elTerminated = document.getElementById('metric-terminated');
    const elEat = document.getElementById('metric-eat');

    if (elFaultCount) elFaultCount.textContent = faultStats.totalFaults;
    if (elTlbRatio) elTlbRatio.textContent = `${tlbStats.hitRatio}%`;
    if (elTerminated) elTerminated.textContent = faultStats.terminatedProcesses;
    if (elEat) elEat.textContent = `${tlbStats.effectiveAccessTime}ns`;
  }
}

// Instantiate and start when DOM is loaded
window.addEventListener('DOMContentLoaded', () => {
  window.app = new SimulatorApp();
  window.app.init();
});
