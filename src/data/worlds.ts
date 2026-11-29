import type { WorldInfo } from '../types/game';

export const WORLDS: WorldInfo[] = [
  {
    id: 1,
    name: 'Training Vault',
    subtitle: 'Levels 1–10',
    description: 'Master grid movement, manual rewinds, levers, and your first patrol guard.',
    mechanicsIntroduced: 'Movement, Levers, Doors, First Ghost, Basic Guard',
    accentColor: '#22D3EE',
  },
  {
    id: 2,
    name: 'Security Facility',
    subtitle: 'Levels 11–20',
    description: 'Coordinate held pressure plates with sweeping wall-mounted cameras.',
    mechanicsIntroduced: 'Pressure Plates, Security Cameras, Multi-Door Locks',
    accentColor: '#38BDF8',
  },
  {
    id: 3,
    name: 'Laser Vault',
    subtitle: 'Levels 21–30',
    description: 'Thread timed laser corridors and cut grid power across synchronized runs.',
    mechanicsIntroduced: 'Cycling Lasers, Switchable Beams, Timed Windows',
    accentColor: '#60A5FA',
  },
  {
    id: 4,
    name: 'The Complex',
    subtitle: 'Levels 31–40',
    description: 'Navigate sprawling multi-wing sectors with three coordinated ghosts.',
    mechanicsIntroduced: '3-Ghost Cap, Multi-Guard Patrols, AND-Gate Doors',
    accentColor: '#818CF8',
  },
  {
    id: 5,
    name: 'The Deep Vault',
    subtitle: 'Levels 41–50',
    description: 'Interlocked security layers with narrow safe alcoves and long timelines.',
    mechanicsIntroduced: 'Interconnected Locks, Narrow Corridors, Extended Runs',
    accentColor: '#A78BFA',
  },
  {
    id: 6,
    name: 'Blacksite',
    subtitle: 'Levels 51–60',
    description: 'Unlock 4-ghost choreography under overlapping camera cones and guard sweeps.',
    mechanicsIntroduced: '4-Ghost Cap, Ghost Exposure Hazards, Crossfire Cones',
    accentColor: '#34D399',
  },
  {
    id: 7,
    name: 'Fractured Realities',
    subtitle: 'Levels 61–70',
    description: 'Four timelines occupy one vault—escort past selves through doors you hold.',
    mechanicsIntroduced: 'Sequential Door Escorts, Synchronized Relays',
    accentColor: '#2DD4BF',
  },
  {
    id: 8,
    name: 'Master Security',
    subtitle: 'Levels 71–80',
    description: 'Large architectural vaults combining patrols, sweepers, and laser relays.',
    mechanicsIntroduced: 'Multi-Stage Heists, Restricted Safe Zones',
    accentColor: '#F59E0B',
  },
  {
    id: 9,
    name: 'The Impossible Heist',
    subtitle: 'Levels 81–90',
    description: 'Multi-room lock cascades demanding ghost survival under heavy surveillance.',
    mechanicsIntroduced: 'Multi-Room Vaults, Tight Timing Cascades',
    accentColor: '#FB923C',
  },
  {
    id: 10,
    name: 'The Final Heist',
    subtitle: 'Levels 91–100',
    description: 'The ultimate test of temporal choreography culminating in Chronos Vault Prime.',
    mechanicsIntroduced: 'Full Mechanics Synthesis, Chronos Vault Prime',
    accentColor: '#F43F5E',
  },
];

export function getWorldInfo(worldId: number): WorldInfo {
  return WORLDS[Math.max(0, Math.min(WORLDS.length - 1, worldId - 1))];
}
