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

export type DominoSystemType =
  | 'POWER'
  | 'DOOR'
  | 'LASER'
  | 'CAMERA'
  | 'GUARD'
  | 'MECHANISM';

export interface PowerCircuitConfig {
  id: string;
  label: string;
  initialPowered: boolean;
  initialRoute?: string;
  nodePos?: Point;
}

export interface PowerCircuitState {
  id: string;
  label: string;
  powered: boolean;
  overloaded: boolean;
  route: string;
  nodePos: Point | null;
  lastChangedTick: number;
}

export type DominoTriggerType =
  | 'LEVER_ACTIVATED'
  | 'LEVER_DEACTIVATED'
  | 'PLATE_PRESSED'
  | 'PLATE_RELEASED'
  | 'CIRCUIT_POWERED'
  | 'CIRCUIT_UNPOWERED'
  | 'CIRCUIT_OVERLOADED'
  | 'DOOR_OPENED'
  | 'DOOR_CLOSED'
  | 'LASER_ACTIVATED'
  | 'LASER_DEACTIVATED';

export interface DominoTrigger {
  type: DominoTriggerType;
  sourceId: string;
}

export type DominoCondition =
  | { kind: 'PLATE_ACTIVE'; id: string }
  | { kind: 'PLATE_INACTIVE'; id: string }
  | { kind: 'LEVER_ACTIVE'; id: string }
  | { kind: 'LEVER_INACTIVE'; id: string }
  | { kind: 'CIRCUIT_POWERED'; id: string }
  | { kind: 'CIRCUIT_UNPOWERED'; id: string }
  | { kind: 'CIRCUIT_NOT_OVERLOADED'; id: string }
  | { kind: 'DOOR_OPEN'; id: string }
  | { kind: 'DOOR_CLOSED'; id: string }
  | { kind: 'LASER_ACTIVE'; id: string }
  | { kind: 'LASER_INACTIVE'; id: string }
  | { kind: 'GHOST_COUNT_AT_LEAST'; count: number };

export type DominoOperation =
  | 'POWER_ON'
  | 'POWER_OFF'
  | 'SET_ROUTE'
  | 'OVERLOAD'
  | 'OPEN'
  | 'CLOSE'
  | 'LOCK'
  | 'UNLOCK'
  | 'ACTIVATE'
  | 'DEACTIVATE'
  | 'RESTORE_CYCLE'
  | 'ROTATE'
  | 'BACKUP_SWEEP'
  | 'DISABLE'
  | 'ENABLE'
  | 'INVESTIGATE'
  | 'REROUTE'
  | 'RETURN_PATROL'
  | 'LOCK_LEVER'
  | 'UNLOCK_LEVER'
  | 'FORCE_LEVER_ON'
  | 'FORCE_LEVER_OFF';

export interface DominoConsequence {
  system: DominoSystemType;
  targetId: string;
  operation: DominoOperation;
  route?: string;
  angleDeg?: number;
  sweepAngleDeg?: number;
  sweepPeriodTicks?: number;
  investigatePos?: Point;
  durationTicks?: number;
  waypoints?: GuardWaypoint[];
  notification?: string;
  emitTrigger?: DominoTrigger;
}

export interface DominoRule {
  id: string;
  trigger: DominoTrigger;
  conditions?: DominoCondition[];
  consequences: DominoConsequence[];
}

export interface DominoEvent {
  id: string;
  sourceAction: string;
  triggeringEntity: string;
  tick: number;
  affectedSystem: DominoSystemType;
  targetId: string;
  previousState: string;
  newState: string;
  parentEventId: string | null;
  label: string;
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
  powerCircuits?: PowerCircuitConfig[];
  dominoRules?: DominoRule[];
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
  noFailCleared?: boolean;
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
  currentWorld?: number;
  currentLevel?: number;
  saveVersion?: number;
}

export type PlayerRankTitle =
  | 'Rookie Thief'
  | 'Shadow Operative'
  | 'Ghost Coordinator'
  | 'Vault Specialist'
  | 'Master Heister'
  | 'Domino Architect'
  | 'Legendary Phantom';

export interface LocalPlayerCredentials {
  playerId: string;
  username: string;
  avatarSeed: string;
  recoveryToken: string;
}

export interface PlayerStatistics {
  totalLevelsCompleted: number;
  totalHeistsAttempted: number;
  totalSuccessfulHeists: number;
  totalFailedRuns: number;
  totalGhostsUsed: number;
  bestCompletionTimeTicks: number | null;
  totalBestTimeTicks: number;
  totalSRanks: number;
  totalARanks: number;
  totalBRanks: number;
  totalNoFailClears: number;
  dailyChallengesCompleted: number;
  totalScore: number;
}

export interface PlayerProfileSummary {
  playerId: string;
  username: string;
  avatarSeed: string;
  playerRank: PlayerRankTitle;
  createdAt: string;
  lastPlayedAt: string;
  currentWorld: number;
  currentLevel: number;
  leaderboardPosition: number | null;
  totalPlayers: number;
  statistics: PlayerStatistics;
  progression: ProgressionData;
  settings: GameSettings;
}

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  username: string;
  avatarSeed: string;
  playerRank: PlayerRankTitle;
  completedLevelsCount: number;
  sRanksCount: number;
  totalScore: number;
  successfulHeists: number;
  totalBestTimeTicks: number;
}

export type CloudSaveStatus =
  | 'IDLE'
  | 'SAVING'
  | 'SAVED'
  | 'ERROR_RETRYING'
  | 'OFFLINE_QUEUED';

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
  state: 'PATROL' | 'WAIT' | 'ALERT' | 'INVESTIGATE';
  investigateTarget: Point | null;
  investigateTimer: number;
  activeWaypoints: GuardWaypoint[];
}

export interface CameraState {
  id: string;
  x: number;
  y: number;
  baseAngleDeg: number;
  sweepAngleDeg: number;
  sweepPeriodTicks: number;
  currentAngleRad: number;
  fovRad: number;
  range: number;
  disabled: boolean;
  dominoDisabled: boolean;
}

export interface LeverState {
  id: string;
  x: number;
  y: number;
  active: boolean;
  locked: boolean;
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
  dominoOverride: 'OPEN' | 'CLOSED' | null;
  locked: boolean;
  requiredIds: string[];
  logic: 'AND' | 'OR';
}

export interface LaserState {
  id: string;
  cells: Point[];
  isActive: boolean;
  disabled: boolean;
  dominoOverride: 'ON' | 'OFF' | null;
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
  powerCircuits: PowerCircuitState[];
  lootCollected: boolean;
  exitUnlocked: boolean;
  events: SimulationEvent[];
  dominoEvents: DominoEvent[];
  dominoHistory: DominoEvent[];
}

export interface ReplayPayload {
  v: 1;
  levelId: number;
  runs: RecordedRun[];
  isDaily?: boolean;
  dailyDateKey?: string;
}
