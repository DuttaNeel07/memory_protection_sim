/**
 * @file translationView.js
 * @description UI Component for animating and inspecting the 9 MMU translation steps.
 * 
 * VIVA TOPICS:
 * - Hardware Translation Pipeline: Displays every micro-step performed by MMU logic.
 * - Pinpointing Failures: Highlights the exact step where an address translation was rejected.
 * - Hardware Clock Cycle Simulation: Step-by-step stepping simulates sequential CPU cycles.
 */

export class TranslationView {
  /**
   * @param {HTMLElement} containerElement 
   */
  constructor(containerElement) {
    this.container = containerElement;
    this.steps = [];
    this.currentStepIndex = -1; // -1 means all visible or none
    this.isPlaying = false;
    this.playbackTimer = null;
    this.speed = 650; // ms per step
    this.onStepHighlight = null; // optional callback on each step
  }

  /**
   * Loads new steps and starts animation or renders all
   * @param {Array<Object>} steps 
   * @param {boolean} animate Whether to animate step-by-step
   */
  render(steps = [], animate = true) {
    this.stopPlayback();
    this.steps = steps || [];

    if (this.steps.length === 0) {
      this.currentStepIndex = -1;
      this.renderEmpty();
      return;
    }

    if (animate) {
      this.currentStepIndex = 0;
      this.renderUI();
      this.play();
    } else {
      this.currentStepIndex = this.steps.length - 1;
      this.renderUI();
    }
  }

  renderEmpty() {
    if (!this.container) return;
    this.container.innerHTML = `
      <div style="text-align:center;color:#64748b;padding:2rem;">
        No translation in progress.<br>
        <small>Execute a memory access to view hardware pipeline steps.</small>
      </div>
    `;
  }

  /**
   * Main render function showing header controls and step list
   */
  renderUI() {
    if (!this.container) return;

    const totalSteps = this.steps.length;
    const currentStepNum = Math.min(this.currentStepIndex + 1, totalSteps);

    let html = `
      <!-- Toolbar Controls -->
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.85rem;background:var(--bg-input);padding:0.4rem 0.75rem;border-radius:var(--radius-md);border:1px solid var(--border-color);flex-wrap:wrap;gap:0.5rem;">
        <div style="display:flex;align-items:center;gap:0.4rem;">
          <button id="btn-anim-play" class="btn btn-secondary btn-sm" title="Auto Play / Pause">
            ${this.isPlaying ? '⏸ Pause' : '▶ Play'}
          </button>
          <button id="btn-anim-next" class="btn btn-secondary btn-sm" title="Advance to Next Step">
            ⏭ Next Step
          </button>
          <button id="btn-anim-all" class="btn btn-secondary btn-sm" title="Instantly Show All Steps">
            ⏩ Show All
          </button>
        </div>

        <div style="display:flex;align-items:center;gap:0.75rem;font-size:0.8rem;font-family:var(--font-mono);">
          <span>Step <strong>${currentStepNum}</strong> / ${totalSteps}</span>
          <select id="select-anim-speed" class="form-control" style="padding:0.2rem 0.4rem;font-size:0.75rem;width:auto;">
            <option value="1200" ${this.speed === 1200 ? 'selected' : ''}>Slow (1.2s)</option>
            <option value="650" ${this.speed === 650 ? 'selected' : ''}>Normal (0.65s)</option>
            <option value="250" ${this.speed === 250 ? 'selected' : ''}>Fast (0.25s)</option>
          </select>
        </div>
      </div>

      <!-- Step Cards Pipeline -->
      <div class="pipeline-steps">
    `;

    for (let i = 0; i < totalSteps; i++) {
      const step = this.steps[i];
      const isVisible = i <= this.currentStepIndex;
      const isCurrent = i === this.currentStepIndex;

      let icon = 'ℹ';
      let statusClass = 'info';

      if (step.result === 'pass') {
        icon = '✓';
        statusClass = 'pass';
      } else if (step.result === 'fail') {
        icon = '✗';
        statusClass = 'fail';
      }

      const opacity = isVisible ? '1' : '0.35';
      const border = isCurrent ? 'border-color: #38bdf8; box-shadow: 0 0 10px rgba(56,189,248,0.3);' : '';

      html += `
        <div class="step-item" style="opacity:${opacity}; ${border} transition: all 0.2s ease;">
          <div class="step-indicator ${statusClass}">${isVisible ? icon : (i + 1)}</div>
          <div class="step-content">
            <div class="step-name">
              Step ${step.step}: ${step.name}
              ${isCurrent ? '<span class="badge badge-info" style="margin-left:0.5rem;font-size:0.65rem;">ACTIVE CYCLE</span>' : ''}
            </div>
            <div class="step-desc">${isVisible ? step.description : '<em style="color:#64748b;">Pending execution cycle...</em>'}</div>
          </div>
        </div>
      `;
    }

    html += '</div>';
    this.container.innerHTML = html;

    this.bindControlEvents();
  }

  /**
   * Binds playback toolbar events
   */
  bindControlEvents() {
    const btnPlay = this.container.querySelector('#btn-anim-play');
    if (btnPlay) {
      btnPlay.addEventListener('click', () => {
        if (this.isPlaying) {
          this.pause();
        } else {
          this.play();
        }
      });
    }

    const btnNext = this.container.querySelector('#btn-anim-next');
    if (btnNext) {
      btnNext.addEventListener('click', () => {
        this.pause();
        this.nextStep();
      });
    }

    const btnAll = this.container.querySelector('#btn-anim-all');
    if (btnAll) {
      btnAll.addEventListener('click', () => {
        this.pause();
        this.currentStepIndex = this.steps.length - 1;
        this.renderUI();
      });
    }

    const selectSpeed = this.container.querySelector('#select-anim-speed');
    if (selectSpeed) {
      selectSpeed.addEventListener('change', (e) => {
        this.speed = parseInt(e.target.value, 10);
        if (this.isPlaying) {
          this.pause();
          this.play();
        }
      });
    }
  }

  /**
   * Advance to the next step
   */
  nextStep() {
    if (this.currentStepIndex < this.steps.length - 1) {
      this.currentStepIndex++;
      this.renderUI();
    } else {
      this.stopPlayback();
      this.renderUI();
    }
  }

  /**
   * Starts automatic playback
   */
  play() {
    this.isPlaying = true;
    if (this.currentStepIndex >= this.steps.length - 1) {
      this.currentStepIndex = 0;
    }
    this.renderUI();

    this.playbackTimer = setInterval(() => {
      if (this.currentStepIndex < this.steps.length - 1) {
        this.currentStepIndex++;
        this.renderUI();
      } else {
        this.stopPlayback();
        this.renderUI();
      }
    }, this.speed);
  }

  /**
   * Pauses playback
   */
  pause() {
    this.isPlaying = false;
    if (this.playbackTimer) {
      clearInterval(this.playbackTimer);
      this.playbackTimer = null;
    }
    this.renderUI();
  }

  /**
   * Stops playback completely
   */
  stopPlayback() {
    this.isPlaying = false;
    if (this.playbackTimer) {
      clearInterval(this.playbackTimer);
      this.playbackTimer = null;
    }
  }
}
