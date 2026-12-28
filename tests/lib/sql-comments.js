// อ่านสคริปต์ .sql แบบที่ SQL Server เห็น: ตัดคอมเมนต์ทิ้ง (บรรทัด GRANT ที่ถูกคอมเมนต์ต้องไม่นับเป็นสิทธิ์)
// ข้อความในเครื่องหมาย '...' ถูกเก็บไว้ทั้งก้อน แม้มี -- อยู่ข้างใน
const stripSqlComments = (sql) => sql.replace(/('(?:''|[^'])*')|--[^\n]*|\/\*[\s\S]*?\*\//g, (m, text) => text ?? '');

module.exports = { stripSqlComments };
