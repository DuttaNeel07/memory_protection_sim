/**
 * @file accessLog.js
 * @description UI Component for the Access History Log and OS Action Feed.
 * 
 * VIVA TOPICS:
 * - Security Auditing: Tracks every CPU access attempt, noting timestamp, PID, and target address.
 * - Hardware Trap Logging: Records exact reason for access denial (Privilege, NX, Bounds, Invalid).
 * - Kernel Response Feed: Shows OS signals (SIGSEGV) and resource reclamation.
 */

export class AccessLogView {
  /**
   * @param {HTMLElement} containerElement 
   */
  constructor(containerElement) {
    this.container = containerElement;
  }

  /**
   * Renders the list of access log entries
   * @param {Array<Object>} logs Array of log entry objects from FaultHandler
   */
  render(logs = []) {
    if (!this.container) return;

    if (logs.length === 0) {
      this.container.innerHTML = `
        <div style="text-align:center;color:#64748b;padding:2rem;">
          No memory accesses recorded yet.<br>
          <small>Issue an access using the manual controls or run an attack scenario.</small>
        </div>
      `;
      return;
    }

    let html = '';
    for (const entry of logs) {
      const isAllowed = entry.success;
      const statusClass = isAllowed ? 'allowed' : 'denied';

      const verdictBadge = isAllowed
        ? '<span class="badge badge-success">✓ ALLOWED</span>'
        : `<span class="badge badge-danger">✗ DENIED (${entry.faultType || 'FAULT'})</span>`;

      const accessTypeBadge = `<span class="badge" style="background:#1e293b;border:1px solid #475569;color:#e2e8f0;">${entry.accessType}</span>`;
      const tlbBadge = entry.tlbHit
        ? '<span class="badge badge-info">TLB HIT</span>'
        : '<span class="badge" style="color:#64748b;">TLB MISS</span>';

      const paddrStr = isAllowed
        ? `<span style="color:#34d399;">PA: ${entry.physicalAddressHex} (${entry.physicalAddress})</span>`
        : '<span style="color:#f87171;">PA: Unmapped</span>';

      html += `
        <div class="log-entry ${statusClass}">
          <div class="log-header">
            <div class="log-header-left">
              <span class="log-id">#${entry.id}</span>
              ${verdictBadge}
              ${accessTypeBadge}
              ${tlbBadge}
            </div>
            <span class="log-time">${entry.timestamp}</span>
          </div>

          <div class="log-details">
            <span><strong>${entry.processName}</strong> (PID ${entry.pid})</span>
            <span>VA: <strong>${entry.virtualAddressHex}</strong> (${entry.virtualAddress})</span>
            ${paddrStr}
          </div>

          <div class="log-message">
            ${entry.explanation}
          </div>

          <div class="log-action">
            <strong>OS Action:</strong> ${entry.osAction}
          </div>
        </div>
      `;
    }

    this.container.innerHTML = html;
  }
}
