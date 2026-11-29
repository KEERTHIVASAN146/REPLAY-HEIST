import type {
  ActorState,
  GuardState,
  LevelData,
  SimulationState,
} from '../types/game';
import { castRayDistance } from './Grid';

const GHOST_COLORS = ['#38BDF8', '#A78BFA', '#34D399', '#FB923C'];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export class BlueprintRenderer {
  private particles: Particle[] = [];
  private lastProcessedTick = -1;

  public resetEffects(): void {
    this.particles = [];
    this.lastProcessedTick = -1;
  }

  public spawnDerezBurst(tileX: number, tileY: number, color = '#38BDF8'): void {
    for (let i = 0; i < 18; i++) {
      const angle = (Math.PI * 2 * i) / 18 + (i % 3) * 0.15;
      const speed = 0.03 + (i % 4) * 0.02;
      this.particles.push({
        x: tileX + 0.5,
        y: tileY + 0.5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 24,
        maxLife: 24,
        color,
        size: 3,
      });
    }
  }

  public spawnPulse(tileX: number, tileY: number, color: string): void {
    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI * 2 * i) / 10;
      const speed = 0.025;
      this.particles.push({
        x: tileX + 0.5,
        y: tileY + 0.5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 18,
        maxLife: 18,
        color,
        size: 2.5,
      });
    }
  }

  private ingestEvents(state: SimulationState): void {
    if (state.tick === this.lastProcessedTick) {
      return;
    }
    this.lastProcessedTick = state.tick;

    for (let i = 0; i < state.events.length; i++) {
      const ev = state.events[i];
      if (ev.type === 'GHOST_DEREZ' && ev.x !== undefined && ev.y !== undefined) {
        const idx = ev.actorId ? Number(ev.actorId.replace('G', '')) - 1 : 0;
        this.spawnDerezBurst(ev.x, ev.y, GHOST_COLORS[idx % GHOST_COLORS.length]);
      } else if (ev.type === 'LOOT_COLLECTED' && ev.x !== undefined && ev.y !== undefined) {
        this.spawnPulse(ev.x, ev.y, '#F59E0B');
      } else if (ev.type === 'LEVER_ON' && ev.x !== undefined && ev.y !== undefined) {
        this.spawnPulse(ev.x, ev.y, '#22D3EE');
      }
    }

    for (let i = 0; i < state.dominoEvents.length; i++) {
      const dev = state.dominoEvents[i];
      if (dev.affectedSystem === 'POWER') {
        const c = state.powerCircuits.find((p) => p.id === dev.targetId);
        if (c?.nodePos) {
          this.spawnPulse(
            c.nodePos.x,
            c.nodePos.y,
            dev.newState === 'OVERLOADED' ? '#EF4444' : '#22D3EE'
          );
        }
      } else if (dev.affectedSystem === 'GUARD') {
        const g = state.guards.find((item) => item.id === dev.targetId);
        if (g?.investigateTarget) {
          this.spawnPulse(g.investigateTarget.x, g.investigateTarget.y, '#F59E0B');
        }
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.92;
      p.vy *= 0.92;
      p.life--;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  private getInterpolatedPos(
    actor: ActorState | GuardState,
    alpha: number,
    isMovingCheck: boolean
  ): { rx: number; ry: number } {
    if (!isMovingCheck || actor.moveDuration <= 0 || actor.moveTimer <= 0) {
      return { rx: actor.x, ry: actor.y };
    }
    const elapsed = actor.moveDuration - actor.moveTimer + alpha;
    const t = Math.max(0, Math.min(1, elapsed / actor.moveDuration));
    return {
      rx: actor.fromX + (actor.toX - actor.fromX) * t,
      ry: actor.fromY + (actor.toY - actor.fromY) * t,
    };
  }

  public render(
    ctx: CanvasRenderingContext2D,
    canvasWidth: number,
    canvasHeight: number,
    level: LevelData,
    state: SimulationState,
    alpha: number,
    options?: {
      rewindProgress?: number; // 0..1 when rewinding
      showWiring?: boolean;
    }
  ): void {
    this.ingestEvents(state);

    // Clear deep blueprint slate background
    ctx.fillStyle = '#0B1120';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    const padding = 34;
    const availW = Math.max(100, canvasWidth - padding * 2);
    const availH = Math.max(100, canvasHeight - padding * 2);
    const tileSize = Math.floor(Math.min(availW / level.width, availH / level.height));
    const boardW = tileSize * level.width;
    const boardH = tileSize * level.height;
    const offsetX = Math.floor((canvasWidth - boardW) / 2);
    const offsetY = Math.floor((canvasHeight - boardH) / 2);

    ctx.save();
    ctx.translate(offsetX, offsetY);

    // 1. Blueprint ruler coordinates around perimeter
    this.drawBlueprintCoordinates(ctx, level, tileSize, boardW, boardH);

    // 2. Floor & grid
    this.drawFloorAndWalls(ctx, level, tileSize, boardW, boardH);

    // 3. Blueprint circuit wiring connecting switches to doors/lasers/cameras
    if (options?.showWiring !== false) {
      this.drawCircuitWiring(ctx, level, state, tileSize);
    }

    // 4. Exit & Loot pads (under characters)
    this.drawExit(ctx, level, state, tileSize);
    if (!state.lootCollected) {
      this.drawLoot(ctx, level, state, tileSize);
    }

    // 5. Pressure plates & Levers
    this.drawPressurePlates(ctx, state, tileSize);
    this.drawLevers(ctx, state, tileSize);

    // 6. Doors
    this.drawDoors(ctx, state, tileSize);

    // 7. Lasers
    this.drawLasers(ctx, state, tileSize);

    // 8. Occluded Vision Cones (Cameras + Guards)
    this.drawVisionCones(ctx, level, state, tileSize, alpha);

    // 9. Cameras
    this.drawCameras(ctx, state, tileSize);

    // 10. Ghosts (layered past selves)
    for (let i = 0; i < state.ghosts.length; i++) {
      const ghost = state.ghosts[i];
      if (!ghost.alive) continue;
      this.drawGhost(
        ctx,
        ghost,
        i,
        GHOST_COLORS[i % GHOST_COLORS.length],
        tileSize,
        alpha,
        state.tick
      );
    }

    // 11. Guards
    for (let i = 0; i < state.guards.length; i++) {
      this.drawGuard(ctx, state.guards[i], tileSize, alpha);
    }

    // 12. Active Player
    this.drawPlayer(ctx, state.player, tileSize, alpha, state.tick);

    // 13. Particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const opacity = p.life / p.maxLife;
      ctx.globalAlpha = opacity;
      ctx.fillStyle = p.color;
      ctx.fillRect(
        p.x * tileSize - p.size / 2,
        p.y * tileSize - p.size / 2,
        p.size,
        p.size
      );
    }
    ctx.globalAlpha = 1;

    // Outer blueprint frame
    ctx.strokeStyle = '#2A3E5E';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, boardW, boardH);

    ctx.restore();

    // 14. Rewind blueprint scan sweep overlay
    if (options?.rewindProgress && options.rewindProgress > 0) {
      const p = options.rewindProgress;
      ctx.save();
      ctx.fillStyle = `rgba(14, 165, 233, ${0.14 * (1 - Math.abs(p - 0.5) * 1.4)})`;
      ctx.fillRect(0, 0, canvasWidth, canvasHeight);
      const scanY = canvasHeight * (1 - p);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, scanY);
      ctx.lineTo(canvasWidth, scanY);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawBlueprintCoordinates(
    ctx: CanvasRenderingContext2D,
    level: LevelData,
    tileSize: number,
    boardW: number,
    boardH: number
  ): void {
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let x = 0; x < level.width; x++) {
      const label = String(x + 1).padStart(2, '0');
      ctx.fillText(label, (x + 0.5) * tileSize, -12);
    }

    ctx.textAlign = 'right';
    for (let y = 0; y < level.height; y++) {
      const letter = String.fromCharCode(65 + (y % 26));
      ctx.fillText(letter, -10, (y + 0.5) * tileSize);
    }

    // Subtle drafting tick marks along bottom & right
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, boardH + 8);
    ctx.lineTo(boardW, boardH + 8);
    ctx.stroke();
  }

  private drawFloorAndWalls(
    ctx: CanvasRenderingContext2D,
    level: LevelData,
    tileSize: number,
    boardW: number,
    boardH: number
  ): void {
    // Base vault floor
    ctx.fillStyle = '#131C31';
    ctx.fillRect(0, 0, boardW, boardH);

    // Drafting grid lines
    ctx.strokeStyle = '#1B2842';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < level.width; x++) {
      const px = x * tileSize + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, boardH);
    }
    for (let y = 1; y < level.height; y++) {
      const py = y * tileSize + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(boardW, py);
    }
    ctx.stroke();

    // Subtle crosshair ticks at every 2nd grid intersection
    ctx.strokeStyle = '#243452';
    ctx.beginPath();
    for (let x = 2; x < level.width; x += 2) {
      for (let y = 2; y < level.height; y += 2) {
        const cx = x * tileSize;
        const cy = y * tileSize;
        ctx.moveTo(cx - 2.5, cy);
        ctx.lineTo(cx + 2.5, cy);
        ctx.moveTo(cx, cy - 2.5);
        ctx.lineTo(cx, cy + 2.5);
      }
    }
    ctx.stroke();

    // Solid blueprint walls
    for (let y = 0; y < level.height; y++) {
      const row = level.layout[y];
      for (let x = 0; x < level.width; x++) {
        if (row[x] === '#') {
          const wx = x * tileSize;
          const wy = y * tileSize;

          ctx.fillStyle = '#1E2B44';
          ctx.fillRect(wx, wy, tileSize, tileSize);

          // Diagonal blueprint hatch inside wall
          ctx.save();
          ctx.beginPath();
          ctx.rect(wx, wy, tileSize, tileSize);
          ctx.clip();
          ctx.strokeStyle = '#293A59';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(wx - tileSize * 0.2, wy + tileSize);
          ctx.lineTo(wx + tileSize, wy - tileSize * 0.2);
          ctx.moveTo(wx, wy + tileSize * 1.4);
          ctx.lineTo(wx + tileSize * 1.4, wy);
          ctx.stroke();
          ctx.restore();

          // Edge stroke only against floor cells for crisp architectural silhouette
          ctx.strokeStyle = '#3B5278';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          if (y > 0 && level.layout[y - 1][x] !== '#') {
            ctx.moveTo(wx, wy + 0.5);
            ctx.lineTo(wx + tileSize, wy + 0.5);
          }
          if (y < level.height - 1 && level.layout[y + 1][x] !== '#') {
            ctx.moveTo(wx, wy + tileSize - 0.5);
            ctx.lineTo(wx + tileSize, wy + tileSize - 0.5);
          }
          if (x > 0 && row[x - 1] !== '#') {
            ctx.moveTo(wx + 0.5, wy);
            ctx.lineTo(wx + 0.5, wy + tileSize);
          }
          if (x < level.width - 1 && row[x + 1] !== '#') {
            ctx.moveTo(wx + tileSize - 0.5, wy);
            ctx.lineTo(wx + tileSize - 0.5, wy + tileSize);
          }
          ctx.stroke();
        }
      }
    }
  }

  private drawCircuitWiring(
    ctx: CanvasRenderingContext2D,
    level: LevelData,
    state: SimulationState,
    tileSize: number
  ): void {
    const targetCenters = new Map<string, { x: number; y: number }>();
    for (const d of level.doors) {
      targetCenters.set(d.id, { x: d.x + 0.5, y: d.y + 0.5 });
    }
    for (const l of level.lasers) {
      if (l.cells[0]) {
        targetCenters.set(l.id, { x: l.cells[0].x + 0.5, y: l.cells[0].y + 0.5 });
      }
    }
    for (const c of level.cameras) {
      targetCenters.set(c.id, { x: c.x + 0.5, y: c.y + 0.5 });
    }
    for (const lv of level.levers) {
      targetCenters.set(lv.id, { x: lv.x + 0.5, y: lv.y + 0.5 });
    }
    for (const pl of level.pressurePlates) {
      targetCenters.set(pl.id, { x: pl.x + 0.5, y: pl.y + 0.5 });
    }
    for (const pc of state.powerCircuits) {
      if (pc.nodePos) {
        targetCenters.set(pc.id, { x: pc.nodePos.x + 0.5, y: pc.nodePos.y + 0.5 });
      }
    }

    const drawOrthoWire = (
      sx: number,
      sy: number,
      dx: number,
      dy: number,
      strokeStyle: string,
      lineWidth: number,
      dashed: boolean,
      pulseProgress: number | null
    ) => {
      ctx.save();
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.setLineDash(dashed ? [4, 4] : []);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(dx, sy);
      ctx.lineTo(dx, dy);
      ctx.stroke();

      if (pulseProgress !== null && pulseProgress >= 0 && pulseProgress <= 1) {
        const horizLen = Math.abs(dx - sx);
        const vertLen = Math.abs(dy - sy);
        const totalLen = horizLen + vertLen;
        if (totalLen > 1) {
          const dist = pulseProgress * totalLen;
          const px =
            dist <= horizLen
              ? sx + Math.sign(dx - sx) * dist
              : dx;
          const py =
            dist <= horizLen
              ? sy
              : sy + Math.sign(dy - sy) * (dist - horizLen);
          ctx.setLineDash([]);
          ctx.fillStyle = '#67E8F9';
          ctx.beginPath();
          ctx.arc(px, py, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    };

    const drawWire = (
      fromX: number,
      fromY: number,
      targetIds: string[],
      active: boolean
    ) => {
      for (const tid of targetIds) {
        const dest = targetCenters.get(tid);
        if (!dest) continue;
        drawOrthoWire(
          (fromX + 0.5) * tileSize,
          (fromY + 0.5) * tileSize,
          dest.x * tileSize,
          dest.y * tileSize,
          active ? 'rgba(34, 211, 238, 0.42)' : 'rgba(71, 85, 105, 0.35)',
          active ? 1.5 : 1,
          true,
          null
        );
      }
    };

    for (const l of state.levers) {
      drawWire(l.x, l.y, l.targetIds, l.active);
    }
    for (const p of state.pressurePlates) {
      drawWire(p.x, p.y, p.targetIds, p.pressed);
    }

    // Domino Power Network conduits & traveling signal pulses
    if (level.dominoRules && level.dominoRules.length > 0) {
      const drawnPairs = new Set<string>();
      const primaryNode = state.powerCircuits.find((c) => c.nodePos)?.nodePos ?? null;

      for (const rule of level.dominoRules) {
        const src =
          rule.trigger.sourceId !== '*'
            ? targetCenters.get(rule.trigger.sourceId)
            : primaryNode
              ? { x: primaryNode.x + 0.5, y: primaryNode.y + 0.5 }
              : undefined;
        if (!src) continue;

        for (const cons of rule.consequences) {
          let dest = targetCenters.get(cons.targetId);
          if (!dest && cons.investigatePos) {
            dest = { x: cons.investigatePos.x + 0.5, y: cons.investigatePos.y + 0.5 };
          }
          if (!dest) continue;

          const pairKey = `${src.x},${src.y}->${dest.x},${dest.y}`;
          if (drawnPairs.has(pairKey)) continue;
          drawnPairs.add(pairKey);

          const recentEv = [...state.dominoHistory]
            .reverse()
            .find(
              (ev) =>
                ev.targetId === cons.targetId &&
                state.tick - ev.tick >= 0 &&
                state.tick - ev.tick < 45
            );
          const pulse = recentEv ? (state.tick - recentEv.tick) / 45 : null;

          const circuit =
            cons.system === 'POWER'
              ? state.powerCircuits.find((c) => c.id === cons.targetId)
              : state.powerCircuits[0];

          const isOverloaded = Boolean(circuit?.overloaded);
          const isLit = pulse !== null || Boolean(circuit?.powered && !circuit.overloaded);

          const strokeColor = isOverloaded
            ? 'rgba(239, 68, 68, 0.55)'
            : pulse !== null
              ? 'rgba(34, 211, 238, 0.78)'
              : isLit
                ? 'rgba(245, 158, 11, 0.34)'
                : 'rgba(51, 65, 85, 0.42)';

          drawOrthoWire(
            src.x * tileSize,
            src.y * tileSize,
            dest.x * tileSize,
            dest.y * tileSize,
            strokeColor,
            pulse !== null ? 2 : 1.25,
            !isLit || isOverloaded,
            pulse
          );
        }
      }
    }

    // Power circuit junction nodes on floor
    for (const circuit of state.powerCircuits) {
      if (!circuit.nodePos) continue;
      const cx = (circuit.nodePos.x + 0.5) * tileSize;
      const cy = (circuit.nodePos.y + 0.5) * tileSize;
      const r = tileSize * 0.24;

      ctx.save();
      ctx.fillStyle = circuit.overloaded
        ? 'rgba(239, 68, 68, 0.2)'
        : circuit.powered
          ? 'rgba(34, 211, 238, 0.16)'
          : 'rgba(30, 41, 59, 0.75)';
      ctx.strokeStyle = circuit.overloaded
        ? '#EF4444'
        : circuit.powered
          ? '#22D3EE'
          : '#475569';
      ctx.lineWidth = 1.5;

      // Octagonal/diamond relay housing
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 8px "JetBrains Mono", monospace';
      ctx.fillStyle = circuit.overloaded
        ? '#FCA5A5'
        : circuit.powered
          ? '#67E8F9'
          : '#64748B';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(circuit.overloaded ? 'OVL' : 'PWR', cx, cy);
      ctx.restore();
    }

    // Guard investigation disturbance beacons
    for (const g of state.guards) {
      if (g.state === 'INVESTIGATE' && g.investigateTarget) {
        const tx = (g.investigateTarget.x + 0.5) * tileSize;
        const ty = (g.investigateTarget.y + 0.5) * tileSize;
        const pulseR = tileSize * (0.28 + Math.sin(state.tick * 0.2) * 0.06);
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.arc(tx, ty, pulseR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawPressurePlates(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    tileSize: number
  ): void {
    for (let i = 0; i < state.pressurePlates.length; i++) {
      const p = state.pressurePlates[i];
      const cx = (p.x + 0.5) * tileSize;
      const cy = (p.y + 0.5) * tileSize;
      const r = tileSize * 0.34;

      ctx.save();
      ctx.fillStyle = p.pressed ? 'rgba(34, 211, 238, 0.22)' : 'rgba(245, 158, 11, 0.12)';
      ctx.strokeStyle = p.pressed ? '#22D3EE' : '#F59E0B';
      ctx.lineWidth = 1.75;

      ctx.beginPath();
      ctx.rect(cx - r, cy - r, r * 2, r * 2);
      ctx.fill();
      ctx.stroke();

      // Inner pressure pad corners
      const ir = r * 0.52;
      ctx.strokeStyle = p.pressed ? '#67E8F9' : '#D97706';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - ir, cy - ir, ir * 2, ir * 2);
      ctx.restore();
    }
  }

  private drawLevers(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    tileSize: number
  ): void {
    for (let i = 0; i < state.levers.length; i++) {
      const l = state.levers[i];
      const cx = (l.x + 0.5) * tileSize;
      const cy = (l.y + 0.5) * tileSize;
      const r = tileSize * 0.26;

      ctx.save();
      // Base housing
      ctx.fillStyle = l.locked ? '#3B1923' : '#1E293B';
      ctx.strokeStyle = l.locked ? '#EF4444' : l.active ? '#22D3EE' : '#F59E0B';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Lever arm
      const angle = l.active ? -Math.PI / 4 : (-3 * Math.PI) / 4;
      ctx.strokeStyle = l.locked ? '#FCA5A5' : l.active ? '#67E8F9' : '#FBBF24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * r * 1.15, cy + Math.sin(angle) * r * 1.15);
      ctx.stroke();

      // Timed lever countdown arc
      if (l.mode === 'timed' && l.active && l.durationTicks > 0) {
        const ratio = l.timer / l.durationTicks;
        ctx.strokeStyle = '#22D3EE';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawDoors(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    tileSize: number
  ): void {
    for (let i = 0; i < state.doors.length; i++) {
      const d = state.doors[i];
      const x = d.x * tileSize;
      const y = d.y * tileSize;

      ctx.save();
      if (d.isOpen) {
        ctx.fillStyle = 'rgba(16, 185, 129, 0.1)';
        ctx.fillRect(x + 2, y + 2, tileSize - 4, tileSize - 4);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(x + 3, y + 3, tileSize - 6, tileSize - 6);
      } else {
        ctx.fillStyle = d.locked ? '#3A1F2B' : '#2D3A52';
        ctx.fillRect(x + 1, y + 1, tileSize - 2, tileSize - 2);
        ctx.strokeStyle = d.locked ? '#EF4444' : '#F59E0B';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 2, y + 2, tileSize - 4, tileSize - 4);

        // Lock bars
        ctx.strokeStyle = d.locked ? '#FCA5A5' : '#94A3B8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 6, y + tileSize * 0.5);
        ctx.lineTo(x + tileSize - 6, y + tileSize * 0.5);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawLasers(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    tileSize: number
  ): void {
    for (let i = 0; i < state.lasers.length; i++) {
      const laser = state.lasers[i];
      if (laser.cells.length === 0) continue;

      ctx.save();
      for (const cell of laser.cells) {
        const cx = (cell.x + 0.5) * tileSize;
        const cy = (cell.y + 0.5) * tileSize;

        if (laser.disabled) {
          ctx.fillStyle = 'rgba(71, 85, 105, 0.35)';
          ctx.beginPath();
          ctx.arc(cx, cy, 3, 0, Math.PI * 2);
          ctx.fill();
        } else if (laser.isActive) {
          // Glow + beam
          ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
          ctx.fillRect(cell.x * tileSize + 2, cell.y * tileSize + 2, tileSize - 4, tileSize - 4);

          ctx.strokeStyle = '#EF4444';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(cell.x * tileSize + 3, cy);
          ctx.lineTo((cell.x + 1) * tileSize - 3, cy);
          ctx.moveTo(cx, cell.y * tileSize + 3);
          ctx.lineTo(cx, (cell.y + 1) * tileSize - 3);
          ctx.stroke();

          ctx.strokeStyle = '#FCA5A5';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else if (laser.cycleWarning) {
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(
            cell.x * tileSize + 4,
            cell.y * tileSize + 4,
            tileSize - 8,
            tileSize - 8
          );
        } else {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.2)';
          ctx.beginPath();
          ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  private drawVisionCones(
    ctx: CanvasRenderingContext2D,
    level: LevelData,
    state: SimulationState,
    tileSize: number,
    alpha: number
  ): void {
    const drawCone = (
      ox: number,
      oy: number,
      facingRad: number,
      fovRad: number,
      range: number,
      fillColor: string,
      strokeColor: string
    ) => {
      const rays = 24;
      const startAngle = facingRad - fovRad * 0.5;
      const cx = (ox + 0.5) * tileSize;
      const cy = (oy + 0.5) * tileSize;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let r = 0; r <= rays; r++) {
        const ang = startAngle + (fovRad * r) / rays;
        const dist = castRayDistance(level, state.doors, Math.round(ox), Math.round(oy), ang, range);
        ctx.lineTo(
          cx + Math.cos(ang) * dist * tileSize,
          cy + Math.sin(ang) * dist * tileSize
        );
      }
      ctx.closePath();
      ctx.fillStyle = fillColor;
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    };

    // Camera cones
    for (let i = 0; i < state.cameras.length; i++) {
      const cam = state.cameras[i];
      if (cam.disabled) continue;
      drawCone(
        cam.x,
        cam.y,
        cam.currentAngleRad,
        cam.fovRad,
        cam.range,
        'rgba(239, 68, 68, 0.16)',
        'rgba(248, 113, 113, 0.45)'
      );
    }

    // Guard cones
    for (let i = 0; i < state.guards.length; i++) {
      const g = state.guards[i];
      const { rx, ry } = this.getInterpolatedPos(g, alpha, g.moveTimer > 0);
      drawCone(
        rx,
        ry,
        g.facingAngleRad,
        g.visionFovRad,
        g.visionRange,
        g.state === 'ALERT' || g.state === 'INVESTIGATE'
          ? 'rgba(245, 158, 11, 0.22)'
          : 'rgba(239, 68, 68, 0.2)',
        g.state === 'ALERT' || g.state === 'INVESTIGATE'
          ? 'rgba(251, 191, 36, 0.6)'
          : 'rgba(239, 68, 68, 0.55)'
      );
    }
  }

  private drawCameras(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    tileSize: number
  ): void {
    for (let i = 0; i < state.cameras.length; i++) {
      const cam = state.cameras[i];
      const cx = (cam.x + 0.5) * tileSize;
      const cy = (cam.y + 0.5) * tileSize;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(cam.currentAngleRad);

      ctx.fillStyle = cam.disabled ? '#475569' : '#1E293B';
      ctx.strokeStyle = cam.disabled ? '#64748B' : '#F87171';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.rect(-tileSize * 0.2, -tileSize * 0.14, tileSize * 0.42, tileSize * 0.28);
      ctx.fill();
      ctx.stroke();

      // Lens dot
      ctx.fillStyle = cam.disabled ? '#64748B' : '#EF4444';
      ctx.beginPath();
      ctx.arc(tileSize * 0.16, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawLoot(
    ctx: CanvasRenderingContext2D,
    level: LevelData,
    state: SimulationState,
    tileSize: number
  ): void {
    const cx = (level.loot.x + 0.5) * tileSize;
    const cy = (level.loot.y + 0.5) * tileSize;
    const r = tileSize * 0.27;
    const pulse = 1 + Math.sin(state.tick * 0.1) * 0.08;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(pulse, pulse);

    // Outer blueprint ring
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.35, 0, Math.PI * 2);
    ctx.stroke();

    // Diamond core
    ctx.fillStyle = '#F59E0B';
    ctx.strokeStyle = '#FEF3C7';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawExit(
    ctx: CanvasRenderingContext2D,
    level: LevelData,
    state: SimulationState,
    tileSize: number
  ): void {
    const x = level.exit.x * tileSize;
    const y = level.exit.y * tileSize;
    const cx = x + tileSize * 0.5;
    const cy = y + tileSize * 0.5;
    const unlocked = state.exitUnlocked;

    ctx.save();
    ctx.fillStyle = unlocked ? 'rgba(16, 185, 129, 0.18)' : 'rgba(71, 85, 105, 0.15)';
    ctx.strokeStyle = unlocked ? '#10B981' : '#475569';
    ctx.lineWidth = 2;
    ctx.fillRect(x + 3, y + 3, tileSize - 6, tileSize - 6);
    ctx.strokeRect(x + 3, y + 3, tileSize - 6, tileSize - 6);

    ctx.font = '700 9px "JetBrains Mono", monospace';
    ctx.fillStyle = unlocked ? '#6EE7B7' : '#64748B';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(unlocked ? 'EXIT' : 'LOCK', cx, cy);
    ctx.restore();
  }

  private drawGuard(
    ctx: CanvasRenderingContext2D,
    guard: GuardState,
    tileSize: number,
    alpha: number
  ): void {
    const { rx, ry } = this.getInterpolatedPos(guard, alpha, guard.moveTimer > 0);
    const cx = (rx + 0.5) * tileSize;
    const cy = (ry + 0.5) * tileSize;
    const r = tileSize * 0.28;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(guard.facingAngleRad);

    ctx.fillStyle =
      guard.state === 'ALERT'
        ? '#F59E0B'
        : guard.state === 'INVESTIGATE'
          ? '#D97706'
          : '#DC2626';
    ctx.strokeStyle = guard.state === 'INVESTIGATE' ? '#FDE68A' : '#FCA5A5';
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Facing visor wedge
    ctx.fillStyle = '#FEF2F2';
    ctx.beginPath();
    ctx.moveTo(r * 0.95, 0);
    ctx.lineTo(r * 0.2, -r * 0.45);
    ctx.lineTo(r * 0.2, r * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (guard.state === 'INVESTIGATE') {
      ctx.save();
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FCD34D';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('?', cx, cy - r - 2);
      ctx.restore();
    }
  }

  private drawGhost(
    ctx: CanvasRenderingContext2D,
    ghost: ActorState,
    index: number,
    color: string,
    tileSize: number,
    alpha: number,
    tick: number
  ): void {
    const { rx, ry } = this.getInterpolatedPos(ghost, alpha, ghost.moveTimer > 0);
    const cx = (rx + 0.5) * tileSize;
    const cy = (ry + 0.5) * tileSize;
    const r = tileSize * 0.27;

    ctx.save();
    ctx.globalAlpha = 0.72 + Math.sin(tick * 0.15 + index) * 0.1;

    // Dashed hologram ring
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Translucent body
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Ghost label G1..G4
    ctx.globalAlpha = 0.95;
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`G${index + 1}`, cx, cy);

    // Interact flash
    if (ghost.lastInteractTick !== null && tick - ghost.lastInteractTick < 14) {
      const p = (tick - ghost.lastInteractTick) / 14;
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r + p * 12, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    player: ActorState,
    tileSize: number,
    alpha: number,
    tick: number
  ): void {
    const { rx, ry } = this.getInterpolatedPos(player, alpha, player.moveTimer > 0);
    const cx = (rx + 0.5) * tileSize;
    const cy = (ry + 0.5) * tileSize;
    const r = tileSize * 0.29;

    ctx.save();
    // Subtle cyan halo
    ctx.fillStyle = 'rgba(34, 211, 238, 0.16)';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
    ctx.fill();

    // Main operative disc
    ctx.fillStyle = '#06B6D4';
    ctx.strokeStyle = '#E0F2FE';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Direction indicator dot
    let vx = 0;
    let vy = 0;
    if (player.facing === 'UP') vy = -1;
    else if (player.facing === 'DOWN') vy = 1;
    else if (player.facing === 'LEFT') vx = -1;
    else vx = 1;

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx + vx * r * 0.55, cy + vy * r * 0.55, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Interaction ripple
    if (player.lastInteractTick !== null && tick - player.lastInteractTick < 16) {
      const p = (tick - player.lastInteractTick) / 16;
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = '#22D3EE';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r + p * 14, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}
