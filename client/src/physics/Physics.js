import { WeaponDefinitions, WeaponType } from '../weapons/WeaponSystem.js';

/**
 * Sistema di fisica per proiettili balistici e collisioni
 */
export class Physics {
  static GRAVITY = 980; // pixels/s^2 (simula 9.8 m/s^2)
  static TIME_STEP = 1 / 60; // 60 FPS

  /**
   * Simula un colpo balistico e restituisce la traiettoria completa
   * @param {number} startX - Posizione X iniziale
   * @param {number} startY - Posizione Y iniziale
   * @param {number} angle - Angolo in gradi (0 = orizzontale destra, 90 = su, -90 = giù)
   * @param {number} power - Potenza [0, 1]
   * @param {number} maxVelocity - Velocità massima in pixels/s
   * @param {TerrainMask} terrain - Mappa del terreno
   * @param {Array<{x, y, hp, isAlive}>} beetles - Array di scarabei per collision detection
   * @param {DeterministicRandom} rng - Generatore casuale deterministico
   * @param {Object} weaponDef - Definizione dell'arma (opzionale)
   * @param {{normal:number, tangent:number, slide?:object}|null} surface - terreno
   *   bagnato (Weather.WET_BOUNCE): rimbalzi più morbidi; innevato
   *   (Weather.SNOW_SURFACE, con slide): la bomba smette di rimbalzare e scivola;
   *   null = terreno asciutto
   * @returns {Object} Risultato della simulazione
   */
  static simulateShot(startX, startY, angle, power, maxVelocity, terrain, beetles, rng, weaponDef = null, surface = null) {
    // Usa i valori dell'arma se disponibili, altrimenti default
    const gravity = weaponDef ? weaponDef.gravity : Physics.GRAVITY;
    const actualMaxVelocity = weaponDef ? weaponDef.maxVelocity : maxVelocity;
    const bounces = weaponDef ? weaponDef.bounces : false;
    const bounceDecay = weaponDef ? (weaponDef.bounceDecay || 0.6) : 0.6;
    const maxBounces = weaponDef ? (weaponDef.maxBounces || 5) : 5;
    const explodeOnImpact = weaponDef ? weaponDef.explodeOnImpact : true;
    // Razzo: spinta forte (quasi dritto) fino a metà campo, poi cala e cade
    const thrust = weaponDef && weaponDef.thrust ? weaponDef.thrust : null;
    const burnoutDistance = thrust ? thrust.distanceFraction * terrain.width : Infinity;
    let burnoutTime = null; // quando la spinta ha cominciato a calare

    // Calcola velocità iniziale
    const velocity = power * actualMaxVelocity;
    const angleRad = (angle * Math.PI) / 180;
    let vx = Math.cos(angleRad) * velocity;
    let vy = -Math.sin(angleRad) * velocity; // -sin perché Y cresce verso il basso

    // Stato iniziale
    let x = startX;
    let y = startY;
    const trajectory = [{ x, y, t: 0, event: 'start' }];

    let impactPoint = null;
    let hitBeetle = null;
    let maxHeight = startY;
    let time = 0;
    let bounceCount = 0;
    // Neve: la bomba appoggiata scivola lungo il terreno (velocità con segno,
    // positiva verso destra)
    const slide = surface && surface.slide && bounces ? surface.slide : null;
    let sliding = false;
    let slideSpeed = 0;

    // Simula fino a impatto o fuori schermo
    const maxIterations = 2000; // Aumentato per traiettorie più lunghe
    for (let i = 0; i < maxIterations; i++) {
      if (sliding) {
        const step = Physics.slideStep(terrain, x, y, slideSpeed, gravity, slide, surface.cover);
        time += Physics.TIME_STEP;
        if (step.stopped) {
          impactPoint = { x, y };
          trajectory.push({ x, y, t: time, event: 'stopped' });
          break;
        }
        x = step.x;
        y = step.y;
        slideSpeed = step.speed;
        if (x < 0 || x > terrain.width || y > terrain.height) {
          trajectory.push({ x, y, t: time, event: 'offscreen' });
          break;
        }
        if (step.airborne) {
          // Bordo: la bomba vola giù e poi tocca di nuovo la neve
          sliding = false;
          vx = step.vx;
          vy = step.vy;
        }
        trajectory.push(sliding ? { x, y, t: time, event: 'slide' } : { x, y, t: time });
        continue;
      }

      // Aggiorna velocità (gravità)
      let burnout = false;
      if (thrust) {
        if (burnoutTime === null && Math.hypot(x - startX, y - startY) >= burnoutDistance) {
          burnoutTime = time;
          burnout = true;
        }
        // 0 = spinta piena, 1 = spinta calata (passaggio graduale)
        const fade = burnoutTime === null ? 0 : Math.min(1, (time - burnoutTime) / thrust.rampSeconds);
        // Senza spinta è un tiro balistico: la velocità in avanti resta, cade con la gravità
        vy += (gravity + (thrust.fallGravity - gravity) * fade) * Physics.TIME_STEP;
      } else {
        vy += gravity * Physics.TIME_STEP;
      }

      // Aggiorna posizione
      const prevX = x;
      const prevY = y;
      x += vx * Physics.TIME_STEP;
      y += vy * Physics.TIME_STEP;
      time += Physics.TIME_STEP;

      // Track max height
      if (y < maxHeight) maxHeight = y;

      // Check fuori schermo
      if (x < 0 || x > terrain.width || y > terrain.height) {
        trajectory.push({ x, y, t: time, event: 'offscreen' });
        break;
      }

      // Check collisione con terreno
      if (terrain.isSolid(Math.floor(x), Math.floor(y))) {
        if (bounces && bounceCount < maxBounces && !explodeOnImpact) {
          // Calcola la normale del terreno per il rimbalzo
          const normal = Physics.getTerrainNormal(terrain, Math.floor(x), Math.floor(y));

          // Rimbalza
          const dotProduct = vx * normal.x + vy * normal.y;
          // Velocità con cui la bomba batte contro il terreno (serve al suono del rimbalzo)
          const impactSpeed = Math.abs(dotProduct);
          // Neve: dove un'esplosione l'ha tolta la terra è bagnata (come con la pioggia)
          const onSnow = !!slide && (!surface.cover || surface.cover.isSnow(Math.floor(x), Math.floor(y)));
          const ground = slide && !onSnow ? surface.bare : surface;
          if (ground) {
            // Terreno bagnato: la parte che "rimbalza" (lungo la normale) e quella
            // che scivola (lungo il terreno) perdono di più
            const nx = dotProduct * normal.x;
            const ny = dotProduct * normal.y;
            if (onSnow) {
              // Neve: la bomba non perde velocità lungo il terreno (scivola)
              vx = (vx - nx) * ground.tangent - nx * ground.normal * bounceDecay;
              vy = (vy - ny) * ground.tangent - ny * ground.normal * bounceDecay;
            } else {
              vx = ((vx - nx) * ground.tangent - nx * ground.normal) * bounceDecay;
              vy = ((vy - ny) * ground.tangent - ny * ground.normal) * bounceDecay;
            }
          } else {
            vx = (vx - 2 * dotProduct * normal.x) * bounceDecay;
            vy = (vy - 2 * dotProduct * normal.y) * bounceDecay;
          }

          // Torna alla posizione precedente e sposta leggermente nella direzione della normale
          x = prevX + normal.x * 2;
          y = prevY + normal.y * 2;

          bounceCount++;
          trajectory.push({ x, y, t: time, event: 'bounce', bounceCount, impactSpeed });

          if (onSnow) {
            // Neve: se il rimbalzo è ormai piccolo (o era l'ultimo) la bomba
            // si appoggia e comincia a scivolare con la velocità lungo il terreno
            const away = vx * normal.x + vy * normal.y; // velocità verso fuori dal terreno
            if (away < slide.startSpeed || bounceCount >= maxBounces) {
              const rest = Physics.snowGroundY(terrain, Math.floor(x), y);
              if (Number.isFinite(rest)) y = rest;
              // Direzione lungo il terreno, verso destra
              const tx = -normal.y;
              const ty = normal.x;
              slideSpeed = (vx - away * normal.x) * tx + (vy - away * normal.y) * ty;
              sliding = true;
              continue;
            }
          }

          // Se la velocità è troppo bassa, fermati
          const speed = Math.sqrt(vx * vx + vy * vy);
          if (speed < 20) {
            impactPoint = { x, y };
            trajectory.push({ x, y, t: time, event: 'stopped' });
            break;
          }
        } else if (!explodeOnImpact) {
          // Candelotto lanciato: non rimbalza, si ferma appoggiato dove tocca
          // (subito prima di entrare nel terreno)
          impactPoint = { x: prevX, y: prevY };
          trajectory.push({ x: prevX, y: prevY, t: time, event: 'stopped' });
          break;
        } else {
          // Impatto finale
          impactPoint = { x, y };
          trajectory.push({ x, y, t: time, event: 'impact' });
          break;
        }
      } else {
        trajectory.push(burnout ? { x, y, t: time, burnout: true } : { x, y, t: time });
      }

      // Check collisione con beetle (solo se esplode all'impatto)
      // Usa ray casting per proiettili veloci che potrebbero saltare i giocatori
      if (explodeOnImpact) {
        // Grace period: ignora collisioni troppo vicine al punto di partenza
        const distanceFromStart = Math.sqrt(
          Math.pow(x - startX, 2) + Math.pow(y - startY, 2)
        );
        const gracePeriodOver = distanceFromStart > 40;

        if (gracePeriodOver) {
          for (const beetle of beetles) {
            if (!beetle.isAlive) continue;

            // Hitbox rettangolare del beetle (x,y è ai piedi del beetle)
            const beetleLeft = beetle.x - beetle.width / 2 - 4;
            const beetleRight = beetle.x + beetle.width / 2 + 4;
            const beetleTop = beetle.y - beetle.height - 4;
            const beetleBottom = beetle.y + 4;

            // Ray casting: controlla se la linea da prevX,prevY a x,y interseca l'hitbox
            const hit = Physics.lineIntersectsRect(
              prevX, prevY, x, y,
              beetleLeft, beetleTop, beetleRight, beetleBottom
            );

            if (hit) {
              impactPoint = { x: hit.x, y: hit.y };
              hitBeetle = beetle;
              trajectory.push({ x: hit.x, y: hit.y, t: time, event: 'hit_player' });
              break;
            }
          }
        }
      }

      if (hitBeetle) break;
    }

    return {
      trajectory,
      impactPoint,
      hitBeetle,
      maxHeight: startY - maxHeight,
      distance: impactPoint ? Math.sqrt(
        Math.pow(impactPoint.x - startX, 2) +
        Math.pow(impactPoint.y - startY, 2)
      ) : 0,
      duration: time,
      bounceCount
    };
  }

  /**
   * Controlla se un segmento di linea interseca un rettangolo
   * Restituisce il punto di intersezione più vicino o null
   */
  static lineIntersectsRect(x1, y1, x2, y2, rectLeft, rectTop, rectRight, rectBottom) {
    // Controlla se il punto finale è dentro il rettangolo
    if (x2 >= rectLeft && x2 <= rectRight && y2 >= rectTop && y2 <= rectBottom) {
      return { x: x2, y: y2 };
    }

    // Controlla intersezione con ogni lato del rettangolo
    const intersections = [];

    // Lato sinistro
    const leftHit = Physics.lineIntersectsLine(x1, y1, x2, y2, rectLeft, rectTop, rectLeft, rectBottom);
    if (leftHit) intersections.push(leftHit);

    // Lato destro
    const rightHit = Physics.lineIntersectsLine(x1, y1, x2, y2, rectRight, rectTop, rectRight, rectBottom);
    if (rightHit) intersections.push(rightHit);

    // Lato superiore
    const topHit = Physics.lineIntersectsLine(x1, y1, x2, y2, rectLeft, rectTop, rectRight, rectTop);
    if (topHit) intersections.push(topHit);

    // Lato inferiore
    const bottomHit = Physics.lineIntersectsLine(x1, y1, x2, y2, rectLeft, rectBottom, rectRight, rectBottom);
    if (bottomHit) intersections.push(bottomHit);

    if (intersections.length === 0) return null;

    // Restituisci il punto più vicino a (x1, y1)
    let closest = intersections[0];
    let closestDist = Math.sqrt(Math.pow(closest.x - x1, 2) + Math.pow(closest.y - y1, 2));

    for (let i = 1; i < intersections.length; i++) {
      const dist = Math.sqrt(Math.pow(intersections[i].x - x1, 2) + Math.pow(intersections[i].y - y1, 2));
      if (dist < closestDist) {
        closest = intersections[i];
        closestDist = dist;
      }
    }

    return closest;
  }

  /**
   * Controlla se due segmenti di linea si intersecano
   * Restituisce il punto di intersezione o null
   */
  static lineIntersectsLine(x1, y1, x2, y2, x3, y3, x4, y4) {
    const denom = (y4 - y3) * (x2 - x1) - (x4 - x3) * (y2 - y1);
    if (Math.abs(denom) < 0.0001) return null; // Linee parallele

    const ua = ((x4 - x3) * (y1 - y3) - (y4 - y3) * (x1 - x3)) / denom;
    const ub = ((x2 - x1) * (y1 - y3) - (y2 - y1) * (x1 - x3)) / denom;

    if (ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1) {
      return {
        x: x1 + ua * (x2 - x1),
        y: y1 + ua * (y2 - y1)
      };
    }

    return null;
  }

  /**
   * Calcola la normale del terreno in un punto
   */
  /**
   * Neve: l'ultimo pixel vuoto sopra il terreno vicino a (x, y).
   * @returns {number|null} y del pixel; null = parete (più di 10 px in su);
   *   Infinity = vuoto (più di 12 px in giù, la bomba cade dal bordo)
   */
  static snowGroundY(terrain, x, y) {
    let gy = Math.floor(y);
    if (x < 0 || x >= terrain.width) return gy;
    if (terrain.isSolid(x, gy)) {
      for (let k = 1; k <= 10; k++) if (!terrain.isSolid(x, gy - k)) return gy - k;
      return null;
    }
    for (let k = 0; k < 12; k++) if (terrain.isSolid(x, gy + k + 1)) return gy + k;
    return Infinity;
  }

  /**
   * Un passo (1/60 s) della bomba che scivola sulla neve: la gravità la spinge
   * in discesa, l'attrito (basso) la frena, si ferma solo quando l'attrito
   * vince la pendenza. Contro una parete torna un po' indietro, a un bordo vola.
   * Dove la neve non c'è più (cover dice di no) l'attrito è quello della terra
   * bagnata (slide.bareFriction) e la bomba si ferma presto.
   * @returns {{x, y, speed, stopped?, airborne?, vx?, vy?}}
   */
  static slideStep(terrain, x, y, speed, gravity, slide, cover = null) {
    const dt = Physics.TIME_STEP;
    const ix = Math.floor(x);
    const left = Physics.snowGroundY(terrain, ix - 2, y);
    const right = Physics.snowGroundY(terrain, ix + 2, y);
    const slope = Number.isFinite(left) && Number.isFinite(right) && left !== null && right !== null
      ? (right - left) / 4 : 0;
    const cos = 1 / Math.sqrt(1 + slope * slope);
    const sin = slope * cos; // > 0: in discesa verso destra
    const push = gravity * sin;
    const bare = cover && !cover.isSnow(ix, Math.floor(y) + 1);
    const friction = (bare ? slide.bareFriction : slide.friction) * gravity * cos;

    let v = speed;
    if (v === 0) {
      if (Math.abs(push) <= friction) return { x, y, speed: 0, stopped: true };
      v = (push - Math.sign(push) * friction) * dt;
    } else {
      const next = v + (push - Math.sign(v) * friction) * dt;
      // L'attrito la ferma (non la fa tornare indietro da sola)
      v = Math.sign(next) !== Math.sign(v) && Math.abs(push) <= friction ? 0 : next;
    }
    if (Math.abs(v) < 2 && Math.abs(push) <= friction) return { x, y, speed: 0, stopped: true };

    const nx = x + v * cos * dt;
    const ground = Physics.snowGroundY(terrain, Math.floor(nx), y);
    if (ground === null) {
      // Parete: torna indietro più piano
      const back = -v * slide.wallBounce;
      if (Math.abs(back) < 10) return { x, y, speed: 0, stopped: true };
      return { x, y, speed: back };
    }
    if (ground === Infinity) {
      return { x: nx, y: y + v * sin * dt, speed: v, airborne: true, vx: v * cos, vy: v * sin };
    }
    return { x: nx, y: ground, speed: v };
  }

  static getTerrainNormal(terrain, x, y) {
    // Campiona i punti circostanti per determinare la normale
    const samples = [
      { dx: -1, dy: 0 },
      { dx: 1, dy: 0 },
      { dx: 0, dy: -1 },
      { dx: 0, dy: 1 }
    ];

    let nx = 0;
    let ny = 0;

    for (const sample of samples) {
      const sx = x + sample.dx;
      const sy = y + sample.dy;
      if (!terrain.isSolid(sx, sy)) {
        nx += sample.dx;
        ny += sample.dy;
      }
    }

    // Normalizza
    const length = Math.sqrt(nx * nx + ny * ny);
    if (length > 0) {
      nx /= length;
      ny /= length;
    } else {
      // Default: normale verso l'alto
      nx = 0;
      ny = -1;
    }

    return { x: nx, y: ny };
  }

  /**
   * Calcola la percentuale di danno in base alla distanza dall'esplosione
   * Curva personalizzata: 0px=100%, 20px=60%, 40px=20%
   * @param {number} distance - Distanza dal centro dell'esplosione in pixel
   * @param {number} radius - Raggio dell'esplosione (default 40)
   * @returns {number} Percentuale di danno [0-100]
   */
  static calculateDamagePercent(distance, radius = 40) {
    // Colpo diretto (entro 5 pixel) = 100%
    if (distance <= 5) return 100;

    // Curva lineare basata sul raggio dell'esplosione
    // Al centro = 100%, al bordo = 20%
    const falloffRate = 80 / radius; // Quanto danno perde per pixel
    const damagePercent = Math.max(0, 100 - (distance * falloffRate));

    return damagePercent;
  }

  /**
   * Percentuale della vita massima tolta da un'esplosione a una certa distanza:
   * danno dell'arma × calo con la distanza, oppure il danno pieno per le armi
   * con flatDamage (le bombette della bomba a grappolo: 15% fisso)
   */
  static damagePercentAt(distance, radius, weaponDef = null) {
    const base = weaponDef ? weaponDef.damage : 30;
    if (weaponDef && weaponDef.flatDamage) return base;
    return base * (Physics.calculateDamagePercent(distance, radius) / 100);
  }

  /**
   * Applica danni da esplosione a tutti i beetle nell'area
   * Il danno è calcolato come percentuale del HP massimo del beetle
   * @param {number} centerX - Centro X esplosione
   * @param {number} centerY - Centro Y esplosione
   * @param {number} radius - Raggio esplosione
   * @param {Array<{x, y, hp, isAlive}>} beetles - Array di scarabei
   * @param {Object} weaponDef - Definizione dell'arma (opzionale)
   * @returns {Array} Array di danni applicati {beetle, damage, distance, percent, knockback}
   */
  static applyExplosionDamage(centerX, centerY, radius, beetles, weaponDef = null) {
    const damages = [];
    const knockbackMultiplier = weaponDef ? weaponDef.knockbackMultiplier : 1.0;

    for (const beetle of beetles) {
      if (!beetle.isAlive) continue;

      const dx = beetle.x - centerX;
      const dy = beetle.y - centerY;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance < radius) {
        // Danno effettivo: (danno base arma) * (percentuale distanza / 100)
        // Es: Bazooka (85%) a distanza 0 = 85% del max HP
        // Es: Bazooka (85%) a distanza che da 60% = 85% * 0.6 = 51% del max HP
        const effectiveDamagePercent = Physics.damagePercentAt(distance, radius, weaponDef);

        // Applica la percentuale all'HP massimo del beetle
        const damage = Math.ceil((beetle.maxHp * effectiveDamagePercent) / 100);

        if (damage > 0) {
          beetle.takeDamage(damage);
          damages.push({
            beetle,
            damage,
            distance,
            percent: effectiveDamagePercent,
            knockbackMultiplier
          });
        }
      }
    }

    return damages;
  }
}
