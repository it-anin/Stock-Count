/* สร้างบัญชีอ่านอย่างเดียว stock_readonly ให้ Stock agent
   รันใน SSMS บนเซิร์ฟเวอร์ ProMaxx ด้วยบัญชีผู้ดูแล (sysadmin) · รันซ้ำได้ ไม่สร้างซ้ำ

   ⚠️ ก่อนรัน ใส่รหัสที่ซับซ้อน (ตัวใหญ่ ตัวเล็ก ตัวเลข สัญลักษณ์) ที่ @password ในขั้นที่ 1
      แล้วปิดไฟล์โดย "ไม่บันทึก" ไฟล์นี้อยู่ใน repo สาธารณะ ห้ามมีรหัสจริง
*/

-- ขั้นที่ 0: ดูว่าตารางที่ใช้อยู่ schema ไหน ต้องเห็นครบ 11 ตาราง และเป็น dbo ทั้งหมด
--            ถ้าไม่ใช่ dbo ให้หยุดแล้วแจ้งก่อนรันส่วนที่เหลือ
USE [MSMAXX];
SELECT s.name AS schema_name, o.name AS table_name
FROM sys.objects o
JOIN sys.schemas s ON s.schema_id = o.schema_id
WHERE o.name IN ('ITEMS', 'ITEMBARCODE', 'ITEMUNIT', 'UNITNAME', 'ITEMPRICELEVEL',
                 'ITEMGROUPL1', 'ITEMGROUPL2', 'ITEMGROUPL3', 'ITEMGROUPL4', 'ITEMGROUPL5', 'COMPANY')
ORDER BY o.name;
GO

-- ขั้นที่ 1: บัญชีสำหรับล็อกอิน (แก้รหัสที่บรรทัด @password ที่เดียว)
USE [master];
GO
DECLARE @password nvarchar(128) = N'<ตั้งรหัสผ่านที่นี่>';
IF @password LIKE N'<%'
    RAISERROR(N'ยังไม่ได้ตั้งรหัสผ่าน: แก้ @password ก่อนรัน', 16, 1);   -- กันสร้างบัญชีด้วยรหัสตัวอย่างที่ใครก็เห็น
ELSE IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'stock_readonly')
BEGIN
    DECLARE @sql nvarchar(max) = N'CREATE LOGIN [stock_readonly] WITH PASSWORD = N' + QUOTENAME(@password, N'''')
        + N', DEFAULT_DATABASE = [MSMAXX], CHECK_POLICY = ON, CHECK_EXPIRATION = OFF;';   -- รหัสไม่หมดอายุ บอทจะไม่หยุดเอง
    EXEC (@sql);
END
GO

-- ขั้นที่ 2: ผู้ใช้ในฐานข้อมูล ProMaxx
USE [MSMAXX];
GO
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'stock_readonly')
    CREATE USER [stock_readonly] FOR LOGIN [stock_readonly];
GO

-- ขั้นที่ 3: ห้ามเขียนทุกตาราง แม้ role public จะเคยถูกให้สิทธิ์เขียนไว้ (DENY ชนะ GRANT)
ALTER ROLE [db_denydatawriter] ADD MEMBER [stock_readonly];
GO

-- ขั้นที่ 4: ให้อ่านเฉพาะตารางที่ใช้ (เฟส R05) · เฟสถัดไปจะเพิ่มตารางในสคริปต์นี้
GRANT SELECT ON OBJECT::dbo.ITEMS          TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.ITEMBARCODE    TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.ITEMUNIT       TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.UNITNAME       TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.ITEMPRICELEVEL TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.ITEMGROUPL1    TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.ITEMGROUPL2    TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.ITEMGROUPL3    TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.ITEMGROUPL4    TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.ITEMGROUPL5    TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.COMPANY        TO [stock_readonly];
GO

-- ยกเลิกทั้งหมด (ถ้าต้องการ):  USE [MSMAXX]; DROP USER [stock_readonly];  USE [master]; DROP LOGIN [stock_readonly];
