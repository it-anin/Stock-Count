// คอลัมน์แรกของไฟล์ ⬇️ Export Text (ใบ 📦) = บาร์โค้ดหน่วยเล็กสุด ไม่ใช่ SKU (26 ธ.ค. 2026 · ADJUST_DOC_EXPORT_BARCODE)
// เทส 📦 ที่ตรวจว่า "แถวไหนถูกส่ง" ตั้งบาร์โค้ดของทุก SKU เป็น 'B' + SKU แล้วใช้ตัวนี้แปลงกลับ
//   บังคับว่าต้องขึ้นต้นด้วย B — ถ้าไฟล์กลับไปส่ง SKU (บั๊กเดิม: ProMaxx เลือกหน่วยเอง) เทสพวกนั้นล้มทันทีพร้อมบอกค่าที่ได้
// กติกาว่าเลือกบาร์โค้ดตัวไหนอยู่ที่ specs/logic/adjust-doc-export-barcode.spec.js
function skuOf(code) {
  if (!/^B/.test(code)) throw new Error(`คอลัมน์แรกของไฟล์ Text ต้องเป็นบาร์โค้ด (B…) แต่ได้ "${code}"`);
  return code.slice(1);
}

module.exports = { skuOf };
