/**
 * @file cli.test.js
 * @description Comprehensive unit and integration test suite for the Memory Protection Simulator CLI.
 * Runs with standard Node.js test assert runner: `node tests/cli.test.js`.
 */

import assert from 'node:assert/strict';
import {
  tokenize,
  parseAddress,
  parsePermissions,
  parseAccessType,
  parsePositiveInt,
  levenshteinDistance,
  findClosestCommand
} from '../cli/parser.js';
import {
  stripAnsi,
  padVisible,
  renderConfig,
  renderHelp,
  renderAccessShort,
  renderTrace,
  renderProcessList,
  renderPageTable,
  renderSegmentTable,
  renderMemoryMap,
  renderTlb,
  renderStats,
  renderLog
} from '../cli/render.js';
import { Session } from '../cli/session.js';
import { COMMANDS, dispatchCommand } from '../cli/commands.js';
import { createCompleter } from '../cli/repl.js';

let totalTests = 0;
let passedTests = 0;

async function runTests() {
  console.log('======================================================');
  console.log('   MEMORY PROTECTION SIMULATOR - CLI UNIT TESTS');
  console.log('======================================================\n');

  function test(name, fn) {
    totalTests++;
    try {
      fn();
      console.log(`  ✓ ${name}`);
      passedTests++;
    } catch (err) {
      console.error(`  ✗ ${name}`);
      console.error(`    ${err.message}`);
      throw err;
    }
  }

  async function asyncTest(name, fn) {
    totalTests++;
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passedTests++;
    } catch (err) {
      console.error(`  ✗ ${name}`);
      console.error(`    ${err.message}`);
      throw err;
    }
  }

  // -----------------------------------------------------------------------------
  // SUITE 1: CLI Parser & Tokenizer
  // -----------------------------------------------------------------------------
  console.log('SUITE 1: Tokenizer & Address/Permission Parsers');

  test('tokenize: splits whitespace and handles quotes', () => {
    assert.deepEqual(tokenize('create editor 4'), ['create', 'editor', '4']);
    assert.deepEqual(tokenize('  read   1   0x1000  '), ['read', '1', '0x1000']);
    assert.deepEqual(tokenize('create "My Web Browser" 4'), ['create', 'My Web Browser', '4']);
    assert.deepEqual(tokenize("create 'Text Editor' 4"), ['create', 'Text Editor', '4']);
    assert.deepEqual(tokenize(''), []);
    assert.deepEqual(tokenize('   '), []);
  });

  test('parseAddress: parses hexadecimal, decimal, and flags invalid inputs', () => {
    // Hex
    assert.deepEqual(parseAddress('0x1000'), { ok: true, value: 4096, isHex: true });
    assert.deepEqual(parseAddress('0x1A2B'), { ok: true, value: 6699, isHex: true });
    assert.deepEqual(parseAddress('0X400'), { ok: true, value: 1024, isHex: true });
    assert.deepEqual(parseAddress('0x0'), { ok: true, value: 0, isHex: true });

    // Decimal
    assert.deepEqual(parseAddress('6699'), { ok: true, value: 6699, isHex: false });
    assert.deepEqual(parseAddress('0'), { ok: true, value: 0, isHex: false });
    assert.deepEqual(parseAddress('4096'), { ok: true, value: 4096, isHex: false });

    // Invalid
    assert.equal(parseAddress('0xZZZ').ok, false);
    assert.equal(parseAddress('-10').ok, false);
    assert.equal(parseAddress('hello').ok, false);
    assert.equal(parseAddress('').ok, false);
  });

  test('parsePermissions: validates 3-character permission strings', () => {
    // Valid masks
    assert.deepEqual(parsePermissions('rwx'), { ok: true, read: true, write: true, execute: true, mask: 'rwx' });
    assert.deepEqual(parsePermissions('r-x'), { ok: true, read: true, write: false, execute: true, mask: 'r-x' });
    assert.deepEqual(parsePermissions('rw-'), { ok: true, read: true, write: true, execute: false, mask: 'rw-' });
    assert.deepEqual(parsePermissions('r--'), { ok: true, read: true, write: false, execute: false, mask: 'r--' });
    assert.deepEqual(parsePermissions('---'), { ok: true, read: false, write: false, execute: false, mask: '---' });
    assert.deepEqual(parsePermissions('--x'), { ok: true, read: false, write: false, execute: true, mask: '--x' });

    // Case insensitivity
    assert.deepEqual(parsePermissions('RWX'), { ok: true, read: true, write: true, execute: true, mask: 'rwx' });
    assert.deepEqual(parsePermissions('R-X'), { ok: true, read: true, write: false, execute: true, mask: 'r-x' });

    // Invalid masks
    assert.equal(parsePermissions('rx').ok, false);
    assert.equal(parsePermissions('rwxr').ok, false);
    assert.equal(parsePermissions('abc').ok, false);
    assert.equal(parsePermissions('r-z').ok, false);
    assert.equal(parsePermissions('').ok, false);
  });

  test('parseAccessType: handles r/w/x shortcuts and full keywords', () => {
    assert.equal(parseAccessType('r'), 'READ');
    assert.equal(parseAccessType('R'), 'READ');
    assert.equal(parseAccessType('read'), 'READ');
    assert.equal(parseAccessType('READ'), 'READ');

    assert.equal(parseAccessType('w'), 'WRITE');
    assert.equal(parseAccessType('W'), 'WRITE');
    assert.equal(parseAccessType('write'), 'WRITE');

    assert.equal(parseAccessType('x'), 'EXECUTE');
    assert.equal(parseAccessType('X'), 'EXECUTE');
    assert.equal(parseAccessType('exec'), 'EXECUTE');
    assert.equal(parseAccessType('execute'), 'EXECUTE');

    assert.equal(parseAccessType('invalid'), null);
    assert.equal(parseAccessType(''), null);
  });

  test('parsePositiveInt: checks numeric bounds', () => {
    assert.deepEqual(parsePositiveInt('5'), { ok: true, value: 5 });
    assert.deepEqual(parsePositiveInt('0', 0), { ok: true, value: 0 });
    assert.deepEqual(parsePositiveInt('16', 1, 64), { ok: true, value: 16 });

    // Out of bounds
    assert.equal(parsePositiveInt('0', 1).ok, false);
    assert.equal(parsePositiveInt('100', 1, 64).ok, false);
    assert.equal(parsePositiveInt('-4').ok, false);
    assert.equal(parsePositiveInt('abc').ok, false);
  });

  test('Levenshtein distance & command suggestions (did you mean)', () => {
    assert.equal(levenshteinDistance('confit', 'config'), 1);
    assert.equal(levenshteinDistance('hel', 'help'), 1);
    assert.equal(levenshteinDistance('trace', 'tract'), 1);
    assert.equal(levenshteinDistance('create', 'crate'), 1);

    const validCmds = ['help', 'config', 'reset', 'create', 'kill', 'ps', 'read', 'write', 'trace'];
    assert.equal(findClosestCommand('confit', validCmds, 2), 'config');
    assert.equal(findClosestCommand('crate', validCmds, 2), 'create');
    assert.equal(findClosestCommand('hlp', validCmds, 2), 'help');
    assert.equal(findClosestCommand('zzzzzz', validCmds, 2), null);
  });

  console.log('');

  // -----------------------------------------------------------------------------
  // SUITE 2: ASCII Rendering & Table Formatting
  // -----------------------------------------------------------------------------
  console.log('SUITE 2: ASCII Table & Visual Output Formatting');

  test('stripAnsi: removes all ANSI escape sequences', () => {
    const colored = '\x1b[32m[OK]\x1b[0m \x1b[1mText\x1b[0m';
    assert.equal(stripAnsi(colored), '[OK] Text');
    assert.equal(stripAnsi('plain string'), 'plain string');
  });

  test('padVisible: maintains exact character column width despite ANSI color codes', () => {
    const colored = '\x1b[32m[OK]\x1b[0m'; // 4 visible chars + escape codes
    const plain = '[OK]';

    const paddedColored = padVisible(colored, 10);
    const paddedPlain = padVisible(plain, 10);

    assert.equal(stripAnsi(paddedColored).length, 10);
    assert.equal(paddedPlain.length, 10);
    assert.equal(stripAnsi(paddedColored), paddedPlain);
  });

  test('renderConfig: formats configuration table with and without color', () => {
    const config = {
      mode: 'PAGING',
      pageSize: 4096,
      frames: 16,
      tlb: true,
      tlbSize: 4,
      tlbPolicy: 'LRU',
      tlbTime: 10,
      memTime: 100,
      replace: 'LRU',
      nx: true
    };

    const outputPlain = renderConfig(config, false);
    assert.match(outputPlain, /Mode:\s+PAGING/);
    assert.match(outputPlain, /Page Size:\s+4096 bytes/);
    assert.match(outputPlain, /Physical Frames:\s+16/);
    assert.match(outputPlain, /TLB Cache:\s+ENABLED/);
    assert.match(outputPlain, /NX Bit \(No-Exec\):\s+ENFORCED/);
    assert.equal(stripAnsi(outputPlain), outputPlain, 'Plain output contains no ANSI codes');
  });

  test('renderTrace: outputs 9-stage ASCII box table with correct borders and icons', () => {
    const sampleResult = {
      pid: 1,
      accessType: 'WRITE',
      virtualAddress: 0x2004,
      success: false,
      fault: { type: 'PROTECTION_VIOLATION', message: 'write to read-only page' },
      osAction: 'SIGSEGV sent, process 1 terminated, 3 frames freed',
      steps: [
        { step: 1, name: 'SPLIT_ADDRESS', description: 'Split address', result: 'pass', data: { vpn: 2, offset: 4 } },
        { step: 2, name: 'BOUNDS_CHECK', description: 'Bounds check', result: 'pass', data: { vpn: 2, limit: 6 } },
        { step: 3, name: 'TLB_LOOKUP', description: 'TLB miss', result: 'info', data: {} },
        { step: 4, name: 'VALID_CHECK', description: 'Page valid', result: 'pass', data: { frame: 3 } },
        { step: 5, name: 'PRESENT_CHECK', description: 'Page present', result: 'pass', data: {} },
        { step: 6, name: 'PRIVILEGE_CHECK', description: 'User mode', result: 'pass', data: { userBit: true } },
        { step: 7, name: 'PERMISSION_CHECK', description: 'Denied write', result: 'fail', data: { permissions: 'r-x' } }
      ]
    };

    const traceOutput = renderTrace(sampleResult, 'editor', false);
    assert.match(traceOutput, /ACCESS\s+pid=1 \(editor\)\s+WRITE\s+vaddr=0x2004/);
    assert.match(traceOutput, /┌────┬────────────────────────────────────────────┬────────┐/);
    assert.match(traceOutput, /│ #  │ Step\s+│ Result │/);
    assert.match(traceOutput, /│ 1  │ Split: page=2, offset=4 \(page size 4096\)\s+│\s+✔\s+│/);
    assert.match(traceOutput, /│ 7  │ Permission: need W, page has r-x\s+│\s+✘\s+│/);
    assert.match(traceOutput, /└────┴────────────────────────────────────────────┴────────┘/);
    assert.match(traceOutput, /\[DENIED\] PROTECTION_VIOLATION - write to read-only page/);
    assert.match(traceOutput, /OS action: SIGSEGV sent, process 1 terminated, 3 frames freed/);
  });

  test('renderStats: produces ASCII horizontal bar chart for fault distribution', () => {
    const faultStats = {
      totalAccesses: 10,
      successfulAccesses: 6,
      totalFaults: 4,
      terminatedProcesses: 1,
      faultCounts: {
        OUT_OF_BOUNDS: 1,
        INVALID_PAGE: 1,
        PAGE_FAULT: 0,
        PROTECTION_VIOLATION: 2,
        PRIVILEGE_VIOLATION: 0,
        SEGMENT_LIMIT: 0
      }
    };
    const tlbStats = {
      hits: 5,
      misses: 5,
      totalLookups: 10,
      hitRatio: 50,
      effectiveAccessTime: 160
    };
    const memStats = {
      totalFrames: 16,
      freeFrames: 10,
      usedFrames: 6,
      kernelFrames: 2,
      userFrames: 4,
      utilizationPct: 37.5
    };

    const statsOutput = renderStats(faultStats, tlbStats, memStats, false);
    assert.match(statsOutput, /Faults by type/);
    assert.match(statsOutput, /PROTECTION_VIOLATION\s+██████████\s+2/);
    assert.match(statsOutput, /TLB: hits=5 misses=5 hit ratio=50%\s+EAT=160ns/);
    assert.match(statsOutput, /RAM Utilization: 6\/16 frames \(37.5%\)/);
  });

  console.log('');

  // -----------------------------------------------------------------------------
  // SUITE 3: CLI Session & Command Handlers
  // -----------------------------------------------------------------------------
  console.log('SUITE 3: Session State & Command Dispatch');

  await asyncTest('dispatchCommand: creates process, inspects page table and frames', async () => {
    const session = new Session({ frames: 16, pageSize: 4096, color: false });

    // Create process
    const createRes = await dispatchCommand(session, 'create editor 4');
    assert.equal(createRes.ok, true);
    assert.match(createRes.text, /Created process 'editor' with PID 1/);

    // Verify ps
    const psRes = await dispatchCommand(session, 'ps');
    assert.equal(psRes.ok, true);
    assert.match(psRes.text, /editor/);
    assert.match(psRes.text, /Running/);

    // Verify pt
    const ptRes = await dispatchCommand(session, 'pt 1');
    assert.equal(ptRes.ok, true);
    assert.match(ptRes.text, /Page table of PID 1 \(editor\)/);
    assert.match(ptRes.text, /r - x/); // Code page
    assert.match(ptRes.text, /r w -/); // Data page

    // Verify mem
    const memRes = await dispatchCommand(session, 'mem');
    assert.equal(memRes.ok, true);
    assert.match(memRes.text, /Owner:\s+K\s+K\s+1\s+1\s+1\s+1/);
  });

  await asyncTest('dispatchCommand: executes allowed read and TLB caching', async () => {
    const session = new Session({ frames: 16, pageSize: 4096, color: false });
    await dispatchCommand(session, 'create editor 4');

    // Read code page 1 at offset 0x10 -> TLB Miss
    const read1 = await dispatchCommand(session, 'read 1 0x1010');
    assert.equal(read1.ok, true);
    assert.match(read1.text, /\[OK\] pid=1 READ 0x1010/);
    assert.match(read1.text, /TLB: MISS/);

    // Read code page 1 again -> TLB Hit!
    const read2 = await dispatchCommand(session, 'read 1 0x1010');
    assert.equal(read2.ok, true);
    assert.match(read2.text, /\[OK\] pid=1 READ 0x1010/);
    assert.match(read2.text, /TLB: HIT/);
  });

  await asyncTest('dispatchCommand: denied write to code segment terminates process and frees frames', async () => {
    const session = new Session({ frames: 16, pageSize: 4096, color: false });
    await dispatchCommand(session, 'create editor 4');

    // Page 1 is code (R-X)
    const writeRes = await dispatchCommand(session, 'write 1 0x1000');
    assert.equal(writeRes.ok, true); // Simulated OS denial is not a CLI syntax failure
    assert.match(writeRes.text, /\[DENIED\] pid=1 WRITE 0x1000 -> PROTECTION_VIOLATION/);
    assert.match(writeRes.text, /OS action: SIGSEGV/);

    // Verify process state is Terminated
    const psRes = await dispatchCommand(session, 'ps');
    assert.match(psRes.text, /Terminated/);

    // Verify frames were reclaimed
    const memRes = await dispatchCommand(session, 'mem');
    assert.match(memRes.text, /used: 2\/16/); // Only kernel frames remain
  });

  await asyncTest('dispatchCommand: unknown command gives distance <= 2 suggestions and code 2', async () => {
    const session = new Session({ color: false });
    const res = await dispatchCommand(session, 'confit');
    assert.equal(res.ok, false);
    assert.equal(res.code, 2);
    assert.match(res.text, /Unknown command 'confit'\. Type 'help'\. Did you mean 'config'\?/);
  });

  await asyncTest('dispatchCommand: fork with Copy-On-Write sharing and write duplication', async () => {
    const session = new Session({ frames: 16, pageSize: 4096, color: false });
    await dispatchCommand(session, 'create parent 4');
    const forkRes = await dispatchCommand(session, 'fork 1');
    assert.equal(forkRes.ok, true);
    assert.match(forkRes.text, /Forked PID 1 -> Created Child PID 2/);

    // Child writes to shared page 2 -> triggers Copy-On-Write
    const writeRes = await dispatchCommand(session, 'write 2 0x2000');
    assert.equal(writeRes.ok, true);
    assert.match(writeRes.text, /\[OK\] pid=2 WRITE 0x2000/);

    // Inspect page table to confirm COW duplication
    const ptRes = await dispatchCommand(session, 'pt 2');
    assert.match(ptRes.text, /r w -/); // Restored write perms on private frame
  });

  await asyncTest('dispatchCommand: segmentation mode bounds checking and permissions', async () => {
    const session = new Session({ frames: 16, pageSize: 4096, color: false });
    await dispatchCommand(session, 'config set mode segmentation');
    await dispatchCommand(session, 'create seg_proc 4');

    // Valid read from code segment (0x0100)
    const readRes = await dispatchCommand(session, 'read 1 0x0100');
    assert.equal(readRes.ok, true);
    assert.match(readRes.text, /\[OK\] pid=1 READ 0x0100 -> segment 'code'/);

    // Illegal write to code segment (R-X)
    const writeRes = await dispatchCommand(session, 'write 1 0x0100');
    assert.equal(writeRes.ok, true);
    assert.match(writeRes.text, /\[DENIED\] pid=1 WRITE 0x0100 -> PROTECTION_VIOLATION/);
  });

  console.log('');

  // -----------------------------------------------------------------------------
  // SUITE 4: Tab-Completion & REPL Helpers
  // -----------------------------------------------------------------------------
  console.log('SUITE 4: Tab-Completion & Interactive REPL');

  test('createCompleter: auto-completes commands, subcommands, and active PIDs', () => {
    const session = new Session({ color: false });
    session.createProcess('alpha', 2);
    session.createProcess('beta', 2);

    const completer = createCompleter(session);

    // Top level completion
    assert.deepEqual(completer('cr'), [['create'], 'cr']);
    assert.deepEqual(completer('tra'), [['trace'], 'tra']);

    // Subcommand completion for 'config set '
    const [cfgHits] = completer('config set ');
    assert.ok(cfgHits.includes('frames'));
    assert.ok(cfgHits.includes('pagesize'));
    assert.ok(cfgHits.includes('mode'));

    // Active PID completion for 'kill '
    const [pidHits] = completer('kill ');
    assert.ok(pidHits.includes('1'));
    assert.ok(pidHits.includes('2'));
  });

  console.log('\n======================================================');
  console.log(` ALL CLI TESTS PASSED: ${passedTests} / ${totalTests} tests succeeded!`);
  console.log('======================================================\n');
}

runTests().catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
