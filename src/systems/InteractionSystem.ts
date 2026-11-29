import type {
  ActorState,
  DominoTrigger,
  LevelData,
  SimulationEvent,
  SimulationState,
} from '../types/game';

export interface QueuedDominoInput {
  trigger: DominoTrigger;
  sourceAction: string;
  triggeringEntity: string;
}

export class InteractionSystem {
  public static advanceTimedLevers(
    state: SimulationState,
    events: SimulationEvent[],
    pendingTriggers: QueuedDominoInput[]
  ): void {
    for (let i = 0; i < state.levers.length; i++) {
      const lever = state.levers[i];
      if (lever.mode === 'timed' && lever.active) {
        lever.timer--;
        if (lever.timer <= 0) {
          lever.active = false;
          lever.timer = 0;
          events.push({ type: 'LEVER_OFF', x: lever.x, y: lever.y });
          pendingTriggers.push({
            trigger: { type: 'LEVER_DEACTIVATED', sourceId: lever.id },
            sourceAction: `TIMED_EXPIRE:${lever.id}`,
            triggeringEntity: 'SYSTEM',
          });
        }
      }
    }
  }

  public static tryInteract(
    actor: ActorState,
    state: SimulationState,
    events: SimulationEvent[],
    pendingTriggers: QueuedDominoInput[]
  ): boolean {
    for (let i = 0; i < state.levers.length; i++) {
      const lever = state.levers[i];
      if (lever.locked) continue;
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
          pendingTriggers.push({
            trigger: {
              type: lever.active ? 'LEVER_ACTIVATED' : 'LEVER_DEACTIVATED',
              sourceId: lever.id,
            },
            sourceAction: `INTERACT:${lever.id}`,
            triggeringEntity: actor.id,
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
          pendingTriggers.push({
            trigger: {
              type: 'LEVER_ACTIVATED',
              sourceId: lever.id,
            },
            sourceAction: `INTERACT:${lever.id}`,
            triggeringEntity: actor.id,
          });
        }
        return true;
      }
    }
    return false;
  }

  public static isSwitchActive(state: SimulationState, switchId: string): boolean {
    for (let i = 0; i < state.levers.length; i++) {
      if (state.levers[i].id === switchId) {
        return state.levers[i].active;
      }
    }
    for (let i = 0; i < state.pressurePlates.length; i++) {
      if (state.pressurePlates[i].id === switchId) {
        return state.pressurePlates[i].pressed;
      }
    }
    return false;
  }

  public static evaluateSwitchCondition(
    state: SimulationState,
    ids: string[],
    logic: 'AND' | 'OR'
  ): boolean {
    if (ids.length === 0) {
      return false;
    }
    if (logic === 'AND') {
      for (let i = 0; i < ids.length; i++) {
        if (!InteractionSystem.isSwitchActive(state, ids[i])) return false;
      }
      return true;
    }
    for (let i = 0; i < ids.length; i++) {
      if (InteractionSystem.isSwitchActive(state, ids[i])) return true;
    }
    return false;
  }

  public static getOccupantIdAt(state: SimulationState, x: number, y: number): string | null {
    if (state.player.alive && state.player.x === x && state.player.y === y) {
      return state.player.id;
    }
    for (let i = 0; i < state.ghosts.length; i++) {
      const g = state.ghosts[i];
      if (g.alive && g.x === x && g.y === y) {
        return g.id;
      }
    }
    return null;
  }

  public static hasOccupantAt(state: SimulationState, x: number, y: number): boolean {
    return InteractionSystem.getOccupantIdAt(state, x, y) !== null;
  }

  public static updatePressurePlates(
    state: SimulationState,
    silent: boolean,
    events: SimulationEvent[] | undefined,
    pendingTriggers: QueuedDominoInput[]
  ): void {
    for (let i = 0; i < state.pressurePlates.length; i++) {
      const plate = state.pressurePlates[i];
      const wasPressed = plate.pressed;
      const occupantId = InteractionSystem.getOccupantIdAt(state, plate.x, plate.y);
      plate.pressed = occupantId !== null;
      if (!silent && plate.pressed !== wasPressed) {
        if (events) {
          events.push({
            type: plate.pressed ? 'PLATE_ON' : 'PLATE_OFF',
            x: plate.x,
            y: plate.y,
            actorId: occupantId ?? undefined,
          });
        }
        pendingTriggers.push({
          trigger: {
            type: plate.pressed ? 'PLATE_PRESSED' : 'PLATE_RELEASED',
            sourceId: plate.id,
          },
          sourceAction: `PLATE:${plate.id}`,
          triggeringEntity: occupantId ?? 'SYSTEM',
        });
      }
    }
  }

  public static reconcileDoors(
    level: LevelData,
    state: SimulationState,
    silent: boolean,
    initialDoorOpen: boolean[],
    emitFinalEvents: boolean,
    events?: SimulationEvent[]
  ): void {
    for (let i = 0; i < state.doors.length; i++) {
      const door = state.doors[i];
      const cfg = level.doors[i];
      let shouldOpen: boolean;
      if (door.locked) {
        shouldOpen = false;
      } else if (door.dominoOverride === 'OPEN') {
        shouldOpen = true;
      } else if (door.dominoOverride === 'CLOSED') {
        shouldOpen = false;
      } else {
        shouldOpen =
          door.requiredIds.length > 0
            ? InteractionSystem.evaluateSwitchCondition(state, door.requiredIds, door.logic)
            : (cfg.initialOpen ?? false);
      }

      const prevRefOpen = initialDoorOpen[i];
      if (!shouldOpen && prevRefOpen && InteractionSystem.hasOccupantAt(state, door.x, door.y)) {
        door.isOpen = true;
      } else {
        door.isOpen = shouldOpen;
      }

      if (emitFinalEvents && !silent && events && door.isOpen !== prevRefOpen) {
        events.push({
          type: door.isOpen ? 'DOOR_OPEN' : 'DOOR_CLOSE',
          x: door.x,
          y: door.y,
        });
      }
    }
  }
}
