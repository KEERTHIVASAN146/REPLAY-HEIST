import type {
  DominoConsequence,
  DominoEvent,
  DominoRule,
  DominoTrigger,
  SimulationState,
} from '../types/game';
import {
  ChainReactionResolver,
  MAX_CASCADE_DEPTH,
  MAX_EVENTS_PER_TICK,
  type QueuedTrigger,
} from './ChainReactionResolver';
import { PowerNetworkSystem } from './PowerNetworkSystem';

export class DominoSystem {
  private readonly rules: DominoRule[];
  private eventSeq = 0;

  constructor(rules: DominoRule[] = []) {
    this.rules = rules;
  }

  public reset(): void {
    this.eventSeq = 0;
  }

  public hasRulesForTriggerTypes(types: DominoTrigger['type'][]): boolean {
    for (let i = 0; i < this.rules.length; i++) {
      if (types.includes(this.rules[i].trigger.type)) return true;
    }
    return false;
  }

  public processTriggers(
    initialTriggers: {
      trigger: DominoTrigger;
      sourceAction: string;
      triggeringEntity: string;
    }[],
    state: SimulationState,
    firedRuleIdsThisTick: Set<string> = new Set<string>(),
    appliedOpKeysThisTick: Set<string> = new Set<string>()
  ): DominoEvent[] {
    if (this.rules.length === 0 || initialTriggers.length === 0) {
      return [];
    }

    const emittedEvents: DominoEvent[] = [];

    const queue: QueuedTrigger[] = initialTriggers.map((t) => ({
      trigger: t.trigger,
      sourceAction: t.sourceAction,
      triggeringEntity: t.triggeringEntity,
      parentEventId: null,
      depth: 0,
    }));

    let head = 0;
    while (head < queue.length && emittedEvents.length < MAX_EVENTS_PER_TICK) {
      const current = queue[head++];
      if (current.depth >= MAX_CASCADE_DEPTH) {
        continue;
      }

      const matchingRules = ChainReactionResolver.findMatchingRules(
        this.rules,
        current.trigger,
        state,
        firedRuleIdsThisTick
      );

      for (let r = 0; r < matchingRules.length; r++) {
        const rule = matchingRules[r];
        for (let c = 0; c < rule.consequences.length; c++) {
          if (emittedEvents.length >= MAX_EVENTS_PER_TICK) {
            break;
          }

          const consequence = rule.consequences[c];
          const opKey = `${consequence.system}:${consequence.targetId}:${consequence.operation}:${consequence.route ?? ''}`;
          if (appliedOpKeysThisTick.has(opKey)) {
            continue;
          }
          appliedOpKeysThisTick.add(opKey);

          const applied = this.applyConsequence(consequence, state);
          if (!applied.changed && !applied.forceEmit) {
            continue;
          }

          this.eventSeq++;
          const eventId = `EV-${state.tick}-${this.eventSeq}`;
          const ev: DominoEvent = {
            id: eventId,
            sourceAction: current.sourceAction,
            triggeringEntity: current.triggeringEntity,
            tick: state.tick,
            affectedSystem: consequence.system,
            targetId: consequence.targetId,
            previousState: applied.previousState,
            newState: applied.newState,
            parentEventId: current.parentEventId,
            label: applied.label,
          };

          emittedEvents.push(ev);
          state.dominoHistory.push(ev);

          if (consequence.emitTrigger && current.depth + 1 < MAX_CASCADE_DEPTH) {
            queue.push({
              trigger: consequence.emitTrigger,
              sourceAction: `CASCADE:${rule.id}`,
              triggeringEntity: current.triggeringEntity,
              parentEventId: eventId,
              depth: current.depth + 1,
            });
          } else if (applied.changed && current.depth + 1 < MAX_CASCADE_DEPTH) {
            const autoTrigger = this.inferStateTransitionTrigger(consequence, applied.newState);
            if (autoTrigger) {
              queue.push({
                trigger: autoTrigger,
                sourceAction: `AUTO_CASCADE:${rule.id}`,
                triggeringEntity: current.triggeringEntity,
                parentEventId: eventId,
                depth: current.depth + 1,
              });
            }
          }
        }
      }
    }

    return emittedEvents;
  }

  private inferStateTransitionTrigger(
    consequence: DominoConsequence,
    newState: string
  ): DominoTrigger | null {
    if (consequence.system === 'POWER') {
      if (newState === 'OVERLOADED') {
        return { type: 'CIRCUIT_OVERLOADED', sourceId: consequence.targetId };
      }
      if (newState.startsWith('ON:')) {
        return { type: 'CIRCUIT_POWERED', sourceId: consequence.targetId };
      }
      if (newState.startsWith('OFF:')) {
        return { type: 'CIRCUIT_UNPOWERED', sourceId: consequence.targetId };
      }
    } else if (consequence.system === 'DOOR') {
      if (newState === 'OPEN') return { type: 'DOOR_OPENED', sourceId: consequence.targetId };
      if (newState === 'CLOSED' || newState === 'LOCKED') {
        return { type: 'DOOR_CLOSED', sourceId: consequence.targetId };
      }
    } else if (consequence.system === 'LASER') {
      if (newState === 'ACTIVE') return { type: 'LASER_ACTIVATED', sourceId: consequence.targetId };
      if (newState === 'INACTIVE') {
        return { type: 'LASER_DEACTIVATED', sourceId: consequence.targetId };
      }
    }
    return null;
  }

  private applyConsequence(
    consequence: DominoConsequence,
    state: SimulationState
  ): {
    changed: boolean;
    forceEmit?: boolean;
    previousState: string;
    newState: string;
    label: string;
  } {
    switch (consequence.system) {
      case 'POWER': {
        return PowerNetworkSystem.applyPowerConsequence(
          state.powerCircuits,
          consequence,
          state.tick
        );
      }

      case 'DOOR': {
        const door = state.doors.find((d) => d.id === consequence.targetId);
        if (!door) {
          return { changed: false, previousState: 'MISSING', newState: 'MISSING', label: '' };
        }
        const prev = door.locked ? 'LOCKED' : door.isOpen ? 'OPEN' : 'CLOSED';
        switch (consequence.operation) {
          case 'OPEN':
            door.locked = false;
            door.dominoOverride = 'OPEN';
            door.isOpen = true;
            return {
              changed: prev !== 'OPEN',
              forceEmit: true,
              previousState: prev,
              newState: 'OPEN',
              label: consequence.notification ?? 'SECURITY DOOR → UNLOCKED',
            };
          case 'CLOSE':
            door.dominoOverride = 'CLOSED';
            door.isOpen = false;
            return {
              changed: prev !== 'CLOSED',
              forceEmit: true,
              previousState: prev,
              newState: 'CLOSED',
              label: consequence.notification ?? 'SECURITY DOOR → SEALED',
            };
          case 'LOCK':
            door.locked = true;
            door.dominoOverride = 'CLOSED';
            door.isOpen = false;
            return {
              changed: prev !== 'LOCKED',
              forceEmit: true,
              previousState: prev,
              newState: 'LOCKED',
              label: consequence.notification ?? 'SECURITY DOOR → LOCKED DOWN',
            };
          case 'UNLOCK':
            door.locked = false;
            door.dominoOverride = null;
            return {
              changed: prev === 'LOCKED',
              forceEmit: true,
              previousState: prev,
              newState: 'UNLOCKED',
              label: consequence.notification ?? 'SECURITY DOOR → OVERRIDE CLEARED',
            };
          default:
            return { changed: false, previousState: prev, newState: prev, label: '' };
        }
      }

      case 'LASER': {
        const laser = state.lasers.find((l) => l.id === consequence.targetId);
        if (!laser) {
          return { changed: false, previousState: 'MISSING', newState: 'MISSING', label: '' };
        }
        const prev = laser.isActive ? 'ACTIVE' : 'INACTIVE';
        switch (consequence.operation) {
          case 'ACTIVATE':
            laser.dominoOverride = 'ON';
            laser.isActive = true;
            laser.disabled = false;
            return {
              changed: prev !== 'ACTIVE',
              forceEmit: true,
              previousState: prev,
              newState: 'ACTIVE',
              label: consequence.notification ?? 'LASER GRID → ACTIVATED',
            };
          case 'DEACTIVATE':
            laser.dominoOverride = 'OFF';
            laser.isActive = false;
            laser.disabled = true;
            return {
              changed: prev !== 'INACTIVE',
              forceEmit: true,
              previousState: prev,
              newState: 'INACTIVE',
              label: consequence.notification ?? 'LASER GRID → DEACTIVATED',
            };
          case 'RESTORE_CYCLE':
            laser.dominoOverride = null;
            laser.disabled = false;
            return {
              changed: true,
              forceEmit: true,
              previousState: prev,
              newState: 'CYCLING',
              label: consequence.notification ?? 'LASER GRID → CYCLE RESTORED',
            };
          default:
            return { changed: false, previousState: prev, newState: prev, label: '' };
        }
      }

      case 'CAMERA': {
        const cam = state.cameras.find((c) => c.id === consequence.targetId);
        if (!cam) {
          return { changed: false, previousState: 'MISSING', newState: 'MISSING', label: '' };
        }
        const prev = cam.dominoDisabled
          ? 'DISABLED'
          : `${Math.round(cam.baseAngleDeg)}deg/${Math.round(cam.sweepAngleDeg)}deg`;

        switch (consequence.operation) {
          case 'ROTATE': {
            const newAngle = consequence.angleDeg ?? cam.baseAngleDeg + 90;
            cam.baseAngleDeg = newAngle;
            if (typeof consequence.sweepAngleDeg === 'number') {
              cam.sweepAngleDeg = consequence.sweepAngleDeg;
            }
            cam.dominoDisabled = false;
            cam.disabled = false;
            return {
              changed: true,
              forceEmit: true,
              previousState: prev,
              newState: `${Math.round(newAngle)}deg/${Math.round(cam.sweepAngleDeg)}deg`,
              label: consequence.notification ?? 'CAMERA NETWORK → RECONFIGURED',
            };
          }
          case 'BACKUP_SWEEP': {
            cam.sweepAngleDeg = consequence.sweepAngleDeg ?? Math.max(95, cam.sweepAngleDeg + 35);
            cam.sweepPeriodTicks = consequence.sweepPeriodTicks ?? Math.max(140, Math.floor(cam.sweepPeriodTicks * 0.75));
            if (typeof consequence.angleDeg === 'number') {
              cam.baseAngleDeg = consequence.angleDeg;
            }
            cam.dominoDisabled = false;
            cam.disabled = false;
            return {
              changed: true,
              forceEmit: true,
              previousState: prev,
              newState: `BACKUP:${Math.round(cam.sweepAngleDeg)}deg`,
              label: consequence.notification ?? 'CAMERA NETWORK → BACKUP SURVEILLANCE',
            };
          }
          case 'DISABLE':
            cam.dominoDisabled = true;
            cam.disabled = true;
            return {
              changed: !prev.startsWith('DISABLED'),
              forceEmit: true,
              previousState: prev,
              newState: 'DISABLED',
              label: consequence.notification ?? 'CAMERA NETWORK → OFFLINE',
            };
          case 'ENABLE':
            cam.dominoDisabled = false;
            cam.disabled = false;
            return {
              changed: prev === 'DISABLED',
              forceEmit: true,
              previousState: prev,
              newState: 'ACTIVE',
              label: consequence.notification ?? 'CAMERA NETWORK → ONLINE',
            };
          default:
            return { changed: false, previousState: prev, newState: prev, label: '' };
        }
      }

      case 'GUARD': {
        const guard = state.guards.find((g) => g.id === consequence.targetId);
        if (!guard) {
          return { changed: false, previousState: 'MISSING', newState: 'MISSING', label: '' };
        }
        const prev = guard.state;
        switch (consequence.operation) {
          case 'INVESTIGATE': {
            const target = consequence.investigatePos ?? { x: guard.x, y: guard.y };
            guard.state = 'INVESTIGATE';
            guard.investigateTarget = { x: target.x, y: target.y };
            guard.investigateTimer = consequence.durationTicks ?? 240;
            return {
              changed: true,
              forceEmit: true,
              previousState: prev,
              newState: `INVESTIGATE(${target.x},${target.y})`,
              label: consequence.notification ?? 'GUARD RESPONSE → INVESTIGATING',
            };
          }
          case 'REROUTE': {
            if (consequence.waypoints && consequence.waypoints.length > 0) {
              guard.activeWaypoints = consequence.waypoints.map((w) => ({ ...w }));
              guard.waypointIndex = 0;
              guard.investigateTarget = null;
              guard.investigateTimer = 0;
              guard.state = 'PATROL';
            }
            return {
              changed: true,
              forceEmit: true,
              previousState: prev,
              newState: 'REROUTED',
              label: consequence.notification ?? 'GUARD PATROL → REROUTED',
            };
          }
          case 'RETURN_PATROL': {
            guard.investigateTarget = null;
            guard.investigateTimer = 0;
            guard.state = 'PATROL';
            return {
              changed: prev === 'INVESTIGATE',
              forceEmit: true,
              previousState: prev,
              newState: 'PATROL',
              label: consequence.notification ?? 'GUARD RESPONSE → RESUMING PATROL',
            };
          }
          default:
            return { changed: false, previousState: prev, newState: prev, label: '' };
        }
      }

      case 'MECHANISM': {
        const lever = state.levers.find((l) => l.id === consequence.targetId);
        if (!lever) {
          return { changed: false, previousState: 'MISSING', newState: 'MISSING', label: '' };
        }
        const prev = lever.locked ? 'LOCKED' : lever.active ? 'ON' : 'OFF';
        switch (consequence.operation) {
          case 'LOCK_LEVER':
            lever.locked = true;
            return {
              changed: prev !== 'LOCKED',
              forceEmit: true,
              previousState: prev,
              newState: 'LOCKED',
              label: consequence.notification ?? `MECHANISM ${lever.id} → LOCKED`,
            };
          case 'UNLOCK_LEVER':
            lever.locked = false;
            return {
              changed: prev === 'LOCKED',
              forceEmit: true,
              previousState: prev,
              newState: lever.active ? 'ON' : 'OFF',
              label: consequence.notification ?? `MECHANISM ${lever.id} → AVAILABLE`,
            };
          case 'FORCE_LEVER_ON': {
            const wasActive = lever.active;
            lever.active = true;
            return {
              changed: !wasActive,
              forceEmit: true,
              previousState: prev,
              newState: 'ON',
              label: consequence.notification ?? `MECHANISM ${lever.id} → ENGAGED`,
            };
          }
          case 'FORCE_LEVER_OFF': {
            const wasActive = lever.active;
            lever.active = false;
            return {
              changed: wasActive,
              forceEmit: true,
              previousState: prev,
              newState: 'OFF',
              label: consequence.notification ?? `MECHANISM ${lever.id} → RESET`,
            };
          }
          default:
            return { changed: false, previousState: prev, newState: prev, label: '' };
        }
      }
    }
  }
}
