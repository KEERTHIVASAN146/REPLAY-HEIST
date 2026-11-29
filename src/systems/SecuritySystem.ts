import { isBlockedForMove, isPointInVisionCone } from '../engine/Grid';
import type {
  GuardState,
  LevelData,
  Point,
  SimulationEvent,
  SimulationState,
} from '../types/game';
import { InteractionSystem } from './InteractionSystem';

export const LASER_WARN_TICKS = 30;
export const GUARD_ALERT_PAUSE_TICKS = 24;

export class SecuritySystem {
  public static reconcileCamerasAndLasers(
    level: LevelData,
    state: SimulationState,
    silent: boolean,
    initialLaserWarning: boolean[],
    emitFinalEvents: boolean,
    events?: SimulationEvent[]
  ): void {
    // Cameras
    for (let i = 0; i < state.cameras.length; i++) {
      const camCfg = level.cameras[i];
      const cam = state.cameras[i];
      const switchDisabled =
        camCfg.disableIds && camCfg.disableIds.length > 0
          ? InteractionSystem.evaluateSwitchCondition(
              state,
              camCfg.disableIds,
              camCfg.disableLogic ?? 'OR'
            )
          : false;
      cam.disabled = cam.dominoDisabled || switchDisabled;
    }

    // Lasers
    const tick = state.tick;
    for (let i = 0; i < state.lasers.length; i++) {
      const cfg = level.lasers[i];
      const laser = state.lasers[i];
      const switchDisabled =
        cfg.disableIds && cfg.disableIds.length > 0
          ? InteractionSystem.evaluateSwitchCondition(
              state,
              cfg.disableIds,
              cfg.disableLogic ?? 'OR'
            )
          : false;

      if (laser.dominoOverride === 'OFF' || switchDisabled) {
        laser.disabled = true;
        laser.isActive = false;
        laser.cycleWarning = false;
        continue;
      }

      if (laser.dominoOverride === 'ON') {
        laser.disabled = false;
        laser.isActive = true;
        laser.cycleWarning = false;
        continue;
      }

      laser.disabled = false;
      if (cfg.cycleOffTicks <= 0) {
        laser.isActive = true;
        laser.cycleWarning = false;
        continue;
      }

      const totalPeriod = cfg.cycleOnTicks + cfg.cycleOffTicks;
      const phase =
        (((tick + (cfg.phaseOffsetTicks ?? 0)) % totalPeriod) + totalPeriod) % totalPeriod;
      const isActive = phase < cfg.cycleOnTicks;
      const warningWindow = Math.min(LASER_WARN_TICKS, cfg.cycleOffTicks);
      const isWarning = !isActive && totalPeriod - phase <= warningWindow;

      if (emitFinalEvents && !silent && events && isWarning && !initialLaserWarning[i]) {
        events.push({ type: 'LASER_WARN', x: cfg.cells[0]?.x, y: cfg.cells[0]?.y });
      }

      laser.isActive = isActive;
      laser.cycleWarning = isWarning;
    }
  }

  public static advanceCameras(state: SimulationState, tick: number): void {
    for (let i = 0; i < state.cameras.length; i++) {
      const cam = state.cameras[i];
      const baseRad = (cam.baseAngleDeg * Math.PI) / 180;
      if (cam.sweepAngleDeg === 0 || cam.sweepPeriodTicks <= 0) {
        cam.currentAngleRad = baseRad;
      } else {
        const sweepRad = (cam.sweepAngleDeg * Math.PI) / 180;
        const offset =
          Math.sin((tick * Math.PI * 2) / cam.sweepPeriodTicks) * (sweepRad * 0.5);
        cam.currentAngleRad = baseRad + offset;
      }
    }
  }

  private static findNextStepToward(
    level: LevelData,
    state: SimulationState,
    startX: number,
    startY: number,
    target: Point
  ): Point | null {
    if (startX === target.x && startY === target.y) return null;

    const dirs: Point[] = [
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
      { x: 0, y: -1 },
    ];

    const visited = new Set<string>();
    const queue: { x: number; y: number; firstStep: Point | null }[] = [
      { x: startX, y: startY, firstStep: null },
    ];
    visited.add(`${startX},${startY}`);

    let head = 0;
    const maxExplore = level.width * level.height;
    while (head < queue.length && head < maxExplore) {
      const cur = queue[head++];
      for (let i = 0; i < dirs.length; i++) {
        const nx = cur.x + dirs[i].x;
        const ny = cur.y + dirs[i].y;
        const key = `${nx},${ny}`;
        if (visited.has(key)) continue;
        if (isBlockedForMove(level, state.doors, nx, ny)) continue;
        const firstStep = cur.firstStep ?? { x: nx, y: ny };
        if (nx === target.x && ny === target.y) {
          return firstStep;
        }
        visited.add(key);
        queue.push({ x: nx, y: ny, firstStep });
      }
    }

    return null;
  }

  private static stepGuardToward(
    level: LevelData,
    state: SimulationState,
    guard: GuardState,
    targetX: number,
    targetY: number
  ): boolean {
    const nextStep = SecuritySystem.findNextStepToward(level, state, guard.x, guard.y, {
      x: targetX,
      y: targetY,
    });
    if (nextStep) {
      const stepX = nextStep.x - guard.x;
      const stepY = nextStep.y - guard.y;
      guard.facingAngleRad = Math.atan2(stepY, stepX);
      guard.fromX = guard.x;
      guard.fromY = guard.y;
      guard.toX = nextStep.x;
      guard.toY = nextStep.y;
      guard.moveTimer = guard.moveDuration;
      return true;
    }

    const dx = targetX - guard.x;
    const dy = targetY - guard.y;
    const stepX = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0;
    const stepY = stepX === 0 ? Math.sign(dy) : 0;
    if (stepX !== 0 || stepY !== 0) {
      const nx = guard.x + stepX;
      const ny = guard.y + stepY;
      guard.facingAngleRad = Math.atan2(stepY, stepX);
      if (!isBlockedForMove(level, state.doors, nx, ny)) {
        guard.fromX = guard.x;
        guard.fromY = guard.y;
        guard.toX = nx;
        guard.toY = ny;
        guard.moveTimer = guard.moveDuration;
        return true;
      }
    }
    return false;
  }

  public static advanceGuards(level: LevelData, state: SimulationState): void {
    for (let i = 0; i < state.guards.length; i++) {
      const guard = state.guards[i];
      const waypoints = guard.activeWaypoints;

      if (guard.alertTimer > 0) {
        guard.alertTimer--;
        if (guard.alertTimer === 0) {
          guard.state = guard.investigateTarget
            ? 'INVESTIGATE'
            : guard.waitTimer > 0
              ? 'WAIT'
              : 'PATROL';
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
          if (guard.state !== 'INVESTIGATE' && waypoints.length > 0) {
            const targetWp = waypoints[guard.waypointIndex];
            if (targetWp && guard.x === targetWp.x && guard.y === targetWp.y) {
              if ((targetWp.waitTicks ?? 0) > 0) {
                guard.waitTimer = targetWp.waitTicks ?? 0;
                guard.state = 'WAIT';
              }
            }
          }
        }
        continue;
      }

      if (guard.state === 'INVESTIGATE') {
        if (guard.investigateTimer > 0) {
          guard.investigateTimer--;
        }
        if (guard.investigateTimer <= 0 || !guard.investigateTarget) {
          guard.investigateTarget = null;
          guard.investigateTimer = 0;
          guard.state = 'PATROL';
        } else if (
          guard.x === guard.investigateTarget.x &&
          guard.y === guard.investigateTarget.y
        ) {
          guard.facingAngleRad += Math.sin(guard.investigateTimer * 0.12) * 0.04;
          continue;
        } else {
          SecuritySystem.stepGuardToward(
            level,
            state,
            guard,
            guard.investigateTarget.x,
            guard.investigateTarget.y
          );
          continue;
        }
      }

      if (waypoints.length === 0) {
        continue;
      }

      if (waypoints.length === 1 && guard.x === waypoints[0].x && guard.y === waypoints[0].y) {
        continue;
      }

      if (guard.waitTimer > 0) {
        guard.waitTimer--;
        if (guard.waitTimer === 0) {
          guard.state = 'PATROL';
        }
        continue;
      }

      let targetWp = waypoints[guard.waypointIndex] ?? waypoints[0];
      if (guard.x === targetWp.x && guard.y === targetWp.y && waypoints.length > 1) {
        guard.waypointIndex = (guard.waypointIndex + 1) % waypoints.length;
        targetWp = waypoints[guard.waypointIndex];
      }

      if (SecuritySystem.stepGuardToward(level, state, guard, targetWp.x, targetWp.y)) {
        guard.state = 'PATROL';
      }
    }
  }

  public static checkSecurity(
    level: LevelData,
    state: SimulationState,
    tick: number,
    events: SimulationEvent[]
  ): void {
    const px = state.player.x;
    const py = state.player.y;

    // 1. Guards
    for (let i = 0; i < state.guards.length; i++) {
      const guard = state.guards[i];

      for (let gIdx = 0; gIdx < state.ghosts.length; gIdx++) {
        const ghost = state.ghosts[gIdx];
        if (!ghost.alive) continue;
        const sameTile = guard.x === ghost.x && guard.y === ghost.y;
        const seen =
          sameTile ||
          isPointInVisionCone(
            level,
            state.doors,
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

      const playerSameTile = guard.x === px && guard.y === py;
      if (
        playerSameTile ||
        isPointInVisionCone(
          level,
          state.doors,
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
        state.phase = 'FAILED';
        state.failureReason = 'GUARD_DETECTED';
        events.push({ type: 'PLAYER_DETECTED_GUARD', x: px, y: py });
        return;
      }
    }

    // 2. Security Cameras
    for (let i = 0; i < state.cameras.length; i++) {
      const cam = state.cameras[i];
      if (cam.disabled) continue;

      for (let gIdx = 0; gIdx < state.ghosts.length; gIdx++) {
        const ghost = state.ghosts[gIdx];
        if (!ghost.alive) continue;
        if (
          isPointInVisionCone(
            level,
            state.doors,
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

      if (
        isPointInVisionCone(
          level,
          state.doors,
          cam.x,
          cam.y,
          cam.currentAngleRad,
          cam.fovRad,
          cam.range,
          px,
          py
        )
      ) {
        state.phase = 'FAILED';
        state.failureReason = 'CAMERA_DETECTED';
        events.push({ type: 'PLAYER_DETECTED_CAMERA', x: px, y: py });
        return;
      }
    }

    // 3. Lasers
    for (let i = 0; i < state.lasers.length; i++) {
      const laser = state.lasers[i];
      if (!laser.isActive || laser.disabled) continue;
      for (let c = 0; c < laser.cells.length; c++) {
        const cell = laser.cells[c];
        if (cell.x === px && cell.y === py) {
          state.phase = 'FAILED';
          state.failureReason = 'LASER_BREACH';
          events.push({ type: 'PLAYER_DETECTED_LASER', x: px, y: py });
          return;
        }
      }
    }
  }
}
