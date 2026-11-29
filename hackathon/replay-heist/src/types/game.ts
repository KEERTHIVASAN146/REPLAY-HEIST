export type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

export type ActionCode = 'U' | 'D' | 'L' | 'R' | 'E';

export type RecordedAction = [tick: number, action: ActionCode];

export interface RecordedRun {
  actions: RecordedAction[];
  endTick: number;
  outcome: 'REWIND' | 'FAILED' | 'COMPLETED';
}

export interface Point {
  x: number;
  y: number;
}

export interface GuardWaypoint {
  x: number;
  y: number;
  waitTicks?: number;
}

export interface GuardConfig {
  id: string;
  waypoints: GuardWaypoint[];
  stepTicks?: number;
  visionRange?: number;
  visionFovDeg?: number;
  initialFacing?: Direction;
}

export interface CameraConfig {
  id: string;
  x: number;
  y: number;
  baseAngleDeg: number;
  sweepAngleDeg: number;
  sweepPeriodTicks: number;
  fovDeg: number;
  range: number;
  disableIds?: string[];
  disableLogic?: 'AND' | 'OR';
}

export interface LeverConfig {
  id: string;
  x: number;
  y: number;
  targetIds: string[];
  mode: 'toggle' | 'timed';
  durationTicks?: number;
  initialActive?: boolean;
}

export interface PressurePlateConfig {
  id: string;
  x: number;
  y: number;
  targetIds: string[];
}

export interface DoorConfig {
  id: string;
  x: number;
  y: number;
  requiredIds: string[];
  logic: 'AND' | 'OR';
  initialOpen?: boolean;
}

export interface LaserConfig {
  id: string;
  cells: Point[];
  cycleOnTicks: number;
  cycleOffTicks: number;
  phaseOffsetTicks?: number;
  disableIds?: string[];
  disableLogic?: 'AND' | 'OR';
}

export interface LevelData {
  id: number;
  name: string;
  world: number;
  difficulty: number;
  width: number;
  height: number;
  layout: string[];
  spawn: Point;
  loot: Point;
  exit: Point;
  guards: GuardConfig[];
  cameras: CameraConfig[];
  levers: LeverConfig[];
  pressurePlates: PressurePlateConfig[];
  doors: DoorConfig[];
  lasers: LaserConfig[];
  maxGhosts: number;
  optimalGhosts: number;
  timeLimitTicks: number;
  hint?: string;
}

export interface WorldInfo {
  id: number;
  name: string;
  subtitle: string;
  description: string;
  mechanicsIntroduced: string;
  accentColor: string;
}

export type Rank = 'S' | 'A' | 'B';

export interface LevelCompletionRecord {
  bestRank: Rank;
  bestTimeTicks: number;
  bestGhostsUsed: number;
  bestRunsTaken: number;
  completedAt: string;
}

export interface GameSettings {
  masterVolume: number;
  sfxVolume: number;
  muted: boolean;
  sandboxUnlockAll: boolean;
}

export interface DailyCompletionRecord {
  dateKey: string;
  rank: Rank;
  timeTicks: number;
  ghostsUsed: number;
}

export interface ProgressionData {
  unlockedLevel: number;
  completedLevels: Record<number, LevelCompletionRecord>;
  dailyCompletions: Record<string, DailyCompletionRecord>;
  lastPlayedLevel: number;
}

export type FailureReason =
  | 'GUARD_DETECTED'
  | 'CAMERA_DETECTED'
  | 'LASER_BREACH'
  | 'TIME_EXPIRED';

export type SimPhase = 'RUNNING' | 'WON' | 'FAILED';

export interface ActorState {
  id: string;
  x: number;
  y: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  moveTimer: number;
  moveDuration: number;
  facing: Direction;
  alive: boolean;
  derezzedAtTick: number | null;
  lastInteractTick: number | null;
}

export interface GuardState {
  id: string;
  x: number;
  y: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  moveTimer: number;
  moveDuration: number;
  waypointIndex: number;
  waitTimer: number;
  alertTimer: number;
  facingAngleRad: number;
  visionRange: number;
  visionFovRad: number;
  state: 'PATROL' | 'WAIT' | 'ALERT';
}

export interface CameraState {
  id: string;
  x: number;
  y: number;
  currentAngleRad: number;
  fovRad: number;
  range: number;
  disabled: boolean;
}

export interface LeverState {
  id: string;
  x: number;
  y: number;
  active: boolean;
  mode: 'toggle' | 'timed';
  timer: number;
  durationTicks: number;
  targetIds: string[];
}

export interface PressurePlateState {
  id: string;
  x: number;
  y: number;
  pressed: boolean;
  targetIds: string[];
}

export interface DoorState {
  id: string;
  x: number;
  y: number;
  isOpen: boolean;
  requiredIds: string[];
  logic: 'AND' | 'OR';
}

export interface LaserState {
  id: string;
  cells: Point[];
  isActive: boolean;
  disabled: boolean;
  cycleWarning: boolean;
}

export interface SimulationEvent {
  type:
    | 'STEP'
    | 'GHOST_STEP'
    | 'LEVER_ON'
    | 'LEVER_OFF'
    | 'PLATE_ON'
    | 'PLATE_OFF'
    | 'DOOR_OPEN'
    | 'DOOR_CLOSE'
    | 'LASER_WARN'
    | 'GHOST_DEREZ'
    | 'LOOT_COLLECTED'
    | 'EXIT_UNLOCKED'
    | 'PLAYER_DETECTED_GUARD'
    | 'PLAYER_DETECTED_CAMERA'
    | 'PLAYER_DETECTED_LASER'
    | 'TIME_EXPIRED'
    | 'WON';
  x?: number;
  y?: number;
  actorId?: string;
}

export interface SimulationState {
  tick: number;
  timeLimitTicks: number;
  phase: SimPhase;
  failureReason: FailureReason | null;
  player: ActorState;
  ghosts: ActorState[];
  guards: GuardState[];
  cameras: CameraState[];
  levers: LeverState[];
  pressurePlates: PressurePlateState[];
  doors: DoorState[];
  lasers: LaserState[];
  lootCollected: boolean;
  exitUnlocked: boolean;
  events: SimulationEvent[];
}

export interface ReplayPayload {
  v: 1;
  levelId: number;
  runs: RecordedRun[];
  isDaily?: boolean;
  dailyDateKey?: string;
}
