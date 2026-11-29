import type {
  DominoCondition,
  DominoRule,
  DominoTrigger,
  SimulationState,
} from '../types/game';

export const MAX_CASCADE_DEPTH = 12;
export const MAX_EVENTS_PER_TICK = 48;

export interface QueuedTrigger {
  trigger: DominoTrigger;
  sourceAction: string;
  triggeringEntity: string;
  parentEventId: string | null;
  depth: number;
}

export class ChainReactionResolver {
  public static evaluateConditions(
    conditions: DominoCondition[] | undefined,
    state: SimulationState
  ): boolean {
    if (!conditions || conditions.length === 0) {
      return true;
    }

    for (let i = 0; i < conditions.length; i++) {
      const cond = conditions[i];
      if (!ChainReactionResolver.evaluateSingle(cond, state)) {
        return false;
      }
    }
    return true;
  }

  private static evaluateSingle(
    cond: DominoCondition,
    state: SimulationState
  ): boolean {
    switch (cond.kind) {
      case 'PLATE_ACTIVE': {
        const p = state.pressurePlates.find((item) => item.id === cond.id);
        return Boolean(p?.pressed);
      }
      case 'PLATE_INACTIVE': {
        const p = state.pressurePlates.find((item) => item.id === cond.id);
        return p ? !p.pressed : true;
      }
      case 'LEVER_ACTIVE': {
        const l = state.levers.find((item) => item.id === cond.id);
        return Boolean(l?.active);
      }
      case 'LEVER_INACTIVE': {
        const l = state.levers.find((item) => item.id === cond.id);
        return l ? !l.active : true;
      }
      case 'CIRCUIT_POWERED': {
        const c = state.powerCircuits.find((item) => item.id === cond.id);
        return Boolean(c?.powered && !c.overloaded);
      }
      case 'CIRCUIT_UNPOWERED': {
        const c = state.powerCircuits.find((item) => item.id === cond.id);
        return c ? !c.powered || c.overloaded : true;
      }
      case 'CIRCUIT_NOT_OVERLOADED': {
        const c = state.powerCircuits.find((item) => item.id === cond.id);
        return c ? !c.overloaded : true;
      }
      case 'DOOR_OPEN': {
        const d = state.doors.find((item) => item.id === cond.id);
        return Boolean(d?.isOpen);
      }
      case 'DOOR_CLOSED': {
        const d = state.doors.find((item) => item.id === cond.id);
        return d ? !d.isOpen : true;
      }
      case 'LASER_ACTIVE': {
        const l = state.lasers.find((item) => item.id === cond.id);
        return Boolean(l?.isActive && !l.disabled);
      }
      case 'LASER_INACTIVE': {
        const l = state.lasers.find((item) => item.id === cond.id);
        return l ? !l.isActive || l.disabled : true;
      }
      case 'GHOST_COUNT_AT_LEAST': {
        const aliveGhosts = state.ghosts.filter((g) => g.alive).length;
        return aliveGhosts >= cond.count;
      }
    }
  }

  public static findMatchingRules(
    rules: DominoRule[],
    trigger: DominoTrigger,
    state: SimulationState,
    firedRuleIdsThisTick: Set<string>
  ): DominoRule[] {
    const matched: DominoRule[] = [];
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      if (rule.trigger.type !== trigger.type) continue;
      if (rule.trigger.sourceId !== '*' && rule.trigger.sourceId !== trigger.sourceId) {
        continue;
      }
      const dedupeKey = `${rule.id}::${trigger.type}::${trigger.sourceId}`;
      if (firedRuleIdsThisTick.has(dedupeKey)) {
        continue;
      }
      if (ChainReactionResolver.evaluateConditions(rule.conditions, state)) {
        firedRuleIdsThisTick.add(dedupeKey);
        matched.push(rule);
      }
    }
    return matched;
  }
}
