// 從 combat.ts 拆出來的（只搬位置，邏輯沒改）
import { bindFx, bindMove } from '../weaponFx';
import { shake, quakeFx } from '../worldUpdate';
import { moveEnt } from '../collision';
import { bindBuilds } from '../builds';
import { bindSig } from '../signatures';
import { aoeHit, damageEnemy, lineHit, rawHit, targets } from './hit';
import { tryDodge } from './defense';
import { shootArrow } from './projectiles';
bindFx(rawHit, targets, shake); bindMove(moveEnt);                      // bindMove：引力刻印要拉怪
bindBuilds({ aoe: aoeHit, shake, quakeFx, dodge: tryDodge });
bindSig({ damage: damageEnemy, aoe: aoeHit, line: lineHit, shoot: shootArrow, raw: rawHit, targets, shake, quake: quakeFx });
