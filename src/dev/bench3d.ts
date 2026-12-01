/* ================= ?lab：3D 效能實驗 =================
   目的：在真手機上確認 3D 版跑不跑得動，跑不動的話是哪一樣在拖慢。
   · 三個開關（一次關一樣）：陰影、點光源、混色。按鈕亮著 = 開著 */
import { fx3, setThreeVisible } from '../render/three3d';
import { iso, three } from '../render/isoState';
import { toast } from '../ui/hud';

type Fx = typeof fx3;
const SW: [keyof Fx, string][] = [['shadow', '陰影'], ['pts', '點光源'], ['blend', '混色']];

export function mountBench(bar: HTMLElement, before: Element | null) {
  const wrap = document.createElement('span'); wrap.style.display = 'contents';
  wrap.innerHTML = '<span class="sep"></span><b style="color:#c8a8ff">3D 實驗</b>'
    + SW.map(([k, n]) => `<button type="button" tabindex="-1" data-b3="${k}" class="on">${n}</button>`).join('');
  bar.insertBefore(wrap, before);
  const sync = () => { for (const [k] of SW) wrap.querySelector(`[data-b3="${k}"]`).classList.toggle('on', fx3[k]); };
  wrap.addEventListener('click', ev => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-b3]'); if (!b) return; b.blur();
    const k = b.dataset.b3 as keyof Fx;
    to3D(); fx3[k] = !fx3[k]; sync();
    toast(SW.find(s => s[0] === k)[1] + '：' + (fx3[k] ? '開' : '關'), '#c8a8ff');
  });
}

function to3D() {
  if (three.on) return;
  iso.on = false; iso.init = false; three.on = true; setThreeVisible(true);
  const ib = document.querySelector('#labBar [data-a="iso"]'); if (ib) { ib.textContent = '視角：3D'; ib.classList.remove('on'); }
}
