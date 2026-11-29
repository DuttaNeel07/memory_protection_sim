/**
 * @file controls.js
 * @description UI Component for the Control Panel and Manual Access inputs.
 * Supports both Paging and Segmentation modes.
 * 
 * VIVA TOPICS:
 * - User Interface Architecture: Bridges DOM events to pure simulation logic without polluting core.
 * - Flexible Address Input: Parses both Hexadecimal (0x1000) and Decimal (4096) representations.
 * - Dual Mode Handling: Adapts inputs dynamically between Page Virtual Addresses and [Segment:Offset].
 */

import { ACCESS_TYPES, MODES, REPLACEMENT_POLICIES, PAGE_SIZES } from '../core/constants.js';

export class ControlsView {
  /**
   * @param {Object} elements Map of DOM element IDs or elements
   * @param {Object} callbacks Event handler callbacks
   */
  constructor(elements, callbacks = {}) {
    this.elements = elements;
    this.callbacks = callbacks;
    this.currentMode = MODES.PAGING;

    this.bindEvents();
  }

  /**
   * Attaches event listeners to DOM controls
   */
  bindEvents() {
    // Manual Access Form Submission
    if (this.elements.accessForm) {
      this.elements.accessForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.handleManualAccess();
      });
    }

    // Process Selection Dropdown
    if (this.elements.processSelect) {
      this.elements.processSelect.addEventListener('change', (e) => {
        const pid = parseInt(e.target.value, 10);
        if (this.callbacks.onSelectProcess) {
          this.callbacks.onSelectProcess(pid);
        }
      });
    }

    // Create Process Button
    if (this.elements.btnCreateProcess) {
      this.elements.btnCreateProcess.addEventListener('click', () => {
        const name = this.elements.inputProcessName?.value?.trim() || 'NewProcess';
        if (this.callbacks.onCreateProcess) {
          this.callbacks.onCreateProcess(name);
        }
        if (this.elements.inputProcessName) this.elements.inputProcessName.value = '';
      });
    }

    // Terminate Process Button
    if (this.elements.btnKillProcess) {
      this.elements.btnKillProcess.addEventListener('click', () => {
        const pid = parseInt(this.elements.processSelect?.value, 10);
        if (!isNaN(pid) && this.callbacks.onTerminateProcess) {
          this.callbacks.onTerminateProcess(pid);
        }
      });
    }

    // Reset System Button
    if (this.elements.btnReset) {
      this.elements.btnReset.addEventListener('click', () => {
        if (this.callbacks.onReset) {
          this.callbacks.onReset();
        }
      });
    }

    // Mode Toggle (Paging vs Segmentation)
    if (this.elements.btnModePaging && this.elements.btnModeSeg) {
      this.elements.btnModePaging.addEventListener('click', () => {
        this.setMode(MODES.PAGING);
      });
      this.elements.btnModeSeg.addEventListener('click', () => {
        this.setMode(MODES.SEGMENTATION);
      });
    }

    // Configuration Selectors
    if (this.elements.selectPageSize) {
      this.elements.selectPageSize.addEventListener('change', (e) => {
        const size = parseInt(e.target.value, 10);
        if (this.callbacks.onConfigChange) {
          this.callbacks.onConfigChange({ pageSize: size });
        }
      });
    }

    if (this.elements.selectFrameCount) {
      this.elements.selectFrameCount.addEventListener('change', (e) => {
        const count = parseInt(e.target.value, 10);
        if (this.callbacks.onConfigChange) {
          this.callbacks.onConfigChange({ frameCount: count });
        }
      });
    }

    // NX Bit Toggle
    if (this.elements.toggleNx) {
      this.elements.toggleNx.addEventListener('change', (e) => {
        if (this.callbacks.onConfigChange) {
          this.callbacks.onConfigChange({ nxEnabled: e.target.checked });
        }
      });
    }

    // TLB Settings
    if (this.elements.toggleTlb) {
      this.elements.toggleTlb.addEventListener('change', (e) => {
        if (this.callbacks.onConfigChange) {
          this.callbacks.onConfigChange({ tlbEnabled: e.target.checked });
        }
      });
    }

    if (this.elements.selectTlbPolicy) {
      this.elements.selectTlbPolicy.addEventListener('change', (e) => {
        if (this.callbacks.onConfigChange) {
          this.callbacks.onConfigChange({ tlbPolicy: e.target.value });
        }
      });
    }
  }

  /**
   * Sets mode, updates input controls appearance, and notifies callback
   * @param {string} mode 'PAGING' | 'SEGMENTATION'
   */
  setMode(mode) {
    this.currentMode = mode;
    if (this.elements.btnModePaging && this.elements.btnModeSeg) {
      if (mode === MODES.PAGING) {
        this.elements.btnModePaging.classList.add('active');
        this.elements.btnModeSeg.classList.remove('active');
      } else {
        this.elements.btnModeSeg.classList.add('active');
        this.elements.btnModePaging.classList.remove('active');
      }
    }

    // Toggle segment select row in manual access form
    const segRow = document.getElementById('row-segment-select');
    const addrLabel = document.getElementById('label-access-address');

    if (mode === MODES.SEGMENTATION) {
      if (segRow) segRow.style.display = 'flex';
      if (addrLabel) addrLabel.textContent = 'Offset:';
      if (this.elements.accessAddress) this.elements.accessAddress.placeholder = 'e.g. 0x0100 or 256';
    } else {
      if (segRow) segRow.style.display = 'none';
      if (addrLabel) addrLabel.textContent = 'Address:';
      if (this.elements.accessAddress) this.elements.accessAddress.placeholder = '0x1000 or 4096';
    }

    if (this.callbacks.onModeChange) {
      this.callbacks.onModeChange(mode);
    }
  }

  /**
   * Parses virtual address / offset input (hex or decimal) and fires onAccess
   */
  handleManualAccess() {
    const pid = parseInt(this.elements.accessPid?.value, 10);
    const rawAddr = this.elements.accessAddress?.value?.trim() || '';
    const accessType = this.elements.accessType?.value || ACCESS_TYPES.READ;
    const segmentName = document.getElementById('access-segment')?.value || 'data';

    let address = NaN;
    if (rawAddr.startsWith('0x') || rawAddr.startsWith('0X')) {
      address = parseInt(rawAddr, 16);
    } else {
      address = parseInt(rawAddr, 10);
    }

    if (isNaN(pid) || isNaN(address)) {
      alert('Please enter a valid PID and numeric Address/Offset (e.g. 0x1000 or 4096).');
      return;
    }

    if (this.callbacks.onAccess) {
      this.callbacks.onAccess(pid, address, accessType, segmentName);
    }
  }

  /**
   * Sets the manual address field value and triggers access
   * @param {number} pid 
   * @param {number|string} address 
   * @param {string} accessType 
   * @param {string} segmentName 
   */
  triggerPresetAccess(pid, address, accessType, segmentName = 'code') {
    if (this.elements.accessPid) this.elements.accessPid.value = pid;
    if (this.elements.accessAddress) {
      this.elements.accessAddress.value = typeof address === 'number' ? '0x' + address.toString(16).toUpperCase() : address;
    }
    if (this.elements.accessType) this.elements.accessType.value = accessType;
    const segSelect = document.getElementById('access-segment');
    if (segSelect && segmentName) segSelect.value = segmentName;
    this.handleManualAccess();
  }

  /**
   * Updates the process dropdown list
   * @param {Array<import('../core/process.js').Process>} processes 
   * @param {number} selectedPid 
   */
  updateProcessList(processes = [], selectedPid = null) {
    const selects = [this.elements.processSelect, this.elements.accessPid];
    
    selects.forEach(select => {
      if (!select) return;
      const currentVal = selectedPid ?? select.value;
      select.innerHTML = '';

      processes.forEach(proc => {
        const opt = document.createElement('option');
        opt.value = proc.pid;
        const status = proc.isTerminated() ? ' [Terminated]' : '';
        const role = proc.isKernel ? ' (Kernel)' : '';
        opt.textContent = `PID ${proc.pid}: ${proc.name}${role}${status}`;
        if (proc.pid === currentVal) opt.selected = true;
        select.appendChild(opt);
      });
    });
  }
}
