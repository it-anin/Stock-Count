/* สร้างบัญชีอ่านอย่างเดียว stock_readonly ให้ Stock agent
   รันใน SSMS บนเซิร์ฟเวอร์ ProMaxx ด้วยบัญชีผู้ดูแล (sysadmin) · รันซ้ำได้ ไม่สร้างซ้ำ (agent รุ่นใหม่มีตารางเพิ่ม ให้รันซ้ำ)

   ⚠️ สร้างบัญชีครั้งแรก ใส่รหัสที่ซับซ้อน (ตัวใหญ่ ตัวเล็ก ตัวเลข สัญลักษณ์) ที่ @password ในขั้นที่ 1
      แล้วปิดไฟล์โดย "ไม่บันทึก" ไฟล์นี้อยู่ใน repo สาธารณะ ห้ามมีรหัสจริง
      ถ้ามีบัญชีแล้ว ไม่ต้องแก้อะไร กดรันได้เลย
*/

-- ขั้นที่ 0: ดูว่าตารางที่ใช้อยู่ schema ไหน ต้องเห็นครบ 19 ตาราง และเป็น dbo ทั้งหมด
--            ถ้าไม่ใช่ dbo ให้หยุดแล้วแจ้งก่อนรันส่วนที่เหลือ
USE [MSMAXX];
SELECT s.name AS schema_name, o.name AS table_name
FROM sys.objects o
JOIN sys.schemas s ON s.schema_id = o.schema_id
WHERE o.name IN ('ITEMS', 'ITEMBARCODE', 'ITEMUNIT', 'UNITNAME', 'ITEMPRICELEVEL',
                 'ITEMGROUPL1', 'ITEMGROUPL2', 'ITEMGROUPL3', 'ITEMGROUPL4', 'ITEMGROUPL5', 'COMPANY',
                 'ITEMPRICELEVELONBRANCH', 'WAREHOUSE', 'BRANCH', 'TRANS', 'TRANDETAILITEM', 'VOUCHER',
                 'PERSON', 'EMPLOYEE')
ORDER BY o.name;
GO

-- ขั้นที่ 1: บัญชีสำหรับล็อกอิน (สร้างครั้งแรกให้แก้รหัสที่บรรทัด @password ที่เดียว)
USE [master];
GO
DECLARE @password nvarchar(128) = N'<ตั้งรหัสผ่านที่นี่>';
IF EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'stock_readonly')
    PRINT N'มีบัญชี stock_readonly แล้ว ไม่สร้างซ้ำและไม่เปลี่ยนรหัส';
ELSE IF @password LIKE N'<%'
    RAISERROR(N'ยังไม่ได้ตั้งรหัสผ่าน: แก้ @password ก่อนรัน', 16, 1);   -- กันสร้างบัญชีด้วยรหัสตัวอย่างที่ใครก็เห็น
ELSE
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

-- ขั้นที่ 4: ให้อ่านเฉพาะตารางที่ใช้ (R05.106 · R01.102 · R16 สาขายา · LOT และราคา) · เฟสถัดไปจะเพิ่มตารางในสคริปต์นี้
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
GRANT SELECT ON OBJECT::dbo.ITEMPRICELEVELONBRANCH TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.WAREHOUSE      TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.BRANCH         TO [stock_readonly];
GO

-- ตารางเอกสาร (มียอดขาย ลูกค้า ราคา) ให้อ่านเฉพาะคอลัมน์ที่ใช้คิดยอดคงเหลือ R16 และ LOT เท่านั้น
-- DATEAPPROVE = เวลาอนุมัติ ใช้ตอน --compare · SYSPERSONID/SYSSALEID ใช้แค่ JOIN ของ R04.166
GRANT SELECT ON OBJECT::dbo.TRANS (SYSTRANNO, TRANNO, TRANDATE, SYSVOUCHERID, SYSBRANCHID, SYSWAREHOUSEID,
                                   FCANCEL, FAPPROVE, FTaxInvoiceReplacement, FVoidTaxInvoice,
                                   DATEAPPROVE, SYSPERSONID, SYSSALEID) TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.TRANDETAILITEM (SYSTRANNO, SYSITEMID, BASEQUANTITY, FPROCESS, SCANCODE,
                                            LOTNO, EXPIREDATE) TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.VOUCHER (SYSVOUCHERID, FSTOCKMAIN, VOUCHERINOUT) TO [stock_readonly];
-- ลูกค้าและพนักงาน: อ่านได้แค่คอลัมน์ ID (อ่านชื่อไม่ได้) ใช้ JOIN ให้ได้แถวเดียวกับรายงาน R04.166
GRANT SELECT ON OBJECT::dbo.PERSON (SYSPERSONID) TO [stock_readonly];
GRANT SELECT ON OBJECT::dbo.EMPLOYEE (SYSEMPID) TO [stock_readonly];
GO

-- ยกเลิกทั้งหมด (ถ้าต้องการ):  USE [MSMAXX]; DROP USER [stock_readonly];  USE [master]; DROP LOGIN [stock_readonly];
