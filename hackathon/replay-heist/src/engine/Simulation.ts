import type {
  ActionCode,
  ActorState,
  CameraState,
  Direction,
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
  isPointInVisionCone,
} from './Grid';

export const STEP_TICKS = 8; // 8 ticks at 60 Hz = 133.3ms per grid step
export const STEP_MIDPOINT = 4;
export const DEFAULT_TIME_LIMIT_TICKS = 3600; // 60 seconds
export const LASER_WARN_TICKS = 30;
export const GUARD_ALERT_PAUSE_TICKS = 24;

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
      };
    });

    const cameras: CameraState[] = this.level.cameras.map((c) => ({
      id: c.id,
      x: c.x,
      y: c.y,
      currentAngleRad: (c.baseAngleDeg * Math.PI) / 180,
      fovRad: (c.fovDeg * Math.PI) / 180,
      range: c.range,
      disabled: false,
    }));

    const levers: LeverState[] = this.level.levers.map((l) => ({
      id: l.id,
      x: l.x,
      y: l.y,
      active: l.initialActive ?? false,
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
      requiredIds: d.requiredIds,
      logic: d.logic,
    }));

    const lasers: LaserState[] = this.level.lasers.map((l) => ({
      id: l.id,
      cells: l.cells,
      isActive: false,
      disabled: false,
      cycleWarning: false,
    }));

    const ghosts: ActorState[] = this.ghostRuns.map((_, idx) =>
      this.createActor(`G${idx + 1}`)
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
      lootCollected: false,
      exitUnlocked: false,
      events: [],
    };
  }

  public step(input?: { moveDir?: 'U' | 'D' | 'L' | 'R' | null; interactPressed?: boolean }): SimulationState {
    if (this.state.phase !== 'RUNNING') {
      this.state.events = [];
      return this.state;
    }

    const tick = this.state.tick;
    const events: SimulationEvent[] = [];
    this.state.events = events;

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
    for (let i = 0; i < this.state.levers.length; i++) {
      const lever = this.state.levers[i];
      if (lever.mode === 'timed' && lever.active) {
        lever.timer--;
        if (lever.timer <= 0) {
          lever.active = false;
          lever.timer = 0;
          events.push({ type: 'LEVER_OFF', x: lever.x, y: lever.y });
        }
      }
    }

    // 3. Process Ghosts (replay exact tick actions)
    for (let gIdx = 0; gIdx < this.state.ghosts.length; gIdx++) {
      const ghost = this.state.ghosts[gIdx];
      if (!ghost.alive) {
        continue;
      }
      const run = this.ghostRuns[gIdx];
      if (tick >= run.endTick && run.outcome === 'FAILED') {
        // If ghost run ended due to detection/timeout at endTick, derez if still alive at endTick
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

    // 5. Evaluate pressure plates, doors, cameras, and lasers
    this.evaluateMechanisms(false, events);

    // 6. Advance camera sweeps
    this.advanceCameras(tick);

    // 7. Advance guard patrols
    this.advanceGuards();

    // 8. Check Loot & Exit for Active Player
    if (!this.state.lootCollected && this.state.player.x === this.level.loot.x && this.state.player.y === this.level.loot.y) {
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
    this.checkSecurity(tick, events);

    // 10. Advance tick & check 60s time limit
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

    // Handle interaction
    if (interactPressed) {
      interacted = true;
      actor.lastInteractTick = tick;
      this.tryInteract(actor, events);
    }

    // Advance ongoing movement step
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

    // Initiate new step if idle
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

  private tryInteract(actor: ActorState, events: SimulationEvent[]): void {
    // Check current tile first, then orthogonally adjacent tiles
    for (let i = 0; i < this.state.levers.length; i++) {
      const lever = this.state.levers[i];
      const dist = Math.abs(lever.x - actor.x) + Math.abs(lever.y - actor.y);
      if (dist <= 1) {
        if (lever.mode === 'toggle') {
          lever.active = !lever.active;
          events.push({
            type: lever.active ? 'LEVER_ON' : 'LEVER_OFF',
            x: lever.x,
            y: lever.y,
            actorId: actor.id,
          });
        } else {
          lever.active = true;
          lever.timer = lever.durationTicks;
          events.push({
            type: 'LEVER_ON',
            x: lever.x,
            y: lever.y,
            actorId: actor.id,
          });
        }
        break;
      }
    }
  }

  private isSwitchActive(switchId: string): boolean {
    for (let i = 0; i < this.state.levers.length; i++) {
      if (this.state.levers[i].id === switchId) {
        return this.state.levers[i].active;
      }
    }
    for (let i = 0; i < this.state.pressurePlates.length; i++) {
      if (this.state.pressurePlates[i].id === switchId) {
        return this.state.pressurePlates[i].pressed;
      }
    }
    return false;
  }

  private evaluateCondition(ids: string[], logic: 'AND' | 'OR'): boolean {
    if (ids.length === 0) {
      return false;
    }
    if (logic === 'AND') {
      for (let i = 0; i < ids.length; i++) {
        if (!this.isSwitchActive(ids[i])) return false;
      }
      return true;
    }
    for (let i = 0; i < ids.length; i++) {
      if (this.isSwitchActive(ids[i])) return true;
    }
    return false;
  }

  private hasOccupantAt(x: number, y: number): boolean {
    if (this.state.player.alive && this.state.player.x === x && this.state.player.y === y) {
      return true;
    }
    for (let i = 0; i < this.state.ghosts.length; i++) {
      const g = this.state.ghosts[i];
      if (g.alive && g.x === x && g.y === y) {
        return true;
      }
    }
    return false;
  }

  private evaluateMechanisms(silent: boolean, events?: SimulationEvent[]): void {
    // Pressure plates
    for (let i = 0; i < this.state.pressurePlates.length; i++) {
      const plate = this.state.pressurePlates[i];
      const wasPressed = plate.pressed;
      plate.pressed = this.hasOccupantAt(plate.x, plate.y);
      if (!silent && events && plate.pressed !== wasPressed) {
        events.push({
          type: plate.pressed ? 'PLATE_ON' : 'PLATE_OFF',
          x: plate.x,
          y: plate.y,
        });
      }
    }

    // Doors
    for (let i = 0; i < this.state.doors.length; i++) {
      const door = this.state.doors[i];
      const cfg = this.level.doors[i];
      const shouldOpen =
        door.requiredIds.length > 0
          ? this.evaluateCondition(door.requiredIds, door.logic)
          : (cfg.initialOpen ?? false);
      const wasOpen = door.isOpen;
      // Do not crush/trap an actor standing directly in the doorway
      if (!shouldOpen && wasOpen && this.hasOccupantAt(door.x, door.y)) {
        door.isOpen = true;
      } else {
        door.isOpen = shouldOpen;
      }
      if (!silent && events && door.isOpen !== wasOpen) {
        events.push({
          type: door.isOpen ? 'DOOR_OPEN' : 'DOOR_CLOSE',
          x: door.x,
          y: door.y,
        });
      }
    }

    // Camera disables
    for (let i = 0; i < this.state.cameras.length; i++) {
      const camCfg = this.level.cameras[i];
      const cam = this.state.cameras[i];
      if (camCfg.disableIds && camCfg.disableIds.length > 0) {
        cam.disabled = this.evaluateCondition(
          camCfg.disableIds,
          camCfg.disableLogic ?? 'OR'
        );
      } else {
        cam.disabled = false;
      }
    }

    // Lasers (cycle + optional disable switches)
    const tick = this.state.tick;
    for (let i = 0; i < this.state.lasers.length; i++) {
      const cfg = this.level.lasers[i];
      const laser = this.state.lasers[i];
      const disabled =
        cfg.disableIds && cfg.disableIds.length > 0
          ? this.evaluateCondition(cfg.disableIds, cfg.disableLogic ?? 'OR')
          : false;
      laser.disabled = disabled;

      if (disabled) {
        laser.isActive = false;
        laser.cycleWarning = false;
        continue;
      }

      if (cfg.cycleOffTicks <= 0) {
        laser.isActive = true;
        laser.cycleWarning = false;
        continue;
      }

      const totalPeriod = cfg.cycleOnTicks + cfg.cycleOffTicks;
      const phase = ((tick + (cfg.phaseOffsetTicks ?? 0)) % totalPeriod + totalPeriod) % totalPeriod;
      const isActive = phase < cfg.cycleOnTicks;
      const warningWindow = Math.min(LASER_WARN_TICKS, cfg.cycleOffTicks);
      const isWarning = !isActive && totalPeriod - phase <= warningWindow;

      if (!silent && events && isWarning && !laser.cycleWarning) {
        events.push({ type: 'LASER_WARN', x: cfg.cells[0]?.x, y: cfg.cells[0]?.y });
      }

      laser.isActive = isActive;
      laser.cycleWarning = isWarning;
    }
  }

  private advanceCameras(tick: number): void {
    for (let i = 0; i < this.state.cameras.length; i++) {
      const cfg = this.level.cameras[i];
      const cam = this.state.cameras[i];
      const baseRad = (cfg.baseAngleDeg * Math.PI) / 180;
      if (cfg.sweepAngleDeg === 0 || cfg.sweepPeriodTicks <= 0) {
        cam.currentAngleRad = baseRad;
      } else {
        const sweepRad = (cfg.sweepAngleDeg * Math.PI) / 180;
        const offset = Math.sin((tick * Math.PI * 2) / cfg.sweepPeriodTicks) * (sweepRad * 0.5);
        cam.currentAngleRad = baseRad + offset;
      }
    }
  }

  private advanceGuards(): void {
    for (let i = 0; i < this.state.guards.length; i++) {
      const guard = this.state.guards[i];
      const cfg = this.level.guards[i];
      const waypoints = cfg.waypoints;
      if (waypoints.length <= 1) {
        continue;
      }

      if (guard.alertTimer > 0) {
        guard.alertTimer--;
        if (guard.alertTimer === 0) {
          guard.state = guard.waitTimer > 0 ? 'WAIT' : 'PATROL';
        }
        continue;
      }

      if (guard.moveTimer > 0) {
        guard.moveTimer--;
        if (guard.moveTimer === Math.floor(guard.moveDuration / 2)) {
          guard.x = guard.toX;
          guard.y = guard.toY;
        }
        if (guard.moveTimer === 0) {
          guard.fromX = guard.x;
          guard.fromY = guard.y;
          guard.toX = guard.x;
          guard.toY = guard.y;
          const targetWp = waypoints[guard.waypointIndex];
          if (guard.x === targetWp.x && guard.y === targetWp.y) {
            if ((targetWp.waitTicks ?? 0) > 0) {
              guard.waitTimer = targetWp.waitTicks ?? 0;
              guard.state = 'WAIT';
            }
          }
        }
        continue;
      }

      if (guard.waitTimer > 0) {
        guard.waitTimer--;
        if (guard.waitTimer === 0) {
          guard.state = 'PATROL';
        }
        continue;
      }

      // Advance toward current waypoint target
      let targetWp = waypoints[guard.waypointIndex];
      if (guard.x === targetWp.x && guard.y === targetWp.y) {
        guard.waypointIndex = (guard.waypointIndex + 1) % waypoints.length;
        targetWp = waypoints[guard.waypointIndex];
      }

      const dx = targetWp.x - guard.x;
      const dy = targetWp.y - guard.y;
      let stepX = 0;
      let stepY = 0;
      if (Math.abs(dx) >= Math.abs(dy)) {
        stepX = Math.sign(dx);
      } else {
        stepY = Math.sign(dy);
      }

      if (stepX !== 0 || stepY !== 0) {
        const nx = guard.x + stepX;
        const ny = guard.y + stepY;
        guard.facingAngleRad = Math.atan2(stepY, stepX);

        if (!isBlockedForMove(this.level, this.state.doors, nx, ny)) {
          guard.fromX = guard.x;
          guard.fromY = guard.y;
          guard.toX = nx;
          guard.toY = ny;
          guard.moveTimer = guard.moveDuration;
          guard.state = 'PATROL';
        } else {
          // Try secondary axis if primary blocked
          const altX = stepX === 0 ? Math.sign(dx) : 0;
          const altY = stepY === 0 ? Math.sign(dy) : 0;
          if (
            (altX !== 0 || altY !== 0) &&
            !isBlockedForMove(this.level, this.state.doors, guard.x + altX, guard.y + altY)
          ) {
            guard.facingAngleRad = Math.atan2(altY, altX);
            guard.fromX = guard.x;
            guard.fromY = guard.y;
            guard.toX = guard.x + altX;
            guard.toY = guard.y + altY;
            guard.moveTimer = guard.moveDuration;
            guard.state = 'PATROL';
          }
        }
      }
    }
  }

  private checkSecurity(tick: number, events: SimulationEvent[]): void {
    const px = this.state.player.x;
    const py = this.state.player.y;

    // 1. Guards
    for (let i = 0; i < this.state.guards.length; i++) {
      const guard = this.state.guards[i];

      // Check ghosts -> derez on guard sight
      for (let gIdx = 0; gIdx < this.state.ghosts.length; gIdx++) {
        const ghost = this.state.ghosts[gIdx];
        if (!ghost.alive) continue;
        const sameTile = guard.x === ghost.x && guard.y === ghost.y;
        const seen =
          sameTile ||
          isPointInVisionCone(
            this.level,
            this.state.doors,
            guard.x,
            guard.y,
            guard.facingAngleRad,
            guard.visionFovRad,
            guard.visionRange,
            ghost.x,
            ghost.y
          );
        if (seen) {
          ghost.alive = false;
          ghost.derezzedAtTick = tick;
          guard.alertTimer = GUARD_ALERT_PAUSE_TICKS;
          guard.state = 'ALERT';
          events.push({ type: 'GHOST_DEREZ', x: ghost.x, y: ghost.y, actorId: ghost.id });
        }
      }

      // Check active player
      const playerSameTile = guard.x === px && guard.y === py;
      if (
        playerSameTile ||
        isPointInVisionCone(
          this.level,
          this.state.doors,
          guard.x,
          guard.y,
          guard.facingAngleRad,
          guard.visionFovRad,
          guard.visionRange,
          px,
          py
        )
      ) {
        guard.state = 'ALERT';
        this.state.phase = 'FAILED';
        this.state.failureReason = 'GUARD_DETECTED';
        events.push({ type: 'PLAYER_DETECTED_GUARD', x: px, y: py });
        return;
      }
    }

    // 2. Security Cameras
    for (let i = 0; i < this.state.cameras.length; i++) {
      const cam = this.state.cameras[i];
      if (cam.disabled) continue;

      // Ghosts derez in camera cone
      for (let gIdx = 0; gIdx < this.state.ghosts.length; gIdx++) {
        const ghost = this.state.ghosts[gIdx];
        if (!ghost.alive) continue;
        if (
          isPointInVisionCone(
            this.level,
            this.state.doors,
            cam.x,
            cam.y,
            cam.currentAngleRad,
            cam.fovRad,
            cam.range,
            ghost.x,
            ghost.y
          )
        ) {
          ghost.alive = false;
          ghost.derezzedAtTick = tick;
          events.push({ type: 'GHOST_DEREZ', x: ghost.x, y: ghost.y, actorId: ghost.id });
        }
      }

      // Active player detection
      if (
        isPointInVisionCone(
          this.level,
          this.state.doors,
          cam.x,
          cam.y,
          cam.currentAngleRad,
          cam.fovRad,
          cam.range,
          px,
          py
        )
      ) {
        this.state.phase = 'FAILED';
        this.state.failureReason = 'CAMERA_DETECTED';
        events.push({ type: 'PLAYER_DETECTED_CAMERA', x: px, y: py });
        return;
      }
    }

    // 3. Lasers (detect active player)
    for (let i = 0; i < this.state.lasers.length; i++) {
      const laser = this.state.lasers[i];
      if (!laser.isActive || laser.disabled) continue;
      for (let c = 0; c < laser.cells.length; c++) {
        const cell = laser.cells[c];
        if (cell.x === px && cell.y === py) {
          this.state.phase = 'FAILED';
          this.state.failureReason = 'LASER_BREACH';
          events.push({ type: 'PLAYER_DETECTED_LASER', x: px, y: py });
          return;
        }
      }
    }
  }
}
