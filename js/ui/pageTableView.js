/**
 * @file pageTableView.js
 * @description UI Component for rendering either the Page Table (Paging mode) or
 * Segment Table (Segmentation mode) for a selected process.
 * 
 * VIVA TOPICS:
 * - Paging Mode: Shows VPN, Physical Frame, Valid/Present bits, and R/W/X/U protection bits.
 * - Segmentation Mode: Shows Base register, Limit register (size), and segment permissions.
 * - Dynamic Hardware Visualizer: Adapts its display according to current MMU translation mode.
 */

import { formatHex, MODES } from '../core/constants.js';

export class PageTableView {
  /**
   * @param {HTMLElement} tableBodyElement 
   * @param {HTMLElement} tableHeaderElement 
   * @param {HTMLElement} processTitleElement 
   */
  constructor(tableBodyElement, tableHeaderElement = null, processTitleElement = null) {
    this.tableBody = tableBodyElement;
    this.tableHeader = tableHeaderElement;
    this.titleElement = processTitleElement;
  }

  /**
   * Renders either the Page Table or the Segment Table depending on current system mode
   * 
   * @param {import('../core/process.js').Process} process 
   * @param {number|string|null} highlightedItem VPN (number) or Segment Name (string)
   * @param {string} mode 'PAGING' | 'SEGMENTATION'
   */
  render(process, highlightedItem = null, mode = MODES.PAGING) {
    if (!this.tableBody) return;

    if (!process) {
      if (this.titleElement) this.titleElement.textContent = 'Table Viewer: No Process Selected';
      this.tableBody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:#64748b;padding:1.5rem;">No active process selected.</td></tr>`;
      return;
    }

    if (mode === MODES.SEGMENTATION) {
      this.renderSegmentTable(process, highlightedItem);
    } else {
      this.renderPageTable(process, highlightedItem);
    }
  }

  /**
   * Renders the Base/Limit Segment Table for Segmentation mode
   * @param {import('../core/process.js').Process} process 
   * @param {string|null} highlightedSegment 
   */
  renderSegmentTable(process, highlightedSegment = null) {
    if (this.titleElement) {
      this.titleElement.innerHTML = `📐 Segment Table: <strong>${process.name}</strong> (PID ${process.pid}) <span class="badge badge-info">SEGMENTATION MODE</span>`;
    }

    // Update table header if element is provided
    if (this.tableHeader) {
      this.tableHeader.innerHTML = `
        <tr>
          <th>Segment</th>
          <th>Base Address</th>
          <th>Limit (Bytes)</th>
          <th>Physical Range</th>
          <th>Perms (R W X)</th>
          <th>Description</th>
        </tr>
      `;
    }

    if (process.isTerminated()) {
      this.tableBody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#ef4444;padding:1.5rem;">Process ${process.pid} is TERMINATED. Segments deallocated.</td></tr>`;
      return;
    }

    const segments = Array.from(process.segmentTable.values());
    if (segments.length === 0) {
      this.tableBody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:1.5rem;">No segments defined for this process.</td></tr>`;
      return;
    }

    let html = '';
    for (const seg of segments) {
      const isHighlighted = (highlightedSegment === seg.name);
      const rowClass = isHighlighted ? 'highlighted-pte' : '';

      const baseHex = formatHex(seg.base, 4);
      const limitHex = formatHex(seg.limit, 4);
      const endAddr = seg.base + seg.limit - 1;
      const physicalRange = `${baseHex} - ${formatHex(endAddr, 4)}`;

      const rBadge = seg.read ? '<span class="badge badge-success">R</span>' : '<span class="badge" style="color:#64748b;">-</span>';
      const wBadge = seg.write ? '<span class="badge badge-success">W</span>' : '<span class="badge" style="color:#64748b;">-</span>';
      const xBadge = seg.execute ? '<span class="badge badge-success">X</span>' : '<span class="badge" style="color:#64748b;">-</span>';

      let desc = 'Data Segment';
      if (seg.name === 'code') desc = 'Compiled Executable Code (R-X)';
      else if (seg.name === 'data') desc = 'Static / Global Variables (RW-)';
      else if (seg.name === 'heap') desc = 'Dynamic Memory Allocations (RW-)';
      else if (seg.name === 'stack') desc = 'Function Call Frames (RW-)';

      html += `
        <tr class="${rowClass}">
          <td><strong style="color:#38bdf8;text-transform:uppercase;">${seg.name}</strong></td>
          <td><strong>${baseHex}</strong> (${seg.base})</td>
          <td><strong>${limitHex}</strong> (${seg.limit} Bytes)</td>
          <td style="color:#94a3b8;font-size:0.75rem;">${physicalRange}</td>
          <td>
            <div style="display:flex;gap:0.2rem;align-items:center;">
              ${rBadge}${wBadge}${xBadge}
            </div>
          </td>
          <td style="color:#cbd5e1;font-size:0.75rem;">${desc}</td>
        </tr>
      `;
    }

    this.tableBody.innerHTML = html;
  }

  /**
   * Renders standard Page Table for Paging mode
   * @param {import('../core/process.js').Process} process 
   * @param {number|null} highlightedVpn 
   */
  renderPageTable(process, highlightedVpn = null) {
    if (this.titleElement) {
      this.titleElement.innerHTML = `📄 Page Table: <strong>${process.name}</strong> (PID ${process.pid}) [${process.state}]`;
    }

    // Reset table header to Page Table format
    if (this.tableHeader) {
      this.tableHeader.innerHTML = `
        <tr>
          <th>VPN</th>
          <th>Virtual Range</th>
          <th>Frame</th>
          <th>V</th>
          <th>P</th>
          <th>Perms (R W X U)</th>
          <th>D</th>
          <th>A</th>
          <th>Region / Flags</th>
        </tr>
      `;
    }

    if (process.isTerminated()) {
      this.tableBody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:#ef4444;padding:1.5rem;">Process ${process.pid} is TERMINATED. All frames reclaimed by OS.</td></tr>`;
      return;
    }

    const entries = process.pageTable.getAllEntries();
    if (entries.length === 0) {
      this.tableBody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:#64748b;padding:1.5rem;">Empty page table.</td></tr>`;
      return;
    }

    const pageSize = process.pageSize;
    let html = '';

    for (const { vpn, pte } of entries) {
      const isHighlighted = (highlightedVpn === vpn);
      const rowClass = isHighlighted ? 'highlighted-pte' : '';

      const virtStart = vpn * pageSize;
      const virtEnd = virtStart + pageSize - 1;
      const virtRange = `${formatHex(virtStart, 4)} - ${formatHex(virtEnd, 4)}`;

      const rBadge = pte.read ? '<span class="badge badge-success">R</span>' : '<span class="badge" style="color:#64748b;">-</span>';
      const wBadge = pte.write ? '<span class="badge badge-success">W</span>' : '<span class="badge" style="color:#64748b;">-</span>';
      const xBadge = pte.execute ? '<span class="badge badge-success">X</span>' : '<span class="badge" style="color:#64748b;">-</span>';
      const uBadge = pte.user ? '<span class="badge badge-info">U</span>' : '<span class="badge" style="background:#475569;color:white;">K</span>';

      const validBadge = pte.valid
        ? '<span class="badge badge-success">1</span>'
        : '<span class="badge badge-danger">0</span>';

      const presentBadge = pte.present
        ? '<span class="badge badge-success">1</span>'
        : '<span class="badge badge-danger">0</span>';

      const frameStr = (pte.frame !== null)
        ? `<strong style="color:#38bdf8;">Frame ${pte.frame}</strong>`
        : '<span style="color:#64748b;">None</span>';

      const regionBadge = `<span class="badge" style="background:#1e293b;border:1px solid #334155;color:#94a3b8;">${pte.region || 'user'}</span>`;
      const cowBadge = pte.isCow ? '<span class="badge" style="background:rgba(217,119,6,0.2);color:#fbbf24;border:1px solid #d97706;">COW</span>' : '';

      html += `
        <tr class="${rowClass}">
          <td><strong>${vpn}</strong> (${formatHex(vpn, 2)})</td>
          <td style="color:#94a3b8;font-size:0.75rem;">${virtRange}</td>
          <td>${frameStr}</td>
          <td>${validBadge}</td>
          <td>${presentBadge}</td>
          <td>
            <div style="display:flex;gap:0.2rem;align-items:center;">
              ${rBadge}${wBadge}${xBadge} ${uBadge}
            </div>
          </td>
          <td>${pte.dirty ? '<span class="badge badge-info">1</span>' : '0'}</td>
          <td>${pte.referenced ? '<span class="badge badge-info">1</span>' : '0'}</td>
          <td>${regionBadge} ${cowBadge}</td>
        </tr>
      `;
    }

    this.tableBody.innerHTML = html;
  }
}
