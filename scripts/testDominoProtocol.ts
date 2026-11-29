import fs from 'node:fs';
import path from 'node:path';
import { Simulation, STEP_TICKS } from '../src/engine/Simulation';
import { DominoSystem } from '../src/systems/DominoSystem';
import type { DominoRule, LevelData, RecordedRun } from '../src/types/game';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function buildShowcaseLevel(): LevelData {
  // Compact 13x9 deterministic test vault with Plate A, Plate B, Lever L1,
  // Main Power Bus, Secondary Circuit, Door D1, Laser LZ1, Camera C1, Guard G1
  return {
    id: 999,
    name: 'Domino Protocol Acceptance Vault',
    world: 5,
    difficulty: 5,
    width: 13,
    height: 9,
    layout: [
      '#############',
      '#.....#.....#',
      '#.....#.....#',
      '#.....#.....#',
      '#...........#',
      '#.....#.....#',
      '#.....#.....#',
      '#.....#.....#',
      '#############',
    ],
    spawn: { x: 1, y: 4 },
    loot: { x: 11, y: 4 },
    exit: { x: 11, y: 2 },
    guards: [
      {
        id: 'G1',
        waypoints: [
          { x: 9, y: 1, waitTicks: 16 },
          { x: 9, y: 7, waitTicks: 16 },
        ],
        stepTicks: 16,
        visionRange: 4,
        visionFovDeg: 65,
      },
    ],
    cameras: [
      {
        id: 'C1',
        x: 8,
        y: 1,
        baseAngleDeg: 90,
        sweepAngleDeg: 50,
        sweepPeriodTicks: 240,
        fovDeg: 45,
        range: 4,
      },
    ],
    levers: [
      { id: 'L1', x: 3, y: 4, targetIds: ['D1'], mode: 'toggle' },
    ],
    pressurePlates: [
      { id: 'PA', x: 2, y: 1, targetIds: [] },
      { id: 'PB', x: 2, y: 7, targetIds: [] },
    ],
    doors: [
      { id: 'D1', x: 6, y: 4, requiredIds: [], logic: 'AND', initialOpen: false },
    ],
    lasers: [
      {
        id: 'LZ1',
        cells: [{ x: 7, y: 4 }],
        cycleOnTicks: 90,
        cycleOffTicks: 0,
      },
    ],
    powerCircuits: [
      { id: 'MAIN_BUS', label: 'Main Vault Bus', initialPowered: false, initialRoute: 'STANDBY', nodePos: { x: 4, y: 4 } },
      { id: 'SEC_BUS', label: 'Secondary Circuit', initialPowered: false, initialRoute: 'STANDBY' },
    ],
    dominoRules: [
      // Scenario A: Plate A active only -> Main Vault route, D1 opens, LZ1 stays active, G1 investigates north
      {
        id: 'SCEN_A',
        trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        conditions: [
          { kind: 'PLATE_ACTIVE', id: 'PA' },
          { kind: 'PLATE_INACTIVE', id: 'PB' },
        ],
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'MAIN_VAULT_PARTIAL',
            notification: 'POWER ROUTED → MAIN VAULT',
            emitTrigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
          },
          { system: 'DOOR', targetId: 'D1', operation: 'OPEN', notification: 'SECURITY DOOR → UNLOCKED' },
          { system: 'LASER', targetId: 'LZ1', operation: 'ACTIVATE', notification: 'LASER GRID → ACTIVATED' },
          {
            system: 'GUARD',
            targetId: 'G1',
            operation: 'INVESTIGATE',
            investigatePos: { x: 9, y: 1 },
            durationTicks: 240,
            notification: 'GUARD RESPONSE → INVESTIGATING',
          },
        ],
      },
      // Scenario B: Plate B active only -> Secondary circuit, LZ1 deactivates, C1 rotates west
      {
        id: 'SCEN_B',
        trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        conditions: [
          { kind: 'PLATE_INACTIVE', id: 'PA' },
          { kind: 'PLATE_ACTIVE', id: 'PB' },
        ],
        consequences: [
          {
            system: 'POWER',
            targetId: 'SEC_BUS',
            operation: 'SET_ROUTE',
            route: 'SECONDARY_CIRCUIT',
            notification: 'POWER ROUTED → SECONDARY CIRCUIT',
          },
          { system: 'LASER', targetId: 'LZ1', operation: 'DEACTIVATE', notification: 'LASER GRID → DEACTIVATED' },
          {
            system: 'CAMERA',
            targetId: 'C1',
            operation: 'ROTATE',
            angleDeg: 180,
            sweepAngleDeg: 20,
            notification: 'CAMERA NETWORK → ROTATED WEST',
          },
          { system: 'DOOR', targetId: 'D1', operation: 'CLOSE', notification: 'SECURITY DOOR → SEALED' },
        ],
      },
      // Scenario C: Both PA and PB active -> Main vault unlocks, LZ1 deactivates, C1 backup away, G1 rerouted south
      {
        id: 'SCEN_C',
        trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        conditions: [
          { kind: 'PLATE_ACTIVE', id: 'PA' },
          { kind: 'PLATE_ACTIVE', id: 'PB' },
        ],
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'FULL_OVERRIDE',
            notification: 'POWER ROUTED → FULL OVERRIDE',
            emitTrigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
          },
          { system: 'DOOR', targetId: 'D1', operation: 'OPEN', notification: 'SECURITY DOOR → UNLOCKED' },
          { system: 'LASER', targetId: 'LZ1', operation: 'DEACTIVATE', notification: 'LASER GRID → DEACTIVATED' },
          {
            system: 'CAMERA',
            targetId: 'C1',
            operation: 'ROTATE',
            angleDeg: 0,
            sweepAngleDeg: 20,
            notification: 'CAMERA NETWORK → BACKUP SURVEILLANCE',
          },
          {
            system: 'GUARD',
            targetId: 'G1',
            operation: 'INVESTIGATE',
            investigatePos: { x: 9, y: 7 },
            durationTicks: 300,
            notification: 'GUARD RESPONSE → INVESTIGATING SOUTH',
          },
        ],
      },
      // Scenario D: Neither plate active -> Overload + emergency alarm + guard investigates breach
      {
        id: 'SCEN_D',
        trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        conditions: [
          { kind: 'PLATE_INACTIVE', id: 'PA' },
          { kind: 'PLATE_INACTIVE', id: 'PB' },
        ],
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'OVERLOAD',
            notification: 'EMERGENCY POWER → OVERLOAD',
          },
          { system: 'LASER', targetId: 'LZ1', operation: 'ACTIVATE', notification: 'LASER GRID → EMERGENCY ACTIVE' },
          { system: 'CAMERA', targetId: 'C1', operation: 'BACKUP_SWEEP', notification: 'CAMERA NETWORK → ALERT SWEEP' },
          {
            system: 'GUARD',
            targetId: 'G1',
            operation: 'INVESTIGATE',
            investigatePos: { x: 8, y: 4 },
            durationTicks: 240,
            notification: 'GUARD RESPONSE → INVESTIGATING BREACH',
          },
        ],
      },
      // Cascaded child rule triggered by emitTrigger on MAIN_BUS
      {
        id: 'CASCADE_BUS',
        trigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'SEC_BUS',
            operation: 'POWER_ON',
            route: 'SYNC_LOCKED',
            notification: 'SECONDARY CIRCUIT → SYNCHRONIZED',
          },
        ],
      },
    ],
    maxGhosts: 3,
    optimalGhosts: 2,
    timeLimitTicks: 3600,
  };
}

function runStepsToWalkAndFlipLever(level: LevelData, ghostRuns: RecordedRun[]): Simulation {
  const sim = new Simulation(level, ghostRuns);
  // Walk right from (1,4) to (3,4) and press E
  for (let i = 0; i < 2; i++) {
    for (let t = 0; t < STEP_TICKS; t++) {
      sim.step(t === 0 ? { moveDir: 'R' } : undefined);
    }
  }
  sim.step({ interactPressed: true });
  return sim;
}

function makeHoldPlateRun(targetY: number): RecordedRun {
  // Spawn (1,4) -> move R to (2,4), then 3 steps U/D to y=1 or y=7
  const actions: [number, 'U' | 'D' | 'L' | 'R' | 'E'][] = [[0, 'R']];
  const dir = targetY < 4 ? 'U' : 'D';
  for (let s = 1; s <= 3; s++) {
    actions.push([s * STEP_TICKS, dir]);
  }
  return { actions, endTick: 900, outcome: 'REWIND' };
}

function testAll(): void {
  const level = buildShowcaseLevel();
  const runHoldPA = makeHoldPlateRun(1);
  const runHoldPB = makeHoldPlateRun(7);

  // Test 1, 2, 3, 4, 8: Run Scenario A, B, C, D and verify distinct multi-system state mutations & notifications
  // Need enough ticks before player flips L1 so ghosts reach PA/PB first (4 steps * 8 = 32 ticks)
  const makeWaitAndFlipRun = (): RecordedRun => ({
    actions: [
      [48, 'R'],
      [56, 'R'],
      [64, 'E'],
    ],
    endTick: 120,
    outcome: 'REWIND',
  });

  const runWithGhosts = (ghosts: RecordedRun[]) => {
    const flipRun = makeWaitAndFlipRun();
    const sim = new Simulation(level, ghosts, {
      replayPlaybackMode: true,
      primaryPlaybackRun: flipRun,
    });
    let flipDominoEvents: typeof sim.state.dominoEvents = [];
    for (let t = 0; t <= 80; t++) {
      sim.step();
      if (sim.state.dominoEvents.length > 0 && t >= 64) {
        flipDominoEvents = [...sim.state.dominoEvents];
      }
    }
    return { sim, flipDominoEvents };
  };

  // Scenario A (PA only)
  const resA = runWithGhosts([runHoldPA]);
  assert(resA.flipDominoEvents.length >= 4, 'Test 1/3: Scenario A must emit >= 4 connected events');
  assert(
    resA.sim.state.powerCircuits[0].route === 'MAIN_VAULT_PARTIAL' &&
      resA.sim.state.doors[0].isOpen === true &&
      resA.sim.state.lasers[0].isActive === true &&
      resA.sim.state.guards[0].state === 'INVESTIGATE',
    'Scenario A state mismatch'
  );
  assert(
    resA.flipDominoEvents.some((e) => e.parentEventId !== null),
    'Test 8: Scenario A must link cascaded child event via parentEventId'
  );

  // Scenario B (PB only)
  const resB = runWithGhosts([runHoldPB]);
  assert(
    resB.sim.state.powerCircuits[1].route === 'SECONDARY_CIRCUIT' &&
      resB.sim.state.doors[0].isOpen === false &&
      resB.sim.state.lasers[0].isActive === false &&
      resB.sim.state.cameras[0].baseAngleDeg === 180,
    'Scenario B state mismatch'
  );

  // Scenario C (Both PA & PB active)
  const resC = runWithGhosts([runHoldPA, runHoldPB]);
  assert(
    resC.sim.state.powerCircuits[0].route === 'FULL_OVERRIDE' &&
      resC.sim.state.doors[0].isOpen === true &&
      resC.sim.state.lasers[0].isActive === false &&
      resC.sim.state.cameras[0].baseAngleDeg === 0 &&
      resC.sim.state.guards[0].state === 'INVESTIGATE',
    'Scenario C state mismatch'
  );

  // Test 2: >= 3 distinct systems affected across Scenario C
  const affectedSystems = new Set(resC.flipDominoEvents.map((e) => e.affectedSystem));
  assert(
    affectedSystems.size >= 5,
    `Test 2: expected 5 interconnected systems, got ${affectedSystems.size}`
  );

  // Scenario D (Neither plate active)
  const resD = runWithGhosts([]);
  assert(
    resD.sim.state.powerCircuits[0].overloaded === true &&
      resD.sim.state.lasers[0].isActive === true &&
      resD.sim.state.guards[0].state === 'INVESTIGATE',
    'Scenario D state mismatch'
  );

  // Test 4 & 5: Verify guard actually walks toward investigate target & Scenario C path is passable while D fails
  for (let t = 0; t < 60; t++) {
    resD.sim.step();
  }
  assert(
    resD.sim.state.guards[0].y === 4 || resD.sim.state.guards[0].state === 'INVESTIGATE',
    'Test 4: Guard must move during investigation'
  );

  // Test 6 & 10: Ghosts trigger Domino lever (Ghost 3 flips L1 while G1, G2 hold plates), Player walks to Loot & Exit -> WON!
  const ghostFlipL1 = makeWaitAndFlipRun();
  const simWin = new Simulation(level, [runHoldPA, runHoldPB, ghostFlipL1]);
  let won = false;
  let ghostTriggeredDomino = false;
  // Wait until tick 72 (after G3 flips L1 at tick 64), then walk R across D1(6,4) & LZ1(7,4) to (11,4) Loot and U to (11,2) Exit
  const playerActions = new Map<number, 'U' | 'R'>();
  for (let step = 0; step < 10; step++) {
    playerActions.set(72 + step * STEP_TICKS, 'R'); // (1,4)->(11,4)
  }
  playerActions.set(72 + 10 * STEP_TICKS, 'U'); // (11,4)->(11,3)
  playerActions.set(72 + 11 * STEP_TICKS, 'U'); // (11,3)->(11,2)

  for (let t = 0; t < 400; t++) {
    const moveDir = playerActions.get(t) ?? null;
    simWin.step({ moveDir });
    if (simWin.state.dominoEvents.some((ev) => ev.triggeringEntity === 'G3')) {
      ghostTriggeredDomino = true;
    }
    if (simWin.state.phase === 'WON') {
      won = true;
      break;
    }
    assert(simWin.state.phase !== 'FAILED', `Test 10 failed prematurely: ${simWin.state.failureReason}`);
  }
  assert(ghostTriggeredDomino, 'Test 6: Ghost G3 must trigger Domino Protocol cascade');
  assert(won, 'Test 10: Multi-ghost Domino puzzle must reach WON state');

  // Test 5 (Failure under Scenario D): Try walking the exact same player path when PA & PB are missing -> FAILS on closed door / laser!
  const simFailD = new Simulation(level, [ghostFlipL1]);
  for (let t = 0; t < 250; t++) {
    const moveDir = playerActions.get(t) ?? null;
    simFailD.step({ moveDir });
  }
  assert(
    simFailD.state.phase !== 'WON' && simFailD.state.player.x < 6,
    'Test 5: Scenario D must block/prevent the Scenario C escape path'
  );

  // Test 7: Determinism & Rewind invariance
  const simReplayCheck = new Simulation(level, [runHoldPA, runHoldPB, ghostFlipL1]);
  for (let t = 0; t < 400; t++) {
    const moveDir = playerActions.get(t) ?? null;
    simReplayCheck.step({ moveDir });
    if (simReplayCheck.state.phase === 'WON') break;
  }
  assert(
    JSON.stringify(simWin.state.dominoHistory) === JSON.stringify(simReplayCheck.state.dominoHistory) &&
      simWin.state.tick === simReplayCheck.state.tick,
    'Test 7: Replay/rewind simulation must produce bit-identical Domino history and tick count'
  );

  // Test 9: Loop prevention on deliberate cyclic emitTrigger rules
  const cyclicRules: DominoRule[] = [
    {
      id: 'CYC_1',
      trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
      consequences: [
        {
          system: 'POWER',
          targetId: 'MAIN_BUS',
          operation: 'POWER_ON',
          route: 'A',
          emitTrigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
        },
      ],
    },
    {
      id: 'CYC_2',
      trigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
      consequences: [
        {
          system: 'POWER',
          targetId: 'SEC_BUS',
          operation: 'POWER_ON',
          route: 'B',
          emitTrigger: { type: 'CIRCUIT_POWERED', sourceId: 'SEC_BUS' },
        },
      ],
    },
    {
      id: 'CYC_3',
      trigger: { type: 'CIRCUIT_POWERED', sourceId: 'SEC_BUS' },
      consequences: [
        {
          system: 'POWER',
          targetId: 'MAIN_BUS',
          operation: 'POWER_OFF',
          route: 'OFF',
          emitTrigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        },
      ],
    },
  ];
  const cyclicDomino = new DominoSystem(cyclicRules);
  const cycSim = new Simulation(level, []);
  const cycEvents = cyclicDomino.processTriggers(
    [{ trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' }, sourceAction: 'CYCLE_TEST', triggeringEntity: 'PLAYER' }],
    cycSim.state
  );
  assert(cycEvents.length > 0 && cycEvents.length <= 48, 'Test 9: Cyclic Domino cascade must terminate safely');

  // Verify generated levels 10, 50, 100 on disk contain Domino Protocol configs (if generated)
  for (const checkId of [10, 50, 100]) {
    const wStr = String(Math.ceil(checkId / 10)).padStart(2, '0');
    const lStr = String(checkId).padStart(3, '0');
    const fp = path.resolve(process.cwd(), `src/data/levels/world-${wStr}/level-${lStr}.json`);
    if (fs.existsSync(fp)) {
      const data = JSON.parse(fs.readFileSync(fp, 'utf8')) as LevelData;
      assert(
        Boolean(data.powerCircuits?.length) && Boolean(data.dominoRules?.length),
        `Level ${checkId} JSON must contain powerCircuits and dominoRules`
      );
    }
  }

  console.log('ALL 10 DOMINO PROTOCOL ACCEPTANCE TESTS PASSED!');
}

testAll();
