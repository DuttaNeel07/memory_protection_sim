/**
 * @file advancedView.js
 * @description UI Component for Advanced OS features:
 * - Live TLB Cache Inspector & EAT Calculator
 * - Page Replacement Reference String Simulator (FIFO vs LRU)
 * - Copy-On-Write (COW) Fork Trigger
 * - Inter-Process Shared Memory Setup
 * - Comprehensive Faults Breakdown Dashboard
 * 
 * VIVA TOPICS:
 * - TLB Tagged Entries: Visualizing associative hardware slots and eviction.
 * - Effective Access Time (EAT): Real-time formula breakdown showing latency savings.
 * - Belady's Anomaly & Stack Algorithms: Demonstrating FIFO vs LRU fault counts.
 * - Copy-On-Write: Instant fork() optimization and lazy frame allocation.
 */

import { PageReplacementSimulator } from '../core/replacement.js';
import { REPLACEMENT_POLICIES, FAULT_TYPES, formatHex } from '../core/constants.js';

export class AdvancedView {
  /**
   * @param {Object} elements DOM elements
   * @param {import('../main.js').SimulatorApp} app 
   */
  constructor(elements, app) {
    this.elements = elements;
    this.app = app;

    this.bindEvents();
  }

  bindEvents() {
    // COW Fork Button
    if (this.elements.btnForkCow) {
      this.elements.btnForkCow.addEventListener('click', () => {
        this.app.forkCurrentProcessCow();
      });
    }

    // Shared Memory Button
    if (this.elements.btnSetupShared) {
      this.elements.btnSetupShared.addEventListener('click', () => {
        this.app.setupSharedMemoryDemo();
      });
    }

    // Flush TLB Button
    if (this.elements.btnFlushTlb) {
      this.elements.btnFlushTlb.addEventListener('click', () => {
        this.app.tlb.flush();
        this.app.updateAllViews();
      });
    }

    // Reset Fault Stats Button
    if (this.elements.btnResetStats) {
      this.elements.btnResetStats.addEventListener('click', () => {
        this.app.faultHandler.reset();
        this.app.tlb.resetStats();
        this.app.updateAllViews();
      });
    }

    // Reference String Simulator Run Button
    if (this.elements.btnRunRefString) {
      this.elements.btnRunRefString.addEventListener('click', () => {
        this.runReferenceStringSimulation();
      });
    }

    // TLB Timing Inputs
    if (this.elements.inputTlbTime) {
      this.elements.inputTlbTime.addEventListener('change', (e) => {
        this.app.tlb.tlbAccessTime = parseInt(e.target.value, 10) || 10;
        this.app.updateMetrics();
        this.renderTlbInspector();
      });
    }

    if (this.elements.inputMemTime) {
      this.elements.inputMemTime.addEventListener('change', (e) => {
        this.app.tlb.memoryAccessTime = parseInt(e.target.value, 10) || 100;
        this.app.updateMetrics();
        this.renderTlbInspector();
      });
    }
  }

  /**
   * Renders the TLB Inspector table and EAT breakdown
   */
  renderTlbInspector() {
    const tlb = this.app.tlb;
    const stats = tlb.getStats();

    // Render TLB Entries Table
    if (this.elements.tlbTableBody) {
      if (!tlb.enabled) {
        this.elements.tlbTableBody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:#64748b;padding:1rem;">TLB is currently DISABLED in hardware settings.</td></tr>`;
      } else if (stats.currentEntries.length === 0) {
        this.elements.tlbTableBody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:#64748b;padding:1rem;">TLB cache is empty. Execute accesses to populate.</td></tr>`;
      } else {
        let html = '';
        stats.currentEntries.forEach((entry, idx) => {
          html += `
            <tr>
              <td><strong>#${idx}</strong></td>
              <td><span class="badge" style="background:#1e293b;border:1px solid #475569;color:#e2e8f0;">PID ${entry.pid}</span></td>
              <td>VPN <strong>${entry.vpn}</strong> (${formatHex(entry.vpn, 2)})</td>
              <td><strong style="color:#38bdf8;">Frame ${entry.frame}</strong></td>
              <td style="color:#94a3b8;font-size:0.75rem;">${tlb.policy === 'FIFO' ? `Order: ${entry.insertedAt}` : `Clock: ${entry.lastUsed}`}</td>
            </tr>
          `;
        });
        this.elements.tlbTableBody.innerHTML = html;
      }
    }

    // Render EAT Breakdown Card
    if (this.elements.eatBreakdown) {
      const hitRatioDec = (stats.hitRatio / 100);
      const hitTime = tlb.tlbAccessTime + tlb.memoryAccessTime;
      const missTime = tlb.tlbAccessTime + (2 * tlb.memoryAccessTime);

      this.elements.eatBreakdown.innerHTML = `
        <div style="font-family:var(--font-mono);font-size:0.75rem;line-height:1.6;color:var(--text-secondary);">
          <div><strong>Formula:</strong> EAT = α × (T<sub>tlb</sub> + T<sub>mem</sub>) + (1 - α) × (T<sub>tlb</sub> + 2×T<sub>mem</sub>)</div>
          <div>Hit Ratio (α): <strong>${stats.hitRatio}%</strong> (${stats.hits} Hits / ${stats.totalLookups} Lookups)</div>
          <div>Hit Time: ${tlb.tlbAccessTime}ns + ${tlb.memoryAccessTime}ns = <strong>${hitTime}ns</strong></div>
          <div>Miss Time: ${tlb.tlbAccessTime}ns + 2×${tlb.memoryAccessTime}ns = <strong>${missTime}ns</strong></div>
          <div style="margin-top:0.35rem;color:var(--text-primary);font-size:0.85rem;">
            Effective Access Time: <strong style="color:#38bdf8;">${stats.effectiveAccessTime} ns</strong>
          </div>
        </div>
      `;
    }
  }

  /**
   * Renders the Faults Breakdown Grid
   */
  renderFaultsBreakdown() {
    if (!this.elements.faultsBreakdownContainer) return;

    const stats = this.app.faultHandler.getStats();
    const counts = stats.faultCounts;

    const cards = [
      { label: 'Out of Bounds', type: FAULT_TYPES.OUT_OF_BOUNDS, count: counts[FAULT_TYPES.OUT_OF_BOUNDS], color: '#ef4444' },
      { label: 'Invalid Page (Null)', type: FAULT_TYPES.INVALID_PAGE, count: counts[FAULT_TYPES.INVALID_PAGE], color: '#f87171' },
      { label: 'Protection Violation', type: FAULT_TYPES.PROTECTION_VIOLATION, count: counts[FAULT_TYPES.PROTECTION_VIOLATION], color: '#fb923c' },
      { label: 'Privilege Violation', type: FAULT_TYPES.PRIVILEGE_VIOLATION, count: counts[FAULT_TYPES.PRIVILEGE_VIOLATION], color: '#e879f9' },
      { label: 'Segment Limit Fault', type: FAULT_TYPES.SEGMENT_LIMIT, count: counts[FAULT_TYPES.SEGMENT_LIMIT], color: '#facc15' },
      { label: 'Page Faults (Swap)', type: FAULT_TYPES.PAGE_FAULT, count: counts[FAULT_TYPES.PAGE_FAULT], color: '#38bdf8' }
    ];

    let html = '<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:0.5rem;">';
    cards.forEach(c => {
      html += `
        <div style="background:var(--bg-input);padding:0.5rem 0.65rem;border-radius:var(--radius-sm);border-left:3px solid ${c.color};">
          <div style="font-size:1.1rem;font-weight:700;font-family:var(--font-mono);color:${c.color};">${c.count}</div>
          <div style="font-size:0.7rem;color:var(--text-muted);text-transform:uppercase;">${c.label}</div>
        </div>
      `;
    });
    html += '</div>';

    this.elements.faultsBreakdownContainer.innerHTML = html;
  }

  /**
   * Runs the Page Replacement Simulator on a reference string
   */
  runReferenceStringSimulation() {
    const rawString = this.elements.inputRefString?.value || '7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2';
    const frameCount = parseInt(this.elements.inputRefFrames?.value, 10) || 3;

    const refString = rawString.split(',')
      .map(s => parseInt(s.trim(), 10))
      .filter(n => !isNaN(n));

    if (refString.length === 0) {
      alert('Please enter a valid comma-separated string of page numbers.');
      return;
    }

    // Run both FIFO and LRU on the reference string
    const fifoRes = PageReplacementSimulator.simulateReferenceString(refString, frameCount, REPLACEMENT_POLICIES.FIFO);
    const lruRes = PageReplacementSimulator.simulateReferenceString(refString, frameCount, REPLACEMENT_POLICIES.LRU);

    if (this.elements.refStringResults) {
      this.elements.refStringResults.innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-top:0.75rem;">
          
          <!-- FIFO Card -->
          <div style="background:var(--bg-input);border:1px solid var(--border-color);border-radius:var(--radius-md);padding:0.75rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.4rem;">
              <strong style="color:#60a5fa;">FIFO (First-In, First-Out)</strong>
              <span class="badge badge-info">${frameCount} Frames</span>
            </div>
            <div style="font-size:1.25rem;font-weight:700;font-family:var(--font-mono);color:#ef4444;">
              ${fifoRes.pageFaults} Page Faults
            </div>
            <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:0.25rem;">
              Hits: <strong>${fifoRes.hits}</strong> | Hit Ratio: <strong>${((fifoRes.hits / refString.length) * 100).toFixed(1)}%</strong>
            </div>
            <div style="font-size:0.7rem;color:var(--text-muted);margin-top:0.35rem;">
              * Susceptible to Belady's Anomaly (more frames can produce more faults).
            </div>
          </div>

          <!-- LRU Card -->
          <div style="background:var(--bg-input);border:1px solid var(--border-color);border-radius:var(--radius-md);padding:0.75rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.4rem;">
              <strong style="color:#34d399;">LRU (Least Recently Used)</strong>
              <span class="badge badge-success">${frameCount} Frames</span>
            </div>
            <div style="font-size:1.25rem;font-weight:700;font-family:var(--font-mono);color:#ef4444;">
              ${lruRes.pageFaults} Page Faults
            </div>
            <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:0.25rem;">
              Hits: <strong>${lruRes.hits}</strong> | Hit Ratio: <strong>${((lruRes.hits / refString.length) * 100).toFixed(1)}%</strong>
            </div>
            <div style="font-size:0.7rem;color:var(--text-muted);margin-top:0.35rem;">
              * Stack algorithm: immune to Belady's Anomaly; approximates Optimal (OPT).
            </div>
          </div>

        </div>
      `;
    }
  }

  /**
   * Updates all advanced view components
   */
  update() {
    this.renderTlbInspector();
    this.renderFaultsBreakdown();
  }
}
