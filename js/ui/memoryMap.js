/**
 * @file memoryMap.js
 * @description UI Component for rendering the Physical Memory Frame Map.
 * 
 * VIVA TOPICS:
 * - Frame Grid Visualization: Represents physical RAM frames.
 * - Kernel Space (PID 0) vs User Space: Visually highlights frames dedicated to OS supervisor.
 * - Shared Frames: Badges indicating multiple processes referencing a single physical frame (COW/Shared RAM).
 * - Real-time Hardware Activity: Glowing border on the frame being accessed by the MMU.
 */

import { formatHex } from '../core/constants.js';

export class MemoryMapView {
  /**
   * @param {HTMLElement} containerElement 
   */
  constructor(containerElement) {
    this.container = containerElement;
    this.activeFrame = null;
  }

  /**
   * Renders the physical memory grid
   * 
   * @param {import('../core/physicalMemory.js').PhysicalMemory} physicalMemory 
   * @param {number|null} highlightedFrame Frame touched in latest memory cycle
   * @param {Map<number, import('../core/process.js').Process>} processes Map of PID to Process
   */
  render(physicalMemory, highlightedFrame = null, processes = new Map()) {
    if (!this.container) return;

    this.container.innerHTML = '';
    const pageSize = physicalMemory.pageSize;

    for (let i = 0; i < physicalMemory.frameCount; i++) {
      const frame = physicalMemory.getFrame(i);
      const isHighlighted = (highlightedFrame === i);

      const card = document.createElement('div');
      card.className = 'frame-card';

      // Base address calculation
      const baseAddr = i * pageSize;
      const endAddr = baseAddr + pageSize - 1;
      const rangeStr = `${formatHex(baseAddr, 4)} - ${formatHex(endAddr, 4)}`;

      if (frame.isFree) {
        card.classList.add('frame-free');
        card.innerHTML = `
          <div class="frame-header">
            <span class="frame-num">Frame ${i}</span>
            <span class="badge" style="background:#334155;color:#94a3b8;">FREE</span>
          </div>
          <div class="frame-body">
            <span class="frame-vpn">Unallocated</span>
          </div>
          <div class="frame-footer">
            <span>${pageSize}B</span>
            <span>ref: 0</span>
          </div>
          <div class="frame-tooltip">
            <strong>Frame ${i} (Free RAM)</strong><br>
            Physical Range: ${rangeStr}<br>
            Status: Available for allocation
          </div>
        `;
      } else if (frame.isKernel) {
        card.classList.add('frame-kernel');
        card.innerHTML = `
          <div class="frame-header">
            <span class="frame-num">Frame ${i}</span>
            <span class="badge" style="background:#475569;color:#f8fafc;">KERNEL (PID 0)</span>
          </div>
          <div class="frame-body">
            <span class="frame-vpn">VPN: ${frame.vpn !== null ? frame.vpn : 'Sys'}</span>
            <span style="color:#cbd5e1;font-size:0.7rem;">Supervisor Core</span>
          </div>
          <div class="frame-footer">
            <span>${pageSize}B</span>
            <span>ref: ${frame.refCount}</span>
          </div>
          <div class="frame-tooltip">
            <strong>Frame ${i} (OS Kernel Reserved)</strong><br>
            Owner: Kernel (PID 0)<br>
            Physical Range: ${rangeStr}<br>
            Access: Supervisor Only (U=0)
          </div>
        `;
      } else {
        // User Process Frame
        const ownerProc = processes.get(frame.pid);
        const procName = ownerProc ? ownerProc.name : `PID ${frame.pid}`;
        const procColor = ownerProc ? ownerProc.color : '#3b82f6';
        const isShared = frame.refCount > 1;

        card.style.borderColor = isHighlighted ? '#38bdf8' : procColor;
        card.style.borderLeftWidth = '6px';
        card.style.borderLeftColor = procColor;

        card.innerHTML = `
          <div class="frame-header">
            <span class="frame-num">Frame ${i}</span>
            <span class="badge" style="background:${procColor};color:white;">PID ${frame.pid}</span>
          </div>
          <div class="frame-body">
            <span class="frame-vpn">VPN: ${frame.vpn !== null ? frame.vpn : 'N/A'}</span>
            <span style="color:#94a3b8;font-size:0.7rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
              ${frame.data || procName}
            </span>
          </div>
          <div class="frame-footer">
            <span>${isShared ? 'COW/Shared' : 'Private'}</span>
            <span>ref: ${frame.refCount}</span>
          </div>
          <div class="frame-tooltip">
            <strong>Frame ${i} (User RAM)</strong><br>
            Process: ${procName} (PID ${frame.pid})<br>
            Mapped VPN: ${frame.vpn}<br>
            Physical Range: ${rangeStr}<br>
            Reference Count: ${frame.refCount}<br>
            Shared PIDs: [${Array.from(frame.sharedPids).join(', ')}]
          </div>
        `;
      }

      if (isHighlighted) {
        card.classList.add('frame-active');
      }

      this.container.appendChild(card);
    }
  }
}
