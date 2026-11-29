// 執行：node tests/geo.test.mjs（在專案資料夾）
import * as G from '../js/core/geo.js';
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log('✗', m); } };
// 1) 已知桿號 → 經緯度 → 再算回圖號，前 9 碼要一樣（10m 方格內）
const codes = ['G4373ED10', 'G4558CC45', 'G4459EE20', 'G4461AB10', 'G4859DC86', 'G4356EB65', 'G4467EA55', 'G4261BE25'];
for (const c of codes) { const ll = G.taskLatLng({ code: c }); ok(ll && G.coordToPowerCode(ll.lat, ll.lng) === c, `來回 ${c} → ${ll && G.coordToPowerCode(ll.lat, ll.lng)}`); }
// 2) 隨機點：經緯度 → 圖號 → 經緯度，誤差要小於 10m 方格的對角線
for (let i = 0; i < 2000; i++) {
  const lat = 24.0 + Math.random() * 0.4, lng = 120.4 + Math.random() * 0.4;
  const code = G.coordToPowerCode(lat, lng), back = G.taskLatLng({ code });
  ok(back && G.groundDist({ lat, lng }, back) < 8.5, `隨機點 ${lat},${lng} → ${code}`);
}
// 3) OCR 校正
ok(G.sanitizeTaipowerCode('G4373ED1O') === 'G4373ED10', 'OCR 校正：結尾的 O 改成 0');
ok(G.sanitizeTaipowerCode('G43B3E010') === 'G4383EO10', 'OCR 校正：數字位的 B 改 8、字母位的 0 改 O');
ok(G.sanitizeTaipowerCode('4373ED10') === 'G4373ED10', '補 G');
console.log(fail ? `❌ ${fail} 項失敗` : '✅ 座標轉換全部通過');
process.exitCode = fail ? 1 : 0;
