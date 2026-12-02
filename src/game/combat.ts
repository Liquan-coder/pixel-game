// combat.ts 拆成 combat/ 底下好幾個檔案；這裡只把它們全部轉出去，舊的 import 不用改
import './bossTuning';
export * from './combat/hit';
export * from './combat/swing';
export * from './combat/projectiles';
export * from './combat/charge';
export * from './combat/skills';
export * from './combat/defense';
export * from './combat/bind';
export { impactMove } from './weaponFx';
