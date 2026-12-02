// combat.ts 拆成 combat/ 底下好幾個檔案；這裡只把它們全部轉出去，舊的 import 不用改
// 要改什麼看哪個檔：hit 傷害計算、近戰 / 直線 / 範圍命中｜swing 普攻、刀光顏色｜projectiles 箭、葉刃、月牙、地裂、細劍｜charge 蓄力、弓｜skills 技能｜defense 翻滾、喝藥、受傷、倒下、看破｜bind 把函式交給 weaponFx / builds / signatures
import './bossTuning';
export * from './combat/hit';
export * from './combat/swing';
export * from './combat/projectiles';
export * from './combat/charge';
export * from './combat/skills';
export * from './combat/defense';
export * from './combat/bind';
export { impactMove } from './weaponFx';
