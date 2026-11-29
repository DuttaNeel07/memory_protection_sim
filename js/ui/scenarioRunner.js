/**
 * @file scenarioRunner.js
 * @description UI Component for selecting, narrating, and running the 7 Attack/Bug Demos.
 * 
 * VIVA TOPICS:
 * - Real-world Attack Scenarios: Bridges theoretical OS memory protection concepts to real exploits.
 * - Interactive Story Narration: Explains what software attempted, how hardware MMU intervened,
 *   and why the OS kernel issued SIGSEGV.
 */

import { SCENARIO_DEFINITIONS } from '../core/scenarios.js';

export class ScenarioRunnerView {
  /**
   * @param {HTMLElement} containerElement 
   * @param {import('../main.js').SimulatorApp} app 
   */
  constructor(containerElement, app) {
    this.container = containerElement;
    this.app = app;
    this.currentScenarioId = SCENARIO_DEFINITIONS[0].id;
    this.isRunning = false;

    this.render();
  }

  /**
   * Renders the scenario selector, narration box, and controls
   */
  render() {
    if (!this.container) return;

    const currentScenario = SCENARIO_DEFINITIONS.find(s => s.id === this.currentScenarioId) || SCENARIO_DEFINITIONS[0];

    let optionsHtml = '';
    SCENARIO_DEFINITIONS.forEach(s => {
      const selected = (s.id === this.currentScenarioId) ? 'selected' : '';
      optionsHtml += `<option value="${s.id}" ${selected}>${s.title}</option>`;
    });

    const isNxScenario = (currentScenario.id === 'nx_stack');

    this.container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:0.85rem;">
        
        <!-- Scenario Selector & Action Row -->
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;">
          <select id="select-scenario" class="form-control" style="flex:1;min-width:260px;font-weight:600;">
            ${optionsHtml}
          </select>

          <button id="btn-run-scenario" class="btn btn-primary" ${this.isRunning ? 'disabled' : ''} style="white-space:nowrap;">
            ${this.isRunning ? '⏳ Running Scenario...' : '▶ Run Demonstration'}
          </button>
        </div>

        <!-- Optional Live NX Toggle for Scenario 3 -->
        ${isNxScenario ? `
          <div style="background:var(--bg-input);padding:0.5rem 0.75rem;border-radius:var(--radius-md);border:1px solid var(--border-color);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0.5rem;">
            <span style="font-size:0.8rem;color:var(--text-secondary);">
              <strong>NX Protection Bit:</strong> ${this.app.nxEnabled ? '<span style="color:#34d399;">ENABLED (Exploit Trapped)</span>' : '<span style="color:#f87171;">DISABLED (Vulnerable Legacy Mode)</span>'}
            </span>
            <button id="btn-toggle-scenario-nx" class="btn btn-secondary btn-sm">
              Toggle NX (${this.app.nxEnabled ? 'Turn OFF' : 'Turn ON'})
            </button>
          </div>
        ` : ''}

        <!-- Scenario Context & Narration Display Box -->
        <div style="background:var(--bg-surface-elevated);border:1px solid var(--border-color);border-radius:var(--radius-md);padding:0.85rem;display:flex;flex-direction:column;gap:0.5rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border-color);padding-bottom:0.4rem;">
            <strong style="color:var(--text-primary);font-size:0.9rem;">${currentScenario.title}</strong>
            <span class="badge badge-info">${currentScenario.tag}</span>
          </div>

          <div style="font-size:0.8rem;color:var(--text-secondary);line-height:1.4;">
            <strong>Bug / Attack Concept:</strong> ${currentScenario.description}
          </div>

          <!-- Live Step Narration Stream -->
          <div id="scenario-narration-stream" style="background:var(--bg-input);border-left:3px solid var(--accent-blue);padding:0.65rem 0.75rem;border-radius:var(--radius-sm);font-size:0.825rem;color:var(--text-primary);min-height:55px;display:flex;align-items:center;">
            <em>Click "Run Demonstration" above to launch this narrated attack walkthrough.</em>
          </div>

          <!-- Viva Insight Callout -->
          <div style="font-size:0.75rem;color:var(--text-muted);background:rgba(255,255,255,0.02);padding:0.4rem 0.6rem;border-radius:var(--radius-sm);">
            💡 <strong>Viva Focus (${currentScenario.vivaTopic}):</strong> ${currentScenario.explanation}
          </div>
        </div>

      </div>
    `;

    this.bindEvents();
  }

  bindEvents() {
    const select = this.container.querySelector('#select-scenario');
    if (select) {
      select.addEventListener('change', (e) => {
        this.currentScenarioId = e.target.value;
        this.render();
      });
    }

    const btnRun = this.container.querySelector('#btn-run-scenario');
    if (btnRun) {
      btnRun.addEventListener('click', () => {
        this.runCurrentScenario();
      });
    }

    const btnToggleNx = this.container.querySelector('#btn-toggle-scenario-nx');
    if (btnToggleNx) {
      btnToggleNx.addEventListener('click', () => {
        this.app.nxEnabled = !this.app.nxEnabled;
        this.app.mmu.nxEnabled = this.app.nxEnabled;
        const toggleNx = document.getElementById('toggle-nx');
        if (toggleNx) toggleNx.checked = this.app.nxEnabled;
        this.render();
      });
    }
  }

  /**
   * Executes the selected scenario with timed narration steps
   */
  async runCurrentScenario() {
    const scenario = SCENARIO_DEFINITIONS.find(s => s.id === this.currentScenarioId);
    if (!scenario || this.isRunning) return;

    this.isRunning = true;
    this.render();

    const streamEl = this.container.querySelector('#scenario-narration-stream');
    const steps = scenario.run(this.app);

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (streamEl) {
        streamEl.innerHTML = `
          <div>
            <span class="badge badge-info" style="margin-bottom:0.25rem;">Step ${i + 1} of ${steps.length}</span><br>
            <strong>${step.narration}</strong>
          </div>
        `;
      }

      // Execute action in the simulator
      step.action();

      // Wait between actions for user to observe translation & memory map animation
      if (i < steps.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 1800));
      }
    }

    // Finished
    await new Promise(resolve => setTimeout(resolve, 800));
    if (streamEl) {
      streamEl.innerHTML = `
        <div style="color:#6ee7b7;">
          <span class="badge badge-success">✓ SCENARIO COMPLETE</span><br>
          <strong>Demonstration finished.</strong> Check the translation pipeline and access log above for the hardware and OS verdict.
        </div>
      `;
    }

    this.isRunning = false;
    const btnRun = this.container.querySelector('#btn-run-scenario');
    if (btnRun) {
      btnRun.removeAttribute('disabled');
      btnRun.textContent = '▶ Run Demonstration';
    }
  }
}
