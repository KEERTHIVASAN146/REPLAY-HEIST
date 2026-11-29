import { DominoSystem } from '../systems/DominoSystem';
import { InteractionSystem, type QueuedDominoInput } from '../systems/InteractionSystem';
import { PowerNetworkSystem } from '../systems/PowerNetworkSystem';
import {
  GUARD_ALERT_PAUSE_TICKS,
  LASER_WARN_TICKS,
  SecuritySystem,
} from '../systems/SecuritySystem';
import type {
  ActionCode,
  ActorState,
  CameraState,
  Direction,
  DominoEvent,
  DoorState,
  GuardState,
  LaserState,
  LevelData,
  LeverState,
  PressurePlateState,
  RecordedAction,
  RecordedRun,
  SimulationEvent,
  SimulationState,
} from '../types/game';
import {
  directionToAngleRad,
  directionToDelta,
  isBlockedForMove,
} from './Grid';

export const STEP_TICKS = 8; // 8 ticks at 60 Hz = 133.3ms per grid step
export const STEP_MIDPOINT = 4;
export const DEFAULT_TIME_LIMIT_TICKS = 3600; // 60 seconds
export { GUARD_ALERT_PAUSE_TICKS, LASER_WARN_TICKS };

function actionToDirection(code: ActionCode): Direction | null {
  switch (code) {
    case 'U':
      return 'UP';
    case 'D':
      return 'DOWN';
    case 'L':
      return 'LEFT';
    case 'R':
      return 'RIGHT';
    default:
      return null;
  }
}

function directionToAction(dir: Direction): ActionCode {
  switch (dir) {
    case 'UP':
      return 'U';
    case 'DOWN':
      return 'D';
    case 'LEFT':
      return 'L';
    case 'RIGHT':
      return 'R';
  }
}

export class Simulation {
  public readonly level: LevelData;
  public readonly ghostRuns: RecordedRun[];
  public readonly replayPlaybackMode: boolean;
  public readonly primaryPlaybackRun: RecordedRun | null;
  public state: SimulationState;
  public currentRecording: RecordedAction[] = [];

  private readonly dominoSystem: DominoSystem;
  private pendingDominoTriggers: QueuedDominoInput[] = [];
  private ghostActionMaps: Map<number, ActionCode[]>[] = [];
  private primaryActionMap: Map<number, ActionCode[]> = new Map();

  constructor(
    level: LevelData,
    ghostRuns: RecordedRun[] = [],
    options?: { replayPlaybackMode?: boolean; primaryPlaybackRun?: RecordedRun | null }
  ) {
    this.level = level;
    this.ghostRuns = ghostRuns.slice(0, level.maxGhosts);
    this.replayPlaybackMode = options?.replayPlaybackMode ?? false;
    this.primaryPlaybackRun = options?.primaryPlaybackRun ?? null;
    this.dominoSystem = new DominoSystem(level.dominoRules ?? []);

    this.ghostActionMaps = this.ghostRuns.map((run) => this.buildActionMap(run.actions));
    if (this.primaryPlaybackRun) {
      this.primaryActionMap = this.buildActionMap(this.primaryPlaybackRun.actions);
    }

    this.state = this.createInitialState();
    this.evaluateMechanisms(true);
  }

  private buildActionMap(actions: RecordedAction[]): Map<number, ActionCode[]> {
    const map = new Map<number, ActionCode[]>();
    for (let i = 0; i < actions.length; i++) {
      const [tick, code] = actions[i];
      let list = map.get(tick);
      if (!list) {
        list = [];
        map.set(tick, list);
      }
      list.push(code);
    }
    return map;
  }

  private createActor(id: string): ActorState {
    return {
      id,
      x: this.level.spawn.x,
      y: this.level.spawn.y,
      fromX: this.level.spawn.x,
      fromY: this.level.spawn.y,
      toX: this.level.spawn.x,
      toY: this.level.spawn.y,
      moveTimer: 0,
      moveDuration: STEP_TICKS,
      facing: 'RIGHT',
      alive: true,
      derezzedAtTick: null,
      lastInteractTick: null,
    };
  }

  private createInitialState(): SimulationState {
    const guards: GuardState[] = this.level.guards.map((g) => {
      const start = g.waypoints[0] ?? { x: 1, y: 1 };
      const next = g.waypoints[1] ?? start;
      let facingRad = directionToAngleRad(g.initialFacing ?? 'RIGHT');
      if (!g.initialFacing && (next.x !== start.x || next.y !== start.y)) {
        facingRad = Math.atan2(next.y - start.y, next.x - start.x);
      }
      return {
        id: g.id,
        x: start.x,
        y: start.y,
        fromX: start.x,
        fromY: start.y,
        toX: start.x,
        toY: start.y,
        moveTimer: 0,
        moveDuration: g.stepTicks ?? 18,
        waypointIndex: 0,
        waitTimer: start.waitTicks ?? 0,
        alertTimer: 0,
        facingAngleRad: facingRad,
        visionRange: g.visionRange ?? 4,
        visionFovRad: ((g.visionFovDeg ?? 70) * Math.PI) / 180,
        state: 'PATROL',
        investigateTarget: null,
        investigateTimer: 0,
        activeWaypoints: g.waypoints.map((w) => ({ ...w })),
      };
    });

    const cameras: CameraState[] = this.level.cameras.map((c) => ({
      id: c.id,
      x: c.x,
      y: c.y,
      baseAngleDeg: c.baseAngleDeg,
      sweepAngleDeg: c.sweepAngleDeg,
      sweepPeriodTicks: c.sweepPeriodTicks,
      currentAngleRad: (c.baseAngleDeg * Math.PI) / 180,
      fovRad: (c.fovDeg * Math.PI) / 180,
      range: c.range,
      disabled: false,
      dominoDisabled: false,
    }));

    const levers: LeverState[] = this.level.levers.map((l) => ({
      id: l.id,
      x: l.x,
      y: l.y,
      active: l.initialActive ?? false,
      locked: false,
      mode: l.mode,
      timer: l.initialActive && l.mode === 'timed' ? l.durationTicks ?? 240 : 0,
      durationTicks: l.durationTicks ?? 240,
      targetIds: l.targetIds,
    }));

    const pressurePlates: PressurePlateState[] = this.level.pressurePlates.map((p) => ({
      id: p.id,
      x: p.x,
      y: p.y,
      pressed: false,
      targetIds: p.targetIds,
    }));

    const doors: DoorState[] = this.level.doors.map((d) => ({
      id: d.id,
      x: d.x,
      y: d.y,
      isOpen: d.initialOpen ?? false,
      dominoOverride: null,
      locked: false,
      requiredIds: d.requiredIds,
      logic: d.logic,
    }));

    const lasers: LaserState[] = this.level.lasers.map((l) => ({
      id: l.id,
      cells: l.cells,
      isActive: false,
      disabled: false,
      dominoOverride: null,
      cycleWarning: false,
    }));

    const ghosts: ActorState[] = this.ghostRuns.map((_, idx) =>
      this.createActor(`G${idx + 1}`)
    );

    const powerCircuits = PowerNetworkSystem.createInitialCircuits(
      this.level.powerCircuits ?? []
    );

    return {
      tick: 0,
      timeLimitTicks: this.level.timeLimitTicks || DEFAULT_TIME_LIMIT_TICKS,
      phase: 'RUNNING',
      failureReason: null,
      player: this.createActor('PLAYER'),
      ghosts,
      guards,
      cameras,
      levers,
      pressurePlates,
      doors,
      lasers,
      powerCircuits,
      lootCollected: false,
      exitUnlocked: false,
      events: [],
      dominoEvents: [],
      dominoHistory: [],
    };
  }

  public step(input?: {
    moveDir?: 'U' | 'D' | 'L' | 'R' | null;
    interactPressed?: boolean;
  }): SimulationState {
    if (this.state.phase !== 'RUNNING') {
      this.state.events = [];
      this.state.dominoEvents = [];
      return this.state;
    }

    const tick = this.state.tick;
    const events: SimulationEvent[] = [];
    this.state.events = events;
    this.state.dominoEvents = [];
    this.pendingDominoTriggers = [];

    // 1. Determine player commands for this tick
    let playerMove: Direction | null = null;
    let playerInteract = false;

    if (this.replayPlaybackMode && this.primaryPlaybackRun) {
      const codes = this.primaryActionMap.get(tick);
      if (codes) {
        for (let i = 0; i < codes.length; i++) {
          const c = codes[i];
          if (c === 'E') {
            playerInteract = true;
          } else {
            const d = actionToDirection(c);
            if (d) playerMove = d;
          }
        }
      }
    } else if (input) {
      if (input.moveDir) {
        playerMove = actionToDirection(input.moveDir);
      }
      if (input.interactPressed) {
        playerInteract = true;
      }
    }

    // 2. Advance timed levers before mechanism update
    InteractionSystem.advanceTimedLevers(this.state, events, this.pendingDominoTriggers);

    // 3. Process Ghosts (replay exact tick actions)
    for (let gIdx = 0; gIdx < this.state.ghosts.length; gIdx++) {
      const ghost = this.state.ghosts[gIdx];
      if (!ghost.alive) {
        continue;
      }
      const run = this.ghostRuns[gIdx];
      if (tick >= run.endTick && run.outcome === 'FAILED') {
        if (tick === run.endTick) {
          ghost.alive = false;
          ghost.derezzedAtTick = tick;
          events.push({ type: 'GHOST_DEREZ', x: ghost.x, y: ghost.y, actorId: ghost.id });
        }
        continue;
      }

      const codes = this.ghostActionMaps[gIdx].get(tick);
      let gMove: Direction | null = null;
      let gInteract = false;
      if (codes) {
        for (let i = 0; i < codes.length; i++) {
          const c = codes[i];
          if (c === 'E') {
            gInteract = true;
          } else {
            const d = actionToDirection(c);
            if (d) gMove = d;
          }
        }
      }

      this.advanceActor(ghost, gMove, gInteract, tick, events, true);
    }

    // 4. Process Active Player (and record only accepted/meaningful inputs at exact tick!)
    const playerResult = this.advanceActor(
      this.state.player,
      playerMove,
      playerInteract,
      tick,
      events,
      false
    );

    if (!this.replayPlaybackMode) {
      if (playerResult.movedDir) {
        this.currentRecording.push([tick, directionToAction(playerResult.movedDir)]);
      }
      if (playerResult.interacted) {
        this.currentRecording.push([tick, 'E']);
      }
    }

    // 5. Evaluate pressure plates, Domino Protocol chain reactions, doors, cameras, and lasers
    this.evaluateMechanisms(false, events);

    // 6. Advance camera sweeps
    SecuritySystem.advanceCameras(this.state, tick);

    // 7. Advance guard patrols & investigations
    SecuritySystem.advanceGuards(this.level, this.state);

    // 8. Check Loot & Exit for Active Player
    if (
      !this.state.lootCollected &&
      this.state.player.x === this.level.loot.x &&
      this.state.player.y === this.level.loot.y
    ) {
      this.state.lootCollected = true;
      this.state.exitUnlocked = true;
      events.push({ type: 'LOOT_COLLECTED', x: this.level.loot.x, y: this.level.loot.y });
      events.push({ type: 'EXIT_UNLOCKED', x: this.level.exit.x, y: this.level.exit.y });
    }

    if (
      this.state.exitUnlocked &&
      this.state.player.x === this.level.exit.x &&
      this.state.player.y === this.level.exit.y
    ) {
      this.state.phase = 'WON';
      this.state.tick = tick + 1;
      events.push({ type: 'WON', x: this.level.exit.x, y: this.level.exit.y });
      return this.state;
    }

    // 9. Check Security Detection (Guards, Cameras, Lasers)
    SecuritySystem.checkSecurity(this.level, this.state, tick, events);

    // 10. Advance tick & check time limit
    this.state.tick = tick + 1;
    if (this.state.phase === 'RUNNING' && this.state.tick >= this.state.timeLimitTicks) {
      this.state.phase = 'FAILED';
      this.state.failureReason = 'TIME_EXPIRED';
      events.push({ type: 'TIME_EXPIRED' });
    }

    return this.state;
  }

  private advanceActor(
    actor: ActorState,
    moveDir: Direction | null,
    interactPressed: boolean,
    tick: number,
    events: SimulationEvent[],
    isGhost: boolean
  ): { movedDir: Direction | null; interacted: boolean } {
    let movedDir: Direction | null = null;
    let interacted = false;

    if (interactPressed) {
      interacted = true;
      actor.lastInteractTick = tick;
      InteractionSystem.tryInteract(actor, this.state, events, this.pendingDominoTriggers);
    }

    if (actor.moveTimer > 0) {
      actor.moveTimer--;
      if (actor.moveTimer === STEP_MIDPOINT) {
        actor.x = actor.toX;
        actor.y = actor.toY;
      }
      if (actor.moveTimer === 0) {
        actor.fromX = actor.x;
        actor.fromY = actor.y;
        actor.toX = actor.x;
        actor.toY = actor.y;
      }
    }

    if (actor.moveTimer === 0 && moveDir) {
      actor.facing = moveDir;
      const { dx, dy } = directionToDelta(moveDir);
      const nx = actor.x + dx;
      const ny = actor.y + dy;
      if (!isBlockedForMove(this.level, this.state.doors, nx, ny)) {
        actor.fromX = actor.x;
        actor.fromY = actor.y;
        actor.toX = nx;
        actor.toY = ny;
        actor.moveTimer = actor.moveDuration;
        movedDir = moveDir;
        events.push({
          type: isGhost ? 'GHOST_STEP' : 'STEP',
          x: nx,
          y: ny,
          actorId: actor.id,
        });
      }
    }

    return { movedDir, interacted };
  }

  private evaluateMechanisms(silent: boolean, events?: SimulationEvent[]): void {
    const initialDoorOpen = this.state.doors.map((d) => d.isOpen);
    const initialLaserActive = this.state.lasers.map((l) => l.isActive && !l.disabled);
    const initialLaserWarning = this.state.lasers.map((l) => l.cycleWarning);

    // 1. Pressure plates
    InteractionSystem.updatePressurePlates(
      this.state,
      silent,
      events,
      this.pendingDominoTriggers
    );

    const firedRuleIdsThisTick = new Set<string>();
    const appliedOpKeysThisTick = new Set<string>();
    const allDominoEvents: DominoEvent[] = [];

    // 2. Process Domino Protocol triggers from levers / plates
    if (!silent && this.pendingDominoTriggers.length > 0) {
      const pass1 = this.dominoSystem.processTriggers(
        this.pendingDominoTriggers,
        this.state,
        firedRuleIdsThisTick,
        appliedOpKeysThisTick
      );
      allDominoEvents.push(...pass1);
      this.pendingDominoTriggers = [];
    }

    // 3. Reconcile Doors, Cameras, Lasers
    const canCascadeDoorOrLaser =
      !silent &&
      this.dominoSystem.hasRulesForTriggerTypes([
        'DOOR_OPENED',
        'DOOR_CLOSED',
        'LASER_ACTIVATED',
        'LASER_DEACTIVATED',
      ]);

    InteractionSystem.reconcileDoors(
      this.level,
      this.state,
      silent,
      initialDoorOpen,
      !canCascadeDoorOrLaser,
      events
    );
    SecuritySystem.reconcileCamerasAndLasers(
      this.level,
      this.state,
      silent,
      initialLaserWarning,
      !canCascadeDoorOrLaser,
      events
    );

    // 4. Optional pass 2 if any rules react to DOOR_OPENED / DOOR_CLOSED / LASER_ACTIVATED / LASER_DEACTIVATED
    if (canCascadeDoorOrLaser) {
      const followUp: QueuedDominoInput[] = [];
      for (let i = 0; i < this.state.doors.length; i++) {
        const d = this.state.doors[i];
        if (d.isOpen !== initialDoorOpen[i]) {
          followUp.push({
            trigger: {
              type: d.isOpen ? 'DOOR_OPENED' : 'DOOR_CLOSED',
              sourceId: d.id,
            },
            sourceAction: `DOOR_STATE:${d.id}`,
            triggeringEntity: 'SYSTEM',
          });
        }
      }
      for (let i = 0; i < this.state.lasers.length; i++) {
        const l = this.state.lasers[i];
        const activeNow = l.isActive && !l.disabled;
        if (activeNow !== initialLaserActive[i]) {
          followUp.push({
            trigger: {
              type: activeNow ? 'LASER_ACTIVATED' : 'LASER_DEACTIVATED',
              sourceId: l.id,
            },
            sourceAction: `LASER_STATE:${l.id}`,
            triggeringEntity: 'SYSTEM',
          });
        }
      }
      if (followUp.length > 0) {
        const pass2 = this.dominoSystem.processTriggers(
          followUp,
          this.state,
          firedRuleIdsThisTick,
          appliedOpKeysThisTick
        );
        allDominoEvents.push(...pass2);
      }

      InteractionSystem.reconcileDoors(
        this.level,
        this.state,
        silent,
        initialDoorOpen,
        true,
        events
      );
      SecuritySystem.reconcileCamerasAndLasers(
        this.level,
        this.state,
        silent,
        initialLaserWarning,
        true,
        events
      );
    }

    this.state.dominoEvents = allDominoEvents;
  }
}
