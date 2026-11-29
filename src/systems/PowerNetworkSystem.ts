import type {
  DominoConsequence,
  PowerCircuitConfig,
  PowerCircuitState,
} from '../types/game';

export class PowerNetworkSystem {
  public static createInitialCircuits(
    configs: PowerCircuitConfig[] = []
  ): PowerCircuitState[] {
    return configs.map((c) => ({
      id: c.id,
      label: c.label,
      powered: c.initialPowered,
      overloaded: false,
      route: c.initialRoute ?? (c.initialPowered ? 'ACTIVE' : 'STANDBY'),
      nodePos: c.nodePos ?? null,
      lastChangedTick: 0,
    }));
  }

  public static getCircuit(
    circuits: PowerCircuitState[],
    id: string
  ): PowerCircuitState | undefined {
    for (let i = 0; i < circuits.length; i++) {
      if (circuits[i].id === id) {
        return circuits[i];
      }
    }
    return undefined;
  }

  public static applyPowerConsequence(
    circuits: PowerCircuitState[],
    consequence: DominoConsequence,
    tick: number
  ): {
    changed: boolean;
    previousState: string;
    newState: string;
    label: string;
  } {
    const circuit = PowerNetworkSystem.getCircuit(circuits, consequence.targetId);
    if (!circuit) {
      return {
        changed: false,
        previousState: 'MISSING',
        newState: 'MISSING',
        label: consequence.notification ?? '',
      };
    }

    const prev = circuit.overloaded
      ? 'OVERLOADED'
      : circuit.powered
        ? `ON:${circuit.route}`
        : `OFF:${circuit.route}`;

    // Overloaded circuits are permanently locked out for this run
    if (circuit.overloaded && consequence.operation !== 'OVERLOAD') {
      return {
        changed: false,
        previousState: prev,
        newState: prev,
        label: `${circuit.label.toUpperCase()} → OVERLOAD LOCKED`,
      };
    }

    switch (consequence.operation) {
      case 'POWER_ON': {
        const nextRoute = consequence.route ?? circuit.route;
        const changed = !circuit.powered || circuit.route !== nextRoute;
        circuit.powered = true;
        circuit.route = nextRoute;
        if (changed) circuit.lastChangedTick = tick;
        return {
          changed,
          previousState: prev,
          newState: `ON:${circuit.route}`,
          label:
            consequence.notification ??
            `POWER ROUTED → ${circuit.label.toUpperCase()}`,
        };
      }
      case 'POWER_OFF': {
        const nextRoute = consequence.route ?? 'OFFLINE';
        const changed = circuit.powered || circuit.route !== nextRoute;
        circuit.powered = false;
        circuit.route = nextRoute;
        if (changed) circuit.lastChangedTick = tick;
        return {
          changed,
          previousState: prev,
          newState: `OFF:${circuit.route}`,
          label:
            consequence.notification ??
            `POWER CUT → ${circuit.label.toUpperCase()}`,
        };
      }
      case 'SET_ROUTE': {
        const nextRoute = consequence.route ?? circuit.route;
        const changed = circuit.route !== nextRoute || !circuit.powered;
        circuit.powered = true;
        circuit.route = nextRoute;
        if (changed) circuit.lastChangedTick = tick;
        return {
          changed,
          previousState: prev,
          newState: `ON:${circuit.route}`,
          label:
            consequence.notification ??
            `POWER ROUTED → ${nextRoute.toUpperCase()}`,
        };
      }
      case 'OVERLOAD': {
        const changed = !circuit.overloaded;
        circuit.overloaded = true;
        circuit.powered = false;
        circuit.route = 'OVERLOAD';
        if (changed) circuit.lastChangedTick = tick;
        return {
          changed,
          previousState: prev,
          newState: 'OVERLOADED',
          label:
            consequence.notification ??
            `CIRCUIT OVERLOAD → ${circuit.label.toUpperCase()}`,
        };
      }
      default:
        return {
          changed: false,
          previousState: prev,
          newState: prev,
          label: consequence.notification ?? '',
        };
    }
  }
}
